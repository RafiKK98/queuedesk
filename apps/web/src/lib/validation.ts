import { z } from "zod";
import { JOB_FAILURE_SIMULATION_MODES } from "@queuedesk/shared/job-options";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const jobIdSchema = z
  .string({ error: "Job ID is required." })
  .regex(UUID_PATTERN, "Job ID must be a valid UUID.");

export const jobOptionsSchema = z
  .object({
    recordCount: z
      .number({ error: "Record count must be a number." })
      .int("Record count must be a whole number.")
      .min(1, "Record count must be at least 1.")
      .max(10000, "Record count must be at most 10,000."),
    simulateFailure: z
      .enum(JOB_FAILURE_SIMULATION_MODES, {
        error: "Failure simulation must be transient or permanent.",
      })
      .optional(),
  })
  .strict();

export const createJobSchema = z
  .object({
    name: z
      .string({ error: "Report name is required." })
      .trim()
      .min(1, "Report name is required.")
      .max(100, "Report name must be 100 characters or fewer."),
    options: jobOptionsSchema,
  })
  .strict();

export type CreateJobInput = z.infer<typeof createJobSchema>;

export function validationDetails(error: z.ZodError): Record<string, string[]> {
  const details: Record<string, string[]> = {};

  for (const issue of error.issues) {
    const field = issue.path.length > 0 ? issue.path.join(".") : "form";
    details[field] = [...(details[field] ?? []), issue.message];
  }

  return details;
}
