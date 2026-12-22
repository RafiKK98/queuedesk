"use client";

import type { JobFailureSimulationMode } from "@queuedesk/shared/job-options";
import { type FormEvent, useState } from "react";
import { ApiClientError, createJob, getErrorMessage } from "@/lib/jobs-api";
import type { JobDto } from "@/lib/job-types";

const DEFAULT_RECORD_COUNT = "250";

type FieldErrors = {
  name?: string;
  recordCount?: string;
  simulateFailure?: string;
};

export function JobForm({ onCreated }: { onCreated: (job: JobDto) => void }) {
  const [name, setName] = useState("");
  const [recordCount, setRecordCount] = useState(DEFAULT_RECORD_COUNT);
  const [simulateFailure, setSimulateFailure] = useState<"" | JobFailureSimulationMode>("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function validate(): FieldErrors {
    const errors: FieldErrors = {};
    const trimmedName = name.trim();
    const parsedRecordCount = Number(recordCount);

    if (!trimmedName) {
      errors.name = "Report name is required.";
    } else if (trimmedName.length > 100) {
      errors.name = "Report name must be 100 characters or fewer.";
    }

    if (
      !recordCount.trim() ||
      !Number.isInteger(parsedRecordCount) ||
      parsedRecordCount < 1 ||
      parsedRecordCount > 10000
    ) {
      errors.recordCount = "Enter a whole number between 1 and 10,000.";
    }

    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSuccessMessage(null);

    const errors = validate();
    setFieldErrors(errors);

    if (Object.keys(errors).length > 0) {
      return;
    }

    setIsSubmitting(true);

    try {
      const job = await createJob({
        name: name.trim(),
        options: {
          recordCount: Number(recordCount),
          ...(simulateFailure ? { simulateFailure } : {}),
        },
      });

      setName("");
      setRecordCount(DEFAULT_RECORD_COUNT);
      setSimulateFailure("");
      setFieldErrors({});
      setSuccessMessage("Job queued for background processing.");
      onCreated(job);
    } catch (error) {
      if (error instanceof ApiClientError && error.details) {
        setFieldErrors({
          name: error.details.name?.[0],
          recordCount: error.details["options.recordCount"]?.[0] ?? error.details.options?.[0],
          simulateFailure: error.details["options.simulateFailure"]?.[0],
        });
      }

      setFormError(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="submit-job-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
    >
      <div>
        <h2 id="submit-job-heading" className="text-base font-semibold text-slate-950">
          Submit a report job
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Create a job record and queue it for background report processing.
        </p>
      </div>

      <form
        aria-busy={isSubmitting}
        className="mt-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:items-start"
        onSubmit={handleSubmit}
        noValidate
      >
        <div>
          <label htmlFor="job-name" className="block text-sm font-medium text-slate-700">
            Report name
          </label>
          <input
            id="job-name"
            name="name"
            type="text"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setFieldErrors((previous) => ({ ...previous, name: undefined }));
              setFormError(null);
              setSuccessMessage(null);
            }}
            maxLength={100}
            autoComplete="off"
            required
            placeholder="Monthly sales summary"
            aria-invalid={Boolean(fieldErrors.name)}
            aria-describedby={fieldErrors.name ? "job-name-error" : undefined}
            className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 shadow-sm outline-none transition-colors placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 aria-[invalid=true]:border-rose-400"
          />
          {fieldErrors.name ? (
            <p id="job-name-error" className="mt-1.5 text-sm text-rose-600">
              {fieldErrors.name}
            </p>
          ) : null}
        </div>

        <div>
          <label htmlFor="job-record-count" className="block text-sm font-medium text-slate-700">
            Record count
          </label>
          <input
            id="job-record-count"
            name="recordCount"
            type="number"
            inputMode="numeric"
            min={1}
            max={10000}
            step={1}
            autoComplete="off"
            required
            value={recordCount}
            onChange={(event) => {
              setRecordCount(event.target.value);
              setFieldErrors((previous) => ({ ...previous, recordCount: undefined }));
              setFormError(null);
              setSuccessMessage(null);
            }}
            aria-invalid={Boolean(fieldErrors.recordCount)}
            aria-describedby={
              fieldErrors.recordCount ? "job-record-count-error" : "job-record-count-help"
            }
            className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 shadow-sm outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 aria-[invalid=true]:border-rose-400"
          />
          {fieldErrors.recordCount ? (
            <p id="job-record-count-error" className="mt-1.5 text-sm text-rose-600">
              {fieldErrors.recordCount}
            </p>
          ) : (
            <p id="job-record-count-help" className="mt-1.5 text-xs text-slate-500">
              1–10,000 records.
            </p>
          )}
        </div>

        <div className="sm:pt-6">
          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex w-full items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          >
            {isSubmitting ? "Submitting..." : "Submit job"}
          </button>
        </div>

        <div className="sm:col-span-3">
          <label
            htmlFor="job-failure-simulation"
            className="block text-sm font-medium text-slate-700"
          >
            Failure simulation (optional)
          </label>
          <select
            id="job-failure-simulation"
            name="simulateFailure"
            value={simulateFailure}
            onChange={(event) => {
              setSimulateFailure(event.target.value as "" | JobFailureSimulationMode);
              setFieldErrors((previous) => ({ ...previous, simulateFailure: undefined }));
              setFormError(null);
              setSuccessMessage(null);
            }}
            aria-invalid={Boolean(fieldErrors.simulateFailure)}
            aria-describedby={
              fieldErrors.simulateFailure
                ? "job-failure-simulation-error"
                : "job-failure-simulation-help"
            }
            className="mt-1.5 block w-full max-w-sm rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 shadow-sm outline-none transition-colors focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 aria-[invalid=true]:border-rose-400"
          >
            <option value="">None — process normally</option>
            <option value="transient">Transient — fail once, then succeed on retry</option>
            <option value="permanent">Permanent — fail every attempt until the retry limit</option>
          </select>
          {fieldErrors.simulateFailure ? (
            <p id="job-failure-simulation-error" className="mt-1.5 text-sm text-rose-600">
              {fieldErrors.simulateFailure}
            </p>
          ) : (
            <p id="job-failure-simulation-help" className="mt-1.5 text-xs text-slate-500">
              For exercising retries, attempt limits, and the dead-letter queue in development.
            </p>
          )}
        </div>
      </form>

      {formError ? (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {formError}
        </p>
      ) : null}

      {successMessage ? (
        <p
          role="status"
          className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700"
        >
          {successMessage}
        </p>
      ) : null}
    </section>
  );
}
