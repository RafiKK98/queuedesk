const CATEGORIES = ["Sales", "Operations", "Marketing", "Support"] as const;
const MIN_RECORD_COUNT = 1;
const MAX_RECORD_COUNT = 10000;

export type SampleReportRecord = {
  id: number;
  label: string;
  category: (typeof CATEGORIES)[number];
  amount: number;
};

export type SampleReport = {
  reportName: string;
  recordCount: number;
  currency: "USD";
  summary: {
    totalAmount: number;
    averageAmount: number;
    largestAmount: number;
  };
  records: SampleReportRecord[];
};

type ReportJob = {
  name: string;
  input: unknown;
};

function readRecordCount(input: unknown): number {
  if (typeof input !== "object" || input === null || !("recordCount" in input)) {
    throw new Error("Job input is missing recordCount.");
  }

  const recordCount = (input as { recordCount?: unknown }).recordCount;

  if (
    typeof recordCount !== "number" ||
    !Number.isInteger(recordCount) ||
    recordCount < MIN_RECORD_COUNT ||
    recordCount > MAX_RECORD_COUNT
  ) {
    throw new Error("Job input recordCount is invalid.");
  }

  return recordCount;
}

export function generateSampleReport(job: ReportJob): SampleReport {
  const recordCount = readRecordCount(job.input);
  const records: SampleReportRecord[] = [];
  let totalCents = 0;
  let largestCents = 0;

  for (let index = 0; index < recordCount; index += 1) {
    const amountCents = 1000 + ((index * 137) % 9000);
    totalCents += amountCents;
    largestCents = Math.max(largestCents, amountCents);
    records.push({
      id: index + 1,
      label: `Record ${index + 1}`,
      category: CATEGORIES[index % CATEGORIES.length],
      amount: amountCents / 100,
    });
  }

  return {
    reportName: job.name,
    recordCount,
    currency: "USD",
    summary: {
      totalAmount: totalCents / 100,
      averageAmount: Math.round(totalCents / recordCount) / 100,
      largestAmount: largestCents / 100,
    },
    records,
  };
}
