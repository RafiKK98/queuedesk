import type { JobInput as SharedJobInput } from "@queuedesk/shared/job-options";

export const JOB_STATUSES = ["PENDING", "PROCESSING", "COMPLETED", "FAILED"] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];

export type JobStatusCounts = Record<JobStatus, number>;

export type JobInput = SharedJobInput;

export type JobDto = {
  id: string;
  name: string;
  status: JobStatus;
  input: JobInput;
  result: unknown | null;
  errorMessage: string | null;
  attempts: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
};

export type JobListResponse = {
  jobs: JobDto[];
};

export type ApiErrorResponse = {
  error: {
    code: string;
    message: string;
    details?: Record<string, string[]>;
  };
};
