import type { Prisma, PrismaClient } from "@queuedesk/shared/prisma";
import { getErrorMessage } from "./errors";
import type { WorkerLogger } from "./logger";
import { generateSampleReport, type SampleReport } from "./report";

const PROCESSING_FAILURE_MESSAGE = "The report could not be generated.";

export type ProcessJobOutcome = "completed" | "failed" | "skipped" | "missing";

export type ProcessJobResult = {
  outcome: ProcessJobOutcome;
  jobId: string;
  status?: string;
};

type ProcessJobDependencies = {
  prisma: PrismaClient;
  logger: WorkerLogger;
  generateReport?: (job: { name: string; input: unknown }) => SampleReport;
  now?: () => Date;
};

export async function processJob(
  jobId: string,
  dependencies: ProcessJobDependencies,
): Promise<ProcessJobResult> {
  const {
    prisma,
    logger,
    generateReport = generateSampleReport,
    now = () => new Date(),
  } = dependencies;

  const job = await prisma.job.findUnique({ where: { id: jobId } });

  if (!job) {
    logger.warn("Job record not found; acknowledging message", { jobId });
    return { outcome: "missing", jobId };
  }

  if (job.status !== "PENDING") {
    logger.info("Skipping duplicate or already-handled job message", {
      jobId,
      status: job.status,
    });
    return { outcome: "skipped", jobId, status: job.status };
  }

  const startedAt = now();
  const claim = await prisma.job.updateMany({
    where: { id: jobId, status: "PENDING" },
    data: {
      status: "PROCESSING",
      startedAt,
      attempts: { increment: 1 },
      errorMessage: null,
      completedAt: null,
    },
  });

  if (claim.count === 0) {
    const currentJob = await prisma.job.findUnique({ where: { id: jobId } });

    if (!currentJob) {
      logger.warn("Job record disappeared before it could be claimed", { jobId });
      return { outcome: "missing", jobId };
    }

    logger.info("Skipping job already claimed by another worker", {
      jobId,
      status: currentJob.status,
    });
    return { outcome: "skipped", jobId, status: currentJob.status };
  }

  logger.info("Job marked PROCESSING", { jobId, attempts: job.attempts + 1 });

  let report: SampleReport;

  try {
    report = generateReport({ name: job.name, input: job.input });
  } catch (error) {
    logger.error("Report generation failed", {
      jobId,
      error: getErrorMessage(error),
    });

    const completedAt = now();
    const failed = await prisma.job.updateMany({
      where: { id: jobId, status: "PROCESSING" },
      data: {
        status: "FAILED",
        errorMessage: PROCESSING_FAILURE_MESSAGE,
        completedAt,
      },
    });

    if (failed.count === 0) {
      const currentJob = await prisma.job.findUnique({ where: { id: jobId } });

      if (currentJob?.status === "COMPLETED") {
        logger.info("Skipping failure update because job is already COMPLETED", { jobId });
        return { outcome: "skipped", jobId, status: currentJob.status };
      }

      throw new Error("Failed to persist job failure state.");
    }

    logger.warn("Job marked FAILED", { jobId });
    return { outcome: "failed", jobId, status: "FAILED" };
  }

  const completedAt = now();
  const completed = await prisma.job.updateMany({
    where: { id: jobId, status: "PROCESSING" },
    data: {
      status: "COMPLETED",
      result: report as unknown as Prisma.InputJsonValue,
      completedAt,
      errorMessage: null,
    },
  });

  if (completed.count === 0) {
    const currentJob = await prisma.job.findUnique({ where: { id: jobId } });

    if (currentJob?.status === "COMPLETED") {
      logger.info("Skipping result update because job is already COMPLETED", { jobId });
      return { outcome: "skipped", jobId, status: currentJob.status };
    }

    throw new Error("Job status changed before the result could be saved.");
  }

  logger.info("Job marked COMPLETED", {
    jobId,
    recordCount: report.recordCount,
  });

  return { outcome: "completed", jobId, status: "COMPLETED" };
}
