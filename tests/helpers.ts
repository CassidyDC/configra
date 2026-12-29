import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { Value } from "typebox/value";
import { afterEach, expect } from "vitest";
import { run } from "../src/cli/main.js";
import type { OutputDocument } from "../src/cli/output/document.js";
import { canceled, type Canceled, type Prompter } from "../src/cli/prompts/prompter.js";
import { minimums } from "../src/constants.js";
import { outputSchema, versionSchema } from "../src/schemas/output.js";
import { systemRunner, type ProcessRunner } from "../src/platform/process.js";

const created: string[] = [];

// An activated Python environment on the developer's machine would change what a run finds.
delete process.env.VIRTUAL_ENV;

afterEach(() => {
  // Retry because Git can still be writing in the background, such as for automatic maintenance after a commit.
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

/**
 * Creates a temporary directory with the given files, removed after the test.
 */
export function tempProject(files: Record<string, string> = {}, name = "project"): string {
  const parent = mkdtempSync(join(tmpdir(), "configra-test-"));
  const root = join(parent, name);

  created.push(parent);
  mkdirSync(root, { recursive: true });
  writeFiles(root, files);

  return root;
}

/**
 * Writes files relative to a root, creating directories as needed.
 */
export function writeFiles(root: string, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

/**
 * A process runner that reports fixed versions for version probes and runs other Git commands for real.
 */
export const fakeRunner: ProcessRunner = {
  run: (executable, args, cwd) => {
    if (executable === "git" && !args.includes("--version")) {
      return systemRunner.run(executable, args, cwd);
    }

    // The check after a Composer install that PHP_CodeSniffer registered the WordPress standard.
    if (executable === "php" && args.includes("-i")) {
      return {
        status: 0,
        stdout: "The installed coding standards are PSR12, WordPress and WordPress-Core",
        stderr: "",
      };
    }

    const versions: Record<string, string> = {
      npm: "11.6.0",
      git: "git version 2.50.0",
      php: "8.3.0",
      composer: "Composer version 2.8.0",
      uv: "uv 0.13.15",
      go: "go version go1.27.5 linux/arm64",
      cargo: args.includes("fmt") ? "rustfmt 1.11.0-stable (20ddd01716 2026-11-25)" : "clippy 0.1.100 (20ddd01716)",
      xcrun: "6.4.4",
      xcodebuild: "Xcode 26.4\nBuild version 17E190",
      swiftlint: "0.63.2",
      shellcheck: "ShellCheck - shell script analysis tool\nversion: 0.12.0\nlicense: GNU General Public License",
      shfmt: "v3.15.0",
      sqlfluff: "sqlfluff, version 4.6.0",
      hadolint: "Haskell Dockerfile Linter 2.16.1",
      pwsh: "1.25.0",
    };

    const version = versions[executable];

    return version
      ? { status: 0, stdout: version, stderr: "" }
      : { status: null, stdout: "", stderr: "", error: new Error("ENOENT") };
  },
  stream: (executable) => ({ status: null, error: new Error(`${executable} doesn't run in offline tests`) }),
};

/**
 * Records the streamed commands a run makes and answers them with the given exit codes in order.
 */
export function recordingRunner(statuses: number[] = []): ProcessRunner & { calls: string[] } {
  const calls: string[] = [];

  return {
    calls,
    run: fakeRunner.run,
    stream: (executable, args) => {
      calls.push([executable, ...args].join(" "));

      return { status: statuses.shift() ?? 0 };
    },
  };
}

/**
 * Records each streamed command with the directory it ran in, relative to the project, and returns the
 * given statuses in order, then 0.
 */
export function directoryRunner(root: string, statuses: number[] = []): ProcessRunner & { calls: string[] } {
  const calls: string[] = [];

  return {
    calls,
    run: fakeRunner.run,
    stream: (executable, args, cwd) => {
      calls.push(`${relative(root, cwd).replaceAll("\\", "/") || "."}: ${[executable, ...args].join(" ")}`);

      return { status: statuses.shift() ?? 0 };
    },
  };
}

/**
 * Parses the one JSON document a `--json` run prints and checks it against the published output schema,
 * so every document the tests produce follows the contract.
 */
export function parseDocument(stdout: string): OutputDocument {
  const document = JSON.parse(stdout) as unknown;
  const errors = [...Value.Errors(outputSchema, document)].map((error) => `${error.instancePath} ${error.message}`);

  expect(errors, "The JSON document doesn't match the output schema").toEqual([]);

  return document as OutputDocument;
}

/**
 * Returns a dry run's document as the committed fixtures hold it: without the discovery report, and with the
 * lowest supported Node.js as the version found and a virtual environment's Python where macOS and Linux keep it,
 * so every machine writes the same files.
 */
export function fixtureDocument(document: OutputDocument): OutputDocument {
  const { discovery: _discovery, ...planned } = document;

  return {
    ...planned,
    prerequisites: planned.prerequisites.map((prerequisite) =>
      prerequisite.name === "node" ? { ...prerequisite, found: minimums.node, status: "ok" } : prerequisite,
    ),
    commands: planned.commands.map((command) => ({
      ...command,
      executable: command.executable.replace("/Scripts/python.exe", "/bin/python"),
    })),
  };
}

/**
 * Parses the document `--version --json` prints and checks it against the published version schema.
 */
export function parseVersionDocument(stdout: string): unknown {
  const document = JSON.parse(stdout) as unknown;
  const errors = [...Value.Errors(versionSchema, document)].map((error) => `${error.instancePath} ${error.message}`);

  expect(errors, "The JSON document doesn't match the version schema").toEqual([]);

  return document;
}

export interface CliRun {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * Answers a prompt with its initial value: the preselected choice, the preselected items, or yes.
 */
export const accept: unique symbol = Symbol("accept");

/**
 * A scripted answer: a value, `accept` for the initial value, or `canceled`.
 */
export type Answer = string | string[] | boolean | typeof accept | Canceled;

/**
 * A prompter that answers prompts in order from a script and records every question and note. It fails
 * the test when a prompt has no scripted answer, or a list doesn't offer it.
 */
export function scriptedPrompter(answers: Answer[] = []): Prompter & { asked: string[]; notes: string[] } {
  const asked: string[] = [];
  const notes: string[] = [];

  const next = <Value>(message: string, initial: Value): Value | Canceled => {
    asked.push(message);

    if (answers.length === 0) {
      throw new Error(`No scripted answer for the prompt "${message}".`);
    }

    const answer = answers.shift();

    return answer === accept ? initial : (answer as Value | Canceled);
  };

  return {
    asked,
    notes,
    intro: (title) => notes.push(title),
    outro: (message) => notes.push(message),
    note: (message, title) => notes.push(title ? `${title}\n${message}` : message),
    warn: (message) => notes.push(message),
    select: ({ message, choices, initial }) =>
      Promise.resolve(next(message, initial ?? choices.find((choice) => !choice.disabled)?.value)) as never,
    multiselect: ({ message, choices, initial }) => {
      const answer = next(message, initial);

      for (const value of Array.isArray(answer) ? answer : []) {
        if (!choices.some((choice) => choice.value === value)) {
          throw new Error(`The prompt "${message}" doesn't offer ${JSON.stringify(value)}.`);
        }
      }

      return Promise.resolve(answer);
    },
    confirm: ({ message, initial }) => Promise.resolve(next(message, initial ?? true)),
    text: ({ message, initial, validate }) => {
      const answer = next(message, initial);

      if (typeof answer === "string" && validate?.(answer) !== undefined) {
        throw new Error(`The scripted answer "${answer}" for "${message}" is invalid: ${String(validate(answer))}`);
      }

      return Promise.resolve(answer);
    },
  };
}

/**
 * Runs the CLI in-process from the given working directory. A terminal run fails the test if it prompts.
 */
export async function runCli(
  argv: string[],
  cwd: string,
  tty = false,
  runner: ProcessRunner = fakeRunner,
  prompter: Prompter = scriptedPrompter(),
): Promise<CliRun> {
  let stdout = "";
  let stderr = "";

  const code = await run(argv, {
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
    cwd,
    stdinIsTTY: tty,
    stdoutIsTTY: tty,
    env: { NO_COLOR: "1" },
    runner,
    prompter,
  });

  // Each kind of document is checked against its own published schema.
  if (argv.includes("--json") && !argv.includes("--help") && !argv.includes("-h")) {
    if (argv.includes("--version") || argv.includes("-v")) {
      parseVersionDocument(stdout);
    } else {
      parseDocument(stdout);
    }
  }

  return { code, stdout, stderr };
}

/**
 * Runs the CLI in a simulated terminal with scripted prompt answers.
 */
export async function runTerminal(
  argv: string[],
  cwd: string,
  answers: Answer[],
  runner: ProcessRunner = fakeRunner,
): Promise<CliRun & { asked: string[]; notes: string[] }> {
  const prompter = scriptedPrompter(answers);
  const result = await runCli(argv, cwd, true, runner, prompter);

  expect(answers, `Unused answers after: ${prompter.asked.join(" | ")}`).toEqual([]);

  return { ...result, asked: prompter.asked, notes: prompter.notes };
}

export { canceled };

/**
 * Runs the CLI with --json and parses the single document it prints.
 */
export async function runJson(
  argv: string[],
  cwd: string,
  runner: ProcessRunner = fakeRunner,
): Promise<{ code: number; document: OutputDocument; stderr: string }> {
  const result = await runCli([...argv, "--json"], cwd, false, runner);

  return { code: result.code, document: parseDocument(result.stdout), stderr: result.stderr };
}
