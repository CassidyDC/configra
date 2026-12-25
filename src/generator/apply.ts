/**
 * Applies an approved plan: takes the per-project lock, rechecks the snapshot, records the pending-run
 * marker, writes each file through a temporary file beside it, writes ownership state last, and then
 * removes the marker.
 */

import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  writeFileSync,
  type Stats,
} from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import type { Diagnostic } from "../contracts.js";
import { normalizeProjectPath, type Snapshot } from "../platform/filesystem.js";
import { findGitRoot } from "../platform/git.js";
import type { ProcessRunner } from "../platform/process.js";
import { configPath, configraDirectory, runDirectory, statePath } from "../constants.js";
import { pendingRun, readPendingRuns, serializePendingRuns } from "./pending.js";
import type { FileWrite } from "./plan/index.js";
import type { OwnershipState } from "../schemas/state.js";

/**
 * Where the lock and the pending-run marker live for one project.
 */
export interface RunFiles {
  directory: string;
  lock: string;
  marker: string;

  /** Project-relative directories the run files create inside the project, when there is no Git directory. */
  projectDirectories: string[];
}

/**
 * Test hooks that run at each write boundary. A throwing hook stands in for a failed write.
 */
export interface ApplyHooks {
  beforeWrite?: (path: string) => void;
  afterPlanCheck?: () => void;
}

export interface ApplyResult {
  ok: boolean;
  written: string[];
  diagnostics: Diagnostic[];
}

/**
 * Resolves the lock and marker locations: under `configra/` in the Git directory, or in `.configra/tmp/`
 * when the project isn't in a Git repository.
 */
export function runFiles(root: string, runner: ProcessRunner): RunFiles {
  const gitRoot = findGitRoot(root);

  if (gitRoot !== undefined) {
    const result = runner.run("git", ["rev-parse", "--git-path", "configra"], root);
    const output = result.stdout.trim();

    if (!result.error && result.status === 0 && output !== "") {
      const gitPath = resolve(root, output);
      // One Git directory can hold several projects, so key the files by the project's path in the repository.
      const key = createHash("sha256")
        .update(relative(gitRoot, root).split(sep).join("/") || ".")
        .digest("hex")
        .slice(0, 12);

      return {
        directory: gitPath,
        lock: join(gitPath, `${key}.lock`),
        marker: join(gitPath, `${key}.pending.json`),
        projectDirectories: [],
      };
    }
  }

  const directory = join(root, runDirectory);

  return {
    directory,
    lock: join(directory, "run.lock"),
    marker: join(directory, "pending.json"),
    projectDirectories: [configraDirectory, runDirectory],
  };
}

/**
 * Returns whether a process with the given ID is running on this machine.
 */
function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);

    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** How many times this process holds each lock, so a workflow can hold it across the steps that take it. */
const heldLocks = new Map<string, number>();

/**
 * Takes the per-project lock, replacing a lock left by a process on this machine that no longer runs. A
 * lock this process already holds is taken again, and stays until each taker releases it.
 */
export function acquireLock(files: RunFiles): Diagnostic | undefined {
  const depth = heldLocks.get(files.lock) ?? 0;

  if (depth > 0) {
    heldLocks.set(files.lock, depth + 1);

    return undefined;
  }

  const problem = createLock(files);

  if (!problem) {
    heldLocks.set(files.lock, 1);
  }

  return problem;
}

/**
 * Releases one hold on the per-project lock, and removes the lock when the last hold is released.
 */
export function releaseLock(files: RunFiles): void {
  const depth = heldLocks.get(files.lock) ?? 0;

  if (depth > 1) {
    heldLocks.set(files.lock, depth - 1);

    return;
  }

  heldLocks.delete(files.lock);
  rmSync(files.lock, { force: true });

  // Leave no empty run directory behind inside the project.
  if (files.projectDirectories.length > 0) {
    try {
      rmdirSync(files.directory);
    } catch {
      // The directory still holds a marker or other files.
    }
  }
}

/**
 * Creates a file that names this process, and returns whether it did. An existing file stays as it is.
 */
function createHolder(path: string): boolean {
  try {
    writeFileSync(path, `${JSON.stringify({ pid: process.pid, host: hostname() })}\n`, { flag: "wx" });

    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      throw error;
    }

    return false;
  }
}

/**
 * Returns whether the lock was left by a process on this machine that no longer runs. An unreadable lock is
 * treated as held.
 */
function isStale(lock: string): boolean {
  try {
    const holder = JSON.parse(readFileSync(lock, "utf8")) as { pid?: number; host?: string };

    return holder.host === hostname() && typeof holder.pid === "number" && !processAlive(holder.pid);
  } catch {
    return false;
  }
}

/**
 * Creates the lock file, replacing one left by a process on this machine that no longer runs.
 */
