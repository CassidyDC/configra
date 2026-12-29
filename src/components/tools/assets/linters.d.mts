import type { SpawnSyncOptions } from "node:child_process";

type Program = "shellcheck" | "shfmt" | "sqlfluff" | "hadolint" | "psscriptanalyzer";

export const excluded: string[];

export function isDockerfile(path: string): boolean;

export function covers(program: Program, path: string): boolean;

export function runLinter(
  program: Program,
  files: readonly string[],
  settings?: { fix?: boolean; options?: readonly string[] },
  run?: (
    executable: string,
    args: string[],
    options: SpawnSyncOptions,
  ) => { status: number | null; error?: NodeJS.ErrnoException },
): number;
