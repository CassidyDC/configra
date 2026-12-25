import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Value } from "typebox/value";
import { describe, expect, it } from "vitest";
import { parseCliArgs, type ParsedArgs } from "../../src/cli/args.js";
import { planWorkflow } from "../../src/generator/workflow.js";
import { readVersion } from "../../src/cli/version.js";
import type { Plan } from "../../src/generator/plan/index.js";
import { outputSchema } from "../../src/schemas/output.js";
import { siteWith } from "../fixtures/wordpress.js";
import { fakeRunner, runCli, runJson, tempProject } from "../helpers.js";

/**
 * Plans in-process and returns the internal plan, including file contents.
 */
function planFor(argv: string[], root: string): Plan {
  const parsed = parseCliArgs(argv);

  expect(parsed.ok).toBe(true);

  const result = planWorkflow((parsed.args as ParsedArgs).command ?? "init", parsed.args as ParsedArgs, {
    cwd: root,
    version: readVersion(),
    runner: fakeRunner,
    interactive: false,
  });

  expect(result.report.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);

  return result.plan as Plan;
}

/**
 * Returns the planned content of one file.
 */
function contentOf(plan: Plan, path: string): string {
  const write = plan.writes.find((candidate) => candidate.path === path);

  expect(write, `${path} is planned`).toBeDefined();

  return write?.content ?? "";
}

/**
 * Writes a plan's files to disk, standing in for the apply phase.
 */
function applyWrites(root: string, plan: Plan): void {
  for (const write of plan.writes) {
    const target = join(root, write.path);

    if (write.content === null) {
      rmSync(target, { force: true });
    } else {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, write.content);
    }
  }
}

/**
 * Lists every file under a directory, for read-only checks.
 */
function listTree(root: string): string[] {
  return readdirSync(root, { recursive: true, encoding: "utf8" }).sort();
}

