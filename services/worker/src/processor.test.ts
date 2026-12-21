import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createPrismaClient, type PrismaClient } from "@queuedesk/shared/prisma";
import type { WorkerLogger } from "./logger";
import { processJob } from "./processor";

const createdJobIds: string[] = [];
let prisma: PrismaClient;

function createTestLogger(): WorkerLogger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

async function createTestJob(
  overrides: {
    name?: string;
    input?: unknown;
    status?: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
    errorMessage?: string;
  } = {},
) {
  const job = await prisma.job.create({
    data: {
      name: overrides.name ?? "Worker test report",
      input: (overrides.input ?? { recordCount: 5 }) as never,
      status: overrides.status ?? "PENDING",
      errorMessage: overrides.errorMessage,
    },
  });
  createdJobIds.push(job.id);
  return job;
}

beforeAll(() => {
  prisma = createPrismaClient();
});

afterEach(async () => {
  if (createdJobIds.length > 0) {
    await prisma.job.deleteMany({
      where: { id: { in: createdJobIds.splice(0) } },
    });
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("processJob", () => {
  it("moves a PENDING job through PROCESSING to COMPLETED and persists the report", async () => {
    const job = await createTestJob({
      name: "Completed report",
      input: { recordCount: 4 },
    });
    const logger = createTestLogger();

    const result = await processJob(job.id, { prisma, logger });

    expect(result).toEqual({
      outcome: "completed",
      jobId: job.id,
      status: "COMPLETED",
    });

    const storedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(storedJob.status).toBe("COMPLETED");
    expect(storedJob.attempts).toBe(1);
    expect(storedJob.startedAt).toBeInstanceOf(Date);
    expect(storedJob.completedAt).toBeInstanceOf(Date);
    expect(storedJob.errorMessage).toBeNull();
    expect(storedJob.result).toMatchObject({
      reportName: "Completed report",
      recordCount: 4,
      currency: "USD",
    });
  });

  it("does not corrupt a COMPLETED job when a duplicate message is delivered", async () => {
    const job = await createTestJob({ name: "Duplicate-safe report" });
    const logger = createTestLogger();

    const firstResult = await processJob(job.id, { prisma, logger });
    const completedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(firstResult.outcome).toBe("completed");

    const duplicateResult = await processJob(job.id, { prisma, logger });
    const jobAfterDuplicate = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(duplicateResult).toEqual({
      outcome: "skipped",
      jobId: job.id,
      status: "COMPLETED",
    });
    expect(jobAfterDuplicate.status).toBe("COMPLETED");
    expect(jobAfterDuplicate.attempts).toBe(1);
    expect(jobAfterDuplicate.result).toEqual(completedJob.result);
    expect(jobAfterDuplicate.completedAt?.getTime()).toBe(completedJob.completedAt?.getTime());
  });

  it("skips a job that is already FAILED without changing it", async () => {
    const job = await createTestJob({
      status: "FAILED",
      errorMessage: "The job could not be queued for processing.",
    });
    const logger = createTestLogger();

    const result = await processJob(job.id, { prisma, logger });
    const storedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(result).toEqual({
      outcome: "skipped",
      jobId: job.id,
      status: "FAILED",
    });
    expect(storedJob.status).toBe("FAILED");
    expect(storedJob.attempts).toBe(0);
    expect(storedJob.errorMessage).toBe("The job could not be queued for processing.");
    expect(storedJob.result).toBeNull();
  });

  it("handles a missing job record safely", async () => {
    const logger = createTestLogger();
    const missingJobId = randomUUID();

    const result = await processJob(missingJobId, { prisma, logger });

    expect(result).toEqual({
      outcome: "missing",
      jobId: missingJobId,
    });
    expect(logger.warn).toHaveBeenCalled();
  });

  it("marks a job FAILED with a safe message when report generation fails", async () => {
    const job = await createTestJob({
      name: "Invalid input report",
      input: { recordCount: 0 },
    });
    const logger = createTestLogger();

    const result = await processJob(job.id, { prisma, logger });
    const storedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(result).toEqual({
      outcome: "failed",
      jobId: job.id,
      status: "FAILED",
    });
    expect(storedJob.status).toBe("FAILED");
    expect(storedJob.attempts).toBe(1);
    expect(storedJob.completedAt).toBeInstanceOf(Date);
    expect(storedJob.result).toBeNull();
    expect(storedJob.errorMessage).toBe("The report could not be generated.");
    expect(logger.error).toHaveBeenCalled();
  });
});
