import type { Channel, ConsumeMessage } from "amqplib";
import { jobMessageSchema } from "@queuedesk/shared/job-message";
import {
  JOB_CONSUMER_OPTIONS,
  JOB_CONSUMER_PREFETCH,
  JOB_QUEUE_OPTIONS,
} from "@queuedesk/shared/rabbitmq";
import { getErrorMessage } from "./errors";
import type { WorkerLogger } from "./logger";
import type { ProcessJobResult } from "./processor";

export type JobProcessor = (jobId: string) => Promise<ProcessJobResult>;

type MessageHandlerDependencies = {
  channel: Channel;
  processJob: JobProcessor;
  logger: WorkerLogger;
};

type ConsumerDependencies = MessageHandlerDependencies & {
  queue: string;
  prefetch?: number;
};

export type RunningConsumer = {
  stop: () => Promise<void>;
};

function rejectWithoutRequeue(
  channel: Channel,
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
    logger.error("Failed to reject malformed job message", {
      deliveryTag: message.fields.deliveryTag,
      error: getErrorMessage(error),
    });
  }
}

export function createMessageHandler({ channel, processJob, logger }: MessageHandlerDependencies) {
  return async (message: ConsumeMessage): Promise<void> => {
    const deliveryTag = message.fields.deliveryTag;
    let payload: unknown;

    try {
      payload = JSON.parse(message.content.toString("utf8"));
    } catch {
      rejectWithoutRequeue(
        channel,
        message,
        logger,
        "Discarding job message with invalid JSON",
        {},
      );
      return;
    }

    const parsed = jobMessageSchema.safeParse(payload);

    if (!parsed.success) {
      rejectWithoutRequeue(
        channel,
        message,
        logger,
        "Discarding job message that does not match the contract",
        {
          issues: parsed.error.issues.map((issue) => issue.message),
        },
      );
      return;
    }

    const { jobId, version } = parsed.data;

    try {
      logger.info("Received job message", { jobId, deliveryTag, messageVersion: version });
      const result = await processJob(jobId);
      channel.ack(message);
      logger.info("Acknowledged job message", {
        jobId,
        deliveryTag,
        outcome: result.outcome,
        status: result.status,
      });
    } catch (error) {
      logger.error("Job message handling failed; requeueing message", {
        jobId,
        deliveryTag,
        error: getErrorMessage(error),
      });

      try {
        channel.nack(message, false, true);
      } catch (nackError) {
        logger.error("Failed to requeue job message", {
          jobId,
          deliveryTag,
          error: getErrorMessage(nackError),
        });
      }
    }
  };
}

export async function startConsumer({
  channel,
  queue,
  prefetch = JOB_CONSUMER_PREFETCH,
  processJob,
  logger,
}: ConsumerDependencies): Promise<RunningConsumer> {
  await channel.assertQueue(queue, { ...JOB_QUEUE_OPTIONS });
  await channel.prefetch(prefetch);

  const handleMessage = createMessageHandler({ channel, processJob, logger });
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

  logger.info("Worker consumer started", { queue, prefetch, consumerTag });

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
