import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-error";
import { getPrisma } from "@/lib/prisma";
import { serializeJob } from "@/lib/serialize-job";
import { jobIdSchema } from "@/lib/validation";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  void request.url;

  const { id } = await context.params;
  const parsedId = jobIdSchema.safeParse(id);

  if (!parsedId.success) {
    return apiError(400, "INVALID_JOB_ID", "Job ID must be a valid UUID.");
  }

  try {
    const job = await getPrisma().job.findUnique({
      where: { id: parsedId.data },
    });

    if (!job) {
      return apiError(404, "JOB_NOT_FOUND", "Job not found.");
    }

    return NextResponse.json(serializeJob(job));
  } catch (error) {
    console.error("Failed to load job", error);
    return apiError(500, "INTERNAL_ERROR", "Unable to load the job. Please try again.");
  }
}
