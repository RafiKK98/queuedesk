import { describe, expect, it } from "vitest";
import { DEFAULT_JOB_MAX_ATTEMPTS, getWorkerConfig } from "./config";

describe("getWorkerConfig", () => {
  it("reads database, RabbitMQ, and retry settings from the environment", () => {
    expect(
      getWorkerConfig({
        DATABASE_URL: "postgresql://queuedesk:test@localhost:5433/queuedesk",
        RABBITMQ_URL: "amqp://queuedesk:test@localhost:5672",
        RABBITMQ_QUEUE: "report-jobs",
        RABBITMQ_RETRY_QUEUE: "report-jobs-retry",
        RABBITMQ_DLQ: "report-jobs-dlq",
      }),
    ).toEqual({
      databaseUrl: "postgresql://queuedesk:test@localhost:5433/queuedesk",
      rabbitmq: {
        url: "amqp://queuedesk:test@localhost:5672",
        queue: "report-jobs",
        retryQueue: "report-jobs-retry",
        dlq: "report-jobs-dlq",
        prefetch: 1,
      },
      maxAttempts: DEFAULT_JOB_MAX_ATTEMPTS,
    });
  });

  it("uses the configured maximum attempts and defaults retry/DLQ queue names", () => {
    expect(
      getWorkerConfig({
        DATABASE_URL: "postgresql://localhost/queuedesk",
        RABBITMQ_URL: "amqp://localhost",
        JOB_MAX_ATTEMPTS: "5",
      }),
    ).toMatchObject({
      rabbitmq: {
        queue: "report-jobs",
        retryQueue: "report-jobs-retry",
        dlq: "report-jobs-dlq",
      },
      maxAttempts: 5,
    });
  });

  it.each(["0", "-1", "1.5", "three", "2abc"])(
    "rejects invalid JOB_MAX_ATTEMPTS value: %s",
    (value) => {
      expect(() =>
        getWorkerConfig({
          DATABASE_URL: "postgresql://localhost/queuedesk",
          RABBITMQ_URL: "amqp://localhost",
          JOB_MAX_ATTEMPTS: value,
        }),
      ).toThrow("JOB_MAX_ATTEMPTS must be a positive integer.");
    },
  );

  it("requires DATABASE_URL", () => {
    expect(() =>
      getWorkerConfig({
        RABBITMQ_URL: "amqp://localhost",
      }),
    ).toThrow("DATABASE_URL is not configured.");
  });

  it("requires RABBITMQ_URL", () => {
    expect(() =>
      getWorkerConfig({
        DATABASE_URL: "postgresql://localhost/queuedesk",
      }),
    ).toThrow("RABBITMQ_URL is not configured.");
  });
});
