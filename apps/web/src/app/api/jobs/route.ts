import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-error";
import { publishJob } from "@/lib/job-publisher";
import { getPrisma } from "@/lib/prisma";
import { serializeJob } from "@/lib/serialize-job";
import { createJobSchema, validationDetails } from "@/lib/validation";

const ENQUEUE_ERROR_MESSAGE = "The job could not be queued for processing. Please try again.";

export async function GET(request: Request) {
  void request.url;

  try {
    const jobs = await getPrisma().job.findMany({
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ jobs: jobs.map(serializeJob) });
  } catch (error) {
    console.error("Failed to list jobs", error);
    return apiError(500, "INTERNAL_ERROR", "Unable to load jobs. Please try again.");
  }
}

export async function POST(request: Request) {
  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return apiError(400, "INVALID_JSON", "Request body must be valid JSON.");
  }

  const parsed = createJobSchema.safeParse(body);

  if (!parsed.success) {
    return apiError(
      400,
      "VALIDATION_ERROR",
      "Please check the submitted job details.",
      validationDetails(parsed.error),
    );
  }

  let job;

  try {
    job = await getPrisma().job.create({
      data: {
        name: parsed.data.name,
        input: parsed.data.options,
      },
    });
  } catch (error) {
    console.error("Failed to create job", error);
    return apiError(500, "INTERNAL_ERROR", "Unable to create the job. Please try again.");
  }

  try {
    await publishJob(job.id);
  } catch (error) {
    console.error("Failed to publish job message", { jobId: job.id, error });

    try {
      await getPrisma().job.update({
        where: { id: job.id },
        data: {
          status: "FAILED",
          errorMessage: ENQUEUE_ERROR_MESSAGE,
          completedAt: new Date(),
        },
      });
    } catch (updateError) {
      console.error("Failed to mark job as failed after publish failure", {
        jobId: job.id,
        error: updateError,
      });
    }

    return apiError(503, "JOB_ENQUEUE_FAILED", ENQUEUE_ERROR_MESSAGE);
  }

  return NextResponse.json(serializeJob(job), { status: 201 });
}
