import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startWorkerHeartbeat } from "./health";
import type { WorkerLogger } from "./logger";

function createTestLogger(): WorkerLogger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

describe("startWorkerHeartbeat", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "queuedesk-worker-health-"));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it("does nothing when no health file is configured", () => {
    const logger = createTestLogger();
    const stop = startWorkerHeartbeat(logger, undefined);

    expect(() => stop()).not.toThrow();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("writes an initial heartbeat and removes the file on stop", () => {
    const logger = createTestLogger();
    const healthFile = join(tempDir, "nested", "worker-healthy");

    const stop = startWorkerHeartbeat(logger, healthFile);

    expect(existsSync(healthFile)).toBe(true);
    expect(readFileSync(healthFile, "utf8")).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/));

    stop();

    expect(existsSync(healthFile)).toBe(false);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
