import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getJob } from "@/app/api/jobs/[id]/route";
import { GET as listJobs, POST as createJob } from "@/app/api/jobs/route";
import { getPrisma } from "@/lib/prisma";
import type { ApiErrorResponse, JobDto, JobListResponse } from "@/lib/job-types";

const { publishJobMock } = vi.hoisted(() => ({
  publishJobMock: vi.fn(),
}));

vi.mock("@/lib/job-publisher", () => ({
  publishJob: publishJobMock,
}));

const createdJobIds: string[] = [];

function jsonRequest(body: unknown) {
  return new Request("http://localhost/api/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function createJobThroughApi(payload: {
  name: string;
  options: { recordCount: number; simulateFailure?: "transient" | "permanent" };
}): Promise<JobDto> {
  const response = await createJob(jsonRequest(payload));
  expect(response.status).toBe(201);
  const job = (await response.json()) as JobDto;
  createdJobIds.push(job.id);
  return job;
}

beforeEach(() => {
  publishJobMock.mockReset();
  publishJobMock.mockResolvedValue(undefined);
});

afterEach(async () => {
  if (createdJobIds.length > 0) {
    await getPrisma().job.deleteMany({
      where: { id: { in: createdJobIds.splice(0) } },
    });
  }
});

afterAll(async () => {
  await getPrisma().$disconnect();
});

describe("POST /api/jobs", () => {
  it("creates and persists a PENDING job", async () => {
    const job = await createJobThroughApi({
      name: "  Monthly sales summary  ",
      options: { recordCount: 250 },
    });

    expect(job).toMatchObject({
      name: "Monthly sales summary",
      status: "PENDING",
      input: { recordCount: 250 },
      result: null,
      errorMessage: null,
      attempts: 0,
      startedAt: null,
      completedAt: null,
    });
    expect(job.id).toMatch(/^[0-9a-f-]{36}$/i);

    const storedJob = await getPrisma().job.findUnique({ where: { id: job.id } });
    expect(storedJob).not.toBeNull();
    expect(storedJob?.status).toBe("PENDING");
    expect(storedJob?.input).toEqual({ recordCount: 250 });
    expect(publishJobMock).toHaveBeenCalledTimes(1);
    expect(publishJobMock).toHaveBeenCalledWith(job.id);
  });

  it("persists an optional failure simulation option in job input", async () => {
    const job = await createJobThroughApi({
      name: "Simulated failure job",
      options: { recordCount: 10, simulateFailure: "transient" },
    });

    expect(job.input).toEqual({ recordCount: 10, simulateFailure: "transient" });
    const storedJob = await getPrisma().job.findUnique({ where: { id: job.id } });
    expect(storedJob?.input).toEqual({ recordCount: 10, simulateFailure: "transient" });
    expect(publishJobMock).toHaveBeenCalledWith(job.id);
  });

  it("marks the job FAILED and returns 503 when publishing fails", async () => {
    publishJobMock.mockRejectedValueOnce(new Error("RabbitMQ unavailable"));
    const name = `publish-failure-${Date.now()}`;

    const response = await createJob(jsonRequest({ name, options: { recordCount: 15 } }));
    const body = (await response.json()) as ApiErrorResponse;

    expect(response.status).toBe(503);
    expect(body.error).toMatchObject({
      code: "JOB_ENQUEUE_FAILED",
      message: "The job could not be queued for processing. Please try again.",
    });

    const storedJobs = await getPrisma().job.findMany({ where: { name } });
    expect(storedJobs).toHaveLength(1);
    const [storedJob] = storedJobs;
    createdJobIds.push(storedJob.id);

    expect(storedJob.status).toBe("FAILED");
    expect(storedJob.errorMessage).toBe(
      "The job could not be queued for processing. Please try again.",
    );
    expect(storedJob.completedAt).not.toBeNull();
    expect(storedJob.result).toBeNull();
    expect(publishJobMock).toHaveBeenCalledWith(storedJob.id);
  });

  it("returns 400 for invalid JSON", async () => {
    const response = await createJob(
      new Request("http://localhost/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{not-json",
      }),
    );
    const body = (await response.json()) as ApiErrorResponse;

    expect(response.status).toBe(400);
    expect(body.error.code).toBe("INVALID_JSON");
  });

  it.each([
    ["empty name", { name: "", options: { recordCount: 10 } }],
    ["missing options", { name: "Summary" }],
    ["zero record count", { name: "Summary", options: { recordCount: 0 } }],
    ["over limit", { name: "Summary", options: { recordCount: 10001 } }],
    [
      "invalid failure simulation",
      { name: "Summary", options: { recordCount: 10, simulateFailure: "always" } },
    ],
    ["extra field", { name: "Summary", options: { recordCount: 10 }, extra: true }],
  ])("rejects invalid input: %s", async (_label, payload) => {
    const response = await createJob(jsonRequest(payload));
    const body = (await response.json()) as ApiErrorResponse;

    expect(response.status).toBe(400);
    expect(body.error.code).toBe("VALIDATION_ERROR");
    expect(body.error.details).toBeDefined();
  });

  it("does not persist a job when validation fails", async () => {
    const name = "invalid-job-should-not-persist";
    const response = await createJob(jsonRequest({ name, options: { recordCount: 0 } }));

    expect(response.status).toBe(400);
    const stored = await getPrisma().job.findMany({ where: { name } });
    expect(stored).toHaveLength(0);
    expect(publishJobMock).not.toHaveBeenCalled();
  });
});

