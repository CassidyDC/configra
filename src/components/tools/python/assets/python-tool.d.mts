// Types for tests that import the generated helper script. Not copied into dist/.

export const environments: string[];

export const installHint: string;

export function findPython(
  root?: string,
  options?: { activated?: string | undefined; platform?: NodeJS.Platform },
): string | undefined;

export function exitCode(tool: string, status: number | null, output: string): number;

export function runTool(tool: string, args: string[]): number;

export function nodeSupported(version: string): boolean;
