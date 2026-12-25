/**
 * Clean consumer installs for the opt-in repository integrations. The generated GitHub Actions workflow's
 * commands run in a fresh clone, as they would on a runner, so the test needs network access, PHP,
 * Composer, Go, and actionlint. Run it with `npm run test:consumer`.
 */

import spawn from "cross-spawn";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../../src/cli/main.js";
import type { OutputDocument } from "../../src/cli/output/document.js";
import { systemRunner } from "../../src/platform/process.js";
import { tempProject } from "../helpers.js";

const missing = ["php", "composer", "go", "actionlint"].filter(
  (name) => spawn.sync(name, [name === "go" ? "version" : "-version"]).error !== undefined,
);

// CI sets CONFIGRA_EXPECT_PROGRAMS so a missing program fails instead of skipping the tests.
const skip = missing.length > 0 && process.env.CONFIGRA_EXPECT_PROGRAMS !== "1";

const workflow = ".github/workflows/quality.yml";

/**
 * Runs a command without a shell and returns its status and output.
 */
function exec(cwd: string, command: string, ...args: string[]): { status: number | null; output: string } {
  const result = spawn.sync(command, args, { cwd, encoding: "utf8" });

  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/**
 * Runs Git without a shell and expects it to succeed.
 */
function git(cwd: string, ...args: string[]): void {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });

  expect(result.status, `git ${args.join(" ")}: ${result.stderr}`).toBe(0);
}

/**
 * Runs Configra in-process with real executables and returns its JSON document.
 */
async function configra(root: string, ...argv: string[]): Promise<OutputDocument> {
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

  return JSON.parse(stdout) as OutputDocument;
}

/**
 * Lists the commands the workflow runs, in order, with the directory each one runs in. The commands that
 * only hand a path to the runner are left out.
 */
function workflowCommands(text: string): Array<{ command: string[]; directory: string }> {
  const commands: Array<{ command: string[]; directory: string }> = [];

  for (const line of text.split(/\r?\n/)) {
    const command =
      /^\s+(?:- )?run: ([^|].*)$/.exec(line)?.[1] ?? /^\s+(GOTOOLCHAIN=auto go install .*)$/.exec(line)?.[1];
    const directory = /^\s+working-directory: (.+)$/.exec(line)?.[1];

    if (command !== undefined) {
      commands.push({ command: command.split(" "), directory: "." });
    } else if (directory !== undefined) {
      (commands.at(-1) as { directory: string }).directory = JSON.parse(directory) as string;
    }
  }

  return commands;
}

/**
 * Returns the environment that actions/setup-go leaves for a go.mod with an older version than the programs
 * the workflow installs need: that Go first on the path, told not to fetch a newer one.
 */
function olderGo(root: string): NodeJS.ProcessEnv {
  const { GOROOT: _root, ...environment } = process.env;
  const result = spawn.sync("go", ["env", "GOROOT"], {
    cwd: root,
    encoding: "utf8",
    env: { ...environment, GOTOOLCHAIN: "go1.24.0" },
  });

  expect(result.status, result.stderr).toBe(0);

  const path = [join(result.stdout.trim(), "bin"), environment.PATH ?? environment.Path].join(delimiter);
  const older = { ...environment, PATH: path, Path: path, GOTOOLCHAIN: "local" };
  const version = spawn.sync("go", ["version"], { cwd: root, encoding: "utf8", env: older });

  expect(version.stdout).toContain("go1.24.0");

  return older;
}

describe.skipIf(skip)("repository integration consumer installs", () => {
  it("runs the generated workflow's commands in a fresh clone, where a failing check fails its command", async () => {
    const root = tempProject({
      "package.json": '{ "name": "consumer", "private": true, "type": "module" }\n',
      "index.js": "export const one = 1;\n",
      "services/billing/src/Invoice.php":
        "<?php\n\ndeclare(strict_types=1);\n\nnamespace Billing;\n\nfinal class Invoice\n{\n    public function total(int $amount): int\n    {\n        return $amount * 2;\n    }\n}\n",
    });

    const selections = join(root, "..", "selections.json");

    git(root, "init", "-q");
    git(root, "config", "user.name", "Test");
    git(root, "config", "user.email", "test@example.com");
    writeFileSync(
      selections,
      JSON.stringify({
        version: 1,
        project: "node",
        layout: "nested",
        languages: ["javascript"],
        packages: ["services/billing"],
        overrides: { "services/billing": { languages: ["php"], standards: { php: "community" } } },
      }),
    );

    const document = await configra(
      root,
      ...["init", "--config", selections, "--add-tools", "github-actions,actionlint,shfmt,agents-md", "--install"],
    );

    expect(document.exitCode, JSON.stringify([document.diagnostics, document.phases])).toBe(0);

    // Formatting belongs to the project's own files, which Configra leaves as they are.
    expect(exec(root, "npm", "run", "format").status).toBe(0);
    git(root, "add", "--all");
    git(root, "commit", "-q", "--no-verify", "-m", "Set up the checks");
    git(root, "clone", "-q", root, "../clone");

    const clone = join(root, "..", "clone");
    const commands = workflowCommands(readFileSync(join(clone, workflow), "utf8"));

    expect(commands.map(({ command }) => command.slice(0, 2).join(" "))).toEqual([
      "npm ci",
      "npm ci",
      "composer install",
      "GOTOOLCHAIN=auto go",
      "GOTOOLCHAIN=auto go",
      "npm run",
      "npm run",
    ]);

    const older = olderGo(clone);

    for (const { command, directory } of commands) {
      if (command[0] === "GOTOOLCHAIN=auto") {
        const result = spawn.sync("go", command.slice(2), {
          cwd: join(clone, directory),
          encoding: "utf8",
          env: { ...older, GOTOOLCHAIN: "auto" },
        });

        expect(result.status, `${command.join(" ")}: ${result.stdout}${result.stderr}`).toBe(0);
        continue;
      }

      const [name, ...args] = command as [string, ...string[]];
      const result = exec(join(clone, directory), name, ...args);

      expect(result.status, `${command.join(" ")} in ${directory}: ${result.output}`).toBe(0);
    }

    for (const [script, path, broken, text] of [
      ["lint", "index.js", "export const one = two;\n", "no-undef"],
      ["format:check", "index.js", "export   const one = 1\n", "index.js"],
      ["lint", "services/billing/src/Invoice.php", "<?php\n\nclass invoice {}\n", "Invoice.php"],
      ["lint", workflow, "on: push\njobs:\n  a:\n    runs-on: ubuntu-latest\n    steps: []\n", "quality.yml"],
    ] as const) {
      const whole = readFileSync(join(clone, path), "utf8");

      writeFileSync(join(clone, path), broken);

      const result = exec(clone, "npm", "run", script);

      expect(result.status, `${script} with ${path}: ${result.output}`).not.toBe(0);
      expect(result.output).toContain(text);
      writeFileSync(join(clone, path), whole);
    }
  });
});
