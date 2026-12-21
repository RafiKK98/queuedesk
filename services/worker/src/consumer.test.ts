import type { ConfirmChannel, ConsumeMessage } from "amqplib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getJobRetryQueueOptions,
  JOB_DEAD_LETTER_EXCHANGE,
  JOB_DEAD_LETTER_ROUTING_KEY,
  JOB_PUBLISH_OPTIONS,
  JOB_QUEUE_OPTIONS,
} from "@queuedesk/shared/rabbitmq";
import { createMessageHandler, startConsumer, type JobProcessor } from "./consumer";
import type { WorkerLogger } from "./logger";
import type { ProcessJobResult } from "./processor";

const JOB_ID = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";
const QUEUE = "report-jobs";
const RETRY_QUEUE = "report-jobs-retry";
const DLQ = "report-jobs-dlq";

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
      routingKey: QUEUE,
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

function createFakeChannel(options?: { confirmError?: Error; manualConfirm?: boolean }) {
  const state: {
    delivery?: (message: ConsumeMessage | null) => void;
  } = {};
  const pendingConfirms: Array<() => void> = [];
  const channel = {
    assertExchange: vi.fn().mockResolvedValue({}),
    assertQueue: vi.fn().mockResolvedValue({ queue: QUEUE }),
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
    sendToQueue: vi.fn(
      (
        _queue: string,
        _content: Buffer,
        _publishOptions: unknown,
        callback?: (error: unknown, ok?: unknown) => void,
      ) => {
        if (options?.manualConfirm) {
          pendingConfirms.push(() => callback?.(options.confirmError ?? null, {}));
        } else {
          callback?.(options?.confirmError ?? null, {});
        }
        return true;
      },
    ),
    waitForConfirms: vi.fn().mockResolvedValue(undefined),
  };

  return { channel, state, pendingConfirms };
}

function successfulResult(jobId = JOB_ID): ProcessJobResult {
  return {
    outcome: "completed",
    jobId,
    status: "COMPLETED",
    attempts: 1,
    maxAttempts: 3,
  };
}

