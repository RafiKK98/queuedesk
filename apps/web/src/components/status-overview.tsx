import type { JobStatus, JobStatusCounts } from "@/lib/job-types";

const statuses: Array<{ key: JobStatus; label: string; accentClass: string }> = [
  { key: "PENDING", label: "Pending", accentClass: "bg-amber-500" },
  { key: "PROCESSING", label: "Processing", accentClass: "bg-blue-500" },
  { key: "COMPLETED", label: "Completed", accentClass: "bg-emerald-500" },
  { key: "FAILED", label: "Failed", accentClass: "bg-rose-500" },
];

export function StatusOverview({ counts }: { counts: JobStatusCounts | null }) {
  return (
    <section aria-labelledby="status-overview-heading">
      <h2 id="status-overview-heading" className="sr-only">
        Job status summary
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {statuses.map((status) => (
          <div
            key={status.key}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <dt className="flex items-center gap-2 text-sm font-medium text-slate-600">
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${status.accentClass}`} />
              {status.label}
            </dt>
            <dd className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
              {counts ? counts[status.key] : "—"}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
