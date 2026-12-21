import { randomUUID } from "node:crypto";
import {
  connect,
  type ChannelModel,
  type ConfirmChannel,
  type RecoveringChannelModel,
} from "amqplib";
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
  const workerId = randomUUID();
  let connection: RecoveringChannelModel | undefined;
  let channel: ConfirmChannel | undefined;
  let consumer: RunningConsumer | undefined;
  let closing = false;
  let setupInProgress: Promise<void> | undefined;

  async function setupConsumer(model: ChannelModel): Promise<void> {
    if (closing) {
      return;
    }

    const previousConsumer = consumer;
    const previousChannel = channel;
    consumer = undefined;
    channel = undefined;

    if (previousConsumer) {
      try {
        await previousConsumer.stop();
      } catch (error) {
        logger.warn("Previous consumer did not stop cleanly during RabbitMQ reconnect", {
          error: getErrorMessage(error),
        });
      }
    }

    if (previousChannel) {
      try {
        await previousChannel.close();
      } catch (error) {
        if (!closing) {
          logger.warn("Previous channel did not close cleanly during RabbitMQ reconnect", {
            error: getErrorMessage(error),
          });
        }
      }
    }

    if (closing) {
      return;
    }

    const nextChannel = await model.createConfirmChannel();
    nextChannel.on("error", (error) => {
      if (!closing && channel === nextChannel) {
        logger.error("RabbitMQ channel error", { error: error.message });
      }
    });
    nextChannel.on("close", () => {
      if (!closing && channel === nextChannel) {
        logger.warn("RabbitMQ channel closed unexpectedly");
      }
    });
    nextChannel.on("handler-error", (error, eventName) => {
      logger.error("RabbitMQ channel handler error", {
        error: error.message,
        eventName,
      });
    });

    if (closing) {
      try {
        await nextChannel.close();
      } catch (error) {
        logger.warn("Failed to close channel created during shutdown", {
          error: getErrorMessage(error),
        });
      }
      return;
    }

    const nextConsumer = await startConsumer({
      channel: nextChannel,
      queue: config.rabbitmq.queue,
      retryQueue: config.rabbitmq.retryQueue,
      dlq: config.rabbitmq.dlq,
      prefetch: config.rabbitmq.prefetch,
      processJob: (jobId) =>
        processJob(jobId, {
          prisma,
          logger,
          workerId,
          maxAttempts: config.maxAttempts,
        }),
      logger,
    });

    if (closing) {
      try {
        await nextConsumer.stop();
      } catch (error) {
        logger.warn("Failed to stop consumer created during shutdown", {
          error: getErrorMessage(error),
        });
      }
      try {
        await nextChannel.close();
      } catch (error) {
        logger.warn("Failed to close channel created during shutdown", {
          error: getErrorMessage(error),
        });
      }
      return;
    }

    consumer = nextConsumer;
    channel = nextChannel;

    logger.info("Worker consumer ready", {
      queue: config.rabbitmq.queue,
      retryQueue: config.rabbitmq.retryQueue,
      dlq: config.rabbitmq.dlq,
      maxAttempts: config.maxAttempts,
      workerId,
    });
  }

  function handleSetup(model: ChannelModel): Promise<void> {
    const run = setupConsumer(model);
    setupInProgress = run;

    void run.then(
      () => {
        if (setupInProgress === run) {
          setupInProgress = undefined;
        }
      },
      () => {
        if (setupInProgress === run) {
          setupInProgress = undefined;
        }
      },
    );

    return run;
  }

  async function close() {
    if (closing) {
      return;
    }

    closing = true;

    if (setupInProgress) {
      try {
        await setupInProgress;
      } catch (error) {
        logger.warn("RabbitMQ setup did not finish cleanly during shutdown", {
          error: getErrorMessage(error),
        });
      }
    }

    const steps: Array<[string, () => Promise<unknown> | undefined]> = [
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
    connection = await connect(config.rabbitmq.url, {
      recovery: {
        initialDelay: 250,
        maxDelay: 10_000,
        factor: 2,
        jitter: 0.2,
        initialMaxRetries: 3,
        maxRetries: Infinity,
        setup: async (model: ChannelModel) => {
          await handleSetup(model);
        },
      },
    });

    connection.on("error", (error) => {
      if (!closing) {
        logger.error("RabbitMQ connection error", { error: error.message });
      }
    });
    connection.on("disconnect", (error) => {
      if (!closing) {
        logger.warn("RabbitMQ connection lost; reconnect scheduled", {
          error: error.message,
        });
      }
    });
    connection.on("connect", () => {
      if (!closing) {
        logger.info("RabbitMQ connection established", {
          queue: config.rabbitmq.queue,
        });
      }
    });
    connection.on("connect-failed", (error) => {
      if (!closing) {
        logger.warn("RabbitMQ connection attempt failed", { error: error.message });
      }
    });
    connection.on("reconnect-scheduled", ({ attempt, delay, error }) => {
      if (!closing) {
        logger.warn("RabbitMQ reconnect scheduled", {
          attempt,
          delayMs: delay,
          error: error.message,
        });
      }
    });
    connection.on("reconnect-failed", (error) => {
      logger.error("RabbitMQ reconnection failed", { error: error.message });
    });
    connection.on("handler-error", (error, eventName) => {
      logger.error("RabbitMQ connection handler error", {
        error: error.message,
        eventName,
      });
    });
    connection.on("blocked", (reason) => {
      if (!closing) {
        logger.warn("RabbitMQ connection blocked", { reason });
      }
    });
    connection.on("unblocked", () => {
      if (!closing) {
        logger.info("RabbitMQ connection unblocked");
      }
    });

    return { close };
  } catch (error) {
    await close();
    throw error;
  }
}
