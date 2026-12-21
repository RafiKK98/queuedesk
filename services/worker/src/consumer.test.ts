import type { Channel, ConsumeMessage } from "amqplib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMessageHandler, startConsumer, type JobProcessor } from "./consumer";
import type { WorkerLogger } from "./logger";
import type { ProcessJobResult } from "./processor";

const JOB_ID = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";

function createTestLogger(): WorkerLogger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

function createMessage(payload: unknown, deliveryTag = 1): ConsumeMessage {
  const content = typeof payload === "string" ? payload : JSON.stringify(payload);

  return {
    content: Buffer.from(content, "utf8"),
    fields: {
      deliveryTag,
      redelivered: false,
      exchange: "",
      routingKey: "report-jobs",
      consumerTag: "test-consumer",
    },
    properties: {
      contentType: "application/json",
      contentEncoding: "utf-8",
      headers: undefined,
      deliveryMode: 2,
      priority: undefined,
      correlationId: undefined,
      replyTo: undefined,
      expiration: undefined,
      messageId: undefined,
      timestamp: undefined,
      type: "report.job",
      userId: undefined,
      appId: "queuedesk-web",
      clusterId: undefined,
    },
  };
}

function createFakeChannel() {
  const state: {
    delivery?: (message: ConsumeMessage | null) => void;
  } = {};
  const channel = {
    assertQueue: vi.fn().mockResolvedValue({ queue: "report-jobs" }),
    prefetch: vi.fn().mockResolvedValue({}),
    consume: vi.fn((_queue: string, onMessage: (message: ConsumeMessage | null) => void) => {
      state.delivery = onMessage;
      return Promise.resolve({ consumerTag: "test-consumer" });
    }),
    cancel: vi.fn().mockResolvedValue({ consumerTag: "test-consumer" }),
    ack: vi.fn(),
    nack: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };

  return { channel, state };
}

function successfulResult(jobId = JOB_ID): ProcessJobResult {
  return { outcome: "completed", jobId, status: "COMPLETED" };
}

describe("createMessageHandler", () => {
  it("waits for processing and database persistence before acknowledging", async () => {
    const { channel } = createFakeChannel();
    const logger = createTestLogger();
    let resolveProcessing: ((result: ProcessJobResult) => void) | undefined;
    const processJob = vi.fn<JobProcessor>(
      () =>
        new Promise<ProcessJobResult>((resolve) => {
          resolveProcessing = resolve;
        }),
    );
    const message = createMessage({ version: 1, jobId: JOB_ID });
    const handler = createMessageHandler({
      channel: channel as unknown as Channel,
      processJob,
      logger,
    });

    const handling = handler(message);

    expect(processJob).toHaveBeenCalledWith(JOB_ID);
    expect(channel.ack).not.toHaveBeenCalled();

    resolveProcessing?.(successfulResult());
    await handling;

    expect(channel.ack).toHaveBeenCalledTimes(1);
    expect(channel.ack).toHaveBeenCalledWith(message);
    expect(channel.nack).not.toHaveBeenCalled();
  });

  it("discards invalid JSON without acknowledging it", async () => {
    const { channel } = createFakeChannel();
    const logger = createTestLogger();
    const processJob = vi.fn<JobProcessor>();
    const message = createMessage("{not-json");
    const handler = createMessageHandler({
      channel: channel as unknown as Channel,
      processJob,
      logger,
    });

    await handler(message);

    expect(processJob).not.toHaveBeenCalled();
    expect(channel.ack).not.toHaveBeenCalled();
    expect(channel.nack).toHaveBeenCalledWith(message, false, false);
    expect(logger.warn).toHaveBeenCalled();
  });

  it.each([
    ["unsupported version", { version: 2, jobId: JOB_ID }],
    ["invalid job id", { version: 1, jobId: "not-a-uuid" }],
    ["extra field", { version: 1, jobId: JOB_ID, name: "unexpected" }],
  ])("discards a message that violates the contract: %s", async (_label, payload) => {
    const { channel } = createFakeChannel();
    const logger = createTestLogger();
    const processJob = vi.fn<JobProcessor>();
    const message = createMessage(payload);
    const handler = createMessageHandler({
      channel: channel as unknown as Channel,
      processJob,
      logger,
    });

    await handler(message);

    expect(processJob).not.toHaveBeenCalled();
    expect(channel.ack).not.toHaveBeenCalled();
    expect(channel.nack).toHaveBeenCalledWith(message, false, false);
  });

  it("acknowledges handled missing-job and failed-job outcomes", async () => {
    const { channel } = createFakeChannel();
    const logger = createTestLogger();
    const processJob = vi
      .fn<JobProcessor>()
      .mockResolvedValueOnce({ outcome: "missing", jobId: JOB_ID })
      .mockResolvedValueOnce({ outcome: "failed", jobId: JOB_ID, status: "FAILED" });
    const handler = createMessageHandler({
      channel: channel as unknown as Channel,
      processJob,
      logger,
    });

    const firstMessage = createMessage({ version: 1, jobId: JOB_ID }, 1);
    const secondMessage = createMessage({ version: 1, jobId: JOB_ID }, 2);

    await handler(firstMessage);
    await handler(secondMessage);

    expect(channel.ack).toHaveBeenNthCalledWith(1, firstMessage);
    expect(channel.ack).toHaveBeenNthCalledWith(2, secondMessage);
    expect(channel.nack).not.toHaveBeenCalled();
  });

  it("requeues the message without acknowledging when processing throws", async () => {
    const { channel } = createFakeChannel();
    const logger = createTestLogger();
    const processJob = vi.fn<JobProcessor>().mockRejectedValue(new Error("database unavailable"));
    const message = createMessage({ version: 1, jobId: JOB_ID });
    const handler = createMessageHandler({
      channel: channel as unknown as Channel,
      processJob,
      logger,
    });

    await handler(message);

    expect(channel.ack).not.toHaveBeenCalled();
    expect(channel.nack).toHaveBeenCalledWith(message, false, true);
    expect(logger.error).toHaveBeenCalled();
  });
});

