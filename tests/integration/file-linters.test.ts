/**
 * The opt-in file linters: which files each one gets, the settings the project owns, and how the SQL dialect is
 * selected.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { recordStagedRun } from "../hooks.js";
import { runJson, runTerminal, tempProject, writeFiles } from "../helpers.js";

const files = {
  "package.json": '{ "type": "module" }\n',
  "README.md": "# Example\n",
  "src/index.js": "export const one = 1;\n",
  "bin/setup.sh": "#!/usr/bin/env bash\n",
  "db/schema.sql": "SELECT 1\n",
  Dockerfile: "FROM debian:13\n",
  "docker/app.Dockerfile": "FROM debian:13\n",
  "Dockerfile.dockerignore": "node_modules\n",
  "scripts/build.ps1": "Write-Output 'hi'\n",
  "config/app.toml": "a = 1\n",
};

const allTools = "shellcheck,shfmt,sqlfluff,hadolint,psscriptanalyzer,tombi,cspell";

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Returns the project's npm scripts.
 */
function scripts(root: string): Record<string, string> {
  return (JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> }).scripts;
}

/**
 * Runs Configra and expects it to succeed.
 */
async function succeed(root: string, ...argv: string[]) {
  const { code, document } = await runJson(argv, root);

  expect(code, JSON.stringify([document.diagnostics, document.conflicts])).toBe(0);

  return document;
}

/**
 * Sets up a Node.js project with the given tools added.
 */
async function setUp(tools: string, more: Record<string, string> = {}, ...argv: string[]) {
  const root = tempProject({ ...files, ...more });
  const document = await succeed(root, "init", "--project", "node", "--add-tools", tools, ...argv);

  return { root, document };
}

