export function AppHeader() {
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <div
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-sm font-semibold tracking-wide text-white shadow-sm"
          >
            QD
          </div>
          <div>
            <p className="text-lg font-semibold tracking-tight text-slate-950">QueueDesk</p>
            <p className="text-sm text-slate-500">Asynchronous job processing dashboard</p>
          </div>
        </div>

        <p className="max-w-sm text-sm leading-5 text-slate-500 sm:text-right">
          Submit report jobs, follow their progress, and inspect completed results.
        </p>
      </div>
    </header>
  );
}
