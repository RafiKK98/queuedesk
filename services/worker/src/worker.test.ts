import { EventEmitter } from "node:events";
import type { ChannelModel, ConfirmChannel, ConsumeMessage } from "amqplib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerConfig } from "./config";
import type { WorkerLogger } from "./logger";
import type { ProcessJobResult } from "./processor";

const { connectMock, createPrismaClientMock, processJobMock } = vi.hoisted(() => ({
  connectMock: vi.fn(),
  createPrismaClientMock: vi.fn(),
  processJobMock: vi.fn(),
}));

vi.mock("amqplib", () => ({
  connect: connectMock,
}));

vi.mock("@queuedesk/shared/prisma", () => ({
  createPrismaClient: createPrismaClientMock,
}));

vi.mock("./processor", () => ({
  processJob: processJobMock,
}));

import { startWorker } from "./worker";

const JOB_ID = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";

type FakeChannel = EventEmitter & {
  assertExchange: ReturnType<typeof vi.fn>;
  assertQueue: ReturnType<typeof vi.fn>;
  bindQueue: ReturnType<typeof vi.fn>;
  prefetch: ReturnType<typeof vi.fn>;
  consume: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
  ack: ReturnType<typeof vi.fn>;
  nack: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  sendToQueue: ReturnType<typeof vi.fn>;
};

function createTestLogger(): WorkerLogger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function createFakeChannel() {
  const state: {
    delivery?: (message: ConsumeMessage | null) => void;
  } = {};
  const channel = Object.assign(new EventEmitter(), {
    assertExchange: vi.fn().mockResolvedValue({}),
    assertQueue: vi.fn().mockResolvedValue({ queue: "report-jobs" }),
    bindQueue: vi.fn().mockResolvedValue({}),
    prefetch: vi.fn().mockResolvedValue({}),
    consume: vi.fn((_queue: string, onMessage: (message: ConsumeMessage | null) => void) => {
      state.delivery = onMessage;
      return Promise.resolve({ consumerTag: "test-consumer" });
    }),
    cancel: vi.fn().mockResolvedValue({ consumerTag: "test-consumer" }),
    ack: vi.fn(),
    nack: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
    sendToQueue: vi.fn(),
  }) as unknown as FakeChannel;

  return { channel, state };
}

function createMessage(payload: unknown): ConsumeMessage {
  return {
    content: Buffer.from(JSON.stringify(payload), "utf8"),
    fields: {
      deliveryTag: 1,
      redelivered: false,
      exchange: "",
      routingKey: "report-jobs",
      consumerTag: "test-consumer",
    },
    properties: {},
  } as ConsumeMessage;
}

describe("startWorker", () => {
  let recoverySetup: ((model: ChannelModel) => Promise<void>) | undefined;
  let connection: EventEmitter & { close: ReturnType<typeof vi.fn> };
  let channels: Array<{
    channel: FakeChannel;
    state: { delivery?: (m: ConsumeMessage | null) => void };
  }>;
  let model: ChannelModel;
  let prisma: { $disconnect: ReturnType<typeof vi.fn> };
  let logger: WorkerLogger;

  const config: WorkerConfig = {
    databaseUrl: "postgresql://queuedesk:test@localhost:5433/queuedesk",
    rabbitmq: {
      url: "amqp://queuedesk:test@localhost:5672",
      queue: "report-jobs",
      retryQueue: "report-jobs-retry",
      dlq: "report-jobs-dlq",
      prefetch: 1,
    },
    maxAttempts: 3,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    recoverySetup = undefined;
    logger = createTestLogger();
    prisma = { $disconnect: vi.fn().mockResolvedValue(undefined) };
    channels = [];
    connection = Object.assign(new EventEmitter(), {
      close: vi.fn().mockResolvedValue(undefined),
    });
    model = {
      createConfirmChannel: vi.fn(async () => {
        const next = createFakeChannel();
        channels.push(next);
        return next.channel as unknown as ConfirmChannel;
      }),
    } as unknown as ChannelModel;

    createPrismaClientMock.mockReturnValue(prisma);
    processJobMock.mockResolvedValue({
      outcome: "completed",
      jobId: JOB_ID,
      status: "COMPLETED",
      attempts: 1,
      maxAttempts: 3,
    } satisfies ProcessJobResult);
    connectMock.mockImplementation(
      async (
        _url: string,
        socketOptions: { recovery?: { setup?: (model: ChannelModel) => Promise<void> } },
      ) => {
        recoverySetup = socketOptions.recovery?.setup;

        if (!recoverySetup) {
          throw new Error("Expected recovery setup callback.");
        }

        await recoverySetup(model);
        return connection;
      },
    );
  });

  it("recreates the consumer after a reconnect and still processes messages after recovery", async () => {
    const runtime = await startWorker(config, { logger });

    expect(connectMock).toHaveBeenCalledWith(config.rabbitmq.url, {
      recovery: expect.objectContaining({
        initialMaxRetries: 3,
        maxRetries: Infinity,
        setup: expect.any(Function),
      }),
    });
    expect(channels).toHaveLength(1);
    expect(channels[0].channel.consume).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith(
      "Worker consumer ready",
      expect.objectContaining({
        queue: "report-jobs",
        retryQueue: "report-jobs-retry",
        dlq: "report-jobs-dlq",
        maxAttempts: 3,
      }),
    );

    connection.emit("disconnect", new Error("broker restarted"));
    expect(logger.warn).toHaveBeenCalledWith(
      "RabbitMQ connection lost; reconnect scheduled",
      expect.objectContaining({ error: "broker restarted" }),
    );

    await recoverySetup?.(model);

    expect(channels).toHaveLength(2);
    expect(channels[0].channel.cancel).toHaveBeenCalledWith("test-consumer");
    expect(channels[0].channel.close).toHaveBeenCalledTimes(1);
    expect(channels[1].channel.consume).toHaveBeenCalledWith("report-jobs", expect.any(Function), {
      noAck: false,
    });

    channels[1].state.delivery?.(createMessage({ version: 1, jobId: JOB_ID }));

    await vi.waitFor(() => {
      expect(processJobMock).toHaveBeenCalledTimes(1);
    });

    expect(processJobMock).toHaveBeenCalledWith(JOB_ID, {
      prisma,
      logger,
      workerId: expect.any(String),
      maxAttempts: 3,
    });
    expect(channels[1].channel.ack).toHaveBeenCalledTimes(1);

    await runtime.close();

    expect(channels[1].channel.cancel).toHaveBeenCalledWith("test-consumer");
    expect(channels[1].channel.close).toHaveBeenCalledTimes(1);
    expect(connection.close).toHaveBeenCalledTimes(1);
    expect(prisma.$disconnect).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith("Worker shutdown complete", {
      queue: "report-jobs",
    });
  });

  it("closes the database client and rethrows when the initial broker connection fails", async () => {
    connectMock.mockRejectedValueOnce(new Error("broker unavailable"));

    await expect(startWorker(config, { logger })).rejects.toThrow("broker unavailable");

    expect(prisma.$disconnect).toHaveBeenCalledTimes(1);
  });
});
