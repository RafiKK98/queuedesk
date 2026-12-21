import { describe, expect, it } from "vitest";
import { createJobMessage, JOB_MESSAGE_VERSION, jobMessageSchema } from "./job-message";
import {
  assertJobQueueTopology,
  DEFAULT_RABBITMQ_DLQ,
  DEFAULT_RABBITMQ_QUEUE,
  DEFAULT_RABBITMQ_RETRY_QUEUE,
  getJobRetryQueueOptions,
  getRabbitMqSettings,
  JOB_RETRY_DELAY_MS,
} from "./rabbitmq";

const JOB_ID = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";

describe("job message contract", () => {
  it("creates a versioned message containing the job id", () => {
    expect(createJobMessage(JOB_ID)).toEqual({
      version: JOB_MESSAGE_VERSION,
      jobId: JOB_ID,
    });
  });

  it("accepts a valid version 1 message", () => {
    const result = jobMessageSchema.safeParse({ version: 1, jobId: JOB_ID });
    expect(result.success).toBe(true);
  });

  it.each([
    ["unsupported version", { version: 2, jobId: JOB_ID }],
    ["invalid job id", { version: 1, jobId: "not-a-uuid" }],
    ["missing job id", { version: 1 }],
    ["missing version", { jobId: JOB_ID }],
    ["extra field", { version: 1, jobId: JOB_ID, name: "extra" }],
  ])("rejects an invalid message: %s", (_label, payload) => {
    expect(jobMessageSchema.safeParse(payload).success).toBe(false);
  });
});

describe("RabbitMQ settings", () => {
  it("reads the broker URL and queue names from the environment", () => {
    expect(
      getRabbitMqSettings({
        RABBITMQ_URL: "amqp://guest:guest@localhost:5672",
        RABBITMQ_QUEUE: "custom-jobs",
        RABBITMQ_RETRY_QUEUE: "custom-jobs-retry",
        RABBITMQ_DLQ: "custom-jobs-dlq",
      }),
    ).toEqual({
      url: "amqp://guest:guest@localhost:5672",
      queue: "custom-jobs",
      retryQueue: "custom-jobs-retry",
      dlq: "custom-jobs-dlq",
      prefetch: 1,
    });
  });

  it("falls back to the default queue names", () => {
    expect(getRabbitMqSettings({ RABBITMQ_URL: "amqp://localhost" })).toMatchObject({
      queue: DEFAULT_RABBITMQ_QUEUE,
      retryQueue: DEFAULT_RABBITMQ_RETRY_QUEUE,
      dlq: DEFAULT_RABBITMQ_DLQ,
    });
  });

  it("rejects queue names that would collide or loop back on themselves", () => {
    expect(() =>
      getRabbitMqSettings({
        RABBITMQ_URL: "amqp://localhost",
        RABBITMQ_RETRY_QUEUE: "report-jobs",
      }),
    ).toThrow("must be distinct");
  });

  it("requires a broker URL", () => {
    expect(() => getRabbitMqSettings({})).toThrow("RABBITMQ_URL is not configured.");
  });
});

describe("RabbitMQ job topology", () => {
  it("declares the DLX, DLQ, main queue with DLX arguments, and TTL retry queue", async () => {
    const calls: Array<{ method: string; args: unknown[] }> = [];
    const channel = {
      assertExchange: async (...args: unknown[]) => {
        calls.push({ method: "assertExchange", args });
      },
      assertQueue: async (...args: unknown[]) => {
        calls.push({ method: "assertQueue", args });
      },
      bindQueue: async (...args: unknown[]) => {
        calls.push({ method: "bindQueue", args });
      },
    };

    await assertJobQueueTopology(channel, {
      queue: "report-jobs",
      retryQueue: "report-jobs-retry",
      dlq: "report-jobs-dlq",
    });

    expect(calls).toEqual([
      {
        method: "assertExchange",
        args: ["queuedesk.jobs.dlx", "direct", { durable: true }],
      },
      { method: "assertQueue", args: ["report-jobs-dlq", { durable: true }] },
      {
        method: "bindQueue",
        args: ["report-jobs-dlq", "queuedesk.jobs.dlx", "job.dead"],
      },
      {
        method: "assertQueue",
        args: [
          "report-jobs",
          {
            durable: true,
            arguments: {
              "x-dead-letter-exchange": "queuedesk.jobs.dlx",
              "x-dead-letter-routing-key": "job.dead",
            },
          },
        ],
      },
      {
        method: "assertQueue",
        args: [
          "report-jobs-retry",
          {
            durable: true,
            arguments: {
              "x-message-ttl": JOB_RETRY_DELAY_MS,
              "x-dead-letter-exchange": "",
              "x-dead-letter-routing-key": "report-jobs",
            },
          },
        ],
      },
    ]);
  });

  it("routes expired retry messages back to the configured main queue", () => {
    expect(getJobRetryQueueOptions("custom-jobs")).toEqual({
      durable: true,
      arguments: {
        "x-message-ttl": JOB_RETRY_DELAY_MS,
        "x-dead-letter-exchange": "",
        "x-dead-letter-routing-key": "custom-jobs",
      },
    });
  });
});
