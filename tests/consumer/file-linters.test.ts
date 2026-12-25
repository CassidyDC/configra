/**
 * Clean consumer installs for the opt-in file linters, with passing and failing inputs for each one. Tombi and
 * CSpell come from npm. ShellCheck, shfmt, SQLFluff, Hadolint, and PowerShell have to be installed. These tests
 * install from the npm registry, so they need network access. Run them with `npm run test:consumer`.
 */

import spawn from "cross-spawn";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tempProject, writeFiles } from "../helpers.js";
import { configra, exec, expectFailures, expectPass, expectScriptsPass } from "./commands.js";

// A missing program fails instead of skipping its test where CONFIGRA_EXPECT_PROGRAMS is set.
const has = (...programs: string[]) =>
  process.env.CONFIGRA_EXPECT_PROGRAMS === "1" ||
  programs.every((program) => spawn.sync(program, ["--version"]).status === 0);

/**
 * Creates a Git repository with the given files, and sets up a project there with one linter or more.
 */
async function setUp(tools: string, files: Record<string, string>, ...argv: string[]): Promise<string> {
  const root = tempProject({ "package.json": '{ "type": "module" }\n', "README.md": "# Example\n", ...files });

  expectPass(root, "git", "init", "--initial-branch=main");
  expectPass(root, "git", "config", "user.email", "test@example.com");
  expectPass(root, "git", "config", "user.name", "Test");

  await configra(root, "init", "--project", "node", "--add-tools", tools, "--install", "--install-hooks", ...argv);
  expectScriptsPass(root);
  expectPass(root, "git", "add", "--all");

  // commitlint comes with the Conventional Commits rule, and the default rule rejects a type prefix.
  expectPass(
    root,
    "git",
    "commit",
    "-m",
    tools.includes("commitlint") ? "chore: set up the checks" : "Set up the checks",
  );

  return root;
}

/**
 * Expects the pre-commit hook to reject a staged file, and to name it.
 */
function expectRejected(root: string, path: string, content: string, text: string): void {
  writeFiles(root, { [path]: content });
  expectPass(root, "git", "add", "--", path);

  const rejected = exec(root, "git", "commit", "-m", "Add a file");

  expect(rejected.status, rejected.output).not.toBe(0);
  expect(rejected.output).toContain(text);
  expectPass(root, "git", "rm", "--cached", "--force", "--quiet", "--", path);
}

describe.skipIf(!has("shellcheck", "shfmt"))("shell linting consumer install", () => {
  it("lints with ShellCheck and formats with shfmt", async () => {
    const root = await setUp("shellcheck,shfmt", {
      "lib.sh": "#!/usr/bin/env bash\nexport greeting=hi\n",
      "run.sh": '#!/usr/bin/env bash\nsource ./lib.sh\necho "$greeting"\n',
      "vendor/bad.sh": "echo   $1\n",
    });

    const badFormat = '#!/bin/sh\nif true; then\necho "$1"\nfi\n';

    expectFailures(root, [
      ["lint:shell", "bad file.sh", "#!/bin/sh\necho $1\n", "SC2086"],
      ["format:check", "bad.sh", badFormat, "bad.sh"],
      ["format:check", "broken.bash", "if then\n", "broken.bash"],

      // Both tools accept only LF, which is why .gitattributes keeps it with the CRLF setting.
      ["lint:shell", "crlf.sh", "#!/bin/sh\r\necho hi\r\n", "SC1017"],
      ["format:check", "crlf.sh", "#!/bin/sh\r\necho hi\r\n", "crlf.sh"],
    ]);
    expectRejected(root, "bad.sh", "#!/bin/sh\necho $1\n", "SC2086");
    writeFiles(root, { "bad.sh": badFormat });
    expectPass(root, "npm", "run", "format");
    expect(readFileSync(join(root, "bad.sh"), "utf8")).toBe('#!/bin/sh\nif true; then\n  echo "$1"\nfi\n');

    // The same style without .editorconfig.
    await configra(root, "update", "--remove-tools", "editorconfig");
    expectScriptsPass(root);
  });
});

describe.skipIf(!has("sqlfluff"))("SQLFluff consumer install", () => {
  it("lints and fixes SQL in the selected dialect", async () => {
    const root = await setUp(
      "sqlfluff",
      { "schema.sql": "CREATE TABLE t (\n  id INT AUTO_INCREMENT PRIMARY KEY\n) ENGINE = InnoDB;\n" },
      ...["--sql-dialect", "mysql"],
    );

    const bad = "SELECT a, b from t WHERE a=1\n";

    expectFailures(root, [
      ["lint:sql", "query.sql", bad, "CP01"],
      ["lint:sql", "broken.sql", "SELEC a FROM;\n", "unparsable"],
    ]);
    expectRejected(root, "query.sql", bad, "CP01");
    expectPass(root, "npm", "run", "lint:fix");
    expect(readFileSync(join(root, "query.sql"), "utf8")).toBe("SELECT\n  a,\n  b\nFROM t\nWHERE a = 1\n");

    // The scripts pass the dialect, so .sqlfluff doesn't have to follow.
    await configra(root, "update", "--sql-dialect", "postgres");

    const other = exec(root, "npm", "run", "lint:sql");

    expect(other.status, other.output).not.toBe(0);
    expect(other.output).toContain("schema.sql");
  });
});