function createLock(files: RunFiles): Diagnostic | undefined {
  const takeover = `${files.lock}.takeover`;
  let blocking = files.lock;

  mkdirSync(files.directory, { recursive: true });

  if (createHolder(files.lock)) {
    return undefined;
  }

  if (isStale(files.lock)) {
    // Only the run that holds the takeover file deletes a stale lock, and it checks the lock again first. Another run
    // may have replaced the lock since the check above.
    if (createHolder(takeover)) {
      try {
        if (isStale(files.lock)) {
          rmSync(files.lock, { force: true });
        }

        if (createHolder(files.lock)) {
          return undefined;
        }
      } finally {
        rmSync(takeover, { force: true });
      }
    } else {
      blocking = takeover;
    }
  }

  return {
    code: "APPLY_LOCKED",
    severity: "error",
    message: `Another Configra run holds the lock for this project. Wait for it to finish, or delete ${blocking} if no run is active.`,
  };
}

/**
 * Describes an lstat result the way the snapshot records it.
 */
function kindOf(stats: Stats | undefined): "file" | "directory" | "symlink" | "missing" {
  if (!stats) {
    return "missing";
  }

  return stats.isSymbolicLink() ? "symlink" : stats.isDirectory() ? "directory" : "file";
}

/**
 * Reads lstat without throwing.
 */
function tryLstat(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch {
    return undefined;
  }
}

/**
 * Lists snapshot paths that changed after planning.
 */
function changedSincePlanning(snapshot: Snapshot, ignored: ReadonlySet<string>): string[] {
  const changed: string[] = [];

  for (const [path, entry] of snapshot.entries) {
    if (ignored.has(path)) {
      continue;
    }

    const absolute = join(snapshot.root, path);
    const stats = tryLstat(absolute);
    const kind = kindOf(stats);

    if (kind !== entry.kind) {
      changed.push(path);

      continue;
    }

    if (kind === "file" && (readFileSync(absolute, "utf8") !== entry.content || (stats!.mode & 0o777) !== entry.mode)) {
      changed.push(path);
    }
  }

  return changed.sort();
}

/**
 * Checks a target path immediately before it's written or deleted: it must stay inside the project, every
 * parent must be a real directory in the same Git repository, and the target can't be a directory or symlink.
 */
function unsafePath(root: string, path: string): string | undefined {
  if (normalizeProjectPath(path) !== path || path === ".") {
    return `${path} isn't a project-relative file path.`;
  }

  const parts = path.split("/");
  let current = root;

  for (const [index, part] of parts.entries()) {
    current = join(current, part);

    const stats = tryLstat(current);
    const last = index === parts.length - 1;

    if (!stats) {
      return undefined;
    }

    if (stats.isSymbolicLink()) {
      return `${parts.slice(0, index + 1).join("/")} is a symbolic link, so Configra won't write through it.`;
    }

    if (!last && !stats.isDirectory()) {
      return `${parts.slice(0, index + 1).join("/")} isn't a directory.`;
    }

    if (!last && tryLstat(join(current, ".git"))) {
      return `${parts.slice(0, index + 1).join("/")} is its own Git repository, so it's outside this project.`;
    }

    if (last && stats.isDirectory()) {
      return `${path} is a directory.`;
    }
  }

  return undefined;
}

/**
 * Returns an existing file's permission bits, so a replacement keeps them.
 */
function existingMode(target: string): number | undefined {
  const stats = tryLstat(target);

  return stats?.isFile() ? stats.mode & 0o777 : undefined;
}

/**
 * Removes the temporary files that a run killed between a write and its rename left beside the targets.
 * Only regular files named the way `writeAtomically` names them for one of the targets are removed.
 */
function removeLeftovers(targets: readonly string[]): void {
  const byDirectory = new Map<string, Set<string>>();

  for (const target of targets) {
    const names = byDirectory.get(dirname(target)) ?? new Set<string>();

    names.add(basename(target));
    byDirectory.set(dirname(target), names);
  }

  for (const [directory, names] of byDirectory) {
    let entries: string[];

    try {
      entries = readdirSync(directory);
    } catch {
      continue;
    }

    for (const entry of entries) {
      const match = /^\.(.+)\.[0-9a-f]{12}\.configra-tmp$/.exec(entry);

      if (match && names.has(match[1] as string) && tryLstat(join(directory, entry))?.isFile()) {
        rmSync(join(directory, entry), { force: true });
      }
    }
  }
}

/**
 * Removes the directories a deleted file leaves empty inside a Configra directory, up to that directory
 * itself, so removed tooling leaves no empty folders behind.
 */
function pruneConfigraDirectories(root: string, path: string): void {
  const parts = path.split("/");
  const start = parts.lastIndexOf(configraDirectory);

  for (let depth = parts.length - 1; start !== -1 && depth > start; depth--) {
    try {
      rmdirSync(join(root, ...parts.slice(0, depth)));
    } catch {
      // The directory still holds other files.
      return;
    }
  }
}

/**
 * Writes one file through a temporary file beside it and renames it into place.
 */
