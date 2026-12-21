import { isJobFailureSimulationMode } from "@queuedesk/shared/job-options";
import type { Job, JobStatus, Prisma, PrismaClient } from "@queuedesk/shared/prisma";
import { DEFAULT_JOB_MAX_ATTEMPTS } from "./config";
import { getErrorMessage } from "./errors";
import type { WorkerLogger } from "./logger";
import { generateSampleReport, type SampleReport } from "./report";

const PROCESSING_FAILURE_MESSAGE = "The report could not be generated.";
const MAX_ATTEMPTS_FAILURE_MESSAGE =
  "The report could not be generated after the maximum number of attempts.";

export const JOB_PROCESSING_LEASE_MS = 10_000;

export type ProcessJobOutcome =
  "completed" | "retrying" | "failed" | "deferred" | "skipped" | "missing";

export type ProcessJobResult = {
  outcome: ProcessJobOutcome;
  jobId: string;
  status?: JobStatus;
  attempts?: number;
  maxAttempts?: number;
};

type ProcessJobDependencies = {
  prisma: PrismaClient;
  logger: WorkerLogger;
  generateReport?: (job: { name: string; input: unknown }) => SampleReport;
  now?: () => Date;
  maxAttempts?: number;
  workerId?: string;
  leaseDurationMs?: number;
};

class RetryableJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryableJobError";
  }
}

function readSimulationMode(input: unknown) {
  if (typeof input !== "object" || input === null || !("simulateFailure" in input)) {
    return undefined;
  }

  const mode = (input as { simulateFailure?: unknown }).simulateFailure;
  return isJobFailureSimulationMode(mode) ? mode : undefined;
}

function staleProcessingCondition(at: Date): Prisma.JobWhereInput {
  return {
    OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: at } }],
  };
}

