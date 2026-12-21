export const JOB_FAILURE_SIMULATION_MODES = ["transient", "permanent"] as const;

export type JobFailureSimulationMode = (typeof JOB_FAILURE_SIMULATION_MODES)[number];

export type JobInput = {
  recordCount: number;
  simulateFailure?: JobFailureSimulationMode;
};

export function isJobFailureSimulationMode(value: unknown): value is JobFailureSimulationMode {
  return (
    typeof value === "string" && (JOB_FAILURE_SIMULATION_MODES as readonly string[]).includes(value)
  );
}
