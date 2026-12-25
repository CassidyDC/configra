// Types for tests that import the generated helper script. Not copied into dist/.

export function withoutIgnored(files: readonly string[], cwd?: string): string[];

export function literalArguments(tool: string, args: readonly string[]): string[];

export function findCommand(tool: string, start?: string): string | undefined;

export function runTool(tool: string, args: readonly string[]): number;

export function nodeSupported(version: string): boolean;
