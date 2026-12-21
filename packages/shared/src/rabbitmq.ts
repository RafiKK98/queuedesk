export const DEFAULT_RABBITMQ_QUEUE = "report-jobs";
export const JOB_CONSUMER_PREFETCH = 1;

export const JOB_QUEUE_OPTIONS = {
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

type Env = Record<string, string | undefined>;

export type RabbitMqSettings = {
  url: string;
  queue: string;
  prefetch: number;
};

export function getRabbitMqSettings(env: Env = process.env): RabbitMqSettings {
  const url = env.RABBITMQ_URL?.trim();

  if (!url) {
    throw new Error("RABBITMQ_URL is not configured.");
  }

  return {
    url,
    queue: env.RABBITMQ_QUEUE?.trim() || DEFAULT_RABBITMQ_QUEUE,
    prefetch: JOB_CONSUMER_PREFETCH,
  };
}
