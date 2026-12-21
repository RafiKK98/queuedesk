import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { getErrorMessage } from "./errors";
import type { WorkerLogger } from "./logger";

export const WORKER_HEARTBEAT_INTERVAL_MS = 5_000;

export function startWorkerHeartbeat(
  logger: WorkerLogger,
  healthFile: string | undefined = process.env.WORKER_HEALTH_FILE?.trim(),
): () => void {
  if (!healthFile) {
    return () => {};
  }

  const writeHeartbeat = () => {
    try {
      mkdirSync(dirname(healthFile), { recursive: true });
      writeFileSync(healthFile, new Date().toISOString(), "utf8");
    } catch (error) {
      logger.warn("Failed to update worker health file", {
        healthFile,
        error: getErrorMessage(error),
      });
    }
  };

  writeHeartbeat();

  const timer = setInterval(writeHeartbeat, WORKER_HEARTBEAT_INTERVAL_MS);
  timer.unref();

  return () => {
    clearInterval(timer);

    try {
      rmSync(healthFile, { force: true });
    } catch (error) {
      logger.warn("Failed to remove worker health file", {
        healthFile,
        error: getErrorMessage(error),
      });
    }
  };
}