describe("dry-run planning", () => {
  it("plans a fresh Node.js project as one valid JSON document without prompting or writing", async () => {
    const root = tempProject();
    const { code, document, stderr } = await runJson(["init", "--dry-run"], root);

    expect(code).toBe(0);
    expect(stderr).toBe("");
    expect(Value.Check(outputSchema, document)).toBe(true);
    expect(document.status).toBe("changes");
    expect(document.changes.map((change) => change.path)).toEqual([
      ".configra/config.json",
      ".configra/eslint.mjs",
      ".configra/markdownlint-cli2.mjs",
      ".configra/prettier.mjs",
      ".configra/scripts/commit-msg.mjs",
      ".configra/scripts/staged-files.mjs",
      ".configra/state.json",
      ".editorconfig",
      ".gitattributes",
      ".gitignore",
      ".markdownlint-cli2.mjs",
      ".prettierignore",
      "eslint.config.js",
      "lefthook-project.yml",
      "lefthook.yml",
      "package.json",
      "prettier.config.js",
    ]);
    expect(listTree(root)).toEqual([]);
  });

  it.each([
    { languages: "javascript", ui: "", ts: false, react: false },
    { languages: "typescript", ui: "", ts: true, react: false },
    { languages: "javascript,typescript", ui: "", ts: true, react: false },
    { languages: "javascript", ui: "react", ts: false, react: true },
    { languages: "typescript", ui: "react", ts: true, react: true },
    { languages: "javascript,typescript", ui: "react", ts: true, react: true },
  ])("covers $languages with ui=$ui", ({ languages, ui, ts, react }) => {
    const plan = planFor(["init", "--dry-run", `--languages=${languages}`, `--ui=${ui}`], tempProject());
    const eslint = contentOf(plan, ".configra/eslint.mjs");
    const dependencies = Object.keys(plan.dependencies.npm.add);

    expect(eslint.includes('import tseslint from "typescript-eslint";')).toBe(ts);
    expect(eslint.includes("eslintReact.configs")).toBe(react);
    expect(eslint.includes("disable-conflict-eslint-plugin-react-hooks")).toBe(react);
    expect(dependencies.includes("typescript-eslint")).toBe(ts);
    expect(dependencies.includes("@eslint-react/eslint-plugin")).toBe(react);
    expect(dependencies.includes("typescript")).toBe(ts || react);

    if (react && languages.includes("javascript")) {
      expect(eslint).toContain('"**/*.{js,mjs,cjs,jsx}"');
    }

    if (react && ts) {
      expect(eslint).toContain('"**/*.{ts,mts,cts,tsx}"');
    }
  });

  it("uses the WordPress JavaScript standard with WordPress formatting and no Prettier rule", () => {
    const plan = planFor(["init", "--dry-run", "--standard", "javascript=wordpress"], tempProject());

    expect(contentOf(plan, ".configra/eslint.mjs")).toContain("wordpress.configs.recommended");
    expect(contentOf(plan, ".configra/eslint.mjs")).toContain('"prettier/prettier": "off"');
    expect(contentOf(plan, ".configra/prettier.mjs")).toContain("...wordpress");
    expect(contentOf(plan, ".editorconfig")).toContain("indent_style = tab");
    expect(plan.dependencies.npm.add).toMatchObject({
      "@wordpress/eslint-plugin": expect.any(String),
      "@wordpress/prettier-config": expect.any(String),
    });
    expect(plan.dependencies.npm.add).not.toHaveProperty("@eslint/js");
  });

  it("produces identical plans for the same project in differently named checkouts", async () => {
    const files = {
      "package.json": '{\n  "name": "demo",\n  "type": "module"\n}\n',
      "src/index.ts": "export const a = 1;\n",
      ".configra/config.json": JSON.stringify({
        version: 1,
        project: "node",
        languages: ["typescript"],
        ui: ["react"],
      }),
    };

    const first = tempProject(files, "alpha");
    const second = tempProject(files, "beta-checkout");
    const a = await runJson(["update", "--dry-run"], first);
    const b = await runJson(["update", "--dry-run"], second);

    expect(a.document).toEqual(b.document);
    expect(planFor(["update", "--dry-run"], first).writes).toEqual(planFor(["update", "--dry-run"], second).writes);
  });

  it("rejects unsupported standard combinations with one JSON error document", async () => {
    const { code, document } = await runJson(
      ["init", "--dry-run", "--languages=javascript,typescript", "--standard", "typescript=wordpress"],
      tempProject(),
    );

    expect(code).toBe(1);
    expect(document.status).toBe("error");
    expect(document.diagnostics[0]?.code).toBe("SELECTION_UNSUPPORTED_STANDARDS");
    expect(Value.Check(outputSchema, document)).toBe(true);
  });

  it("prints argument errors as one JSON document in JSON mode", async () => {
    const result = await runCli(["init", "--bogus", "--json"], tempProject());
    const document = JSON.parse(result.stdout) as { diagnostics: Array<{ code: string }> };

    expect(result.code).toBe(1);
    expect(document.diagnostics[0]?.code).toBe("ARG_UNKNOWN_OPTION");
    expect(result.stderr).toBe("");
  });

  it("exits with code 3 for pending changes with --exit-code and 0 once the plan is applied", async () => {
    const root = tempProject();

    expect((await runCli(["init", "--dry-run", "--exit-code"], root)).code).toBe(3);

    applyWrites(root, planFor(["init", "--dry-run"], root));

    const rerun = await runJson(["update", "--dry-run", "--exit-code"], root);

    expect(rerun.document.changes).toEqual([]);
    expect(rerun.document.conflicts).toEqual([]);
    expect(rerun.code).toBe(0);
  });

  it("stops init when a saved config exists and update when it doesn't", async () => {
    const configured = tempProject({ ".configra/config.json": '{"version":1,"project":"node"}' });

    expect((await runJson(["init", "--dry-run"], configured)).document.diagnostics[0]?.code).toBe("INIT_CONFIG_EXISTS");
    expect((await runJson(["update", "--dry-run"], tempProject())).document.diagnostics[0]?.code).toBe(
      "UPDATE_CONFIG_MISSING",
    );
  });

  it("reports unsupported and invalid config versions before planning", async () => {
    const future = tempProject({ ".configra/config.json": '{"version":2,"project":"node"}' });
    const invalid = tempProject({ ".configra/config.json": '{"version":1,"project":"node","tools":["nope"]}' });

    expect((await runJson(["update", "--dry-run"], future)).document.diagnostics[0]?.code).toBe(
      "CONFIG_UNSUPPORTED_VERSION",
    );
    expect((await runJson(["update", "--dry-run"], invalid)).document.diagnostics[0]?.code).toBe("CONFIG_INVALID");
  });

  it("reads --config relative to the caller and targets --cwd", async () => {
    const caller = tempProject({
      "selections.json": JSON.stringify({ version: 1, project: "node", languages: ["typescript"] }),
    });

    mkdirSync(join(caller, "app"));

    const { document } = await runJson(["init", "--dry-run", "--config", "selections.json", "--cwd", "app"], caller);

    expect(document.selections?.languages).toEqual(["typescript"]);
    expect(document.changes.some((change) => change.path === ".configra/config.json")).toBe(true);
  });

  it("suggests the WordPress preset when it detects a site", async () => {
    const { document } = await runJson(["init", "--dry-run"], tempProject(siteWith()));

    expect(document.diagnostics[0]?.code).toBe("INIT_WORDPRESS_DETECTED");
  });
});

