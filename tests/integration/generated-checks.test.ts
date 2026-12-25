/**
 * Runs a freshly generated project's own `format:check` and `lint` with the tools installed in this
 * repository, so a formatting setting that breaks Configra's own files fails offline. The projects are
 * created under this repository's `.cache/`, where Node.js resolves the tools from its `node_modules`, and
 * npm puts the repository's `node_modules/.bin` on the scripts' path.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import spawn from "cross-spawn";
import { afterAll, describe, expect, it } from "vitest";
import { devellaPackages, devellaSelections, devellaSite } from "../fixtures/wordpress.js";
import { runJson, writeFiles } from "../helpers.js";

const cacheRoot = fileURLToPath(new URL("../../.cache/generated-checks/", import.meta.url));
const binDirectory = fileURLToPath(new URL("../../node_modules/.bin/", import.meta.url));

mkdirSync(cacheRoot, { recursive: true });

afterAll(() => {
  rmSync(cacheRoot, { recursive: true, force: true });
});

/**
 * Creates an empty caller directory with a `project/` inside, under this repository.
 */
function cachedProject(files: Record<string, string>): { caller: string; root: string } {
  const caller = mkdtempSync(join(cacheRoot, "run-"));
  const root = join(caller, "project");

  mkdirSync(root);
  writeFiles(root, files);

  return { caller, root };
}

/**
 * Runs a package script in the project and returns its status and output.
 */
