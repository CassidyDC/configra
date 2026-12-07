import { join } from "node:path";
import { diskReader, type ProjectReader } from "./project.js";

/**
 * Returns the nearest directory at or above `start` that contains `.git`, or undefined outside a repository.
 */
export function findGitRoot(start: string, reader: ProjectReader = diskReader): string | undefined {
  return reader.findUp(start, ".git");
}

/**
 * Returns whether a directory is the root of its own Git repository or worktree.
 */
export function isGitBoundary(directory: string, reader: ProjectReader = diskReader): boolean {
  return reader.entry(join(directory, ".git")).kind !== "missing";
}
