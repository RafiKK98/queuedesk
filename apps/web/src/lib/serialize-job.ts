import type { Job } from "@/generated/prisma/client";
import type { JobDto, JobInput } from "@/lib/job-types";

export function serializeJob(job: Job): JobDto {
  return {
    id: job.id,
    name: job.name,
    status: job.status,
    input: job.input as JobInput,
    result: job.result,
    errorMessage: job.errorMessage,
    attempts: job.attempts,
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt?.toISOString() ?? null,
    completedAt: job.completedAt?.toISOString() ?? null,
    updatedAt: job.updatedAt.toISOString(),
  };
}
