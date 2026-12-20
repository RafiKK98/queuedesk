import { JobsEmptyState } from "@/components/jobs-empty-state";
import { StatusBadge } from "@/components/status-badge";
import { formatDateTime } from "@/lib/format";
import type { JobDto } from "@/lib/job-types";

type JobListProps = {
  jobs: JobDto[] | null;
  loading: boolean;
  error: string | null;
  selectedJobId: string | null;
  onRetry: () => void;
  onSelect: (jobId: string) => void;
};

export function JobList({ jobs, loading, error, selectedJobId, onRetry, onSelect }: JobListProps) {
  return (
    <section
      aria-labelledby="recent-jobs-heading"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6">
        <div>
          <h2 id="recent-jobs-heading" className="text-base font-semibold text-slate-950">
            Recent jobs
          </h2>
          <p className="mt-0.5 text-sm text-slate-500">Newest submissions appear first.</p>
        </div>
        <span className="inline-flex w-fit items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
          {jobs ? `${jobs.length} total` : "All jobs"}
        </span>
      </div>

      {error && jobs && jobs.length > 0 ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-800 sm:px-6"
        >
          <span>Could not refresh jobs: {error}</span>
          <button
            type="button"
            onClick={onRetry}
            className="shrink-0 rounded-md border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
          >
            Retry
          </button>
        </div>
      ) : null}

      {loading && jobs === null ? (
        <div role="status" className="px-6 py-12 text-center text-sm text-slate-500">
          Loading jobs...
        </div>
      ) : null}

      {!loading && jobs === null && error ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <p role="alert" className="max-w-md text-sm text-rose-700">
            {error}
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
          >
            Retry
          </button>
        </div>
      ) : null}

      {jobs && jobs.length === 0 ? <JobsEmptyState /> : null}

      {jobs && jobs.length > 0 ? (
        <ul className="divide-y divide-slate-200">
          {jobs.map((job) => (
            <li
              key={job.id}
              className={`flex flex-col gap-3 px-5 py-4 transition-colors sm:flex-row sm:items-center sm:justify-between sm:px-6 ${
                selectedJobId === job.id ? "bg-blue-50/70" : ""
              }`}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-950">{job.name}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {job.input.recordCount.toLocaleString()} records · Created{" "}
                  {formatDateTime(job.createdAt)}
                </p>
              </div>
              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <StatusBadge status={job.status} />
                <button
                  type="button"
                  onClick={() => onSelect(job.id)}
                  aria-label={`View details for ${job.name}`}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-sm transition-colors hover:border-slate-400 hover:bg-slate-50"
                >
                  View details
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