describe("module types", () => {
  it("defaults a fresh project to ESM with .js entry files", () => {
    const plan = planFor(["init", "--dry-run"], tempProject());

    expect(JSON.parse(contentOf(plan, "package.json")) as object).toMatchObject({
      private: true,
      type: "module",
      engines: { node: ">=24.15" },
    });
    expect(plan.writes.some((write) => write.path === "eslint.config.js")).toBe(true);
  });

  it("uses .mjs JavaScript files and leaves the type unset when adding a manifest to existing scripts", () => {
    const plan = planFor(["init", "--dry-run"], tempProject({ "index.js": "module.exports = 1;\n" }));

    expect(JSON.parse(contentOf(plan, "package.json")) as object).not.toHaveProperty("type");
    expect(plan.writes.map((write) => write.path)).toEqual(
      expect.arrayContaining(["eslint.config.mjs", ".configra/eslint.mjs", ".configra/scripts/commit-msg.mjs"]),
    );
    expect(contentOf(plan, "eslint.config.mjs")).toContain('import configra from "./.configra/eslint.mjs";');
    expect(contentOf(plan, "lefthook.yml")).toContain("node .configra/scripts/commit-msg.mjs");
  });

  it("leaves engines.node out of an existing private manifest and shows the minimum in the preview", async () => {
    const root = tempProject({ "package.json": '{\n  "name": "app",\n  "private": true\n}\n' });
    const plan = planFor(["init", "--dry-run"], root);

    expect(JSON.parse(contentOf(plan, "package.json")) as object).not.toHaveProperty("engines");

    const { document } = await runJson(["init", "--dry-run"], root);

    expect(document.prerequisites.find((prerequisite) => prerequisite.name === "node")?.required).toBe(">=24.15.0");
  });

  it("keeps an existing CommonJS manifest's type and publishable engines", () => {
    const manifest = '{\n  "name": "lib",\n  "type": "commonjs",\n  "engines": { "node": ">=20" }\n}\n';
    const result = planFor(["init", "--dry-run"], tempProject({ "package.json": manifest }));
    const planned = JSON.parse(contentOf(result, "package.json")) as Record<string, unknown>;

    expect(planned.type).toBe("commonjs");
    expect(planned.engines).toEqual({ node: ">=20" });
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain("PLAN_ENGINES_BELOW_MINIMUM");
    expect(result.writes.map((write) => write.path)).toEqual(
      expect.arrayContaining(["prettier.config.mjs", ".configra/prettier.mjs"]),
    );
  });
});