function writeAtomically(target: string, content: string, mode: number | undefined): void {
  mkdirSync(dirname(target), { recursive: true });

  const temporary = join(dirname(target), `.${basename(target)}.${randomBytes(6).toString("hex")}.configra-tmp`);

  try {
    writeFileSync(temporary, content, { flag: "wx", ...(mode !== undefined ? { mode } : {}) });

    if (mode !== undefined) {
      chmodSync(temporary, mode);
    }

    renameSync(temporary, target);
  } catch (error) {
    rmSync(temporary, { force: true });

    throw error;
  }
}

/**
 * Rewrites the ownership state on its own under the per-project lock, as after a Composer install clears
 * its pending packages.
 */
export function writeState(root: string, files: RunFiles, content: string): Diagnostic | undefined {
  const lockError = acquireLock(files);

  if (lockError) {
    return lockError;
  }

  try {
    const problem = unsafePath(resolve(root), statePath);

    if (problem) {
      return { code: "APPLY_UNSAFE_PATH", severity: "error", path: statePath, message: problem };
    }

    const target = join(resolve(root), statePath);

    writeAtomically(target, content, existingMode(target));

    return undefined;
  } catch (error) {
    return {
      code: "APPLY_WRITE_FAILED",
      severity: "error",
      path: statePath,
      message: `Writing ${statePath} failed: ${(error as Error).message}`,
    };
  } finally {
    releaseLock(files);
  }
}

/**
 * Orders writes so the saved selections come second to last and ownership state comes last.
 */
export function orderWrites(writes: readonly FileWrite[]): FileWrite[] {
  const rank = (path: string) => (path === statePath ? 2 : path === configPath ? 1 : 0);

  return [...writes].sort((a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path));
}

/**
 * Applies the plan's writes, which lead to the given ownership state. Files written before a failure stay in
 * place, and the marker stays behind so the next run knows what this one wrote. Writes that change no ownership,
 * such as the saved selections alone, have no state, and leave the marker of an earlier run as it is.
 */
export function applyWrites(
  snapshot: Snapshot,
  writes: readonly FileWrite[],
  state: OwnershipState | undefined,
  files: RunFiles,
  hooks: ApplyHooks = {},
): ApplyResult {
  const root = resolve(snapshot.root);
  const written: string[] = [];
  const lockError = acquireLock(files);

  if (lockError) {
    return { ok: false, written, diagnostics: [lockError] };
  }

  try {
    hooks.afterPlanCheck?.();

    const changed = changedSincePlanning(snapshot, new Set(files.projectDirectories));

    if (changed.length > 0) {
      return {
        ok: false,
        written,
        diagnostics: [
          {
            code: "APPLY_PROJECT_CHANGED",
            severity: "error",
            path: changed[0] as string,
            message: `The project changed after Configra planned this run (${changed.join(", ")}). Run the command again to plan against the current files.`,
          },
        ],
      };
    }

    const ordered = orderWrites(writes);

    // Check every target before the first write, so an unsafe path stops the run before anything changes.
    for (const write of ordered) {
      const problem = unsafePath(root, write.path);

      if (problem) {
        return {
          ok: false,
          written,
          diagnostics: [{ code: "APPLY_UNSAFE_PATH", severity: "error", path: write.path, message: problem }],
        };
      }
    }

    // A killed run can leave temporary files beside its targets. The safe paths are checked above.
    const leftovers = [...new Set([...ordered.map((write) => write.path), configPath, statePath])]
      .filter((path) => unsafePath(root, path) === undefined)
      .map((path) => join(root, path));

    removeLeftovers([...leftovers, files.marker]);

    if (state && ordered.length > 0) {
      // An earlier run that didn't finish stays recorded until this one does.
      const runs = [...(readPendingRuns(files.marker) ?? []), pendingRun(ordered, state, snapshot)];

      writeAtomically(files.marker, serializePendingRuns(runs), undefined);
    }

    for (const write of ordered) {
      const problem = unsafePath(root, write.path);

      if (problem) {
        return {
          ok: false,
          written,
          diagnostics: [{ code: "APPLY_UNSAFE_PATH", severity: "error", path: write.path, message: problem }],
        };
      }

      hooks.beforeWrite?.(write.path);

      const target = join(root, write.path);

      if (write.content === null) {
        rmSync(target, { force: true });
        pruneConfigraDirectories(root, write.path);
      } else {
        writeAtomically(target, write.content, write.mode ?? existingMode(target));
      }

      written.push(write.path);
    }

    if (state) {
      rmSync(files.marker, { force: true });
    }

    return { ok: true, written, diagnostics: [] };
  } catch (error) {
    return {
      ok: false,
      written,
      diagnostics: [
        {
          code: "APPLY_WRITE_FAILED",
          severity: "error",
          message: `Writing files failed: ${(error as Error).message}`,
        },
      ],
    };
  } finally {
    releaseLock(files);
  }
}
