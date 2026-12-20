import { AppHeader } from "@/components/app-header";
import { JobsEmptyState } from "@/components/jobs-empty-state";
import { StatusOverview } from "@/components/status-overview";

export default function Home() {
  return (
    <div className="min-h-screen">
      <AppHeader />
      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
        <div className="space-y-8">
          <section className="flex flex-col gap-2">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-blue-700">
              Dashboard
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
              Report job overview
            </h1>
            <p className="max-w-2xl text-sm leading-6 text-slate-600">
              Track asynchronous report jobs from submission through processing and inspect the
              result when work is complete.
            </p>
          </section>

          <StatusOverview />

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
                All jobs
              </span>
            </div>

            <JobsEmptyState />
          </section>
        </div>
      </main>
    </div>
  );
}
