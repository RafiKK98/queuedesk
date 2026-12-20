const statuses = [
  { label: "Pending", value: 0, accentClass: "bg-amber-500" },
  { label: "Processing", value: 0, accentClass: "bg-blue-500" },
  { label: "Completed", value: 0, accentClass: "bg-emerald-500" },
  { label: "Failed", value: 0, accentClass: "bg-rose-500" },
];

export function StatusOverview() {
  return (
    <section aria-labelledby="status-overview-heading">
      <h2 id="status-overview-heading" className="sr-only">
        Job status summary
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {statuses.map((status) => (
          <div
            key={status.label}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <dt className="flex items-center gap-2 text-sm font-medium text-slate-600">
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${status.accentClass}`} />
              {status.label}
            </dt>
            <dd className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
              {status.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
