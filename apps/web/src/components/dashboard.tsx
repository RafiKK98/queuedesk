"use client";

import { useEffect, useState } from "react";
import { JobDetailPanel } from "@/components/job-detail-panel";
import { JobForm } from "@/components/job-form";
import { JobList } from "@/components/job-list";
import { StatusOverview } from "@/components/status-overview";
import { getErrorMessage, listJobs } from "@/lib/jobs-api";
import type { JobDto, JobStatusCounts } from "@/lib/job-types";

const POLL_INTERVAL_MS = 3000;

function countJobs(jobs: JobDto[] | null): JobStatusCounts | null {
  if (!jobs) {
    return null;
  }

  const counts: JobStatusCounts = {
    PENDING: 0,
    PROCESSING: 0,
    COMPLETED: 0,
    FAILED: 0,
  };

  for (const job of jobs) {
    counts[job.status] += 1;
  }

  return counts;
}

export function Dashboard() {
  const [jobs, setJobs] = useState<JobDto[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let active = true;

    listJobs()
      .then((nextJobs) => {
        if (active) {
          setJobs(nextJobs);
          setListError(null);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setListError(getErrorMessage(error));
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
  }, [reloadToken]);

  const hasActiveJobs =
    jobs?.some((job) => job.status === "PENDING" || job.status === "PROCESSING") ?? false;

  useEffect(() => {
    if (!hasActiveJobs) {
      return;
    }

    let active = true;

    const timer = window.setInterval(() => {
      listJobs()
        .then((nextJobs) => {
          if (active) {
            setJobs(nextJobs);
            setListError(null);
          }
        })
        .catch((error: unknown) => {
          if (active) {
            setListError(getErrorMessage(error));
          }
        });
    }, POLL_INTERVAL_MS);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [hasActiveJobs]);

  const counts = countJobs(jobs);

  function handleCreated(job: JobDto) {
    setJobs((previous) =>
      previous ? [job, ...previous.filter((item) => item.id !== job.id)] : [job],
    );
    setListError(null);
    setSelectedJobId(job.id);
  }

  function handleRetry() {
    if (jobs === null) {
      setLoading(true);
    }

    setReloadToken((current) => current + 1);
  }

  return (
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
            Submit report jobs, follow their status, and inspect job details. Jobs are stored in
            PostgreSQL, queued in RabbitMQ, and processed by a background worker.
          </p>
        </section>

        <StatusOverview counts={counts} />

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
          <div className="space-y-6">
            <JobForm onCreated={handleCreated} />
            <JobList
              jobs={jobs}
              loading={loading}
              error={listError}
              selectedJobId={selectedJobId}
              onRetry={handleRetry}
              onSelect={setSelectedJobId}
            />
          </div>

          <JobDetailPanel
            key={selectedJobId ?? "none"}
            jobId={selectedJobId}
            onClear={() => setSelectedJobId(null)}
          />
        </div>
      </div>
    </main>
  );
}
