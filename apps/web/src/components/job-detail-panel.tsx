"use client";

import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTime } from "@/lib/format";
import { getErrorMessage, getJob } from "@/lib/jobs-api";
import type { JobDto } from "@/lib/job-types";

const POLL_INTERVAL_MS = 3000;

type JobDetailPanelProps = {
  jobId: string | null;
  onClear: () => void;
};

export function JobDetailPanel({ jobId, onClear }: JobDetailPanelProps) {
  const [job, setJob] = useState<JobDto | null>(null);
  const [loading, setLoading] = useState(jobId !== null);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    if (!jobId) {
      return;
    }

    let active = true;

    getJob(jobId)
      .then((nextJob) => {
        if (active) {
          setJob(nextJob);
          setError(null);
        }
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(getErrorMessage(requestError));
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [jobId, retryToken]);

  const isActiveJob = job?.status === "PENDING" || job?.status === "PROCESSING";

  useEffect(() => {
    if (!jobId || !isActiveJob) {
      return;
    }

    let active = true;

    const timer = window.setInterval(() => {
      getJob(jobId)
        .then((nextJob) => {
          if (active) {
            setJob(nextJob);
            setError(null);
          }
        })
        .catch((requestError: unknown) => {
          if (active) {
            setError(getErrorMessage(requestError));
          }
        });
    }, POLL_INTERVAL_MS);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [jobId, isActiveJob]);

  function handleRetry() {
    setLoading(true);
    setError(null);
    setRetryToken((current) => current + 1);
  }

  return (
    <aside
      id="job-detail-panel"
      aria-labelledby="job-detail-heading"
      className="rounded-xl border border-slate-200 bg-white shadow-sm lg:sticky lg:top-6"
    >
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
        <div>
          <h2 id="job-detail-heading" className="text-base font-semibold text-slate-950">
            Job details
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">Status, timing, and report output.</p>
        </div>
        {jobId ? (
          <button
            type="button"
            onClick={onClear}
            className="shrink-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            Clear
          </button>
        ) : null}
      </div>

      {!jobId ? (
        <div className="px-5 py-10 text-center sm:px-6">
          <p className="text-sm font-medium text-slate-700">No job selected</p>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            Select a job from the list to inspect its status, timestamps, and result.
          </p>
        </div>
      ) : null}

      {jobId && loading && !job ? (
        <div role="status" aria-live="polite" className="space-y-4 px-5 py-5 sm:px-6">
          <span className="sr-only">Loading job details...</span>
          <div aria-hidden="true" className="space-y-2">
            <div className="h-5 w-2/3 animate-pulse rounded bg-slate-200" />
            <div className="h-3 w-1/3 animate-pulse rounded bg-slate-100" />
          </div>
          <div aria-hidden="true" className="grid grid-cols-2 gap-4">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="space-y-2">
                <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
                <div className="h-4 w-2/3 animate-pulse rounded bg-slate-200" />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {jobId && !loading && !job && error ? (
        <div className="px-5 py-10 text-center sm:px-6">
          <p role="alert" className="text-sm text-rose-700">
            {error}
          </p>
          <button
            type="button"
            onClick={handleRetry}
            className="mt-4 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Retry
          </button>
        </div>
      ) : null}

      {job ? (
        <div className="space-y-5 px-5 py-5 sm:px-6">
          {error ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800"
            >
              <span>Could not refresh job details: {error}</span>
              <button
                type="button"
                onClick={handleRetry}
                className="shrink-0 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
              >
                Retry
              </button>
            </div>
          ) : null}

          <div>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="break-words text-base font-semibold text-slate-950">{job.name}</h3>
              <StatusBadge status={job.status} />
            </div>
            <p className="mt-2 break-all font-mono text-xs text-slate-500">{job.id}</p>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Record count
              </dt>
              <dd className="mt-1 text-slate-800">{job.input.recordCount.toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Attempts
              </dt>
              <dd className="mt-1 text-slate-800">{job.attempts}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Created
              </dt>
              <dd className="mt-1 text-slate-800">{formatDateTime(job.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Updated
              </dt>
              <dd className="mt-1 text-slate-800">{formatDateTime(job.updatedAt)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Started
              </dt>
              <dd className="mt-1 text-slate-800">{formatDateTime(job.startedAt)}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-slate-500">
                Completed
              </dt>
              <dd className="mt-1 text-slate-800">{formatDateTime(job.completedAt)}</dd>
            </div>
          </dl>

          {job.errorMessage ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-rose-700">Error</p>
              <p className="mt-1 text-sm text-rose-800">{job.errorMessage}</p>
            </div>
          ) : null}

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Result</p>
            {job.result !== null && job.result !== undefined ? (
              <pre
                aria-label="Job result JSON"
                className="mt-2 max-h-72 overflow-auto rounded-lg bg-slate-950 p-3 text-xs leading-5 text-slate-100"
              >
                {JSON.stringify(job.result, null, 2)}
              </pre>
            ) : (
              <p className="mt-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-sm text-slate-500">
                {job.status === "FAILED"
                  ? "No result was produced because the job failed."
                  : "No result yet. The job is still pending or processing."}
              </p>
            )}
          </div>
        </div>
      ) : null}
    </aside>
  );
}