describe("GET /api/jobs", () => {
  it("lists jobs newest first with serialized timestamps", async () => {
    const olderJob = await createJobThroughApi({
      name: "Older job",
      options: { recordCount: 10 },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const newerJob = await createJobThroughApi({
      name: "Newer job",
      options: { recordCount: 20 },
    });

    const response = await listJobs(new Request("http://localhost/api/jobs"));
    const body = (await response.json()) as JobListResponse;

    expect(response.status).toBe(200);
    const olderIndex = body.jobs.findIndex((job) => job.id === olderJob.id);
    const newerIndex = body.jobs.findIndex((job) => job.id === newerJob.id);
    expect(newerIndex).toBeGreaterThanOrEqual(0);
    expect(olderIndex).toBeGreaterThanOrEqual(0);
    expect(newerIndex).toBeLessThan(olderIndex);
    expect(typeof body.jobs[newerIndex].createdAt).toBe("string");
  });
});

describe("GET /api/jobs/[id]", () => {
  it("returns a job by id", async () => {
    const created = await createJobThroughApi({
      name: "Detail job",
      options: { recordCount: 42 },
    });

    const response = await getJob(new Request(`http://localhost/api/jobs/${created.id}`), {
      params: Promise.resolve({ id: created.id }),
    });
    const body = (await response.json()) as JobDto;

    expect(response.status).toBe(200);
    expect(body.id).toBe(created.id);
    expect(body.name).toBe("Detail job");
    expect(body.input.recordCount).toBe(42);
    expect(body.status).toBe("PENDING");
  });

  it("returns 400 for an invalid id", async () => {
    const response = await getJob(new Request("http://localhost/api/jobs/not-a-uuid"), {
      params: Promise.resolve({ id: "not-a-uuid" }),
    });
    const body = (await response.json()) as ApiErrorResponse;

    expect(response.status).toBe(400);
    expect(body.error.code).toBe("INVALID_JOB_ID");
  });

  it("returns 404 for an unknown valid id", async () => {
    const unknownId = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";
    const response = await getJob(new Request(`http://localhost/api/jobs/${unknownId}`), {
      params: Promise.resolve({ id: unknownId }),
    });
    const body = (await response.json()) as ApiErrorResponse;

    expect(response.status).toBe(404);
    expect(body.error.code).toBe("JOB_NOT_FOUND");
  });
});
