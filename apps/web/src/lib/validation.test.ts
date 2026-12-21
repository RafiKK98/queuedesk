import { describe, expect, it } from "vitest";
import { createJobSchema, jobIdSchema, validationDetails } from "@/lib/validation";

describe("jobIdSchema", () => {
  it("accepts a valid UUID", () => {
    expect(jobIdSchema.safeParse("6f9619ff-8b86-4d01-b42d-00cf4fc964ff").success).toBe(true);
  });

  it("rejects a non-UUID value", () => {
    const result = jobIdSchema.safeParse("not-a-uuid");
    expect(result.success).toBe(false);
  });
});

describe("createJobSchema", () => {
  it("accepts valid input and trims the report name", () => {
    const result = createJobSchema.safeParse({
      name: "  Monthly sales summary  ",
      options: { recordCount: 250 },
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("Monthly sales summary");
      expect(result.data.options.recordCount).toBe(250);
    }
  });

  it.each(["transient", "permanent"] as const)(
    "accepts the optional %s failure simulation mode",
    (simulateFailure) => {
      const result = createJobSchema.safeParse({
        name: "Failure simulation",
        options: { recordCount: 10, simulateFailure },
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.options.simulateFailure).toBe(simulateFailure);
      }
    },
  );

  it.each([
    ["empty name", { name: "", options: { recordCount: 10 } }],
    ["whitespace name", { name: "   ", options: { recordCount: 10 } }],
    ["name over 100 characters", { name: "a".repeat(101), options: { recordCount: 10 } }],
    ["missing options", { name: "Summary" }],
    ["zero record count", { name: "Summary", options: { recordCount: 0 } }],
    ["negative record count", { name: "Summary", options: { recordCount: -1 } }],
    ["fractional record count", { name: "Summary", options: { recordCount: 1.5 } }],
    ["record count over limit", { name: "Summary", options: { recordCount: 10001 } }],
    ["string record count", { name: "Summary", options: { recordCount: "250" } }],
    [
      "invalid failure simulation",
      { name: "Summary", options: { recordCount: 10, simulateFailure: "always" } },
    ],
    ["extra top-level field", { name: "Summary", options: { recordCount: 10 }, extra: true }],
    ["extra option field", { name: "Summary", options: { recordCount: 10, unsupported: true } }],
  ])("rejects %s", (_label, payload) => {
    const result = createJobSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it("maps validation issues to field names", () => {
    const result = createJobSchema.safeParse({
      name: "",
      options: { recordCount: 0 },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      const details = validationDetails(result.error);
      expect(details.name).toContain("Report name is required.");
      expect(details["options.recordCount"]).toContain("Record count must be at least 1.");
    }
  });
});
