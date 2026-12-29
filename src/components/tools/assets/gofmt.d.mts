import type { SpawnSyncOptions } from "node:child_process";

export const excluded: string[];

export function isGoFile(path: string): boolean;

export function gofmt(
  files: readonly string[],
  write: boolean,
  run?: (
    executable: string,
    args: string[],
    options: SpawnSyncOptions,
  ) => { status: number | null; stdout: string; error?: NodeJS.ErrnoException },
): number;