describe("the file linters", () => {
  it("run in the aggregate scripts, and report the programs npm doesn't provide", async () => {
    const { root, document } = await setUp(allTools, {}, "--sql-dialect", "postgres");
    const helper = "node .configra/scripts/linters.mjs";

    expect(scripts(root)).toMatchObject({
      "lint:shell": `${helper} shellcheck`,
      "lint:sql": `${helper} sqlfluff --dialect=postgres`,
      "lint:docker": `${helper} hadolint`,
      "lint:powershell": `${helper} psscriptanalyzer`,
      "lint:toml": "tombi lint",
      "lint:spelling":
        'cspell lint --no-progress --dot --no-must-find-files "**/*.{md,mdx,js,mjs,cjs,sh,bash,sql,ps1,psm1,psd1}"',
    });
    expect(scripts(root)["lint:fix"]).toContain(`${helper} sqlfluff --fix --dialect=postgres`);
    expect(scripts(root)["format:check"]).toMatch(
      /&& node \.configra\/scripts\/linters\.mjs shfmt && tombi format --check$/,
    );
    expect(scripts(root).format).toMatch(/&& node \.configra\/scripts\/linters\.mjs shfmt --fix && tombi format$/);

    for (const name of ["shellcheck", "shfmt", "sqlfluff", "hadolint", "PSScriptAnalyzer"]) {
      expect(document.prerequisites).toContainEqual(expect.objectContaining({ name, status: "ok" }));
    }

    expect(Object.keys(document.dependencies.npm.add)).toEqual(expect.arrayContaining(["cspell", "tombi"]));
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("get only their own staged files", async () => {
    const { root } = await setUp(allTools, {}, "--sql-dialect", "mysql");
    writeFiles(root, { "node_modules/a/run.sh": "" });

    const staged = recordStagedRun(root, [...Object.keys(files), "node_modules/a/run.sh"]);

    expect(staged.get(".: shellcheck")).toEqual(["bin/setup.sh"]);
    expect(staged.get(".: shfmt")).toEqual(["bin/setup.sh"]);
    expect(staged.get(".: sqlfluff")).toEqual(["db/schema.sql"]);
    expect(staged.get(".: psscriptanalyzer")).toEqual(["scripts/build.ps1"]);
    expect(staged.get(".: tombi")).toEqual(["config/app.toml"]);
    expect(staged.get(".: tombi-format")).toEqual(["config/app.toml"]);
    expect(staged.get(".: cspell")).toEqual([
      "README.md",
      "bin/setup.sh",
      "db/schema.sql",
      "scripts/build.ps1",
      "src/index.js",
    ]);

    // The helper leaves out the ignore file, whose name matches the hook's glob.
    expect(staged.get(".: hadolint")).toEqual(["Dockerfile", "Dockerfile.dockerignore", "docker/app.Dockerfile"]);
  });

  it("create each settings file once, and keep the project's own", async () => {
    const own = "disable=SC2034\n";
    const { root } = await setUp(allTools, { ".shellcheckrc": own }, "--sql-dialect", "mysql");

    expect(read(root, ".shellcheckrc")).toBe(own);
    expect(read(root, ".sqlfluff")).toContain("\ndialect = mysql\n");
    expect(read(root, ".hadolint.yaml")).toContain("\nfailure-threshold: info\n");
    expect(existsSync(join(root, "PSScriptAnalyzerSettings.psd1"))).toBe(true);
    expect(read(root, "project-words.txt")).toMatch(/^# /);
    expect(read(root, "tombi.toml")).toContain('\nextends = [".configra/tombi.toml"]\n');
    expect(JSON.parse(read(root, "cspell.json"))).toMatchObject({ import: ["./.configra/cspell.json"] });
    expect(JSON.parse(read(root, ".configra/cspell.json"))).toMatchObject({
      globRoot: "..",
      ignorePaths: expect.arrayContaining(["**/node_modules/**", "**/.configra/**"]) as unknown,
    });

    // The scripts pass a changed dialect, so the project's file doesn't have to follow.
    await succeed(root, "update", "--sql-dialect", "sqlite");
    expect(scripts(root)["lint:sql"]).toContain("--dialect=sqlite");
    expect(read(root, ".sqlfluff")).toContain("\ndialect = mysql\n");
  });

  it("give shfmt its style in .editorconfig, or as options without one", async () => {
    const { root } = await setUp("shfmt");

    expect(read(root, ".editorconfig")).toContain(
      "[*.{sh,bash}]\nbinary_next_line = true\nswitch_case_indent = true\n",
    );

    await succeed(root, "update", "--remove-tools", "editorconfig");
    expect(scripts(root)["format:check"]).toContain("shfmt --indent=2 --binary-next-line --case-indent");
    expect(scripts(root).format).toContain("shfmt --fix --indent=2 --binary-next-line --case-indent");
  });

  it("are set up in the generated workflow and the editor", async () => {
    const { root } = await setUp(`${allTools},github-actions,vscode`, {}, "--sql-dialect", "mysql");
    const workflow = read(root, ".github/workflows/quality.yml");

    expect(workflow).toMatch(/\n {10}GOTOOLCHAIN=auto go install mvdan\.cc\/sh\/v3\/cmd\/shfmt@v\d/);
    expect(workflow).toMatch(/\n {10}pipx install sqlfluff==\d/);
    expect(workflow).toMatch(/\n {12}container="\$\(docker create hadolint\/hadolint:v[\d.]+@sha256:[0-9a-f]{64}\)"\n/);
    expect(JSON.parse(read(root, ".vscode/settings.json"))).toMatchObject({
      "[toml]": { "editor.defaultFormatter": "tombi-toml.tombi" },
      "[shellscript]": { "editor.defaultFormatter": "mkhl.shfmt" },
    });
    expect(
      (JSON.parse(read(root, ".vscode/extensions.json")) as { recommendations: string[] }).recommendations,
    ).toEqual(expect.arrayContaining(["streetsidesoftware.code-spell-checker", "sqlfluff.vscode-sqlfluff"]));
  });

  it("aren't offered to a WordPress site, whose checks cover only its selected directories", async () => {
    const { code, document } = await runJson(
      ["init", "--project", "wordpress-site", "--add-tools", "shellcheck"],
      tempProject({}),
    );

    expect(code).toBe(1);
    expect(document.diagnostics[0]).toMatchObject({ code: "SELECTION_TOOL_PRESET_UNSUPPORTED" });
  });
});

describe("the SQL dialect", () => {
  it("comes from the project's own .sqlfluff, and a check without one isn't set up", async () => {
    const { root } = await setUp("sqlfluff", { ".sqlfluff": "[sqlfluff]\ndialect = bigquery\n" });

    expect(scripts(root)["lint:sql"]).toContain("--dialect=bigquery");
    expect(JSON.parse(read(root, ".configra/config.json"))).toMatchObject({ sql: { dialect: "bigquery" } });

    const { code, document } = await runJson(
      ["init", "--project", "node", "--add-tools", "sqlfluff"],
      tempProject(files),
    );

    expect(code).toBe(1);
    expect(JSON.stringify(document.diagnostics)).toContain("--sql-dialect <dialect>");
  });

  it("has to be one SQLFluff reads", async () => {
    const { code, document } = await runJson(
      ["init", "--project", "node", "--add-tools", "sqlfluff", "--sql-dialect", "mongodb"],
      tempProject(files),
    );

    expect(code).toBe(1);
    expect(document.diagnostics[0]?.message).toContain("mongodb");
  });

  it("is inherited by a nested package, which can have its own", async () => {
    const root = tempProject({
      ...files,
      "api/package.json": '{ "name": "api" }\n',
      "reports/package.json": '{ "name": "reports" }\n',
      ".configra/config.json": JSON.stringify({
        version: 1,
        project: "node",
        layout: "nested",
        packages: ["api", "reports"],
        tools: ["prettier", "sqlfluff"],
        sql: { dialect: "mysql" },
        overrides: { reports: { sql: { dialect: "duckdb" } } },
      }),
    });

    await succeed(root, "update");

    const sql = (path: string) =>
      (JSON.parse(read(root, `${path}/package.json`)) as { scripts: Record<string, string> }).scripts["lint:sql"];

    expect(sql(".")).toContain("--dialect=mysql");
    expect(sql("api")).toContain("--dialect=mysql");
    expect(sql("reports")).toContain("--dialect=duckdb");
    expect(JSON.parse(read(root, ".configra/config.json"))).toMatchObject({
      overrides: { reports: { sql: { dialect: "duckdb" } } },
    });
  });

  it("is asked by the wizard for SQLFluff", async () => {
    const root = tempProject(files);
    const { code, asked, notes } = await runTerminal(["init"], root, [
      ...["node", "customize", ["javascript"], [], "community", ["prettier", "sqlfluff"], "plain", "sqlite"],
      "generate",
    ]);

    expect(code, notes.join("\n")).toBe(0);
    expect(asked).toContain("Which SQL dialect should SQLFluff read?");
    expect(scripts(root)["lint:sql"]).toContain("--dialect=sqlite");
  });
});

describe("an existing TOML setup", () => {
  it("is named in the preview, and left as it is", async () => {
    const taplo = "include = ['**/*.toml']\n";
    const { root, document } = await setUp("tombi", {
      "taplo.toml": taplo,
      "pyproject.toml": "[tool.tombi.format.rules]\nline-width = 100\n",
    });

    const found = document.diagnostics.filter(({ code }) => code === "PLAN_TOML_SETUP_FOUND");

    expect(found.map(({ path }) => path)).toEqual(["taplo.toml", "pyproject.toml"]);
    expect(read(root, "taplo.toml")).toBe(taplo);
  });

  it("raises a conflict for Tombi settings under another name", async () => {
    const root = tempProject({ ...files, ".tombi.toml": "" });
    const { code, document } = await runJson(["init", "--project", "node", "--add-tools", "tombi"], root);

    expect(code).toBe(2);
    expect(document.conflicts.map(({ id }) => id)).toEqual([".tombi.toml"]);
  });
});
