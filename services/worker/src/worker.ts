import { connect, type Channel, type ChannelModel } from "amqplib";
import { createPrismaClient } from "@queuedesk/shared/prisma";
import type { WorkerConfig } from "./config";
import { startConsumer, type RunningConsumer } from "./consumer";
import { getErrorMessage } from "./errors";
import { logger as defaultLogger, type WorkerLogger } from "./logger";
import { processJob } from "./processor";

export type WorkerRuntime = {
  close: () => Promise<void>;
};

export async function startWorker(
  config: WorkerConfig,
  options: { logger?: WorkerLogger } = {},
): Promise<WorkerRuntime> {
  const logger = options.logger ?? defaultLogger;
  const prisma = createPrismaClient(config.databaseUrl);
  let connection: ChannelModel | undefined;
  let channel: Channel | undefined;
  let consumer: RunningConsumer | undefined;
  let closing = false;

  async function close() {
    if (closing) {
      return;
    }

    closing = true;

    const steps: Array<[string, () => Promise<unknown>]> = [
      ["consumer", async () => consumer?.stop()],
      ["channel", async () => channel?.close()],
      ["connection", async () => connection?.close()],
      ["database client", async () => prisma.$disconnect()],
    ];

    for (const [label, step] of steps) {
      try {
        await step();
      } catch (error) {
        logger.error(`Failed to close worker ${label}`, {
          error: getErrorMessage(error),
        });
      }
    }

    logger.info("Worker shutdown complete", { queue: config.rabbitmq.queue });
  }

  try {
    connection = await connect(config.rabbitmq.url);
    connection.on("error", (error) => {
      logger.error("RabbitMQ connection error", { error: error.message });
    });
    connection.on("close", () => {
      if (!closing) {
        logger.warn("RabbitMQ connection closed unexpectedly");
      }
    });

    channel = await connection.createChannel();
    channel.on("error", (error) => {
      logger.error("RabbitMQ channel error", { error: error.message });
    });
    channel.on("close", () => {
      if (!closing) {
        logger.warn("RabbitMQ channel closed unexpectedly");
      }
    });

    consumer = await startConsumer({
      channel,
      queue: config.rabbitmq.queue,
      prefetch: config.rabbitmq.prefetch,
      processJob: (jobId) => processJob(jobId, { prisma, logger }),
      logger,
    });

    return { close };
  } catch (error) {
    await close();
    throw error;
  }
}
