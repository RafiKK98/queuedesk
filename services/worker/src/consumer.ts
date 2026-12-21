import type { ConfirmChannel, ConsumeMessage } from "amqplib";
import { jobMessageSchema } from "@queuedesk/shared/job-message";
import {
  assertJobQueueTopology,
  JOB_CONSUMER_OPTIONS,
  JOB_CONSUMER_PREFETCH,
  JOB_PUBLISH_OPTIONS,
} from "@queuedesk/shared/rabbitmq";
import { getErrorMessage } from "./errors";
import type { WorkerLogger } from "./logger";
import type { ProcessJobResult } from "./processor";

export type JobProcessor = (jobId: string) => Promise<ProcessJobResult>;

type MessageHandlerDependencies = {
  channel: ConfirmChannel;
  retryQueue: string;
  processJob: JobProcessor;
  logger: WorkerLogger;
};

type ConsumerDependencies = MessageHandlerDependencies & {
  queue: string;
  dlq: string;
  prefetch?: number;
};

export type RunningConsumer = {
  stop: () => Promise<void>;
};

function deadLetterMessage(
  channel: ConfirmChannel,
  message: ConsumeMessage,
  logger: WorkerLogger,
  reason: string,
  context: Record<string, unknown>,
) {
  logger.warn(reason, {
    deliveryTag: message.fields.deliveryTag,
    ...context,
  });

  try {
    channel.nack(message, false, false);
  } catch (error) {
    logger.error("Failed to dead-letter job message", {
      deliveryTag: message.fields.deliveryTag,
      error: getErrorMessage(error),
    });
  }
}

function publishToRetryQueue(
  channel: ConfirmChannel,
  retryQueue: string,
  message: ConsumeMessage,
  jobId: string,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    try {
      channel.sendToQueue(
        retryQueue,
        message.content,
        {
          ...JOB_PUBLISH_OPTIONS,
          messageId: jobId,
          appId: "queuedesk-worker",
        },
        (error) => {
          if (error) {
            reject(error);
            return;
          }

          resolve();
        },
      );
    } catch (error) {
      reject(error);
    }
  });
}

export function createMessageHandler({
  channel,
  retryQueue,
  processJob,
  logger,
}: MessageHandlerDependencies) {
  return async (message: ConsumeMessage): Promise<void> => {
    const deliveryTag = message.fields.deliveryTag;
    let payload: unknown;

    try {
      payload = JSON.parse(message.content.toString("utf8"));
    } catch {
      deadLetterMessage(
        channel,
        message,
        logger,
        "Dead-lettering job message with invalid JSON",
        {},
      );
      return;
    }

    const parsed = jobMessageSchema.safeParse(payload);

    if (!parsed.success) {
      deadLetterMessage(
        channel,
        message,
        logger,
        "Dead-lettering job message that does not match the contract",
        {
          issues: parsed.error.issues.map((issue) => issue.message),
        },
      );
      return;
    }

    const { jobId, version } = parsed.data;

    async function scheduleRetry(context: Record<string, unknown>): Promise<void> {
      logger.info("Publishing job message to retry queue", {
        jobId,
        deliveryTag,
        retryQueue,
        ...context,
      });

      try {
        await publishToRetryQueue(channel, retryQueue, message, jobId);
      } catch (error) {
        logger.error("Failed to publish job message to retry queue; requeueing original", {
          jobId,
          deliveryTag,
          error: getErrorMessage(error),
        });

        try {
          channel.nack(message, false, true);
        } catch (nackError) {
          logger.error("Failed to requeue job message after retry publish failure", {
            jobId,
            deliveryTag,
            error: getErrorMessage(nackError),
          });
        }
        return;
      }

      try {
        channel.ack(message);
        logger.info("Scheduled job message for retry", {
          jobId,
          deliveryTag,
          retryQueue,
          ...context,
        });
      } catch (error) {
        logger.error("Failed to acknowledge job message after scheduling retry", {
          jobId,
          deliveryTag,
          error: getErrorMessage(error),
        });
      }
    }

    try {
      logger.info("Received job message", { jobId, deliveryTag, messageVersion: version });
      const result = await processJob(jobId);

      if (result.outcome === "retrying" || result.outcome === "deferred") {
        await scheduleRetry({
          outcome: result.outcome,
          status: result.status,
          attempts: result.attempts,
          maxAttempts: result.maxAttempts,
        });
        return;
      }

      if (result.outcome === "failed") {
        logger.warn("Dead-lettering message for terminally failed job", {
          jobId,
          deliveryTag,
          status: result.status,
          attempts: result.attempts,
          maxAttempts: result.maxAttempts,
        });

        try {
          channel.nack(message, false, false);
        } catch (error) {
          logger.error("Failed to dead-letter terminally failed job message", {
            jobId,
            deliveryTag,
            error: getErrorMessage(error),
          });
        }
        return;
      }

      try {
        channel.ack(message);
        logger.info("Acknowledged job message", {
          jobId,
          deliveryTag,
          outcome: result.outcome,
          status: result.status,
          attempts: result.attempts,
          maxAttempts: result.maxAttempts,
        });
      } catch (error) {
        logger.error("Failed to acknowledge job message", {
          jobId,
          deliveryTag,
          error: getErrorMessage(error),
        });
      }
    } catch (error) {
      logger.error("Job message handling threw; scheduling retry", {
        jobId,
        deliveryTag,
        error: getErrorMessage(error),
      });

      await scheduleRetry({ outcome: "exception" });
    }
  };
}

export async function startConsumer({
  channel,
  queue,
  retryQueue,
  dlq,
  prefetch = JOB_CONSUMER_PREFETCH,
  processJob,
  logger,
}: ConsumerDependencies): Promise<RunningConsumer> {
  await assertJobQueueTopology(channel, { queue, retryQueue, dlq });
  await channel.prefetch(prefetch);

  const handleMessage = createMessageHandler({ channel, retryQueue, processJob, logger });
  const inFlight = new Set<Promise<void>>();
  let stopping = false;

  const { consumerTag } = await channel.consume(
    queue,
    (message) => {
      if (message === null) {
        logger.warn("RabbitMQ consumer was cancelled by the broker", { queue });
        return;
      }

      if (stopping) {
        try {
          channel.nack(message, false, true);
        } catch (error) {
          logger.error("Failed to requeue message received during shutdown", {
            deliveryTag: message.fields.deliveryTag,
            error: getErrorMessage(error),
          });
        }
        return;
      }

      const task = handleMessage(message)
        .catch((error: unknown) => {
          logger.error("Unhandled job message handler failure", {
            deliveryTag: message.fields.deliveryTag,
            error: getErrorMessage(error),
          });
        })
        .finally(() => {
          inFlight.delete(task);
        });

      inFlight.add(task);
    },
    { ...JOB_CONSUMER_OPTIONS },
  );

  logger.info("Worker consumer started", {
    queue,
    retryQueue,
    dlq,
    prefetch,
    consumerTag,
  });

  let stopped = false;

  return {
    async stop() {
      if (stopped) {
        return;
      }

      stopped = true;
      stopping = true;

      try {
        await channel.cancel(consumerTag);
      } finally {
        await Promise.allSettled([...inFlight]);
      }

      logger.info("Worker consumer stopped", { queue });
    },
  };
}
