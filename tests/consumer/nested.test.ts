/**
 * Clean consumer installs for nested projects that aren't WordPress sites: a Node.js project whose
 * directories each carry their own tools, one of them inside another, and an npm workspace root whose
 * workspaces install from the root. These tests install npm and Composer packages, so they need network
 * access and never run on the development Mac.
 */

import spawn from "cross-spawn";
import { spawnSync } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../../src/cli/main.js";
import type { OutputDocument } from "../../src/cli/output/document.js";
import { systemRunner } from "../../src/platform/process.js";
import {
  mixedPackages,
  mixedProject,
  mixedSelections,
  workspacePackages,
  workspaceProject,
  workspaceSelections,
} from "../fixtures/nested.js";
import { tempProject } from "../helpers.js";

const hasPhp = spawn.sync("php", ["--version"]).status === 0;
const hasComposer = spawn.sync("composer", ["--version"]).status === 0;

// CI sets CONFIGRA_EXPECT_PROGRAMS so a missing program fails instead of skipping the tests.
const skip = (!hasPhp || !hasComposer) && process.env.CONFIGRA_EXPECT_PROGRAMS !== "1";
const { web, api, gen, billing } = mixedPackages;

/**
 * Runs a command in a directory without a shell and returns its status and output.
 */
function exec(root: string, command: string, ...args: string[]): { status: number | null; output: string } {
  const result = spawn.sync(command, args, { cwd: root, encoding: "utf8" });

  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/**
 * Runs Git without a shell, so arguments with spaces stay intact on Windows.
 */
function git(root: string, ...args: string[]): { status: number | null; stdout: string; stderr: string } {
  return spawnSync("git", args, { cwd: root, encoding: "utf8" });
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

describe.skipIf(skip)("nested project consumer installs", () => {
  it("installs each directory's tools and runs its checks from the root and the directory", async () => {
    const root = tempProject(mixedProject());
    const selections = join(root, "..", "selections.json");
    const write = (path: string, content: string) => writeFileSync(join(root, path), content);

    // Prettier keeps this line whole at a width of 100 and breaks it at the default of 80.
    const wide = "export const extra = [1000000, 2000000, 3000000, 4000000, 5000000, 6000000, 7000000, 8000000];\n";

    writeFileSync(selections, JSON.stringify(mixedSelections()));
    expect(git(root, "init", "-q").status).toBe(0);

    const document = await configra(root, "init", "--config", selections, "--install", "--install-hooks");

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expect(
      document.phases?.map((phase) => `${phase.cwd ?? "."}: ${phase.manager ?? phase.phase} ${phase.status}`),
    ).toEqual([
      ".: apply done",
      ".: npm done",
      `${web}: npm done`,
      `${api}: npm done`,
      `${gen}: npm done`,
      `${billing}: npm done`,
      `${billing}: composer done`,
      ".: activate-hooks done",
    ]);

    // The root runs its own checks and each directory's, and each directory's run on their own.
    for (const directory of [".", web, api, gen, billing]) {
      for (const script of ["lint", "format:check"]) {
        const result = exec(join(root, directory), "npm", "run", script);

        expect(result.status, `${directory} ${script}: ${result.output}`).toBe(0);
      }
    }

    // A problem in the innermost directory fails its own script and the aggregate of each directory
    // around it, but not their own checks.
    write(`${gen}/unused.js`, "const unused = 1;\n");
    expect(exec(join(root, gen), "npm", "run", "lint:js").status).not.toBe(0);
    expect(exec(join(root, api), "npm", "run", "lint").status).not.toBe(0);
    expect(exec(join(root, api), "npm", "run", "lint:local").status).toBe(0);
    expect(exec(root, "npm", "run", "lint").status).not.toBe(0);
    expect(exec(root, "npm", "run", "lint:local").status).toBe(0);
    rmSync(join(root, gen, "unused.js"));

    // Each directory is checked with its own languages, tools, and settings.
    const failures: Array<[string, string, string, string]> = [
      [".", "format:check", "wide.js", wide],
      [web, "lint:js", "src/any.ts", "export const value: any = 1;\n"],
      [web, "lint:css", "src/unknown.css", ".title {\n  colour: red;\n}\n"],
      [billing, "lint:php-syntax", "src/Syntax.php", "<?php function broken( {\n"],
      [billing, "lint:phpcs", "src/Style.php", "<?php\nfunction badName( ){ return 1 ;}\n"],
      [billing, "lint:phpstan", "src/Missing.php", "<?php\n\ndeclare(strict_types=1);\n\nbilling_missing();\n"],
    ];

    for (const [directory, script, name, content] of failures) {
      write(`${directory}/${name}`, content);
      expect(exec(join(root, directory), "npm", "run", script).status, `${directory} ${script}`).not.toBe(0);
      rmSync(join(root, directory, name));
    }

    // The committed files hold everything a directory needs: a fresh clone plans no drift, and the
    // innermost directory passes its checks after installing in its own directory alone.
    const commit = (message: string) =>
      git(root, "-c", "user.name=T", "-c", "user.email=t@e.com", "commit", "-qm", message);

    expect(git(root, "add", "-A").status).toBe(0);

    const first = commit("Set up");

    expect(first.status, `${first.stdout}${first.stderr}`).toBe(0);

    const checkout = join(tempProject(), "checkout");

    expect(git(root, "clone", "-q", ".", checkout).status).toBe(0);
    expect(existsSync(join(checkout, gen, "node_modules"))).toBe(false);
    expect((await configra(checkout, "update", "--dry-run", "--exit-code")).exitCode).toBe(0);

    for (const [command, ...args] of [
      ["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
      ["npm", "run", "lint"],
      ["npm", "run", "format:check"],
    ] as Array<[string, ...string[]]>) {
      const result = exec(join(checkout, gen), command, ...args);

      expect(result.status, `${[command, ...args].join(" ")}: ${result.output}`).toBe(0);
    }

    // The root's hooks route each staged file to the innermost directory that holds it.
    const rejected: Array<[string, string, string]> = [
      [`${gen}/unused.js`, "const unused = 1;\n", "unused"],
      [`${web}/src/any.ts`, "export const value: any = 1;\n", "no-explicit-any"],
      [`${billing}/src/Style.php`, "<?php\nfunction badName( ){ return 1 ;}\n", "Style.php"],
      ["wide.js", wide, "wide.js"],
    ];

    for (const [path, content, problem] of rejected) {
      write(path, content);
      expect(git(root, "add", "--", path).status).toBe(0);

      const result = commit("Add");
      const output = `${result.stdout}${result.stderr}`;

      expect(result.status, `${path}: ${output}`).not.toBe(0);
      expect(output, path).toContain(problem);
      expect(git(root, "rm", "-q", "--cached", "--", path).status).toBe(0);
      rmSync(join(root, path));
    }

    // The wide line passes in the directory that inherits the wider line from the one around it.
    write(`${gen}/extra.js`, wide);
    write("extra.js", "export const extra = 1;\n");
    expect(git(root, "add", "--", `${gen}/extra.js`, "extra.js").status).toBe(0);

    const accepted = commit("Add");

    expect(accepted.status, `${accepted.stdout}${accepted.stderr}`).toBe(0);

    // A directory that leaves the selection is checked by the directory around it, once the entry files
    // it leaves behind are deleted.
    const packages = [web, api, billing].flatMap((path) => ["--package", path]);
    const removed = await configra(root, "update", ...packages);

    expect(removed.exitCode, JSON.stringify(removed.diagnostics)).toBe(0);
    expect(
      removed.diagnostics.filter((item) => item.code === "PLAN_PACKAGE_TOOLING_REMOVED").map((item) => item.path),
    ).toEqual([gen]);

    for (const orphan of removed.diagnostics.filter((item) => item.code === "ENTRY_ORPHANED")) {
      rmSync(join(root, orphan.path as string));
    }

    for (const script of ["lint", "format:check"]) {
      const result = exec(join(root, api), "npm", "run", script);

      expect(result.status, `${api} ${script}: ${result.output}`).toBe(0);
    }

    write(`${gen}/unused.js`, "const unused = 1;\n");
    expect(exec(join(root, api), "npm", "run", "lint:js").status).not.toBe(0);
  }, 1_800_000);
});

describe.skipIf(skip)("npm workspace consumer installs", () => {
  it("installs every workspace from the root and runs its checks from the root and the workspace", async () => {
    const { api, web, billing: service } = workspacePackages;
    const root = tempProject(workspaceProject());
    const selections = join(root, "..", "selections.json");
    const write = (path: string, content: string) => writeFileSync(join(root, path), content);

    writeFileSync(selections, JSON.stringify(workspaceSelections()));
    expect(git(root, "init", "-q").status).toBe(0);

    const document = await configra(root, "init", "--config", selections, "--install", "--install-hooks");

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expect(
      document.phases?.map((phase) => `${phase.cwd ?? "."}: ${phase.manager ?? phase.phase} ${phase.status}`),
    ).toEqual([
      ".: apply done",
      ".: npm done",
      `${service}: npm done`,
      `${service}: composer done`,
      ".: activate-hooks done",
    ]);

    // The root holds the one lockfile for every workspace, and the directory outside the workspace has its own.
    expect(existsSync(join(root, "package-lock.json"))).toBe(true);
    expect(existsSync(join(root, service, "package-lock.json"))).toBe(true);

    for (const workspace of [api.path, web.path, "packages/shared"]) {
      expect(existsSync(join(root, workspace, "package-lock.json")), workspace).toBe(false);
    }

    for (const directory of [".", api.path, web.path, service]) {
      for (const script of ["lint", "format:check"]) {
        const result = exec(join(root, directory), "npm", "run", script);

        expect(result.status, `${directory} ${script}: ${result.output}`).toBe(0);
      }
    }

    // A problem in a selected workspace fails its script and the root's aggregate, and a problem in the
    // workspace that isn't selected fails the root's own checks.
    write(`${api.path}/src/unused.js`, "const unused = 1;\n");
    expect(exec(join(root, api.path), "npm", "run", "lint:js").status).not.toBe(0);
    expect(exec(root, "npm", "run", "lint").status).not.toBe(0);
    expect(exec(root, "npm", "run", "lint:local").status).toBe(0);
    rmSync(join(root, api.path, "src/unused.js"));
    write("packages/shared/unused.js", "const unused = 1;\n");
    expect(exec(root, "npm", "run", "lint:local").status).not.toBe(0);
    rmSync(join(root, "packages/shared/unused.js"));
    write(`${web.path}/src/any.ts`, "export const value: any = 1;\n");
    expect(exec(join(root, web.path), "npm", "run", "lint:js").status).not.toBe(0);
    rmSync(join(root, web.path, "src/any.ts"));

    // A fresh clone needs one npm install at the root for every workspace's checks.
    const commit = (message: string) =>
      git(root, "-c", "user.name=T", "-c", "user.email=t@e.com", "commit", "-qm", message);

    expect(git(root, "add", "-A").status).toBe(0);

    const first = commit("Set up");

    expect(first.status, `${first.stdout}${first.stderr}`).toBe(0);

    const checkout = join(tempProject(), "checkout");

    expect(git(root, "clone", "-q", ".", checkout).status).toBe(0);
    expect((await configra(checkout, "update", "--dry-run", "--exit-code")).exitCode).toBe(0);

    const installed = exec(checkout, "npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund");

    expect(installed.status, installed.output).toBe(0);

    for (const directory of [api.path, web.path]) {
      for (const script of ["lint", "format:check"]) {
        const result = exec(join(checkout, directory), "npm", "run", script);

        expect(result.status, `${directory} ${script}: ${result.output}`).toBe(0);
      }
    }

    // The root's hooks run each workspace's tools in its directory on the staged files inside it.
    const rejected: Array<[string, string, string]> = [
      [`${api.path}/src/unused.js`, "const unused = 1;\n", "unused"],
      [`${web.path}/src/any.ts`, "export const value: any = 1;\n", "no-explicit-any"],
      ["packages/shared/unused.js", "const unused = 1;\n", "unused"],
    ];

    for (const [path, content, problem] of rejected) {
      write(path, content);
      expect(git(root, "add", "--", path).status).toBe(0);

      const result = commit("Add");
      const output = `${result.stdout}${result.stderr}`;

      expect(result.status, `${path}: ${output}`).not.toBe(0);
      expect(output, path).toContain(problem);
      expect(git(root, "rm", "-q", "--cached", "--", path).status).toBe(0);
      rmSync(join(root, path));
    }

    write(`${api.path}/src/extra.js`, "export const extra = 1;\n");
    write(`${web.path}/src/extra.ts`, "export const extra: number = 1;\n");
    expect(git(root, "add", "--", `${api.path}/src/extra.js`, `${web.path}/src/extra.ts`).status).toBe(0);

    const accepted = commit("Add");

    expect(accepted.status, `${accepted.stdout}${accepted.stderr}`).toBe(0);

    // Repeating the install changes nothing.
    const repeated = await configra(root, "update", "--install");

    expect(repeated.exitCode, JSON.stringify(repeated.diagnostics)).toBe(0);
    expect(git(root, "status", "--porcelain").stdout).toBe("");
  }, 1_800_000);
});
