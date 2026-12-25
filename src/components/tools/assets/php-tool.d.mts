// Types for tests that import the generated helper script. Not copied into dist/.

export function binDirectory(root?: string): string;

export function exitCode(tool: string, status: number | null, major?: number): number;

export function isEmptyRun(
  tool: string,
  args: readonly string[],
  output: string,
  settings?: { paths: string[]; excluded: string[] },
  root?: string,
): boolean;

export function phpcsMajor(root?: string): number | undefined;

export function runTool(tool: string, args: string[]): number;

export function nodeSupported(version: string): boolean;

export function toolArgs(args: string[]): string[];