describe.skipIf(!has("hadolint"))("Hadolint consumer install", () => {
  it("lints Dockerfiles with the project's rules", async () => {
    const root = await setUp("hadolint", {
      Dockerfile: "FROM debian:13\n",
      "Dockerfile.dockerignore": "node_modules\n",
    });

    const bad = "FROM debian\n";

    expectFailures(root, [
      ["lint:docker", "app.Dockerfile", bad, "DL3006"],
      ["lint:docker", "docker/Dockerfile.dev", "FROM debian:13\nFETCH x\n", "Dockerfile.dev:2"],
    ]);
    expectRejected(root, "docker/Dockerfile", bad, "DL3006");
    writeFiles(root, { ".hadolint.yaml": "ignored:\n  - DL3006\n" });
    expectPass(root, "npm", "run", "lint:docker");
  });
});

describe.skipIf(!has("pwsh"))("PSScriptAnalyzer consumer install", () => {
  it("lints and fixes PowerShell scripts", async () => {
    const root = await setUp("psscriptanalyzer", { "ok.ps1": "Write-Output 'hi'\n" });
    const bad = "function Get-Thing {\n    param($Name)\n    gci $Name\n}\n";

    expectFailures(root, [
      ["lint:powershell", "odd [1] é.ps1", bad, "PSAvoidUsingCmdletAliases"],
      ["lint:powershell", "broken.ps1", "function {{{\n", "ParseError"],
    ]);
    expectRejected(root, "bad.ps1", bad, "bad.ps1:3:5 Warning PSAvoidUsingCmdletAliases");
    expectPass(root, "npm", "run", "lint:fix");

    // The fix leaves the encoding alone, without the byte order mark PSScriptAnalyzer adds.
    expect(readFileSync(join(root, "bad.ps1"), "utf8")).toBe(bad.replace("gci", "Get-ChildItem"));
  });
});

describe("Tombi consumer install", () => {
  it("formats TOML, and validates the files with a schema", async () => {
    const root = await setUp("tombi", { "vendor/bad.toml": "a=1\n" });
    const bad = "[b]\nc = [1,2]\n";

    expectFailures(root, [
      ["format:check", "config/app.toml", bad, "app.toml"],
      ["lint:toml", "broken.toml", "a = \n", "broken.toml"],
      ["lint:toml", "pyproject.toml", '[project]\nname = 5\nversion = "1"\n', "pyproject.toml"],
    ]);
    expectRejected(root, "config/app.toml", bad, "app.toml");
    expectRejected(root, "config/(eu)/[id].toml", bad, "[id].toml");
    expectRejected(root, "config/{eu}/[a]/-[b].toml", "a = \n", "-[b].toml");

    // Tombi can't format a file that it can't parse.
    rmSync(join(root, "config/{eu}"), { recursive: true });
    expectPass(root, "npm", "run", "format");
    expect(readFileSync(join(root, "config/app.toml"), "utf8")).toBe("[b]\nc = [1, 2]\n");
    expect(readFileSync(join(root, "vendor/bad.toml"), "utf8")).toBe("a=1\n");
  });
});

describe("CSpell consumer install", () => {
  it("checks documentation and source files with the project's vocabulary", async () => {
    // The other tools' generated files are in its scope too, so none of their words may be unknown.
    const root = await setUp(
      "cspell,tombi,shellcheck,shfmt,sqlfluff,hadolint,psscriptanalyzer,agents-md,github-actions,vscode,commitlint",
      { "vendor/bad.md": "A frobnicated wrold.\n" },
      ...["--sql-dialect", "mysql"],
    );

    const bad = "A frobnicated word.\n";

    expectFailures(root, [
      ["lint:spelling", "docs/guide.md", bad, "frobnicated"],
      ["lint:spelling", ".github/guide.md", bad, "frobnicated"],
      ["lint:spelling", "src/index.js", "export const wrold = 1;\n", "wrold"],
    ]);
    expectRejected(root, "docs/guide.md", bad, "frobnicated");
    expectRejected(root, "docs/(eu)/[id].md", bad, "frobnicated");
    expectRejected(root, "-notes.md", bad, "frobnicated");
    writeFiles(root, { "project-words.txt": `${readFileSync(join(root, "project-words.txt"), "utf8")}frobnicated\n` });
    expectPass(root, "npm", "run", "lint:spelling");
  });
});
