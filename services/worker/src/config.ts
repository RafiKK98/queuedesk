import { getRabbitMqSettings, type RabbitMqSettings } from "@queuedesk/shared/rabbitmq";

type Env = Record<string, string | undefined>;

export type WorkerConfig = {
  databaseUrl: string;
  rabbitmq: RabbitMqSettings;
};

export function getWorkerConfig(env: Env = process.env): WorkerConfig {
  const databaseUrl = env.DATABASE_URL?.trim();

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not configured.");
  }

  return {
    databaseUrl,
    rabbitmq: getRabbitMqSettings(env),
  };
}
