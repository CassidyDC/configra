import spawn from "cross-spawn";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Value } from "typebox/value";
import { describe, expect, it } from "vitest";
import { parseCliArgs, type ParsedArgs } from "../../src/cli/args.js";
import { applyWorkflow, planWorkflow } from "../../src/generator/workflow.js";
import { run } from "../../src/cli/main.js";
import type { OutputDocument } from "../../src/cli/output/document.js";
import { orderWrites, runFiles, type ApplyHooks } from "../../src/generator/apply.js";
import { outputSchema } from "../../src/schemas/output.js";
import type { ProcessRunner } from "../../src/platform/process.js";
import { accept, fakeRunner, parseDocument, recordingRunner, runJson, runTerminal, tempProject } from "../helpers.js";

const isWindows = process.platform === "win32";
const repoModules = fileURLToPath(new URL("../../node_modules/", import.meta.url));

/**
 * Runs the CLI in JSON mode with apply hooks and returns the parsed document.
 */
async function runWithHooks(
  argv: string[],
  cwd: string,
  applyHooks: ApplyHooks,
): Promise<{ code: number; document: OutputDocument }> {
  let stdout = "";

  const code = await run([...argv, "--json"], {
    stdout: (text) => (stdout += text),
    stderr: () => undefined,
    cwd,
    stdinIsTTY: false,
    stdoutIsTTY: false,
    env: {},
    runner: fakeRunner,
    applyHooks,
  });

  return { code, document: parseDocument(stdout) };
}

/**
 * Lists every file under a directory as sorted POSIX paths, skipping `.git` and `node_modules`.
 */
function listTree(root: string): string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() || entry.isSymbolicLink())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(root.length + 1)
        .split("\\")
        .join("/"),
    )
    .filter((path) => !path.startsWith(".git/") && !path.startsWith("node_modules"))
    .sort();
}

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Initializes a Git repository so the lock and marker live in the Git directory.
 */
function gitInit(root: string): void {
  const result = spawnSync("git", ["init", "--quiet"], { cwd: root, encoding: "utf8" });

  expect(result.status, result.stderr).toBe(0);
}

/**
 * Expects a rerun to find nothing to change.
 */
async function expectUpToDate(root: string): Promise<void> {
  const rerun = await runJson(["update", "--dry-run", "--exit-code"], root);

  expect(rerun.document.changes).toEqual([]);
  expect(rerun.document.conflicts).toEqual([]);
  expect(rerun.code).toBe(0);
}

