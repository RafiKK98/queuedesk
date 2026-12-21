export const DEFAULT_RABBITMQ_QUEUE = "report-jobs";
export const DEFAULT_RABBITMQ_RETRY_QUEUE = "report-jobs-retry";
export const DEFAULT_RABBITMQ_DLQ = "report-jobs-dlq";
export const JOB_CONSUMER_PREFETCH = 1;
export const JOB_RETRY_DELAY_MS = 5000;
export const JOB_DEAD_LETTER_EXCHANGE = "queuedesk.jobs.dlx";
export const JOB_DEAD_LETTER_ROUTING_KEY = "job.dead";

export const JOB_QUEUE_OPTIONS = {
  durable: true,
  arguments: {
    "x-dead-letter-exchange": JOB_DEAD_LETTER_EXCHANGE,
    "x-dead-letter-routing-key": JOB_DEAD_LETTER_ROUTING_KEY,
  },
} as const;

export const JOB_DLQ_OPTIONS = {
  durable: true,
} as const;

export const JOB_DEAD_LETTER_EXCHANGE_OPTIONS = {
  durable: true,
} as const;

export const JOB_PUBLISH_OPTIONS = {
  persistent: true,
  contentType: "application/json",
  contentEncoding: "utf-8",
  type: "report.job",
} as const;

export const JOB_CONSUMER_OPTIONS = {
  noAck: false,
} as const;

export function getJobRetryQueueOptions(queue: string) {
  return {
    durable: true,
    arguments: {
      "x-message-ttl": JOB_RETRY_DELAY_MS,
      "x-dead-letter-exchange": "",
      "x-dead-letter-routing-key": queue,
    },
  } as const;
}

type Env = Record<string, string | undefined>;

export type RabbitMqSettings = {
  url: string;
  queue: string;
  retryQueue: string;
  dlq: string;
  prefetch: number;
};

export type RabbitMqTopologyChannel = {
  assertExchange: (
    exchange: string,
    type: "direct",
    options?: { durable?: boolean },
  ) => Promise<unknown>;
  assertQueue: (
    queue: string,
    options?: { durable?: boolean; arguments?: Record<string, unknown> },
  ) => Promise<unknown>;
  bindQueue: (queue: string, source: string, pattern: string) => Promise<unknown>;
};

export function getRabbitMqSettings(env: Env = process.env): RabbitMqSettings {
  const url = env.RABBITMQ_URL?.trim();

  if (!url) {
    throw new Error("RABBITMQ_URL is not configured.");
  }

  const queue = env.RABBITMQ_QUEUE?.trim() || DEFAULT_RABBITMQ_QUEUE;
  const retryQueue = env.RABBITMQ_RETRY_QUEUE?.trim() || DEFAULT_RABBITMQ_RETRY_QUEUE;
  const dlq = env.RABBITMQ_DLQ?.trim() || DEFAULT_RABBITMQ_DLQ;

  if (new Set([queue, retryQueue, dlq]).size !== 3) {
    throw new Error("RABBITMQ_QUEUE, RABBITMQ_RETRY_QUEUE, and RABBITMQ_DLQ must be distinct.");
  }

  return {
    url,
    queue,
    retryQueue,
    dlq,
    prefetch: JOB_CONSUMER_PREFETCH,
  };
}

export async function assertJobQueueTopology(
  channel: RabbitMqTopologyChannel,
  settings: Pick<RabbitMqSettings, "queue" | "retryQueue" | "dlq">,
): Promise<void> {
  await channel.assertExchange(
    JOB_DEAD_LETTER_EXCHANGE,
    "direct",
    JOB_DEAD_LETTER_EXCHANGE_OPTIONS,
  );
  await channel.assertQueue(settings.dlq, JOB_DLQ_OPTIONS);
  await channel.bindQueue(settings.dlq, JOB_DEAD_LETTER_EXCHANGE, JOB_DEAD_LETTER_ROUTING_KEY);
  await channel.assertQueue(settings.queue, JOB_QUEUE_OPTIONS);
  await channel.assertQueue(settings.retryQueue, getJobRetryQueueOptions(settings.queue));
}
