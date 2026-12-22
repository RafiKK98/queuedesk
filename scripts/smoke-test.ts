import process from "node:process";

type JobStatus = "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";

type ReportResult = {
  reportName: string;
  recordCount: number;
  currency: string;
  summary: {
    totalAmount: number;
    averageAmount: number;
    largestAmount: number;
  };
  records: unknown[];
};

type JobDto = {
  id: string;
  name: string;
  status: JobStatus;
  input: {
    recordCount: number;
    simulateFailure?: "transient" | "permanent";
  };
  result: ReportResult | null;
  errorMessage: string | null;
  attempts: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
};

type Scenario = {
  label: string;
  name: string;
  recordCount: number;
  simulateFailure?: "transient" | "permanent";
  expectedStatus: "COMPLETED" | "FAILED";
  expectedAttempts: number;
  expectedError?: string;
};

const MAX_ATTEMPTS_FAILURE_MESSAGE =
  "The report could not be generated after the maximum number of attempts.";

function readPositiveInteger(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();

  if (!raw) {
    return fallback;
  }

  if (!/^\d+$/.test(raw)) {
    throw new Error(`${name} must be a positive integer.`);
  }

  const value = Number(raw);

  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer.`);
  }

  return value;
}

const baseUrl = (process.env.SMOKE_BASE_URL?.trim() || "http://127.0.0.1:3000").replace(/\/+$/, "");
const timeoutMs = readPositiveInteger("SMOKE_TIMEOUT_MS", 45_000);
const pollIntervalMs = readPositiveInteger("SMOKE_POLL_INTERVAL_MS", 1_000);
const maxAttempts = readPositiveInteger("SMOKE_MAX_ATTEMPTS", 3);

if (maxAttempts < 2) {
  throw new Error("SMOKE_MAX_ATTEMPTS must be at least 2 to verify a transient retry.");
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const requestTimeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      signal: controller.signal,
    });
    const body = await response.text();
    let payload: unknown;

    try {
      payload = body ? JSON.parse(body) : null;
    } catch {
      throw new Error(
        `Expected JSON from ${path}, received HTTP ${response.status}: ${body.slice(0, 200)}`,
      );
    }

    if (!response.ok) {
      const message = (payload as { error?: { message?: string } } | null)?.error?.message;
      throw new Error(`Request to ${path} failed with HTTP ${response.status}: ${message ?? body}`);
    }

    return payload as T;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(`Request to ${path} timed out after 10 seconds.`);
    }

    throw error;
  } finally {
    clearTimeout(requestTimeout);
  }
}

async function createJob(scenario: Scenario): Promise<JobDto> {
  const job = await requestJson<JobDto>("/api/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: scenario.name,
      options: {
        recordCount: scenario.recordCount,
        ...(scenario.simulateFailure ? { simulateFailure: scenario.simulateFailure } : {}),
      },
    }),
  });

  if (job.status !== "PENDING") {
    throw new Error(`Expected the new job to start PENDING, received ${job.status}.`);
  }

  return job;
}

async function waitForTerminalJob(job: JobDto): Promise<JobDto> {
  const deadline = Date.now() + timeoutMs;
  let lastStatus = "";
  let lastAttempts = -1;
  let lastSeen = job;

  while (Date.now() < deadline) {
    const current = await requestJson<JobDto>(`/api/jobs/${encodeURIComponent(job.id)}`);
    lastSeen = current;

    if (current.status !== lastStatus || current.attempts !== lastAttempts) {
      console.log(
        `  ${current.name}: status=${current.status} attempts=${current.attempts}/${maxAttempts}`,
      );
      lastStatus = current.status;
      lastAttempts = current.attempts;
    }

    if (current.status === "COMPLETED" || current.status === "FAILED") {
      return current;
    }

    await sleep(pollIntervalMs);
  }

  throw new Error(
    `Timed out after ${timeoutMs} ms waiting for "${job.name}" (${job.id}); last status was ${lastSeen.status}.`,
  );
}

function verifyScenario(scenario: Scenario, job: JobDto): void {
  if (job.status !== scenario.expectedStatus) {
    throw new Error(
      `"${scenario.name}" finished ${job.status}, expected ${scenario.expectedStatus}.`,
    );
  }

  if (job.attempts !== scenario.expectedAttempts) {
    throw new Error(
      `"${scenario.name}" used ${job.attempts} attempts, expected ${scenario.expectedAttempts}.`,
    );
  }

  if (job.completedAt === null) {
    throw new Error(`"${scenario.name}" did not record a completion timestamp.`);
  }

  if (scenario.expectedStatus === "FAILED") {
    if (job.result !== null) {
      throw new Error(`"${scenario.name}" was FAILED but still stored a result.`);
    }

    if (job.errorMessage !== scenario.expectedError) {
      throw new Error(
        `"${scenario.name}" stored unexpected error message: ${job.errorMessage ?? "null"}.`,
      );
    }

    return;
  }

  if (job.errorMessage !== null) {
    throw new Error(`"${scenario.name}" completed with an error message: ${job.errorMessage}.`);
  }

  const result = job.result;

  if (!result) {
    throw new Error(`"${scenario.name}" completed without a report result.`);
  }

  if (result.reportName !== scenario.name) {
    throw new Error(
      `"${scenario.name}" returned reportName "${result.reportName}", expected "${scenario.name}".`,
    );
  }

  if (result.recordCount !== scenario.recordCount) {
    throw new Error(
      `"${scenario.name}" returned recordCount ${result.recordCount}, expected ${scenario.recordCount}.`,
    );
  }

  if (result.currency !== "USD") {
    throw new Error(`"${scenario.name}" returned currency "${result.currency}", expected USD.`);
  }

  if (!Array.isArray(result.records) || result.records.length !== scenario.recordCount) {
    throw new Error(
      `"${scenario.name}" returned ${result.records?.length ?? 0} report rows, expected ${scenario.recordCount}.`,
    );
  }

  for (const key of ["totalAmount", "averageAmount", "largestAmount"] as const) {
    if (typeof result.summary?.[key] !== "number" || !Number.isFinite(result.summary[key])) {
      throw new Error(`"${scenario.name}" returned an invalid summary.${key}.`);
    }
  }
}

const scenarios: Scenario[] = [
  {
    label: "normal job",
    name: "Quarterly sales report",
    recordCount: 12,
    expectedStatus: "COMPLETED",
    expectedAttempts: 1,
  },
  {
    label: "retried job",
    name: "Transient retry report",
    recordCount: 8,
    simulateFailure: "transient",
    expectedStatus: "COMPLETED",
    expectedAttempts: 2,
  },
  {
    label: "terminal failure job",
    name: "Permanent failure report",
    recordCount: 5,
    simulateFailure: "permanent",
    expectedStatus: "FAILED",
    expectedAttempts: maxAttempts,
    expectedError: MAX_ATTEMPTS_FAILURE_MESSAGE,
  },
];

async function main(): Promise<void> {
  console.log(`QueueDesk smoke test against ${baseUrl}`);
  const completedJobs: Array<{ scenario: Scenario; job: JobDto }> = [];

  for (const scenario of scenarios) {
    console.log(`\nSubmitting ${scenario.label}: "${scenario.name}"`);
    const created = await createJob(scenario);
    console.log(`  Created ${created.id}`);
    const finished = await waitForTerminalJob(created);
    verifyScenario(scenario, finished);
    console.log(
      `  Verified ${scenario.label}: ${finished.status} after ${finished.attempts} attempt(s).`,
    );
    completedJobs.push({ scenario, job: finished });
  }

  console.log("\nSmoke test passed:");
  for (const { scenario, job } of completedJobs) {
    console.log(`- ${scenario.label}: ${job.status} (${job.attempts} attempt(s)) — ${job.id}`);
  }
}

main().catch((error: unknown) => {
  console.error(`\nSmoke test failed: ${describeError(error)}`);
  process.exitCode = 1;
});
