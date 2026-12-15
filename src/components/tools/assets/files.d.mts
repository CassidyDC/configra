export function isExcluded(path: string, entries: readonly string[]): boolean;

export function collectFiles(
  paths: readonly string[],
  entries: readonly string[],
  covers: (path: string) => boolean,
  root?: string,
): string[];

export function batches(files: readonly string[], baseLength: number, limit?: number): string[][];

export function nodeSupported(version: string): boolean;

export function pathArguments(args: readonly string[]): string[];
