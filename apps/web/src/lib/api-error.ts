import { NextResponse } from "next/server";
import type { ApiErrorResponse } from "@/lib/job-types";

export function apiError(
  status: number,
  code: string,
  message: string,
  details?: Record<string, string[]>,
) {
  const body: ApiErrorResponse = {
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
  };

  return NextResponse.json(body, { status });
}