function retryingResult(jobId = JOB_ID): ProcessJobResult {
  return {
    outcome: "retrying",
    jobId,
    status: "PENDING",
    attempts: 1,
    maxAttempts: 3,
  };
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
      channel: channel as unknown as ConfirmChannel,
      retryQueue: RETRY_QUEUE,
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
    expect(channel.sendToQueue).not.toHaveBeenCalled();
  });

  it("dead-letters invalid JSON without acknowledging it", async () => {
    const { channel } = createFakeChannel();
    const logger = createTestLogger();
    const processJob = vi.fn<JobProcessor>();
    const message = createMessage("{not-json");
    const handler = createMessageHandler({
      channel: channel as unknown as ConfirmChannel,
      retryQueue: RETRY_QUEUE,
      processJob,
      logger,
    });

    await handler(message);

    expect(processJob).not.toHaveBeenCalled();
    expect(channel.ack).not.toHaveBeenCalled();
    expect(channel.nack).toHaveBeenCalledWith(message, false, false);
    expect(channel.sendToQueue).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "Dead-lettering job message with invalid JSON",
      expect.any(Object),
    );
  });

  it.each([
    ["unsupported version", { version: 2, jobId: JOB_ID }],
    ["invalid job id", { version: 1, jobId: "not-a-uuid" }],
    ["extra field", { version: 1, jobId: JOB_ID, name: "unexpected" }],
  ])("dead-letters a message that violates the contract: %s", async (_label, payload) => {
    const { channel } = createFakeChannel();
    const logger = createTestLogger();
    const processJob = vi.fn<JobProcessor>();
    const message = createMessage(payload);
    const handler = createMessageHandler({
      channel: channel as unknown as ConfirmChannel,
      retryQueue: RETRY_QUEUE,
      processJob,
      logger,
    });

    await handler(message);

    expect(processJob).not.toHaveBeenCalled();
    expect(channel.ack).not.toHaveBeenCalled();
    expect(channel.nack).toHaveBeenCalledWith(message, false, false);
    expect(channel.sendToQueue).not.toHaveBeenCalled();
  });

  it("acknowledges handled missing, skipped, and completed outcomes", async () => {
    const { channel } = createFakeChannel();
    const logger = createTestLogger();
    const processJob = vi
      .fn<JobProcessor>()
      .mockResolvedValueOnce({ outcome: "missing", jobId: JOB_ID })
      .mockResolvedValueOnce({
        outcome: "skipped",
        jobId: JOB_ID,
        status: "COMPLETED",
        attempts: 1,
        maxAttempts: 3,
      })
      .mockResolvedValueOnce(successfulResult());
    const handler = createMessageHandler({
      channel: channel as unknown as ConfirmChannel,
      retryQueue: RETRY_QUEUE,
      processJob,
      logger,
    });

    const firstMessage = createMessage({ version: 1, jobId: JOB_ID }, 1);
    const secondMessage = createMessage({ version: 1, jobId: JOB_ID }, 2);
    const thirdMessage = createMessage({ version: 1, jobId: JOB_ID }, 3);

    await handler(firstMessage);
    await handler(secondMessage);
    await handler(thirdMessage);

    expect(channel.ack).toHaveBeenNthCalledWith(1, firstMessage);
    expect(channel.ack).toHaveBeenNthCalledWith(2, secondMessage);
    expect(channel.ack).toHaveBeenNthCalledWith(3, thirdMessage);
    expect(channel.nack).not.toHaveBeenCalled();
    expect(channel.sendToQueue).not.toHaveBeenCalled();
  });

  it("dead-letters a terminally failed job after its database state is persisted", async () => {
    const { channel } = createFakeChannel();
    const logger = createTestLogger();
    const processJob = vi.fn<JobProcessor>().mockResolvedValue({
      outcome: "failed",
      jobId: JOB_ID,
      status: "FAILED",
      attempts: 3,
      maxAttempts: 3,
    });
    const message = createMessage({ version: 1, jobId: JOB_ID });
    const handler = createMessageHandler({
      channel: channel as unknown as ConfirmChannel,
      retryQueue: RETRY_QUEUE,
      processJob,
      logger,
    });

    await handler(message);

    expect(channel.ack).not.toHaveBeenCalled();
    expect(channel.nack).toHaveBeenCalledWith(message, false, false);
    expect(channel.sendToQueue).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "Dead-lettering message for terminally failed job",
      expect.objectContaining({ jobId: JOB_ID, attempts: 3, maxAttempts: 3 }),
    );
  });

  it("publishes retrying jobs to the retry queue and acknowledges only after confirmation", async () => {
    const { channel, pendingConfirms } = createFakeChannel({ manualConfirm: true });
    const logger = createTestLogger();
    const processJob = vi.fn<JobProcessor>().mockResolvedValue(retryingResult());
    const message = createMessage({ version: 1, jobId: JOB_ID });
    const handler = createMessageHandler({
      channel: channel as unknown as ConfirmChannel,
      retryQueue: RETRY_QUEUE,
      processJob,
      logger,
    });

    const handling = handler(message);

    await vi.waitFor(() => {
      expect(channel.sendToQueue).toHaveBeenCalledTimes(1);
    });

    expect(channel.ack).not.toHaveBeenCalled();
    expect(channel.nack).not.toHaveBeenCalled();

    const [queue, content, publishOptions] = channel.sendToQueue.mock.calls[0];
    expect(queue).toBe(RETRY_QUEUE);
    expect(content).toEqual(message.content);
    expect(publishOptions).toEqual({
      ...JOB_PUBLISH_OPTIONS,
      messageId: JOB_ID,
      appId: "queuedesk-worker",
    });

    pendingConfirms.shift()?.();
    await handling;

    expect(channel.ack).toHaveBeenCalledWith(message);
    expect(channel.nack).not.toHaveBeenCalled();
    expect(logger.info).toHaveBeenCalledWith(
      "Scheduled job message for retry",
      expect.objectContaining({ jobId: JOB_ID, retryQueue: RETRY_QUEUE, outcome: "retrying" }),
    );
  });

  it("delays duplicate delivery while another worker holds the job lease", async () => {
    const { channel } = createFakeChannel();
    const logger = createTestLogger();
    const processJob = vi.fn<JobProcessor>().mockResolvedValue({
      outcome: "deferred",
      jobId: JOB_ID,
      status: "PROCESSING",
    });
    const message = createMessage({ version: 1, jobId: JOB_ID });
    const handler = createMessageHandler({
      channel: channel as unknown as ConfirmChannel,
      retryQueue: RETRY_QUEUE,
      processJob,
      logger,
    });

    await handler(message);

    expect(channel.sendToQueue).toHaveBeenCalledWith(
      RETRY_QUEUE,
      message.content,
      expect.objectContaining({ persistent: true, messageId: JOB_ID }),
      expect.any(Function),
    );
    expect(channel.ack).toHaveBeenCalledWith(message);
    expect(channel.nack).not.toHaveBeenCalled();
  });

  it("routes unexpected processing exceptions to the retry queue instead of immediate requeue", async () => {
    const { channel } = createFakeChannel();
    const logger = createTestLogger();
    const processJob = vi.fn<JobProcessor>().mockRejectedValue(new Error("database unavailable"));
    const message = createMessage({ version: 1, jobId: JOB_ID });
    const handler = createMessageHandler({
      channel: channel as unknown as ConfirmChannel,
      retryQueue: RETRY_QUEUE,
      processJob,
      logger,
    });

    await handler(message);

    expect(channel.sendToQueue).toHaveBeenCalledWith(
      RETRY_QUEUE,
      message.content,
      expect.objectContaining({ persistent: true, messageId: JOB_ID }),
      expect.any(Function),
    );
    expect(channel.ack).toHaveBeenCalledWith(message);
    expect(channel.nack).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
  });

  it("requeues the original message when publishing to the retry queue fails", async () => {
    const { channel } = createFakeChannel({
      confirmError: new Error("retry publish failed"),
    });
    const logger = createTestLogger();
    const processJob = vi.fn<JobProcessor>().mockResolvedValue(retryingResult());
    const message = createMessage({ version: 1, jobId: JOB_ID });
    const handler = createMessageHandler({
      channel: channel as unknown as ConfirmChannel,
      retryQueue: RETRY_QUEUE,
      processJob,
      logger,
    });

    await handler(message);

    expect(channel.ack).not.toHaveBeenCalled();
    expect(channel.nack).toHaveBeenCalledWith(message, false, true);
    expect(logger.error).toHaveBeenCalledWith(
      "Failed to publish job message to retry queue; requeueing original",
      expect.objectContaining({ jobId: JOB_ID }),
    );
  });
});

