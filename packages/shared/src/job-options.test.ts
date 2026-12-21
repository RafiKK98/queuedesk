import { describe, expect, it } from "vitest";
import {
  isJobFailureSimulationMode,
  JOB_FAILURE_SIMULATION_MODES,
  type JobInput,
} from "./job-options";

describe("job failure simulation options", () => {
  it("exposes transient and permanent simulation modes", () => {
    expect(JOB_FAILURE_SIMULATION_MODES).toEqual(["transient", "permanent"]);
  });

  it("recognizes only supported simulation modes", () => {
    expect(isJobFailureSimulationMode("transient")).toBe(true);
    expect(isJobFailureSimulationMode("permanent")).toBe(true);
    expect(isJobFailureSimulationMode("sometimes")).toBe(false);
    expect(isJobFailureSimulationMode(undefined)).toBe(false);
  });

  it("keeps failure simulation optional in job input", () => {
    const input: JobInput = { recordCount: 10 };
    expect(input.simulateFailure).toBeUndefined();
  });
});
