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
        <span
          aria-live="polite"
          className="inline-flex w-fit items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600"
        >
          {jobs ? `${jobs.length} total` : loading ? "Loading" : "Unavailable"}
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
        <div role="status" aria-live="polite" className="space-y-4 px-5 py-5 sm:px-6">
          <span className="sr-only">Loading jobs...</span>
          {[0, 1, 2].map((item) => (
            <div key={item} aria-hidden="true" className="flex items-center justify-between gap-4">
              <div className="w-full space-y-2">
                <div className="h-4 w-2/5 animate-pulse rounded bg-slate-200" />
                <div className="h-3 w-1/3 animate-pulse rounded bg-slate-100" />
              </div>
              <div className="h-6 w-20 shrink-0 animate-pulse rounded-full bg-slate-100" />
            </div>
          ))}
        </div>
      ) : null}

      {!loading && jobs === null && error ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <p className="text-sm font-semibold text-slate-950">Unable to load jobs</p>
          <p role="alert" className="mt-1 max-w-md text-sm text-rose-700">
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
        <ul aria-label="Recent jobs" className="divide-y divide-slate-200">
          {jobs.map((job) => {
            const selected = selectedJobId === job.id;

            return (
              <li
                key={job.id}
                className={`flex flex-col gap-3 px-5 py-4 transition-colors sm:flex-row sm:items-center sm:justify-between sm:px-6 ${
                  selected ? "bg-blue-50/70" : ""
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
                    aria-pressed={selected}
                    aria-controls="job-detail-panel"
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium shadow-sm transition-colors ${
                      selected
                        ? "border-blue-300 bg-blue-600 text-white hover:bg-blue-700"
                        : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50"
                    }`}
                  >
                    View details
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
