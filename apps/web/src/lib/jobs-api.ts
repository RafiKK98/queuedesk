import type { ApiErrorResponse, JobDto, JobListResponse } from "@/lib/job-types";

export class ApiClientError extends Error {
  code: string;
  details?: Record<string, string[]>;

  constructor(message: string, code: string, details?: Record<string, string[]>) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.details = details;
  }
}

export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "Something went wrong. Please try again.";
}

async function parseResponse<T>(response: Response): Promise<T> {
  let payload: unknown;

  try {
    payload = await response.json();
  } catch {
    throw new ApiClientError("The server returned an unexpected response.", "INVALID_RESPONSE");
  }

  if (!response.ok) {
    const error = (payload as ApiErrorResponse | null)?.error;
    throw new ApiClientError(
      error?.message ?? "The request could not be completed.",
      error?.code ?? "REQUEST_FAILED",
      error?.details,
    );
  }

  return payload as T;
}

export async function listJobs(): Promise<JobDto[]> {
  const response = await fetch("/api/jobs", { cache: "no-store" });
  const payload = await parseResponse<JobListResponse>(response);
  return payload.jobs;
}

export async function getJob(id: string): Promise<JobDto> {
  const response = await fetch(`/api/jobs/${encodeURIComponent(id)}`, { cache: "no-store" });
  return parseResponse<JobDto>(response);
}

export async function createJob(input: {
  name: string;
  options: { recordCount: number };
}): Promise<JobDto> {
  const response = await fetch("/api/jobs", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });

  return parseResponse<JobDto>(response);
}
