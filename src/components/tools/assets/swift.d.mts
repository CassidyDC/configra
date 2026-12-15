import type { SpawnSyncOptions } from "node:child_process";

export const excluded: string[];

export function runSwift(
  program: "swift-format" | "swiftlint",
  files: readonly string[],
  fix: boolean,
  run?: (
    executable: string,
    args: string[],
    options: SpawnSyncOptions,
  ) => { status: number | null; signal?: NodeJS.Signals | null; error?: NodeJS.ErrnoException },
): number;
