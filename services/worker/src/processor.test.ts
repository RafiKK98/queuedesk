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
    errorMessage?: string | null;
    attempts?: number;
    processingOwner?: string | null;
    leaseExpiresAt?: Date | null;
    startedAt?: Date | null;
    completedAt?: Date | null;
  } = {},
) {
  const job = await prisma.job.create({
    data: {
      name: overrides.name ?? "Worker test report",
      input: (overrides.input ?? { recordCount: 5 }) as never,
      status: overrides.status ?? "PENDING",
      errorMessage: overrides.errorMessage,
      attempts: overrides.attempts ?? 0,
      processingOwner: overrides.processingOwner ?? null,
      leaseExpiresAt: overrides.leaseExpiresAt ?? null,
      startedAt: overrides.startedAt ?? null,
      completedAt: overrides.completedAt ?? null,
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

    const result = await processJob(job.id, {
      prisma,
      logger,
      workerId: "worker-a",
      maxAttempts: 3,
    });

    expect(result).toEqual({
      outcome: "completed",
      jobId: job.id,
      status: "COMPLETED",
      attempts: 1,
      maxAttempts: 3,
    });

    const storedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(storedJob.status).toBe("COMPLETED");
    expect(storedJob.attempts).toBe(1);
    expect(storedJob.startedAt).toBeInstanceOf(Date);
    expect(storedJob.completedAt).toBeInstanceOf(Date);
    expect(storedJob.errorMessage).toBeNull();
    expect(storedJob.processingOwner).toBeNull();
    expect(storedJob.leaseExpiresAt).toBeNull();
    expect(storedJob.result).toMatchObject({
      reportName: "Completed report",
      recordCount: 4,
      currency: "USD",
    });
  });

  it("does not corrupt a COMPLETED job when a duplicate message is delivered", async () => {
    const job = await createTestJob({ name: "Duplicate-safe report" });
    const logger = createTestLogger();

    const firstResult = await processJob(job.id, {
      prisma,
      logger,
      workerId: "worker-a",
    });
    const completedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(firstResult.outcome).toBe("completed");

    const duplicateResult = await processJob(job.id, {
      prisma,
      logger,
      workerId: "worker-b",
    });
    const jobAfterDuplicate = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(duplicateResult).toEqual({
      outcome: "skipped",
      jobId: job.id,
      status: "COMPLETED",
      attempts: 1,
      maxAttempts: 3,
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

    expect(result).toMatchObject({
      outcome: "skipped",
      jobId: job.id,
      status: "FAILED",
      attempts: 0,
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

  it("marks a job FAILED immediately with a safe message for non-retryable input failures", async () => {
    const job = await createTestJob({
      name: "Invalid input report",
      input: { recordCount: 0 },
    });
    const logger = createTestLogger();

    const result = await processJob(job.id, {
      prisma,
      logger,
      workerId: "worker-a",
      maxAttempts: 3,
    });
    const storedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(result).toEqual({
      outcome: "failed",
      jobId: job.id,
      status: "FAILED",
      attempts: 1,
      maxAttempts: 3,
    });
    expect(storedJob.status).toBe("FAILED");
    expect(storedJob.attempts).toBe(1);
    expect(storedJob.completedAt).toBeInstanceOf(Date);
    expect(storedJob.result).toBeNull();
    expect(storedJob.errorMessage).toBe("The report could not be generated.");
    expect(storedJob.processingOwner).toBeNull();
    expect(storedJob.leaseExpiresAt).toBeNull();
    expect(logger.error).toHaveBeenCalled();
  });

  it("retries a simulated transient failure and succeeds on the next attempt", async () => {
    const job = await createTestJob({
      name: "Transient failure report",
      input: { recordCount: 4, simulateFailure: "transient" },
    });
    const logger = createTestLogger();

    const firstResult = await processJob(job.id, {
      prisma,
      logger,
      workerId: "worker-a",
      maxAttempts: 3,
    });
    const retryingJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(firstResult).toEqual({
      outcome: "retrying",
      jobId: job.id,
      status: "PENDING",
      attempts: 1,
      maxAttempts: 3,
    });
    expect(retryingJob.status).toBe("PENDING");
    expect(retryingJob.attempts).toBe(1);
    expect(retryingJob.result).toBeNull();
    expect(retryingJob.errorMessage).toBeNull();
    expect(retryingJob.completedAt).toBeNull();
    expect(retryingJob.processingOwner).toBeNull();
    expect(retryingJob.leaseExpiresAt).toBeNull();

    const secondResult = await processJob(job.id, {
      prisma,
      logger,
      workerId: "worker-b",
      maxAttempts: 3,
    });
    const completedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(secondResult).toEqual({
      outcome: "completed",
      jobId: job.id,
      status: "COMPLETED",
      attempts: 2,
      maxAttempts: 3,
    });
    expect(completedJob.status).toBe("COMPLETED");
    expect(completedJob.attempts).toBe(2);
    expect(completedJob.errorMessage).toBeNull();
    expect(completedJob.result).toMatchObject({
      reportName: "Transient failure report",
      recordCount: 4,
    });
  });

  it("retries simulated permanent failures until the limit and then marks the job FAILED", async () => {
    const job = await createTestJob({
      name: "Permanent failure report",
      input: { recordCount: 4, simulateFailure: "permanent" },
    });
    const logger = createTestLogger();
    const dependencies = {
      prisma,
      logger,
      workerId: "worker-a",
      maxAttempts: 3,
    };

    const first = await processJob(job.id, dependencies);
    const second = await processJob(job.id, dependencies);
    const third = await processJob(job.id, dependencies);
    const storedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(first).toEqual({
      outcome: "retrying",
      jobId: job.id,
      status: "PENDING",
      attempts: 1,
      maxAttempts: 3,
    });
    expect(second).toEqual({
      outcome: "retrying",
      jobId: job.id,
      status: "PENDING",
      attempts: 2,
      maxAttempts: 3,
    });
    expect(third).toEqual({
      outcome: "failed",
      jobId: job.id,
      status: "FAILED",
      attempts: 3,
      maxAttempts: 3,
    });
    expect(storedJob.status).toBe("FAILED");
    expect(storedJob.attempts).toBe(3);
    expect(storedJob.result).toBeNull();
    expect(storedJob.completedAt).toBeInstanceOf(Date);
    expect(storedJob.errorMessage).toBe(
      "The report could not be generated after the maximum number of attempts.",
    );
    expect(storedJob.processingOwner).toBeNull();
    expect(storedJob.leaseExpiresAt).toBeNull();
  });

  it("defers duplicate delivery while another worker holds an active processing lease", async () => {
    const leaseExpiresAt = new Date(Date.now() + 60_000);
    const job = await createTestJob({
      status: "PROCESSING",
      attempts: 1,
      processingOwner: "worker-a",
      leaseExpiresAt,
      startedAt: new Date(),
    });
    const logger = createTestLogger();
    const generateReport = vi.fn();

    const result = await processJob(job.id, {
      prisma,
      logger,
      generateReport,
      workerId: "worker-b",
      maxAttempts: 3,
    });
    const storedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(result).toEqual({
      outcome: "deferred",
      jobId: job.id,
      status: "PROCESSING",
    });
    expect(generateReport).not.toHaveBeenCalled();
    expect(storedJob.status).toBe("PROCESSING");
    expect(storedJob.attempts).toBe(1);
    expect(storedJob.processingOwner).toBe("worker-a");
    expect(storedJob.leaseExpiresAt?.getTime()).toBe(leaseExpiresAt.getTime());
  });

  it("recovers a stale PROCESSING job after its lease expires", async () => {
    const job = await createTestJob({
      name: "Recovered report",
      input: { recordCount: 2 },
      status: "PROCESSING",
      attempts: 1,
      processingOwner: "crashed-worker",
      startedAt: new Date(Date.now() - 60_000),
      leaseExpiresAt: new Date(Date.now() - 1_000),
    });
    const logger = createTestLogger();

    const result = await processJob(job.id, {
      prisma,
      logger,
      workerId: "recovery-worker",
      maxAttempts: 3,
    });
    const storedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(result).toEqual({
      outcome: "completed",
      jobId: job.id,
      status: "COMPLETED",
      attempts: 2,
      maxAttempts: 3,
    });
    expect(storedJob.status).toBe("COMPLETED");
    expect(storedJob.attempts).toBe(2);
    expect(storedJob.processingOwner).toBeNull();
    expect(storedJob.leaseExpiresAt).toBeNull();
    expect(storedJob.result).toMatchObject({
      reportName: "Recovered report",
      recordCount: 2,
    });
  });

  it("recovers a legacy PROCESSING job that has no lease metadata", async () => {
    const job = await createTestJob({
      name: "Legacy processing report",
      status: "PROCESSING",
      attempts: 1,
      processingOwner: "old-worker",
      leaseExpiresAt: null,
    });
    const logger = createTestLogger();

    const result = await processJob(job.id, {
      prisma,
      logger,
      workerId: "recovery-worker",
      maxAttempts: 3,
    });
    const storedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(result).toMatchObject({
      outcome: "completed",
      status: "COMPLETED",
      attempts: 2,
    });
    expect(storedJob.status).toBe("COMPLETED");
    expect(storedJob.attempts).toBe(2);
  });

  it("marks a PENDING job FAILED without processing when its attempt limit is already exhausted", async () => {
    const job = await createTestJob({
      name: "Exhausted pending report",
      input: { recordCount: 3 },
      status: "PENDING",
      attempts: 3,
    });
    const logger = createTestLogger();
    const generateReport = vi.fn();

    const result = await processJob(job.id, {
      prisma,
      logger,
      generateReport,
      workerId: "worker-a",
      maxAttempts: 3,
    });
    const storedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(result).toEqual({
      outcome: "failed",
      jobId: job.id,
      status: "FAILED",
      attempts: 3,
      maxAttempts: 3,
    });
    expect(generateReport).not.toHaveBeenCalled();
    expect(storedJob.status).toBe("FAILED");
    expect(storedJob.attempts).toBe(3);
    expect(storedJob.completedAt).toBeInstanceOf(Date);
    expect(storedJob.result).toBeNull();
    expect(storedJob.errorMessage).toBe(
      "The report could not be generated after the maximum number of attempts.",
    );
    expect(storedJob.processingOwner).toBeNull();
    expect(storedJob.leaseExpiresAt).toBeNull();
  });

  it("marks an interrupted PROCESSING job FAILED instead of reclaiming when the attempt limit is reached", async () => {
    const job = await createTestJob({
      name: "Exhausted interrupted report",
      input: { recordCount: 3, simulateFailure: "permanent" },
      status: "PROCESSING",
      attempts: 3,
      processingOwner: "crashed-worker",
      startedAt: new Date(Date.now() - 60_000),
      leaseExpiresAt: new Date(Date.now() - 1_000),
    });
    const logger = createTestLogger();
    const generateReport = vi.fn();

    const result = await processJob(job.id, {
      prisma,
      logger,
      generateReport,
      workerId: "recovery-worker",
      maxAttempts: 3,
    });
    const storedJob = await prisma.job.findUniqueOrThrow({ where: { id: job.id } });

    expect(result).toEqual({
      outcome: "failed",
      jobId: job.id,
      status: "FAILED",
      attempts: 3,
      maxAttempts: 3,
    });
    expect(generateReport).not.toHaveBeenCalled();
    expect(storedJob.status).toBe("FAILED");
    expect(storedJob.attempts).toBe(3);
    expect(storedJob.completedAt).toBeInstanceOf(Date);
    expect(storedJob.errorMessage).toBe(
      "The report could not be generated after the maximum number of attempts.",
    );
    expect(storedJob.processingOwner).toBeNull();
    expect(storedJob.leaseExpiresAt).toBeNull();
  });
});