describe("startConsumer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("asserts a durable queue, sets prefetch 1, and consumes with manual acknowledgements", async () => {
    const { channel, state } = createFakeChannel();
    const logger = createTestLogger();
    const processJob = vi.fn<JobProcessor>().mockResolvedValue(successfulResult());

    const consumer = await startConsumer({
      channel: channel as unknown as Channel,
      queue: "report-jobs",
      processJob,
      logger,
    });

    expect(channel.assertQueue).toHaveBeenCalledWith("report-jobs", { durable: true });
    expect(channel.prefetch).toHaveBeenCalledWith(1);
    expect(channel.consume).toHaveBeenCalledWith("report-jobs", expect.any(Function), {
      noAck: false,
    });

    const message = createMessage({ version: 1, jobId: JOB_ID });
    state.delivery?.(message);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(processJob).toHaveBeenCalledWith(JOB_ID);
    expect(channel.ack).toHaveBeenCalledWith(message);

    await consumer.stop();
    expect(channel.cancel).toHaveBeenCalledWith("test-consumer");
  });

  it("waits for in-flight work before stopping and requeues deliveries received during shutdown", async () => {
    const { channel, state } = createFakeChannel();
    const logger = createTestLogger();
    let resolveProcessing: ((result: ProcessJobResult) => void) | undefined;
    const processJob = vi.fn<JobProcessor>(
      () =>
        new Promise<ProcessJobResult>((resolve) => {
          resolveProcessing = resolve;
        }),
    );

    const consumer = await startConsumer({
      channel: channel as unknown as Channel,
      queue: "report-jobs",
      processJob,
      logger,
    });

    const inFlightMessage = createMessage({ version: 1, jobId: JOB_ID }, 1);
    state.delivery?.(inFlightMessage);

    let stopCompleted = false;
    const stopping = consumer.stop().then(() => {
      stopCompleted = true;
    });

    await Promise.resolve();

    expect(channel.cancel).toHaveBeenCalledWith("test-consumer");
    expect(stopCompleted).toBe(false);
    expect(channel.ack).not.toHaveBeenCalled();

    resolveProcessing?.(successfulResult());
    await stopping;

    expect(stopCompleted).toBe(true);
    expect(channel.ack).toHaveBeenCalledWith(inFlightMessage);

    const lateMessage = createMessage({ version: 1, jobId: JOB_ID }, 2);
    state.delivery?.(lateMessage);
    expect(channel.nack).toHaveBeenCalledWith(lateMessage, false, true);
  });
});
