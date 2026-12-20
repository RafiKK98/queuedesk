import { NextResponse } from "next/server";
import { apiError } from "@/lib/api-error";
import { getPrisma } from "@/lib/prisma";
import { serializeJob } from "@/lib/serialize-job";
import { createJobSchema, validationDetails } from "@/lib/validation";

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

  try {
    const job = await getPrisma().job.create({
      data: {
        name: parsed.data.name,
        input: parsed.data.options,
      },
    });

    return NextResponse.json(serializeJob(job), { status: 201 });
  } catch (error) {
    console.error("Failed to create job", error);
    return apiError(500, "INTERNAL_ERROR", "Unable to create the job. Please try again.");
  }
}
