import { describe, expect, it } from "vitest";
import { generateSampleReport } from "./report";

describe("generateSampleReport", () => {
  it("generates a deterministic report for the requested record count", () => {
    const first = generateSampleReport({
      name: "Monthly sales summary",
      input: { recordCount: 5 },
    });
    const second = generateSampleReport({
      name: "Monthly sales summary",
      input: { recordCount: 5 },
    });

    expect(first).toEqual(second);
    expect(first).toMatchObject({
      reportName: "Monthly sales summary",
      recordCount: 5,
      currency: "USD",
    });
    expect(first.records).toHaveLength(5);
    expect(first.records.map((record) => record.id)).toEqual([1, 2, 3, 4, 5]);
    expect(first.summary.totalAmount).toBe(
      first.records.reduce((total, record) => total + record.amount, 0),
    );
    expect(first.summary.largestAmount).toBe(
      Math.max(...first.records.map((record) => record.amount)),
    );
  });

  it("scales the report to larger record counts", () => {
    const report = generateSampleReport({
      name: "Large report",
      input: { recordCount: 250 },
    });

    expect(report.recordCount).toBe(250);
    expect(report.records).toHaveLength(250);
    expect(report.summary.totalAmount).toBeGreaterThan(0);
  });

  it.each([
    ["missing input", undefined],
    ["missing record count", { options: {} }],
    ["zero record count", { recordCount: 0 }],
    ["negative record count", { recordCount: -5 }],
    ["fractional record count", { recordCount: 1.5 }],
    ["over limit", { recordCount: 10001 }],
  ])("rejects invalid job input: %s", (_label, input) => {
    expect(() => generateSampleReport({ name: "Invalid report", input })).toThrow(/Job input/);
  });
});
