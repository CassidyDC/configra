import type { SpawnSyncOptions } from "node:child_process";

export function cargo(
  args: readonly string[],
  run?: (
    executable: string,
    args: string[],
    options: SpawnSyncOptions,
  ) => { status: number | null; error?: NodeJS.ErrnoException },
): number;

export function nodeSupported(version: string): boolean;