function npmRun(root: string, script: string): { status: number | null; output: string } {
  const result = spawn.sync("npm", ["run", "--silent", script], { cwd: root, encoding: "utf8" });

  return { status: result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

/**
 * Generates the project from a selections file and expects `format:check` and `lint` to pass.
 */
async function generateAndCheck(
  caller: string,
  root: string,
  selections: Record<string, unknown>,
  flags: string[] = [],
): Promise<void> {
  writeFileSync(join(caller, "selections.json"), JSON.stringify(selections));

  const result = await runJson(["init", "--config", "selections.json", "--cwd", "project", ...flags], caller);

  expect(result.code, JSON.stringify(result.document.diagnostics)).toBe(0);

  for (const script of ["format:check", "lint"]) {
    const outcome = npmRun(root, script);

    expect(outcome.status, `${script}: ${outcome.output}`).toBe(0);
  }
}

const settings: Array<[string, Record<string, unknown>]> = [
  ["the defaults", {}],
  ["tab indents", { indentStyle: "tab" }],
  ["4-space indents", { indentSize: 4 }],
  ["a 100-character line width", { lineWidth: 100 }],
  ["single quotes", { quoteStyle: "single" }],
  ["no semicolons", { semicolons: false }],
  ["ES5 trailing commas", { trailingCommas: "es5" }],
  ["no trailing commas", { trailingCommas: "none" }],
  ["no bracket spacing", { bracketSpacing: false }],
];

describe.concurrent("a generated project passes its own checks", () => {
  it.each(settings)("with %s", { timeout: 120_000 }, async (_name, formatting) => {
    const { caller, root } = cachedProject({ "README.md": "# Project\n\nA sample project.\n" });

    await generateAndCheck(caller, root, { version: 1, project: "node", formatting });
  });

  it.each(settings)(
    "with the type check, VS Code, AGENTS.md, and %s",
    { timeout: 120_000 },
    async (_name, formatting) => {
      const { caller, root } = cachedProject({
        "README.md": "# Project\n\nA sample project.\n",
        // A source file that every formatting setting leaves alone.
        "src/index.ts": "export function noop(): void {}\n",
      });

      // The starter tsconfig.json, the .vscode files, and AGENTS.md have to pass the project's formatting.
      await generateAndCheck(caller, root, { version: 1, project: "node", languages: ["typescript"], formatting }, [
        "--add-tools",
        "tsc,vscode,agents-md",
      ]);
    },
  );

  it("with AGENTS.md and markdownlint's style rules, which are on without Prettier", { timeout: 120_000 }, async () => {
    const { caller, root } = cachedProject({ "packages/a directory with a long name/index.js": "export {};\n" });

    writeFileSync(
      join(caller, "selections.json"),
      JSON.stringify({
        version: 1,
        project: "node",
        layout: "nested",
        packages: ["packages/a directory with a long name"],
        tools: ["markdownlint", "lefthook", "agents-md"],
      }),
    );

    const result = await runJson(["init", "--config", "selections.json", "--cwd", "project"], caller);

    expect(result.code, JSON.stringify(result.document.diagnostics)).toBe(0);

    const linted = npmRun(root, "lint:md");

    expect(linted.status, linted.output).toBe(0);
  });

  it("failing the type check on a type error and lint on a promise nothing awaits", { timeout: 120_000 }, async () => {
    const { caller, root } = cachedProject({
      "README.md": "# Project\n\nA sample project.\n",
      "src/index.ts": "export const load = (): Promise<number> => Promise.resolve(1);\n",
    });

    await generateAndCheck(caller, root, { version: 1, project: "node", languages: ["typescript"] }, [
      "--add-tools",
      "tsc",
    ]);

    writeFileSync(join(root, "src/count.ts"), 'export const count: number = "one";\n');

    const typed = npmRun(root, "typecheck");

    expect(typed.status).not.toBe(0);
    expect(typed.output).toContain("TS2322");
    expect(npmRun(root, "lint:js").status).toBe(0);
    expect(npmRun(root, "lint").status).not.toBe(0);

    writeFileSync(join(root, "src/count.ts"), 'import { load } from "./index.js";\n\nload();\n');

    const linted = npmRun(root, "lint:js");

    expect(npmRun(root, "typecheck").status).toBe(0);
    expect(linted.status).not.toBe(0);
    expect(linted.output).toContain("@typescript-eslint/no-floating-promises");
  });

  it("with CRLF line endings", { timeout: 120_000 }, async () => {
    const { caller, root } = cachedProject({ "README.md": "# Project\r\n\r\nA sample project.\r\n" });

    await generateAndCheck(caller, root, { version: 1, project: "node", formatting: { endOfLine: "crlf" } });
  });

  it("skipping each exclusion form, with a directory path anchored to the root", { timeout: 120_000 }, async () => {
    const bad = "const  unused = {a:1}\n";
    const { caller, root } = cachedProject({
      "README.md": "# Project\n\nA sample project.\n",
      "docs/api/bad.js": bad,
      "src/generated/bad.js": bad,
      "src/bad.gen.js": bad,
    });

    await generateAndCheck(caller, root, {
      version: 1,
      project: "node",
      exclusions: { add: ["docs/api/", "generated/", "*.gen.js"] },
    });

    writeFileSync(join(root, "src/index.js"), "export const value = 1;\n");
    mkdirSync(join(root, "lib/docs/api"), { recursive: true });
    writeFileSync(join(root, "lib/docs/api/bad.js"), "const unused = 1;\n");

    expect(npmRun(root, "lint").status).not.toBe(0);
  });

  it("skipping files the project's .gitignore matches", { timeout: 120_000 }, async () => {
    const { caller, root } = cachedProject({
      "README.md": "# Project\n\nA sample project.\n",
      ".gitignore": "out/\n",
      "out/bundle.js": "const  unused = {a:1}\n",
    });

    await generateAndCheck(caller, root, { version: 1, project: "node" });
  });

  it("without formatting a package manager's lockfile", { timeout: 120_000 }, async () => {
    const { caller, root } = cachedProject({
      "npm-shrinkwrap.json": '{"name":"app","lockfileVersion":3,\n"packages":{}}\n',
      "pnpm-lock.yaml": "lockfileVersion: '9.0'\n\n\nsettings:\n    autoInstallPeers:   true\n",
    });

    await generateAndCheck(caller, root, { version: 1, project: "node" });
  });

  it("without a .gitignore", { timeout: 120_000 }, async () => {
    const { caller, root } = cachedProject({ "README.md": "# Project\n\nA sample project.\n" });

    await generateAndCheck(caller, root, {
      version: 1,
      project: "node",
      tools: ["editorconfig", "prettier", "markdownlint", "eslint"],
    });
  });

  it("without checking or fixing a nested Git repository", { timeout: 120_000 }, async () => {
    const childFiles = {
      "child/index.js": "const  messy = {a:1}\nconsole.log(messy)\n",
      "child/README.md": "Title\n=====\n\n* item\n",
    };
    const { caller, root } = cachedProject({
      "README.md": "# Project\n\nA sample project.\n",
      "child/.git/HEAD": "ref: refs/heads/main\n",
      ...childFiles,
    });

    await generateAndCheck(caller, root, { version: 1, project: "node" });

    const fix = npmRun(root, "format");

    expect(fix.status, fix.output).toBe(0);

    for (const [path, content] of Object.entries(childFiles)) {
      expect(readFileSync(join(root, path), "utf8"), path).toBe(content);
    }
  });

  it("in Devella's site layout, and fails when a selected package has a lint error", { timeout: 120_000 }, async () => {
    // Only tools installed in this repository: JavaScript with the community rules, in the site's tab style.
    const { caller, root } = cachedProject({
      ...devellaSite(),
      [`${devellaPackages.theme}/main.js`]: "const greeting = 'Hello';\n\nexport default greeting;\n",
    });

    await generateAndCheck(caller, root, {
      ...devellaSelections(),
      languages: ["javascript"],
      standards: { javascript: "community" },
      tools: ["editorconfig", "gitignore", "gitattributes", "prettier", "markdownlint", "eslint"],
      formatting: { indentStyle: "tab", indentSize: 4, quoteStyle: "single", trailingCommas: "es5" },
    });

    writeFileSync(join(root, devellaPackages.theme, "bad.js"), "const unused = 1;\n");

    expect(npmRun(root, "lint").status).not.toBe(0);
  });
});

describe("the generated pre-commit hook", () => {
  /**
   * Runs a command in the project with this repository's tools on the path, as `npx --no` finds them.
   */
  function exec(root: string, command: string, ...args: string[]): { status: number | null; output: string } {
    const path = `${binDirectory}${delimiter}${process.env.PATH ?? ""}`;
    const result = spawn.sync(command, args, {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, PATH: path, Path: path, NO_COLOR: "1" },
    });

    return { status: result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
  }

  it("checks staged files whose names look like options or globs", { timeout: 120_000 }, async () => {
    const { caller, root } = cachedProject({
      "README.md": "# Project\n\nA sample project.\n",
      "packages/api/package.json": '{\n  "name": "api",\n  "private": true\n}\n',
    });

    await generateAndCheck(caller, root, {
      version: 1,
      project: "node",
      layout: "nested",
      packages: ["packages/api"],
    });

    for (const args of [
      ["init", "-q"],
      ["config", "user.email", "test@example.com"],
      ["config", "user.name", "Test"],
      ["config", "core.autocrlf", "false"],
    ]) {
      expect(exec(root, "git", ...args).status).toBe(0);
    }

    expect(exec(root, "lefthook", "install").status).toBe(0);
    expect(exec(root, "git", "add", "-A").status).toBe(0);
    expect(exec(root, "git", "commit", "-qm", "Set up").status).toBe(0);

    // Each file has one problem that only its tool reports, so a commit that passes skipped the file.
    const failing: Array<[string, string, string]> = [
      ["--write.json", '{"a":   1}\n', "--write.json"],
      ["--fix.js", "const unused = 1;\n", "'unused' is assigned a value but never used"],
      ["--fix.md", "# Title\n\n# Title\n", "MD025"],
      ["app/(shop)/[id]/data.json", '{"a":   1}\n', "data.json"],
      ["app/(shop)/[id]/page.js", "const unused = 1;\n", "'unused' is assigned a value but never used"],
      ["app/(shop)/[id]/notes.md", "# Title\n\n# Title\n", "MD025"],
      ["#draft.md", "# Title\n\n# Title\n", "MD025"],
      ["!important.md", "# Title\n\n# Title\n", "MD025"],
      ["packages/api/(docs)/[id].md", "# Title\n\n# Title\n", "MD025"],
    ];

    for (const [name, content, problem] of failing) {
      writeFiles(root, { [name]: content });
      expect(exec(root, "git", "add", "--", name).status).toBe(0);

      const commit = exec(root, "git", "commit", "-qm", `Add ${name}`);

      expect(commit.status, `${name}: ${commit.output}`).not.toBe(0);
      expect(commit.output, name).toContain(problem);
      expect(exec(root, "git", "rm", "-q", "--cached", "--", name).status).toBe(0);
      rmSync(join(root, name));
    }

    // The project's own ignores still apply to a staged file.
    const own = readFileSync(join(root, ".markdownlint-cli2.mjs"), "utf8");

    writeFileSync(
      join(root, ".markdownlint-cli2.mjs"),
      own.replace("...configra,", '...configra,\n  ignores: [...configra.ignores, "drafts/**"],'),
    );
    writeFiles(root, {
      "--ok.js": "export const value = 1;\n",
      "--ok.md": "# Ok\n",
      "app/(shop)/ok.md": "# Ok\n",
      "drafts/[id].md": "# Title\n\n# Title\n",
    });
    expect(exec(root, "git", "add", "-A").status).toBe(0);

    const clean = exec(root, "git", "commit", "-qm", "Add names like options and globs");

    expect(clean.status, clean.output).toBe(0);
  });
});
