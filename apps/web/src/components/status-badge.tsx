import type { JobStatus } from "@/lib/job-types";

const STATUS_STYLES: Record<JobStatus, { label: string; className: string }> = {
  PENDING: {
    label: "Pending",
    className: "bg-amber-50 text-amber-800 ring-amber-600/20",
  },
  PROCESSING: {
    label: "Processing",
    className: "bg-blue-50 text-blue-800 ring-blue-600/20",
  },
  COMPLETED: {
    label: "Completed",
    className: "bg-emerald-50 text-emerald-800 ring-emerald-600/20",
  },
  FAILED: {
    label: "Failed",
    className: "bg-rose-50 text-rose-800 ring-rose-600/20",
  },
};

export function StatusBadge({ status }: { status: JobStatus }) {
  const style = STATUS_STYLES[status];

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${style.className}`}
    >
      {style.label}
    </span>
  );
}
