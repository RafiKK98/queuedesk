import { getRabbitMqSettings, type RabbitMqSettings } from "@queuedesk/shared/rabbitmq";

type Env = Record<string, string | undefined>;

export const DEFAULT_JOB_MAX_ATTEMPTS = 3;

export type WorkerConfig = {
  databaseUrl: string;
  rabbitmq: RabbitMqSettings;
  maxAttempts: number;
};

function parseMaxAttempts(value: string | undefined): number {
  if (value === undefined || value.trim() === "") {
    return DEFAULT_JOB_MAX_ATTEMPTS;
  }

  const trimmed = value.trim();

  if (!/^\d+$/.test(trimmed)) {
    throw new Error("JOB_MAX_ATTEMPTS must be a positive integer.");
  }

  const parsed = Number(trimmed);

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error("JOB_MAX_ATTEMPTS must be a positive integer.");
  }

  return parsed;
}

export function getWorkerConfig(env: Env = process.env): WorkerConfig {
  const databaseUrl = env.DATABASE_URL?.trim();

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not configured.");
  }

  return {
    databaseUrl,
    rabbitmq: getRabbitMqSettings(env),
    maxAttempts: parseMaxAttempts(env.JOB_MAX_ATTEMPTS),
  };
}
