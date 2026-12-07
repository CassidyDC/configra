// Types for tests that import the generated helper script. Not copied into dist/.

export function binDirectory(root?: string): string;

export function exitCode(tool: string, status: number | null, output: string, major?: number): number;

export function phpcsMajor(root?: string): number | undefined;

export function runTool(tool: string, args: string[]): number;

export function nodeSupported(version: string): boolean;

export function toolArgs(args: string[]): string[];
