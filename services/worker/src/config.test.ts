import { describe, expect, it } from "vitest";
import { getWorkerConfig } from "./config";

describe("getWorkerConfig", () => {
  it("reads database and RabbitMQ settings from the environment", () => {
    expect(
      getWorkerConfig({
        DATABASE_URL: "postgresql://queuedesk:test@localhost:5433/queuedesk",
        RABBITMQ_URL: "amqp://queuedesk:test@localhost:5672",
        RABBITMQ_QUEUE: "report-jobs",
      }),
    ).toEqual({
      databaseUrl: "postgresql://queuedesk:test@localhost:5433/queuedesk",
      rabbitmq: {
        url: "amqp://queuedesk:test@localhost:5672",
        queue: "report-jobs",
        prefetch: 1,
      },
    });
  });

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
