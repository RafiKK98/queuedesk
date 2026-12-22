export function JobsEmptyState() {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center sm:py-16">
      <div
        aria-hidden="true"
        className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-6 w-6"
        >
          <path d="M4 7h16" />
          <path d="M4 12h16" />
          <path d="M4 17h10" />
        </svg>
      </div>
      <h3 className="mt-4 text-sm font-semibold text-slate-950">No jobs yet</h3>
      <p className="mt-1 max-w-sm text-sm leading-6 text-slate-500">
        Submit a report job above to queue it for background processing. Live status updates will
        appear here automatically.
      </p>
    </div>
  );
}
