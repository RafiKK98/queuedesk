import { z } from "zod";

export const JOB_MESSAGE_VERSION = 1 as const;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const jobMessageSchema = z
  .object({
    version: z.literal(JOB_MESSAGE_VERSION),
    jobId: z
      .string({ error: "Job ID is required." })
      .regex(UUID_PATTERN, "Job ID must be a valid UUID."),
  })
  .strict();

export type JobMessage = z.infer<typeof jobMessageSchema>;

export function createJobMessage(jobId: string): JobMessage {
  return jobMessageSchema.parse({
    version: JOB_MESSAGE_VERSION,
    jobId,
  });
}