describe("conflicts with existing content", () => {
  it("reports competing configuration and replaces it with --on-conflict replace", async () => {
    const root = tempProject({ ".eslintrc.json": "{}\n" });
    const pending = await runJson(["init", "--dry-run"], root);

    expect(pending.document.status).toBe("conflicts");
    expect(pending.document.conflicts).toMatchObject([{ id: ".eslintrc.json", kind: "competing-config" }]);

    const replaced = await runJson(["init", "--dry-run", "--on-conflict", "replace"], root);

    expect(replaced.document.conflicts[0]?.decision).toBe("replace");
    expect(replaced.document.changes).toContainEqual(
      expect.objectContaining({ path: ".eslintrc.json", action: "delete" }),
    );
  });

  it("reuses compatible dependencies and reports incompatible ones and colliding scripts", () => {
    const manifest = JSON.stringify({
      name: "app",
      type: "module",
      scripts: { lint: "my-lint" },
      dependencies: { prettier: "^3.10.2" },
      devDependencies: { eslint: "^9.0.0" },
    });

    const parsed = parseCliArgs(["init", "--dry-run"]);
    const result = planWorkflow("init", parsed.args as ParsedArgs, {
      cwd: tempProject({ "package.json": manifest }),
      version: readVersion(),
      runner: fakeRunner,
      interactive: false,
    });
    const ids = result.report.conflicts.map((conflict) => conflict.id);

    expect(ids).toEqual(["package.json#/devDependencies/eslint", "package.json#/scripts/lint"]);
    expect(result.report.dependencies.npm.add).not.toHaveProperty("prettier");
  });

  it("retains existing content and records the decision in saved selections", () => {
    const plan = planFor(
      ["init", "--dry-run", "--on-conflict", "retain"],
      tempProject({ ".editorconfig": "root = true\n" }),
    );

    expect(plan.config.decisions).toEqual({ ".editorconfig": "retain" });
    expect(plan.writes.some((write) => write.path === ".editorconfig")).toBe(false);
  });

  it("leaves matching pre-existing lines alone and keeps them unowned", () => {
    const plan = planFor(["init", "--dry-run"], tempProject({ ".gitignore": "node_modules/\n.env\n" }));
    const gitignore = contentOf(plan, ".gitignore");

    expect(gitignore.startsWith("node_modules/\n.env\n\n")).toBe(true);
    expect(plan.state.files[".gitignore"]).toEqual({
      kind: "lines",
      lines: [".configra/tmp/", "*.configra-tmp", ".cache/", "lefthook-local.yml"],
    });
  });

  it("adds the line-ending rule to .gitattributes and keeps the project's matching rule unowned", () => {
    const fresh = planFor(["init", "--dry-run"], tempProject());

    expect(contentOf(fresh, ".gitattributes")).toBe("* text=auto eol=lf\n");
    expect(fresh.diagnostics.map((diagnostic) => diagnostic.code)).toContain("PLAN_LINE_ENDINGS_RENORMALIZE");

    const existing = planFor(
      ["init", "--dry-run"],
      tempProject({ ".gitattributes": "*.png binary\n* text=auto eol=lf\n" }),
    );

    expect(existing.writes.some((write) => write.path === ".gitattributes")).toBe(false);
    expect(existing.state.files[".gitattributes"]).toBeUndefined();
  });

  it("follows the crlf setting in the line-ending rule", () => {
    const root = tempProject({
      ".configra/config.json": JSON.stringify({ version: 1, project: "node", formatting: { endOfLine: "crlf" } }),
    });
    const plan = planFor(["update", "--dry-run"], root);

    expect(contentOf(plan, ".gitattributes")).toBe("* text=auto eol=crlf\r\n");
  });

  it.each([
    ["* text=auto eol=crlf\n*.png binary\n", "lf"],
    ["* eol=crlf\n", "lf"],
    ["*.md text\n*  text=auto   eol=crlf diff=other\n", "lf"],

    // The project's own rule for the same files still wins.
    ["* text=auto eol=crlf\n*.go text eol=crlf\n", "crlf"],
    ["fixtures/*.go -text\n*.md text\n", "lf"],
    ["fixtures/*.go -text\n* eol=crlf\n", "lf"],
  ])("puts the LF rules after the rule for every file in %j", (own, eol) => {
    const root = tempProject({
      "go.mod": "module example.com/cron\n",
      ".gitattributes": own,
      ".configra/config.json": JSON.stringify({
        version: 1,
        project: "go",
        tools: ["gitattributes"],
        formatting: { endOfLine: "crlf" },
      }),
    });
    const attributes = (path: string) =>
      spawnSync("git", ["check-attr", "text", "eol", "--", path], { cwd: root, encoding: "utf8" }).stdout;

    // The tool is added in a later run than the rule for every file.
    applyWrites(root, planFor(["update", "--dry-run"], root));
    applyWrites(root, planFor(["update", "--add-tools", "gofmt", "--dry-run"], root));
    expect(spawnSync("git", ["init", "--quiet"], { cwd: root }).status).toBe(0);
    expect(attributes("main.go")).toContain(`eol: ${eol}`);
    expect(attributes("fixtures/a.go")).toContain(
      `text: ${own.startsWith("fixtures") ? "unset" : own.includes("*.go text") ? "set" : "auto"}`,
    );

    const rerun = planFor(["update", "--dry-run"], root);

    expect(rerun.writes.map((write) => write.path)).not.toContain(".gitattributes");
  });

  it.each([
    [["pint", "gitattributes"], {}, "lf"],
    [["pint"], {}, "crlf"],
    [["pint", "gitattributes"], { endOfLine: "lf" }, "lf"],
  ])("gives a nested package the line endings its files are checked out with, for %j and %j", (added, own, eol) => {
    const root = tempProject({
      "composer.json": "{}\n",
      "packages/lib/composer.json": "{}\n",
      ".configra/config.json": JSON.stringify({
        version: 1,
        project: "laravel",
        layout: "nested",
        packages: ["packages/lib"],
        tools: ["editorconfig", ...added],
        formatting: { endOfLine: "crlf" },
        overrides: { "packages/lib": { project: "php", tools: ["editorconfig", "phpcs"], formatting: own } },
      }),
    });
    const plan = planFor(["update", "--dry-run"], root);

    applyWrites(root, plan);
    expect(spawnSync("git", ["init", "--quiet"], { cwd: root }).status).toBe(0);

    const { stdout } = spawnSync("git", ["check-attr", "eol", "--", "packages/lib/src/A.php"], {
      cwd: root,
      encoding: "utf8",
    });
    const editorconfig = contentOf(plan, "packages/lib/.editorconfig").replaceAll("\r\n", "\n");
    const phpSection = editorconfig.split("[*.php]\n")[1] ?? editorconfig;

    expect(stdout.trim()).toMatch(added.includes("gitattributes") ? `eol: ${eol}` : "eol: unspecified");
    expect(contentOf(plan, "packages/lib/.configra/phpcs.xml").includes("eolChar")).toBe(eol === "crlf");
    expect(/end_of_line = (\w+)/.exec(phpSection)?.[1]).toBe(eol);
  });

  it("checks out a nested package with the line ending it sets itself", () => {
    const config = (outer: object) =>
      JSON.stringify({
        version: 1,
        project: "go",
        layout: "nested",
        packages: ["crlf", "crlf/lf", "same"],
        tools: ["gofmt", "gitattributes"],
        overrides: {
          crlf: { project: "node", tools: ["editorconfig"], ...outer },
          "crlf/lf": { project: "node", tools: ["editorconfig"], formatting: { endOfLine: "lf" } },
          same: { project: "node", tools: ["editorconfig"] },
        },
      });
    const root = tempProject({
      ".configra/config.json": config({ formatting: { endOfLine: "crlf" } }),
      "crlf/lf/package.json": "{}\n",
      "same/package.json": "{}\n",
    });
    const rules = () => readFileSync(join(root, ".gitattributes"), "utf8").trim().split("\n");

    applyWrites(root, planFor(["update", "--dry-run"], root));
    expect(rules()).toEqual(["* text=auto eol=lf", "crlf/** eol=crlf", "crlf/lf/** eol=lf"]);
    expect(spawnSync("git", ["init", "--quiet"], { cwd: root }).status).toBe(0);

    const paths = ["a.md", "crlf/a.md", "crlf/b/a.md", "crlf/lf/a.md", "same/a.md"];
    const { stdout } = spawnSync("git", ["check-attr", "eol", "--", ...paths], { cwd: root, encoding: "utf8" });

    expect(stdout.trim().split("\n")).toEqual([
      "a.md: eol: lf",
      "crlf/a.md: eol: crlf",
      "crlf/b/a.md: eol: crlf",
      "crlf/lf/a.md: eol: lf",
      "same/a.md: eol: lf",
    ]);

    writeFileSync(join(root, ".configra/config.json"), config({}));
    applyWrites(root, planFor(["update", "--dry-run"], root));
    expect(rules()).toEqual(["* text=auto eol=lf"]);
  });

  it("adds a package's line-ending rules before those of a package inside it", () => {
    const root = tempProject({
      ".gitattributes": "* text=auto eol=lf\n\ncrlf/lf/** eol=lf\ncrlf/*.png binary\n",
      "crlf/lf/package.json": "{}\n",
      ".configra/config.json": JSON.stringify({
        version: 1,
        project: "go",
        layout: "nested",
        packages: ["crlf", "crlf/lf"],
        tools: ["gitattributes"],
        overrides: {
          crlf: { project: "node", tools: ["shfmt"], formatting: { endOfLine: "crlf" } },
          "crlf/lf": { project: "node", tools: ["editorconfig"], formatting: { endOfLine: "lf" } },
        },
      }),
    });

    expect(
      contentOf(planFor(["update", "--dry-run"], root), ".gitattributes")
        .trim()
        .split("\n"),
    ).toEqual([
      "* text=auto eol=lf",
      "crlf/** eol=crlf",
      "crlf/**/*.bash eol=lf",
      "crlf/**/*.sh eol=lf",
      "",
      "crlf/lf/** eol=lf",
      "crlf/*.png binary",
    ]);
  });

  it("keeps LF for the files whose tools accept nothing else, with the crlf setting", () => {
    const root = tempProject({
      "jobs/cron/go.mod": "module example.com/cron\n",
      "my app/run.sh": "echo hi\n",
      ".configra/config.json": JSON.stringify({
        version: 1,
        project: "go",
        layout: "nested",
        packages: ["jobs/cron", "my app"],
        formatting: { endOfLine: "crlf" },
        overrides: { "my app": { project: "node", tools: ["editorconfig", "shfmt"] } },
      }),
    });
    const plan = planFor(["update", "--dry-run"], root);

    expect(contentOf(plan, ".gitattributes").split("\r\n")).toEqual([
      "* text=auto eol=crlf",
      "*.go eol=lf",
      "jobs/cron/**/*.go eol=lf",
      '"my app/**/*.bash" eol=lf',
      '"my app/**/*.sh" eol=lf',
      "",
    ]);
    expect(contentOf(plan, ".editorconfig")).toContain("[*.go]\r\nend_of_line = lf\r\n");
    applyWrites(root, plan);
    expect(spawnSync("git", ["init", "--quiet"], { cwd: root }).status).toBe(0);

    const paths = ["main.go", "jobs/cron/a/b.go", "my app/run.sh", "run.sh", "README.md"];
    const { stdout } = spawnSync("git", ["check-attr", "eol", "--", ...paths], { cwd: root, encoding: "utf8" });

    expect(stdout.trim().split("\n")).toEqual([
      "main.go: eol: lf",
      "jobs/cron/a/b.go: eol: lf",
      "my app/run.sh: eol: lf",
      "run.sh: eol: crlf",
      "README.md: eol: crlf",
    ]);
  });

  it.each([
    ["* text eol=lf", "* text eol=lf"],
    ["* -text", "* -text"],
    ["* text=auto eol=crlf", "* text=auto eol=crlf"],
  ])("raises a conflict for an existing rule %s that sets line endings differently", (line) => {
    const root = tempProject({ ".gitattributes": `${line}\n*.sh text eol=lf\n` });
    const undecided = planFor(["init", "--dry-run"], root);

    expect(undecided.conflicts.map((conflict) => conflict.id)).toEqual([`.gitattributes#${line}`]);
    expect(undecided.writes.some((write) => write.path === ".gitattributes")).toBe(false);

    const retained = planFor(["init", "--dry-run", "--on-conflict", "retain"], root);

    expect(retained.writes.some((write) => write.path === ".gitattributes")).toBe(false);

    const replaced = planFor(["init", "--dry-run", "--on-conflict", "replace"], root);

    expect(contentOf(replaced, ".gitattributes")).toBe("* text=auto eol=lf\n\n*.sh text eol=lf\n");
  });

  it("accepts an existing rule that leaves line endings to Configra's rule", () => {
    const plan = planFor(["init", "--dry-run"], tempProject({ ".gitattributes": "* text=auto\n" }));

    expect(plan.conflicts).toEqual([]);
    expect(contentOf(plan, ".gitattributes")).toBe("* text=auto eol=lf\n\n* text=auto\n");
  });

  it("lets the project's own .gitattributes rules win over the line-ending rule", () => {
    const own = "* text=auto\n*.bat text eol=crlf\n/fixtures/** -text\n*.pdf binary\n";
    const root = tempProject({ ".gitattributes": own });

    // Git reports what applies to a path, whether or not the file exists.
    const attributes = () =>
      spawnSync("git", ["check-attr", "text", "eol", "--", "run.bat", "fixtures/a.txt", "doc.pdf", "src/a.js"], {
        cwd: root,
        encoding: "utf8",
      }).stdout.split("\n");

    expect(spawnSync("git", ["init", "--quiet"], { cwd: root }).status).toBe(0);

    const plan = planFor(["init", "--dry-run"], root);

    applyWrites(root, plan);

    expect(contentOf(plan, ".gitattributes")).toBe(`* text=auto eol=lf\n\n${own}`);
    expect(attributes()).toEqual(
      expect.arrayContaining([
        "run.bat: text: set",
        "run.bat: eol: crlf",
        "fixtures/a.txt: text: unset",
        "doc.pdf: text: unset",
        "src/a.js: text: auto",
        "src/a.js: eol: lf",
      ]),
    );
  });
});

describe("text preview", () => {
  it("shows changes, scripts, hooks, commands, and discovery without color when piped", async () => {
    const result = await runCli(["init", "--dry-run"], tempProject());

    expect(result.code).toBe(0);
    expect(result.stdout).toContain("create  .editorconfig");
    expect(result.stdout).toContain("+ devDependencies.eslint");
    expect(result.stdout).toContain("+ node_modules/");
    expect(result.stdout).toContain("lint:fix");
    expect(result.stdout).toContain("pass --install to run");
    expect(result.stdout).toContain("Discovery");
    expect(result.stdout).not.toContain("\u001B[");
    expect(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).toBeTruthy();
  });
});
