import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { acquireLock, releaseLock, runFiles } from "../../../src/generator/apply.js";
import { fakeRunner, tempProject } from "../../helpers.js";

/** A process ID that no process has. */
const gone = 2 ** 22 + 12_345;

const holder = (pid: number) => `${JSON.stringify({ pid, host: hostname() })}\n`;

/**
 * Returns the run files of a project whose last run left its lock behind.
 */
function crashedRun() {
  const files = runFiles(tempProject(), fakeRunner);

  mkdirSync(files.directory, { recursive: true });
  writeFileSync(files.lock, holder(gone));

  return files;
}

describe("taking over a lock that a crashed run left", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("takes it, and leaves nothing behind once it's released", () => {
    const files = crashedRun();

    expect(acquireLock(files)).toBeUndefined();
    expect(readFileSync(files.lock, "utf8")).toBe(holder(process.pid));
    releaseLock(files);
    expect(existsSync(files.directory)).toBe(false);
  });

  it("leaves the lock of a run that took it over first", () => {
    const files = crashedRun();
    const kill = process.kill.bind(process);

    // The other run takes the lock right after this one finds that its holder is gone.
    vi.spyOn(process, "kill").mockImplementation((pid, signal) => {
      if (pid === gone) {
        writeFileSync(files.lock, holder(process.ppid));
      }

      return kill(pid, signal);
    });

    expect(acquireLock(files)).toMatchObject({ code: "APPLY_LOCKED" });
    expect(readFileSync(files.lock, "utf8")).toBe(holder(process.ppid));
  });

  it("waits for a run that is taking it over", () => {
    const files = crashedRun();
    const takeover = `${files.lock}.takeover`;

    writeFileSync(takeover, "");

    expect(acquireLock(files)).toMatchObject({
      code: "APPLY_LOCKED",
      message: expect.stringContaining(`delete ${takeover} if`) as string,
    });
    expect(readFileSync(files.lock, "utf8")).toBe(holder(gone));
  });
});