describe("startConsumer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("declares retry/DLQ topology, sets prefetch 1, and consumes with manual acknowledgements", async () => {
    const { channel, state } = createFakeChannel();
    const logger = createTestLogger();
    const processJob = vi.fn<JobProcessor>().mockResolvedValue(successfulResult());

    const consumer = await startConsumer({
      channel: channel as unknown as ConfirmChannel,
      queue: QUEUE,
      retryQueue: RETRY_QUEUE,
      dlq: DLQ,
      processJob,
      logger,
    });

    expect(channel.assertExchange).toHaveBeenCalledWith(JOB_DEAD_LETTER_EXCHANGE, "direct", {
      durable: true,
    });
    expect(channel.assertQueue).toHaveBeenCalledWith(DLQ, { durable: true });
    expect(channel.bindQueue).toHaveBeenCalledWith(
      DLQ,
      JOB_DEAD_LETTER_EXCHANGE,
      JOB_DEAD_LETTER_ROUTING_KEY,
    );
    expect(channel.assertQueue).toHaveBeenCalledWith(QUEUE, JOB_QUEUE_OPTIONS);
    expect(channel.assertQueue).toHaveBeenCalledWith(RETRY_QUEUE, getJobRetryQueueOptions(QUEUE));
    expect(channel.prefetch).toHaveBeenCalledWith(1);
    expect(channel.consume).toHaveBeenCalledWith(QUEUE, expect.any(Function), {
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
      channel: channel as unknown as ConfirmChannel,
      queue: QUEUE,
      retryQueue: RETRY_QUEUE,
      dlq: DLQ,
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
