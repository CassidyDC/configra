/**
 * Runs Configra and the generated scripts in an installed consumer project.
 */

import spawn from "cross-spawn";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import { run } from "../../src/cli/main.js";
import type { OutputDocument } from "../../src/cli/output/document.js";
import { systemRunner } from "../../src/platform/process.js";
import { writeFiles } from "../helpers.js";

export interface Outcome {
  status: number | null;
  output: string;
}

/**
 * Runs a command without a shell and returns its status and output. Vitest sets `NODE_ENV` to `test`, which
 * a developer's shell doesn't and which turns a production build into a development one.
 */
export function exec(root: string, command: string, ...args: string[]): Outcome {
  const { NODE_ENV: _nodeEnv, ...env } = process.env;
  const result = spawn.sync(command, args, { cwd: root, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/**
 * Runs a command and expects it to pass.
 */
export function expectPass(root: string, command: string, ...args: string[]): void {
  const result = exec(root, command, ...args);

  expect(result.status, `${[command, ...args].join(" ")}: ${result.output}`).toBe(0);
}

/**
 * Runs each npm script and expects it to pass.
 */
export function expectScriptsPass(root: string, scripts: readonly string[] = ["lint", "format:check"]): void {
  for (const script of scripts) {
    expectPass(root, "npm", "run", script);
  }
}

/**
 * Writes each file in turn, expects its script to fail with the given text in the output, and removes it.
 */
export function expectFailures(
  root: string,
  failures: ReadonlyArray<[script: string, path: string, content: string, text: string]>,
): void {
  for (const [script, path, content, text] of failures) {
    writeFiles(root, { [path]: content });

    const result = exec(root, "npm", "run", script);

    expect(result.status, `${script} with ${path}: ${result.output}`).not.toBe(0);
    expect(result.output, `${script} with ${path}`).toContain(text);
    rmSync(join(root, path));
  }
}

/**
 * Runs Configra in-process with real executables and expects it to succeed.
 */
export async function configra(root: string, ...argv: string[]): Promise<OutputDocument> {
  let stdout = "";

  await run([...argv, "--json"], {
    stdout: (text) => (stdout += text),
    stderr: () => undefined,
    cwd: root,
    stdinIsTTY: false,
    stdoutIsTTY: false,
    env: {},
    runner: systemRunner,
  });

  const document = JSON.parse(stdout) as OutputDocument;

  expect(document.exitCode, JSON.stringify([document.diagnostics, document.conflicts, document.phases])).toBe(0);

  return document;
}
