import type { SpawnSyncOptions } from "node:child_process";

export const excluded: string[];

export function isExcluded(path: string, entries: readonly string[]): boolean;

export function collectFiles(paths: readonly string[], entries: readonly string[], root?: string): string[];

export function batches(files: readonly string[], limit?: number): string[][];

export function gofmt(
  files: readonly string[],
  write: boolean,
  run?: (
    executable: string,
    args: string[],
    options: SpawnSyncOptions,
  ) => { status: number | null; stdout: string; error?: NodeJS.ErrnoException },
): number;

export function nodeSupported(version: string): boolean;