describe("applying a plan", () => {
  it("creates a fresh project and reruns without changes", async () => {
    const root = tempProject();
    const preview = await runJson(["init", "--dry-run"], root);
    const { code, document } = await runJson(["init"], root);

    expect(code).toBe(0);
    expect(Value.Check(outputSchema, document)).toBe(true);
    expect(document.phases).toEqual([{ phase: "apply", status: "done", message: expect.any(String) }]);
    expect(listTree(root)).toEqual(preview.document.changes.map((change) => change.path).sort());
    expect(JSON.parse(read(root, "package.json"))).toMatchObject({ private: true, type: "module" });
    expect(existsSync(join(root, ".configra/tmp"))).toBe(false);

    await expectUpToDate(root);

    const update = await runJson(["update"], root);

    expect(update.code).toBe(0);
    expect(update.document.phases?.[0]).toMatchObject({ phase: "apply", status: "skipped" });
  });

  it.skipIf(isWindows)("makes the commit-message script executable and preserves existing modes", async () => {
    const root = tempProject({ "package.json": '{\n  "name": "app",\n  "private": true\n}\n' });

    chmodSync(join(root, "package.json"), 0o600);

    expect((await runJson(["init"], root)).code).toBe(0);
    expect(statSync(join(root, "package.json")).mode & 0o777).toBe(0o600);
    expect(statSync(join(root, ".configra/scripts/commit-msg.mjs")).mode & 0o111).not.toBe(0);
  });

  it("removes owned files and fields the selections no longer need", async () => {
    const root = tempProject();

    await runJson(["init"], root);

    const { code, document } = await runJson(["update", "--tools", "editorconfig,gitignore,eslint,lefthook"], root);
    const manifest = JSON.parse(read(root, "package.json")) as Record<string, Record<string, string>>;

    expect(code).toBe(0);
    expect(existsSync(join(root, ".configra/prettier.mjs"))).toBe(false);
    expect(existsSync(join(root, ".prettierignore"))).toBe(false);
    expect(manifest.devDependencies?.prettier).toBeUndefined();
    expect(manifest.scripts?.["format:check"]).toBeUndefined();
    expect(document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("ENTRY_ORPHANED");
    expect(existsSync(join(root, "prettier.config.js"))).toBe(true);

    await expectUpToDate(root);
  });

  it("settles in one run when new owned lines land after existing ones", async () => {
    const root = tempProject();

    await runJson(["init"], root);

    const config = JSON.parse(read(root, ".configra/config.json")) as Record<string, unknown>;

    // Extra exclusions sort before lockfile lines in .prettierignore but are appended to the file.
    writeFileSync(
      join(root, ".configra/config.json"),
      `${JSON.stringify({ ...config, exclusions: { add: ["generated/"] } }, null, 2)}\n`,
    );
    expect((await runJson(["update"], root)).code).toBe(0);
    expect(read(root, ".prettierignore").trimEnd().endsWith("generated/")).toBe(true);

    await expectUpToDate(root);
  });
});

describe("conflict decisions", () => {
  const existing = {
    "package.json": '{\n  "name": "app",\n  "scripts": {\n    "lint": "eslint ."\n  }\n}\n',
    ".gitignore": "node_modules/\n.env\n",
  };

  it("exits with code 2 and writes nothing while conflicts need decisions", async () => {
    const root = tempProject(existing);
    const { code, document } = await runJson(["init"], root);

    expect(code).toBe(2);
    expect(document.status).toBe("conflicts");
    expect(document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("APPLY_CONFLICTS_UNRESOLVED");
    expect(listTree(root)).toEqual([".gitignore", "package.json"]);
    expect(read(root, "package.json")).toBe(existing["package.json"]);
  });

  it("adopts an existing project, keeps retained content, and respects the decision on reruns", async () => {
    const root = tempProject(existing);

    expect((await runJson(["init", "--on-conflict", "retain"], root)).code).toBe(0);

    const manifest = JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> };
    const config = JSON.parse(read(root, ".configra/config.json")) as { decisions?: Record<string, string> };
    const state = JSON.parse(read(root, ".configra/state.json")) as { files: Record<string, { lines?: string[] }> };

    expect(manifest.scripts.lint).toBe("eslint .");
    expect(manifest.scripts["lint:js"]).toBeDefined();
    expect(config.decisions).toEqual({ "package.json#/scripts/lint": "retain" });
    expect(read(root, ".gitignore").startsWith("node_modules/\n.env\n")).toBe(true);
    expect(state.files[".gitignore"]?.lines).not.toContain("node_modules/");

    const rerun = await runJson(["update", "--dry-run", "--exit-code"], root);

    expect(rerun.document.changes).toEqual([]);
    expect(rerun.document.conflicts).toEqual([
      expect.objectContaining({ id: "package.json#/scripts/lint", decision: "retain" }),
    ]);
    expect((await runJson(["update"], root)).code).toBe(0);
  });

  it("replaces retained content on a later run and drops the saved decision", async () => {
    const root = tempProject(existing);

    await runJson(["init", "--on-conflict", "retain"], root);

    expect((await runJson(["update", "--on-conflict", "replace"], root)).code).toBe(0);

    const manifest = JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> };
    const config = JSON.parse(read(root, ".configra/config.json")) as { decisions?: Record<string, string> };

    expect(manifest.scripts.lint).toBe("npm run lint:md && npm run lint:js");
    expect(config.decisions).toBeUndefined();

    await expectUpToDate(root);
  });

  it("reports an edited owned file as a conflict on the next run", async () => {
    const root = tempProject();

    await runJson(["init"], root);
    writeFileSync(join(root, ".editorconfig"), `${read(root, ".editorconfig")}\n[*.txt]\nindent_size = 8\n`);

    const blocked = await runJson(["update", "--commit-messages", "conventional"], root);

    expect(blocked.code).toBe(2);
    expect(blocked.document.conflicts).toEqual([
      expect.objectContaining({ id: ".editorconfig", kind: "edited-owned" }),
    ]);

    expect((await runJson(["update", "--commit-messages", "conventional", "--on-conflict", "retain"], root)).code).toBe(
      0,
    );
    expect(read(root, ".editorconfig")).toContain("[*.txt]");
    expect(read(root, ".configra/scripts/commit-msg.mjs")).toBeDefined();
    expect(read(root, "lefthook.yml")).toContain("--mode conventional");
  });
});