export async function processJob(
  jobId: string,
  dependencies: ProcessJobDependencies,
): Promise<ProcessJobResult> {
  const {
    prisma,
    logger,
    generateReport = generateSampleReport,
    now = () => new Date(),
    maxAttempts = DEFAULT_JOB_MAX_ATTEMPTS,
    workerId = "worker",
    leaseDurationMs = JOB_PROCESSING_LEASE_MS,
  } = dependencies;

  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new Error("maxAttempts must be a positive integer.");
  }

  if (!Number.isFinite(leaseDurationMs) || leaseDurationMs <= 0) {
    throw new Error("leaseDurationMs must be a positive number.");
  }

  const job = await prisma.job.findUnique({ where: { id: jobId } });

  if (!job) {
    logger.warn("Job record not found; acknowledging message", { jobId });
    return { outcome: "missing", jobId };
  }

  const startedAt = now();
  const leaseIsActive =
    job.status === "PROCESSING" &&
    job.leaseExpiresAt !== null &&
    job.leaseExpiresAt.getTime() > startedAt.getTime();

  if (leaseIsActive) {
    logger.info("Job is already being processed; delaying duplicate delivery", {
      jobId,
      status: job.status,
      processingOwner: job.processingOwner,
      leaseExpiresAt: job.leaseExpiresAt?.toISOString(),
    });
    return { outcome: "deferred", jobId, status: job.status };
  }

  if (job.status === "COMPLETED" || job.status === "FAILED") {
    logger.info("Skipping duplicate or already-handled job message", {
      jobId,
      status: job.status,
    });
    return {
      outcome: "skipped",
      jobId,
      status: job.status,
      attempts: job.attempts,
      maxAttempts,
    };
  }

  async function resolveLostClaim(context: Record<string, unknown>): Promise<ProcessJobResult> {
    const currentJob = await prisma.job.findUnique({ where: { id: jobId } });

    if (!currentJob) {
      logger.warn("Job record disappeared before its state could be updated", { jobId });
      return { outcome: "missing", jobId };
    }

    logger.warn("Skipping state update because the job was claimed elsewhere or changed state", {
      jobId,
      currentStatus: currentJob.status,
      currentAttempts: currentJob.attempts,
      ...context,
    });

    if (currentJob.status === "PROCESSING") {
      return {
        outcome: "deferred",
        jobId,
        status: currentJob.status,
        attempts: currentJob.attempts,
        maxAttempts,
      };
    }

    return {
      outcome: "skipped",
      jobId,
      status: currentJob.status,
      attempts: currentJob.attempts,
      maxAttempts,
    };
  }

  async function failJobAtLimit(
    currentJob: Job,
    reason: "max-attempts" | "non-retryable",
  ): Promise<ProcessJobResult> {
    const where: Prisma.JobWhereInput = {
      id: jobId,
      status: currentJob.status,
      attempts: currentJob.attempts,
      ...(currentJob.status === "PROCESSING" ? staleProcessingCondition(startedAt) : {}),
    };
    const failed = await prisma.job.updateMany({
      where,
      data: {
        status: "FAILED",
        errorMessage:
          reason === "max-attempts" ? MAX_ATTEMPTS_FAILURE_MESSAGE : PROCESSING_FAILURE_MESSAGE,
        completedAt: now(),
        processingOwner: null,
        leaseExpiresAt: null,
      },
    });

    if (failed.count === 0) {
      return resolveLostClaim({ reason: "failure-update-conflict" });
    }

    logger.warn(
      reason === "max-attempts"
        ? "Job marked FAILED after reaching the maximum number of attempts"
        : "Job marked FAILED",
      {
        jobId,
        attempts: currentJob.attempts,
        maxAttempts,
      },
    );

    return {
      outcome: "failed",
      jobId,
      status: "FAILED",
      attempts: currentJob.attempts,
      maxAttempts,
    };
  }

  if (job.attempts >= maxAttempts) {
    return failJobAtLimit(job, "max-attempts");
  }

  const claimWhere: Prisma.JobWhereInput = {
    id: jobId,
    status: job.status,
    attempts: job.attempts,
    ...(job.status === "PROCESSING" ? staleProcessingCondition(startedAt) : {}),
  };
  const claim = await prisma.job.updateMany({
    where: claimWhere,
    data: {
      status: "PROCESSING",
      startedAt,
      attempts: { increment: 1 },
      processingOwner: workerId,
      leaseExpiresAt: new Date(startedAt.getTime() + leaseDurationMs),
      errorMessage: null,
      completedAt: null,
    },
  });

  if (claim.count === 0) {
    return resolveLostClaim({ reason: "claim-conflict" });
  }

  const attemptNumber = job.attempts + 1;
  logger.info(
    job.status === "PROCESSING" ? "Recovered stale PROCESSING job" : "Job marked PROCESSING",
    {
      jobId,
      attempts: attemptNumber,
      maxAttempts,
      workerId,
    },
  );

  const claimFence: Prisma.JobWhereInput = {
    id: jobId,
    status: "PROCESSING",
    attempts: attemptNumber,
    processingOwner: workerId,
  };

  let report: SampleReport;

  try {
    const simulationMode = readSimulationMode(job.input);

    if (simulationMode === "permanent") {
      throw new RetryableJobError("Simulated permanent failure.");
    }

    if (simulationMode === "transient" && attemptNumber === 1) {
      throw new RetryableJobError("Simulated transient failure.");
    }

    report = generateReport({ name: job.name, input: job.input });
  } catch (error) {
    const retryable = error instanceof RetryableJobError;

    logger.error("Job attempt failed", {
      jobId,
      attempts: attemptNumber,
      maxAttempts,
      retryable,
      error: getErrorMessage(error),
    });

    if (retryable && attemptNumber < maxAttempts) {
      const retryUpdate = await prisma.job.updateMany({
        where: claimFence,
        data: {
          status: "PENDING",
          errorMessage: null,
          completedAt: null,
          processingOwner: null,
          leaseExpiresAt: null,
        },
      });

      if (retryUpdate.count === 0) {
        return resolveLostClaim({ reason: "retry-update-conflict", attemptNumber });
      }

      logger.warn("Job attempt failed; retry scheduled", {
        jobId,
        attempts: attemptNumber,
        nextAttempt: attemptNumber + 1,
        maxAttempts,
      });

      return {
        outcome: "retrying",
        jobId,
        status: "PENDING",
        attempts: attemptNumber,
        maxAttempts,
      };
    }

    const exhausted = retryable;
    const failed = await prisma.job.updateMany({
      where: claimFence,
      data: {
        status: "FAILED",
        errorMessage: exhausted ? MAX_ATTEMPTS_FAILURE_MESSAGE : PROCESSING_FAILURE_MESSAGE,
        completedAt: now(),
        processingOwner: null,
        leaseExpiresAt: null,
      },
    });

    if (failed.count === 0) {
      return resolveLostClaim({ reason: "failure-update-conflict", attemptNumber });
    }

    logger.warn(
      exhausted
        ? "Job marked FAILED after reaching the maximum number of attempts"
        : "Job marked FAILED",
      {
        jobId,
        attempts: attemptNumber,
        maxAttempts,
      },
    );

    return {
      outcome: "failed",
      jobId,
      status: "FAILED",
      attempts: attemptNumber,
      maxAttempts,
    };
  }

  const completedAt = now();
  const completed = await prisma.job.updateMany({
    where: claimFence,
    data: {
      status: "COMPLETED",
      result: report as unknown as Prisma.InputJsonValue,
      completedAt,
      errorMessage: null,
      processingOwner: null,
      leaseExpiresAt: null,
    },
  });

  if (completed.count === 0) {
    return resolveLostClaim({ reason: "completion-update-conflict", attemptNumber });
  }

  logger.info("Job marked COMPLETED", {
    jobId,
    attempts: attemptNumber,
    maxAttempts,
    recordCount: report.recordCount,
  });

  return {
    outcome: "completed",
    jobId,
    status: "COMPLETED",
    attempts: attemptNumber,
    maxAttempts,
  };
}
