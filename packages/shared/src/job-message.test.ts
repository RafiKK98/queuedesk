import { describe, expect, it } from "vitest";
import { createJobMessage, JOB_MESSAGE_VERSION, jobMessageSchema } from "./job-message";
import { DEFAULT_RABBITMQ_QUEUE, getRabbitMqSettings } from "./rabbitmq";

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
  it("reads the broker URL and queue from the environment", () => {
    expect(
      getRabbitMqSettings({
        RABBITMQ_URL: "amqp://guest:guest@localhost:5672",
        RABBITMQ_QUEUE: "custom-jobs",
      }),
    ).toEqual({
      url: "amqp://guest:guest@localhost:5672",
      queue: "custom-jobs",
      prefetch: 1,
    });
  });

  it("falls back to the default queue name", () => {
    expect(getRabbitMqSettings({ RABBITMQ_URL: "amqp://localhost" }).queue).toBe(
      DEFAULT_RABBITMQ_QUEUE,
    );
  });

  it("requires a broker URL", () => {
    expect(() => getRabbitMqSettings({})).toThrow("RABBITMQ_URL is not configured.");
  });
});