describe("interrupted and concurrent runs", () => {
  it("finishes cleanly after a failure at each write boundary, including the final state write", async () => {
    const reference = tempProject({}, "reference");
    const preview = await runJson(["init", "--dry-run"], reference);
    const paths = orderWrites(preview.document.changes.map((change) => ({ path: change.path, content: "" }))).map(
      (write) => write.path,
    );

    expect(paths.at(-1)).toBe(".configra/state.json");
    expect(paths.at(-2)).toBe(".configra/config.json");

    for (const [index, failing] of paths.entries()) {
      const root = tempProject();
      const failed = await runWithHooks(["init"], root, {
        beforeWrite: (path) => {
          if (path === failing) {
            throw new Error("injected failure");
          }
        },
      });

      expect(failed.code, failing).toBe(1);
      expect(failed.document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("APPLY_WRITE_FAILED");
      expect(listTree(root).filter((path) => !path.startsWith(".configra/tmp/"))).toEqual(paths.slice(0, index).sort());

      const configWritten = paths.slice(0, index).includes(".configra/config.json");

      expect(failed.document.phases?.[0]?.message).toContain(
        index === 0 ? "Wrote 0" : configWritten ? "configra update" : "same command",
      );

      const retry = await runJson([configWritten ? "update" : "init"], root);

      expect(retry.code, `${failing}: ${JSON.stringify(retry.document.conflicts)}`).toBe(0);
      expect(retry.document.conflicts).toEqual([]);
      expect(retry.document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("APPLY_PENDING_RUN");

      await expectUpToDate(root);
    }
  });

  it("owns only what an interrupted run added, not the project's own matching entries", async () => {
    const argv = ["init", "--add-tools", "vscode"];
    const fresh = tempProject({}, "fresh");

    expect((await runJson(argv, fresh)).code).toBe(0);

    // The project already has some of the entries Configra would add, exactly as it would write them.
    const generated = JSON.parse(read(fresh, "package.json")) as { devDependencies: Record<string, string> };
    const [ignored] = read(fresh, ".gitignore").split("\n");
    const own = {
      "package.json": `${JSON.stringify({ name: "app", type: "module", devDependencies: { prettier: generated.devDependencies.prettier } }, null, 2)}\n`,
      ".gitignore": `${ignored}\n`,
      ".vscode/extensions.json": '{\n  "recommendations": ["esbenp.prettier-vscode"]\n}\n',
      "src/index.js": "export {};\n",
    };

    const reference = tempProject(own, "reference");
    const completed = await runJson(argv, reference);

    expect(completed.code).toBe(0);
    expect(read(fresh, ".vscode/extensions.json")).toContain("esbenp.prettier-vscode");

    const contents = (root: string) => Object.fromEntries(listTree(root).map((path) => [path, read(root, path)]));
    const paths = completed.document.changes.map((change) => change.path);

    for (const failing of paths) {
      const root = tempProject(own);
      const failed = await runWithHooks(argv, root, {
        beforeWrite: (path) => {
          if (path === failing) {
            throw new Error("injected failure");
          }
        },
      });

      const configWritten = existsSync(join(root, ".configra/config.json"));

      expect(failed.code, failing).toBe(1);
      expect((await runJson(configWritten ? ["update"] : argv, root)).code, failing).toBe(0);
      expect(contents(root), failing).toEqual(contents(reference));
    }
  }, 60_000);

  it("advises the command that finishes an interrupted update", async () => {
    const argv = ["update", "--add-tools", "vscode", "--commit-messages", "conventional"];
    const reference = tempProject();

    expect((await runJson(["init"], reference)).code).toBe(0);

    const { document } = await runJson([...argv, "--dry-run"], reference);
    const paths = orderWrites(document.changes.map((change) => ({ path: change.path, content: "" }))).map(
      (write) => write.path,
    );

    for (const [index, failing] of paths.entries()) {
      const root = tempProject();

      expect((await runJson(["init"], root)).code).toBe(0);

      const failed = await runWithHooks(argv, root, {
        beforeWrite: (path) => {
          if (path === failing) {
            throw new Error("injected failure");
          }
        },
      });

      // Until this run has written its selections, only the same command has them.
      const configWritten = paths.slice(0, index).includes(".configra/config.json");
      const message = failed.document.phases?.[0]?.message ?? "";

      expect(message, failing).toContain(
        index === 0 ? "Wrote 0" : configWritten ? "`configra update`" : "same command",
      );

      const retry = await runJson(configWritten ? ["update"] : argv, root);

      expect(retry.code, `${failing}: ${JSON.stringify(retry.document.conflicts)}`).toBe(0);
      expect(read(root, "lefthook.yml")).toContain("--mode conventional");
      await expectUpToDate(root);
    }
  });

  it("remembers what an interrupted run wrote when only the config is saved next", async () => {
    const root = tempProject();
    const stopped = await runWithHooks(["init"], root, {
      beforeWrite: (path) => {
        if (path === ".configra/config.json") {
          throw new Error("injected failure");
        }
      },
    });

    expect(stopped.code).toBe(1);

    const saved = await runTerminal(["init"], root, [accept, accept, "save"]);

    expect(saved.code, saved.stdout + saved.stderr).toBe(0);
    expect(existsSync(join(root, ".configra/config.json"))).toBe(true);

    const finished = await runJson(["update"], root);

    expect(finished.code, JSON.stringify(finished.document.conflicts)).toBe(0);
    expect(finished.document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("APPLY_PENDING_RUN");

    // Configra owns the files, so removing a tool removes them.
    expect((await runJson(["update", "--remove-tools", "eslint"], root)).code).toBe(0);
    expect(existsSync(join(root, ".configra/eslint.mjs"))).toBe(false);
    expect(read(root, "package.json")).not.toContain('"eslint"');
  });

  it("removes what an interrupted run wrote once later runs no longer need it", async () => {
    const root = tempProject({ "src/index.js": "export {};\n" });
    const stopAt = (stop: string): ApplyHooks => ({
      beforeWrite: (path) => {
        if (path === stop) {
          throw new Error("injected failure");
        }
      },
    });

    expect((await runWithHooks(["init"], root, stopAt(".configra/config.json"))).code).toBe(1);
    expect(existsSync(join(root, ".configra/eslint.mjs"))).toBe(true);

    // A second run that stops before its first write still knows what the first one wrote.
    const second = await runWithHooks(["init", "--remove-tools", "eslint"], root, stopAt(".configra/eslint.mjs"));

    expect(second.code).toBe(1);

    const third = await runJson(["init", "--remove-tools", "eslint"], root);

    expect(third.code, JSON.stringify(third.document.conflicts)).toBe(0);
    expect(existsSync(join(root, ".configra/eslint.mjs"))).toBe(false);
    expect(read(root, "package.json")).not.toContain('"eslint"');

    await expectUpToDate(root);
  });

  it.each<[string, string[], Record<string, string>]>([
    [
      "npm workspaces selected by path",
      ["--project", "node", "--package", "packages/api", "--package", "packages/web"],
      {
        "package.json": '{ "name": "app", "private": true, "workspaces": ["packages/*", "libs/*"] }\n',
        "packages/api/composer.json": '{ "name": "acme/api" }\n',

        // Neither of these is the selected directory with the same folder name.
        "api/index.js": "export {};\n",
        "libs/api/index.js": "export {};\n",
        "packages/web/index.js": "export {};\n",
      },
    ],
    [
      "packages whose manifests name their preset",
      ["--project", "node", "--package", "api", "--package", "jobs"],
      {
        "package.json": '{ "name": "app", "private": true }\n',
        "api/composer.json": '{ "name": "acme/api" }\n',
        "jobs/go.mod": "module example.com/jobs\n",
      },
    ],
    [
      "a package that takes the project's preset",
      ["--project", "go", "--package", "cmd"],
      { "go.mod": "module example.com/app\n", "cmd/main.go": "package main\n" },
    ],
  ])(
    "sets up the same project when it repeats an interrupted run: %s",
    async (_, flags, files) => {
      const argv = ["init", "--layout", "nested", ...flags];
      const contents = (root: string) => Object.fromEntries(listTree(root).map((path) => [path, read(root, path)]));
      const reference = tempProject(files, "reference");
      const completed = await runJson(argv, reference);

      expect(completed.code, JSON.stringify(completed.document.diagnostics)).toBe(0);

      for (const { path: failing } of completed.document.changes) {
        const root = tempProject(files);
        const failed = await runWithHooks(argv, root, {
          beforeWrite: (path) => {
            if (path === failing) {
              throw new Error("injected failure");
            }
          },
        });

        expect(failed.code, failing).toBe(1);

        // The saved selections come second to last, and from then on `update` finishes the run.
        const saved = existsSync(join(root, ".configra/config.json"));
        const repeated = await runJson(saved ? ["update"] : argv, root);

        expect(repeated.code, `${failing}: ${JSON.stringify(repeated.document.diagnostics)}`).toBe(0);
        expect(contents(root), failing).toEqual(contents(reference));
      }
    },
    120_000,
  );

  it("still installs the Composer packages an interrupted run declared or removed", async () => {
    const files = {
      "composer.json": '{\n    "require": {\n        "php": ">=8.2"\n    }\n}\n',
      "composer.lock": '{ "packages": [], "packages-dev": [] }\n',
      "a.php": "<?php\n",
    };

    const stop: ApplyHooks = {
      beforeWrite: (path) => {
        if (path === "package.json") {
          throw new Error("injected failure");
        }
      },
    };

    const pendingIn = (root: string) =>
      (JSON.parse(read(root, ".configra/state.json")) as { pendingComposer?: string[] }).pendingComposer;
    const init = ["init", "--project", "php"];
    const drop = ["update", "--remove-tools", "phpstan"];
    const reference = tempProject(files, "reference");
    const root = tempProject(files);

    expect((await runJson(init, reference)).code).toBe(0);
    expect(pendingIn(reference)).toContain("phpstan/phpstan");
    expect((await runWithHooks(init, root, stop)).code).toBe(1);
    expect((await runJson(init, root)).code).toBe(0);
    expect(pendingIn(root)).toEqual(pendingIn(reference));

    // The lockfile still holds a package the run removed, so the next install has to update it too.
    const state = JSON.parse(read(root, ".configra/state.json")) as Record<string, unknown>;

    delete state.pendingComposer;
    writeFileSync(join(root, ".configra/state.json"), `${JSON.stringify(state, null, 2)}\n`);

    expect((await runWithHooks(drop, root, stop)).code).toBe(1);
    expect(read(root, "composer.json")).not.toContain("phpstan/phpstan");
    expect((await runJson(drop, root)).code).toBe(0);
    expect(pendingIn(root)).toContain("phpstan/phpstan");
  });

  it("reports files edited after an interrupted run as conflicts instead of adopting them", async () => {
    const root = tempProject();

    await runWithHooks(["init"], root, {
      beforeWrite: (path) => {
        if (path === ".configra/state.json") {
          throw new Error("injected failure");
        }
      },
    });
    writeFileSync(join(root, ".editorconfig"), "root = true\n");

    const { code, document } = await runJson(["update"], root);

    expect(code).toBe(2);
    expect(document.conflicts.map((conflict) => conflict.id)).toEqual([".editorconfig"]);
  });

  it("refuses to run while another run holds the lock and replaces a stale lock", async () => {
    const root = tempProject();
    const files = runFiles(root, fakeRunner);

    mkdirSync(files.directory, { recursive: true });
    writeFileSync(files.lock, JSON.stringify({ pid: process.pid, host: hostname() }));

    const locked = await runJson(["init", "--install"], root);

    expect(locked.code).toBe(1);
    expect(locked.document.phases).toMatchObject([
      { phase: "apply", status: "failed" },
      { phase: "install", manager: "npm", status: "skipped" },
    ]);
    expect(locked.document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("APPLY_LOCKED");
    expect(existsSync(join(root, "package.json"))).toBe(false);

    writeFileSync(files.lock, JSON.stringify({ pid: 2 ** 22 + 12_345, host: hostname() }));

    expect((await runJson(["init"], root)).code).toBe(0);
    expect(existsSync(files.lock)).toBe(false);
  });

  it("holds the lock through installation and hook activation", async () => {
    const root = tempProject();
    const files = runFiles(root, fakeRunner);

    expect((await runJson(["init"], root)).code).toBe(0);

    // A run with nothing to write still takes the lock before it installs.
    mkdirSync(files.directory, { recursive: true });
    writeFileSync(files.lock, JSON.stringify({ pid: process.pid, host: hostname() }));

    const blocked = recordingRunner();
    const locked = await runJson(["update", "--install"], root, blocked);

    expect(locked.code).toBe(1);
    expect(locked.document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("APPLY_LOCKED");
    expect(blocked.calls).toEqual([]);

    rmSync(files.lock);

    const held: boolean[] = [];
    const runner: ProcessRunner = {
      run: fakeRunner.run,
      stream: () => {
        held.push(existsSync(files.lock));

        return { status: 0 };
      },
    };

    const result = await runJson(["update", "--install", "--commit-messages", "conventional"], root, runner);

    expect(result.code).toBe(0);
    expect(held).toEqual([true]);
    expect(existsSync(files.lock)).toBe(false);
  });

  it("removes the temporary files a killed run left beside its targets, and ignores them in Git", async () => {
    const leftovers = {
      "src/index.js": "export {};\n",
      ".package.json.0123456789ab.configra-tmp": "{",
      ".configra/.state.json.ba9876543210.configra-tmp": "{",
      ".notes.txt.0123456789ab.configra-tmp": "mine",
    };

    const root = tempProject(leftovers);

    expect((await runJson(["init"], root)).code).toBe(0);
    expect(existsSync(join(root, ".package.json.0123456789ab.configra-tmp"))).toBe(false);
    expect(existsSync(join(root, ".configra/.state.json.ba9876543210.configra-tmp"))).toBe(false);
    expect(existsSync(join(root, ".notes.txt.0123456789ab.configra-tmp"))).toBe(true);
    expect(readFileSync(join(root, ".gitignore"), "utf8").split("\n")).toContain("*.configra-tmp");
  });

  it("keeps the lock and marker in the Git directory inside a repository", async () => {
    const root = tempProject();

    gitInit(root);

    const files = runFiles(root, fakeRunner);

    expect(files.directory).toBe(join(root, ".git", "configra"));
    expect((await runJson(["init"], root)).code).toBe(0);
    expect(existsSync(join(root, ".configra/tmp"))).toBe(false);
  });

  it("stops when the project changes after planning", async () => {
    const root = tempProject({ "package.json": '{\n  "name": "app"\n}\n' });
    const { code, document } = await runWithHooks(["init"], root, {
      afterPlanCheck: () => writeFileSync(join(root, "package.json"), '{\n  "name": "changed"\n}\n'),
    });

    expect(code).toBe(1);
    expect(document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("APPLY_PROJECT_CHANGED");
    expect(listTree(root)).toEqual(["package.json"]);
  });

  it.skipIf(isWindows)("won't write through a symlink created after planning", async () => {
    const root = tempProject();
    const outside = tempProject({}, "outside");

    gitInit(root);

    const { code, document } = await runWithHooks(["init"], root, {
      afterPlanCheck: () => symlinkSync(outside, join(root, ".configra")),
    });

    // The snapshot records each target's parent directories, so the new link reads as a change.
    expect(code).toBe(1);
    expect(document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("APPLY_PROJECT_CHANGED");
    expect(readdirSync(outside)).toEqual([]);
  });

  it("won't write into a Git repository created inside the project after planning", async () => {
    const root = tempProject();

    gitInit(root);

    const { code, document } = await runWithHooks(["init"], root, {
      afterPlanCheck: () => mkdirSync(join(root, ".configra/.git"), { recursive: true }),
    });

    expect(code).toBe(1);
    expect(document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("APPLY_PROJECT_CHANGED");
    expect(listTree(root)).toEqual([]);
  });
});

describe("line endings", () => {
  it("treats a CRLF checkout of generated files as unchanged and keeps CRLF on updates", async () => {
    const root = tempProject();

    await runJson(["init"], root);

    for (const path of listTree(root)) {
      writeFileSync(join(root, path), read(root, path).replaceAll("\n", "\r\n"));
    }

    await expectUpToDate(root);

    expect((await runJson(["update", "--commit-messages", "conventional"], root)).code).toBe(0);
    expect(read(root, "lefthook.yml")).toContain("--mode conventional '{1}'\r\n");
    expect(read(root, "lefthook.yml").replaceAll("\r\n", "")).not.toContain("\n");
  });
});

describe("generated configuration in ESM and CommonJS consumers", () => {
  /**
   * Runs a package script's tool from the repository's own installed tools.
   */
  function runTool(root: string, executable: string, args: string[]): { status: number | null; output: string } {
    const result = spawn.sync(join(root, "node_modules", ".bin", executable), args, { cwd: root, encoding: "utf8" });

    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  }

  for (const [label, manifest, extension] of [
    ["ESM", { name: "esm-app", private: true, type: "module" }, "js"],
    ["CommonJS", { name: "cjs-app", private: true, type: "commonjs" }, "mjs"],
  ] as const) {
    it(`loads the generated entry files in a ${label} package and passes its own checks`, async () => {
      const root = tempProject({
        "package.json": `${JSON.stringify(manifest, null, 2)}\n`,
        "src/index.js":
          label === "ESM" ? 'export const greeting = "Hello";\n' : 'module.exports = { greeting: "Hello" };\n',
        "README.md": "# App\n\nA small app.\n",
      });

      expect((await runJson(["init"], root)).code).toBe(0);
      expect(existsSync(join(root, `eslint.config.${extension}`))).toBe(true);
      expect(existsSync(join(root, `prettier.config.${extension}`))).toBe(true);
      expect(JSON.parse(read(root, "package.json"))).toMatchObject({ type: manifest.type });

      symlinkSync(repoModules, join(root, "node_modules"), "junction");

      for (const [executable, args] of [
        ["prettier", ["--check", "."]],
        ["eslint", ["."]],
        ["markdownlint-cli2", ["**/*.md"]],
      ] as const) {
        const result = runTool(root, executable, [...args]);

        expect(result.status, `${executable}: ${result.output}`).toBe(0);
      }

      writeFileSync(join(root, "src/index.js"), "const unused = 1\n");

      expect(runTool(root, "eslint", ["."]).status).toBe(1);
      expect(runTool(root, "prettier", ["--check", "."]).status).toBe(1);
    });
  }
});

describe("undecided conflicts", () => {
  it("refuses to apply a plan with undecided conflicts, whichever path approved it", () => {
    const root = tempProject({ ".editorconfig": "root = true\n" });
    const parsed = parseCliArgs(["init"]);
    const args = parsed.args as ParsedArgs;
    const planned = planWorkflow("init", args, { cwd: root, version: "0.1.0", runner: fakeRunner, interactive: true });

    expect(planned.plan?.conflicts.some((conflict) => !conflict.decision)).toBe(true);

    applyWorkflow(args, planned, fakeRunner);

    expect(planned.report.exitCode).toBe(2);
    expect(planned.report.status).toBe("conflicts");
    expect(planned.report.diagnostics.map((diagnostic) => diagnostic.code)).toContain("APPLY_CONFLICTS_UNRESOLVED");
    expect(listTree(root)).toEqual([".editorconfig"]);

    // Save config only writes just the saved selections and leaves the conflicts for a later run.
    const saved = planWorkflow("init", args, { cwd: root, version: "0.1.0", runner: fakeRunner, interactive: true });

    applyWorkflow(args, saved, fakeRunner, { saveOnly: true });

    expect(saved.report.exitCode).toBe(0);
    expect(listTree(root)).toEqual([".configra/config.json", ".editorconfig"]);
  });
});
