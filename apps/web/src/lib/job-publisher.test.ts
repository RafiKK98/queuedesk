import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { connectMock } = vi.hoisted(() => ({
  connectMock: vi.fn(),
}));

vi.mock("amqplib", () => ({
  connect: connectMock,
}));

import { publishJob } from "@/lib/job-publisher";

const JOB_ID = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";

type PublishCallback = (error: unknown, ok?: unknown) => void;

function createConfirmChannel(options?: { confirmError?: Error }) {
  return {
    assertQueue: vi.fn().mockResolvedValue({ queue: "report-jobs" }),
    sendToQueue: vi.fn(
      (_queue: string, _content: Buffer, _publishOptions: unknown, callback?: PublishCallback) => {
        callback?.(options?.confirmError ?? null, {});
        return true;
      },
    ),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

function createConnection(channel: ReturnType<typeof createConfirmChannel>) {
  return {
    createConfirmChannel: vi.fn().mockResolvedValue(channel),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

const originalRabbitMqUrl = process.env.RABBITMQ_URL;
const originalRabbitMqQueue = process.env.RABBITMQ_QUEUE;

beforeEach(() => {
  connectMock.mockReset();
  process.env.RABBITMQ_URL = "amqp://queuedesk:test@localhost:5672";
  process.env.RABBITMQ_QUEUE = "report-jobs";
});

afterEach(() => {
  process.env.RABBITMQ_URL = originalRabbitMqUrl;
  process.env.RABBITMQ_QUEUE = originalRabbitMqQueue;
});

describe("publishJob", () => {
  it("publishes a persistent versioned message to the durable queue and waits for confirmation", async () => {
    const channel = createConfirmChannel();
    const connection = createConnection(channel);
    connectMock.mockResolvedValue(connection);

    await publishJob(JOB_ID);

    expect(connectMock).toHaveBeenCalledWith("amqp://queuedesk:test@localhost:5672");
    expect(connection.createConfirmChannel).toHaveBeenCalledTimes(1);
    expect(channel.assertQueue).toHaveBeenCalledWith("report-jobs", { durable: true });
    expect(channel.sendToQueue).toHaveBeenCalledTimes(1);

    const [queue, content, options] = channel.sendToQueue.mock.calls[0];
    expect(queue).toBe("report-jobs");
    expect(JSON.parse(content.toString("utf8"))).toEqual({
      version: 1,
      jobId: JOB_ID,
    });
    expect(options).toMatchObject({
      persistent: true,
      contentType: "application/json",
      contentEncoding: "utf-8",
      type: "report.job",
      messageId: JOB_ID,
      appId: "queuedesk-web",
    });
    expect(channel.close).toHaveBeenCalledTimes(1);
    expect(connection.close).toHaveBeenCalledTimes(1);
  });

  it("rejects and closes resources when the broker does not confirm the publish", async () => {
    const channel = createConfirmChannel({
      confirmError: new Error("message nacked"),
    });
    const connection = createConnection(channel);
    connectMock.mockResolvedValue(connection);

    await expect(publishJob(JOB_ID)).rejects.toThrow("message nacked");

    expect(channel.close).toHaveBeenCalledTimes(1);
    expect(connection.close).toHaveBeenCalledTimes(1);
  });

  it("rejects when the broker connection fails", async () => {
    connectMock.mockRejectedValue(new Error("connection refused"));

    await expect(publishJob(JOB_ID)).rejects.toThrow("connection refused");
  });
});
