import "./env";
import { getWorkerConfig } from "./config";
import { getErrorMessage } from "./errors";
import { startWorkerHeartbeat } from "./health";
import { logger } from "./logger";
import { startWorker } from "./worker";

async function main() {
  const config = getWorkerConfig();
  const runtime = await startWorker(config, { logger });
  const stopHeartbeat = startWorkerHeartbeat(logger);

  logger.info("QueueDesk worker started", {
    queue: config.rabbitmq.queue,
    retryQueue: config.rabbitmq.retryQueue,
    dlq: config.rabbitmq.dlq,
    prefetch: config.rabbitmq.prefetch,
    maxAttempts: config.maxAttempts,
  });

  let shuttingDown = false;

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      if (shuttingDown) {
        return;
      }

      shuttingDown = true;
      logger.info("Worker shutdown requested", { signal });

      void runtime
        .close()
        .then(() => {
          stopHeartbeat();
          logger.info("QueueDesk worker stopped");
          process.exitCode = 0;
        })
        .catch((error: unknown) => {
          stopHeartbeat();
          logger.error("Worker shutdown failed", {
            error: getErrorMessage(error),
          });
          process.exitCode = 1;
        });
    });
  }
}

main().catch((error: unknown) => {
  logger.error("Worker failed to start", { error: getErrorMessage(error) });
  process.exitCode = 1;
});
