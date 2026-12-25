/**
 * The opt-in repository integrations, which set up the tools around the checks, such as the editor.
 */

import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseJsonc } from "../../src/generator/jsonc.js";
import { mixedProject, mixedSelections } from "../fixtures/nested.js";
import { fullSite } from "../fixtures/wordpress.js";
import { textHash } from "../../src/platform/filesystem.js";
import { runJson, tempProject } from "../helpers.js";

const settingsFile = ".vscode/settings.json";
const extensionsFile = ".vscode/extensions.json";

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Runs Configra and expects it to succeed.
 */
async function succeed(root: string, ...argv: string[]) {
  const { code, document } = await runJson(argv, root);

  expect(code, JSON.stringify([document.diagnostics, document.conflicts])).toBe(0);

  return document;
}

describe("VS Code", () => {
  const init = ["init", "--project", "node", "--languages", "typescript,scss", "--ui", "react"];

  it("formats each language with Prettier and recommends the selected tools' extensions", async () => {
    const root = tempProject();

    await succeed(root, ...init, "--add-tools", "vscode,stylelint-scss");

    const prettier = { "editor.defaultFormatter": "esbenp.prettier-vscode", "editor.formatOnSave": true };

    expect(parseJsonc(read(root, settingsFile))).toEqual({
      "[scss]": prettier,
      "[typescript]": prettier,
      "[typescriptreact]": prettier,
      "[json]": prettier,
      "[jsonc]": prettier,
      "[markdown]": prettier,
      "[yaml]": prettier,
      "stylelint.validate": ["scss"],
      "scss.validate": false,
    });
    expect(parseJsonc(read(root, extensionsFile))).toEqual({
      recommendations: [
        "EditorConfig.EditorConfig",
        "esbenp.prettier-vscode",
        "DavidAnson.vscode-markdownlint",
        "dbaeumer.vscode-eslint",
        "stylelint.vscode-stylelint",
      ],
    });
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("keeps the project's own settings and comments, and takes back only its own", async () => {
    const settings =
      '{\n  // Rulers for the team.\n  "editor.rulers": [100],\n  "[json]": {\n    "editor.tabSize": 4, // wide\n  },\n}\n';
    const extensions =
      '{\n  "recommendations": ["acme.own"],\n  "unwantedRecommendations": ["dbaeumer.vscode-eslint"]\n}\n';
    const root = tempProject({ [settingsFile]: settings, [extensionsFile]: extensions });

    await succeed(root, ...init, "--add-tools", "vscode");

    expect(read(root, settingsFile)).toContain("// Rulers for the team.");
    expect(read(root, settingsFile)).toContain('"editor.tabSize": 4, // wide\n    "editor.defaultFormatter"');
    expect(read(root, extensionsFile)).toContain("acme.own");
    expect((parseJsonc(read(root, extensionsFile)) as { recommendations: string[] }).recommendations).not.toContain(
      "dbaeumer.vscode-eslint",
    );

    // A tool that leaves takes its settings along.
    await succeed(root, "update", "--remove-tools", "prettier");
    expect(read(root, settingsFile)).toBe(settings);

    await succeed(root, "update", "--remove-tools", "vscode");
    expect(read(root, settingsFile)).toBe(settings);
    expect(read(root, extensionsFile)).toBe(extensions);
  });

  it("asks before it replaces the project's own formatter", async () => {
    const root = tempProject({ [settingsFile]: '{ "[scss]": { "editor.defaultFormatter": "acme.format" } }\n' });
    const blocked = await runJson([...init, "--add-tools", "vscode"], root);
    const id = `${settingsFile}#/[scss]/editor.defaultFormatter`;

    expect(blocked.code).toBe(2);
    expect(blocked.document.conflicts.map((conflict) => conflict.id)).toEqual([id]);

    await succeed(root, ...init, "--add-tools", "vscode", "--decision", `${id}=retain`);
    expect(read(root, settingsFile)).toContain("acme.format");
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("covers a WordPress site's PHP tools", async () => {
    const root = tempProject(fullSite());
    const tools = ["--add-tools", "vscode,php-compatibility"];

    await succeed(root, "init", "--project", "wordpress-site", "--package", "wp-content/plugins/shop", ...tools);

    const settings = parseJsonc(read(root, settingsFile));

    expect(settings).toMatchObject({
      "[php]": { "editor.defaultFormatter": "ValeryanM.vscode-phpsab" },
      "files.associations": { "phpcs.xml.dist": "xml", "php-compatibility.xml.dist": "xml" },
      "css.validate": false,
    });
    expect(settings).not.toHaveProperty(["[php]", "editor.formatOnSave"]);
    expect(read(root, extensionsFile)).toContain("SanderRonde.phpstan-vscode");
  });

  it("sets up one window for a nested layout from the root", async () => {
    const root = tempProject(mixedProject());
    const config = join(root, "..", "selections.json");

    writeFileSync(config, JSON.stringify(mixedSelections()));
    await succeed(root, "init", "--config", config, "--add-tools", "vscode");

    const settings = parseJsonc(read(root, settingsFile));

    expect(settings).toMatchObject({ "eslint.workingDirectories": [{ mode: "auto" }] });
    expect(settings).toHaveProperty(["[typescriptreact]"]);
    expect(existsSync(join(root, "packages/api/.vscode"))).toBe(false);
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });
});

describe("GitHub Actions", () => {
  const workflow = ".github/workflows/quality.yml";
  const steps = (root: string) =>
    read(root, workflow)
      .split("\n")
      .filter((line) => /^\s+(- )?(run|working-directory): /.test(line))
      .map((line) => line.trim().replace(/^- /, ""));

  it("runs the generated checks with Node.js alone when nothing needs PHP", async () => {
    const root = tempProject();

    await succeed(root, "init", "--project", "node", "--add-tools", "github-actions");

    const text = read(root, workflow);

    expect(steps(root)).toEqual(["run: npm ci --ignore-scripts", "run: npm run lint", "run: npm run format:check"]);
    expect(text).toContain('node-version: "24.15.0"');
    expect(text).not.toContain("setup-php");
    expect(text).not.toContain("cache-dependency-path");
    expect(read(root, ".prettierignore")).toContain(workflow);
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);

    await succeed(root, "update", "--remove-tools", "github-actions");
    expect(existsSync(join(root, workflow))).toBe(false);
  });

  it("pins every action to a commit with its version in a comment, and moves older pins on update", async () => {
    const root = tempProject(fullSite());

    await succeed(
      root,
      ...["init", "--project", "wordpress-site", "--package", "wp-content/plugins/shop"],
      ...["--add-tools", "github-actions"],
    );

    const current = read(root, workflow);
    const actions = current.split("\n").filter((line) => line.includes("uses:"));

    expect(actions).toHaveLength(3);

    for (const line of actions) {
      expect(line).toMatch(/^ {6}- uses: [\w-]+\/[\w-]+@[0-9a-f]{40} # v?\d+\.\d+\.\d+$/);
    }

    // What an earlier release wrote: the same workflow with other pins, under its own hash.
    const older = current.replace(/@[0-9a-f]{40} # \S+/g, `@${"0".repeat(40)} # v1.0.0`);
    const statePath = ".configra/state.json";
    const state = read(root, statePath);

    writeFileSync(join(root, workflow), older);
    writeFileSync(join(root, statePath), state.replace(textHash(current), textHash(older)));
    await succeed(root, "update");

    expect(read(root, workflow)).toBe(current);
  });

  it("uses the highest Node.js minimum and PHP target of the packages, and never less than the checks need", async () => {
    const root = tempProject({
      "package.json": '{ "name": "app", "private": true, "type": "module", "engines": { "node": ">=20" } }\n',
      "packages/new/package.json": '{ "name": "new", "private": true, "engines": { "node": "^26.1.0" } }\n',
      "packages/old/index.php": "<?php\n",
    });
    const config = join(root, "..", "selections.json");
    const overrides = { "packages/new": { php: { targetVersion: "8.3" } } };

    writeFileSync(
      config,
      JSON.stringify({
        version: 1,
        project: "node",
        layout: "nested",
        languages: ["php"],
        php: { targetVersion: "7.2" },
        packages: ["packages/new", "packages/old"],
        overrides,
      }),
    );
    await succeed(root, "init", "--config", config, "--add-tools", "github-actions");

    expect(read(root, workflow)).toContain('node-version: "26.1.0"');
    expect(read(root, workflow)).toContain('php-version: "8.3"');

    writeFileSync(join(root, "packages/new/package.json"), '{ "name": "new", "private": true }\n');
    await succeed(root, "update", "--on-conflict", "replace", "--package", "packages/old");

    expect(read(root, workflow)).toContain('node-version: "24.15.0"');
    expect(read(root, workflow)).toContain('php-version: "7.4"');
  });

  it("installs each nested directory's dependencies where its lockfiles are", async () => {
    const root = tempProject(mixedProject());
    const config = join(root, "..", "selections.json");

    writeFileSync(config, JSON.stringify(mixedSelections()));
    await succeed(root, "init", "--config", config, "--add-tools", "github-actions");

    const composer = "composer install --no-scripts --no-interaction --no-progress";

    expect(steps(root)).toEqual([
      "run: npm ci --ignore-scripts",
      ...["apps/web app", "packages/api", "packages/api/tools/gen", "services/billing"].flatMap((path) => [
        "run: npm ci --ignore-scripts",
        `working-directory: "${path}"`,
      ]),
      `run: ${composer}`,
      'working-directory: "services/billing"',
      "run: npm run lint",
      "run: npm run format:check",
    ]);
    expect(read(root, workflow)).toContain("            services/billing/package-lock.json\n");
    expect(existsSync(join(root, "packages/api/.github"))).toBe(false);
  });

  it("installs npm workspaces from the root alone", async () => {
    const root = tempProject({
      "package.json": '{ "name": "app", "private": true, "type": "module", "workspaces": ["packages/*"] }\n',
      "packages/ui/package.json": '{ "name": "ui", "version": "1.0.0", "type": "module" }\n',
    });

    await succeed(
      root,
      ...["init", "--project", "node", "--layout", "nested", "--package", "ui"],
      ...["--add-tools", "github-actions"],
    );

    expect(steps(root)).toEqual(["run: npm ci --ignore-scripts", "run: npm run lint", "run: npm run format:check"]);
  });

  it("warns when the project has no lockfile that npm ci can install from", async () => {
    const add = ["init", "--add-tools", "github-actions"];
    const code = "PLAN_WORKFLOW_PACKAGE_MANAGER";
    const pnpm = await succeed(tempProject({ "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" }), ...add);

    expect(pnpm.diagnostics).toContainEqual(expect.objectContaining({ code, severity: "warning", path: workflow }));

    const both = await succeed(tempProject({ "yarn.lock": "", "package-lock.json": "{}\n" }), ...add);

    expect(both.diagnostics).not.toContainEqual(expect.objectContaining({ code }));
    expect((await succeed(tempProject({ "yarn.lock": "" }), "init")).diagnostics).not.toContainEqual(
      expect.objectContaining({ code }),
    );
  });

  it("warns when GitHub won't run the workflow, or when there's nothing for it to run", async () => {
    const repository = tempProject({
      ".git/HEAD": "ref: refs/heads/main\n",
      "app/package.json": '{ "name": "app", "private": true }\n',
    });
    const nested = await succeed(join(repository, "app"), "init", "--add-tools", "github-actions");

    expect(nested.diagnostics).toContainEqual(expect.objectContaining({ code: "PLAN_WORKFLOW_NOT_GIT_ROOT" }));

    const root = tempProject();
    const empty = await succeed(root, "init", "--tools", "editorconfig,github-actions");

    expect(empty.diagnostics).toContainEqual(expect.objectContaining({ code: "PLAN_WORKFLOW_EMPTY" }));
    expect(existsSync(join(root, workflow))).toBe(false);
  });
});

describe("actionlint", () => {
  it("checks the workflow files in a script and the pre-commit hook, and is installed by the workflow", async () => {
    const root = tempProject();
    const document = await succeed(root, "init", "--add-tools", "actionlint,github-actions");
    const manifest = JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> };

    expect(manifest.scripts["lint:actions"]).toBe("actionlint");
    expect(manifest.scripts.lint).toContain("npm run lint:actions");
    expect(read(root, "lefthook.yml")).toContain('- ".github/workflows/*.{yml,yaml}"');
    expect(read(root, "lefthook.yml")).toContain("run: actionlint -- {staged_files}");
    expect(read(root, ".github/workflows/quality.yml")).toMatch(
      /\n {10}GOTOOLCHAIN=auto go install github\.com\/rhysd\/actionlint\/cmd\/actionlint@v\d+\.\d+\.\d+\n/,
    );
    expect(document.prerequisites).toContainEqual(
      expect.objectContaining({
        name: "actionlint",
        required: "any version",
        neededFor: ["GitHub Actions workflow checks"],
      }),
    );
  });

  it("has nothing left to check once the generated workflow is removed", async () => {
    const root = tempProject();

    await succeed(root, "init", "--add-tools", "actionlint,github-actions");

    const removed = await succeed(root, "update", "--remove-tools", "github-actions");

    expect(removed.diagnostics).toContainEqual(expect.objectContaining({ code: "SELECTION_TOOL_NOTHING_TO_CHECK" }));
    expect(read(root, "package.json")).not.toContain("lint:actions");
    expect(await succeed(root, "update", "--dry-run", "--exit-code")).toMatchObject({ exitCode: 0, changes: [] });

    // A workflow the project edited and keeps is still there to check.
    const edited = tempProject();

    await succeed(edited, "init", "--add-tools", "actionlint,github-actions");

    const workflow = ".github/workflows/quality.yml";

    writeFileSync(join(edited, workflow), `${read(edited, workflow)}# Ours\n`);

    const replaced = join(tempProject(), "replaced");

    cpSync(edited, replaced, { recursive: true });
    await succeed(edited, "update", "--remove-tools", "github-actions", "--on-conflict", "retain");
    expect(read(edited, "package.json")).toContain("lint:actions");
    expect((await succeed(edited, "update", "--dry-run")).changes).toEqual([]);
    await succeed(replaced, "update", "--remove-tools", "github-actions", "--on-conflict", "replace");
    expect(read(replaced, "package.json")).not.toContain("lint:actions");
    expect((await succeed(replaced, "update", "--dry-run")).changes).toEqual([]);
  });

  it("has nothing to check without a workflow file", async () => {
    const blocked = await runJson(["init", "--add-tools", "actionlint"], tempProject());

    expect(blocked.code).not.toBe(0);
    expect(blocked.document.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "SELECTION_TOOL_NOTHING_TO_CHECK",
        message: expect.stringContaining("select github-actions") as string,
      }),
    );

    await succeed(
      tempProject({ ".github/workflows/own.yaml": "on: push\njobs: {}\n" }),
      "init",
      "--add-tools",
      "actionlint",
    );
  });
});

describe("AGENTS.md", () => {
  const guide = "AGENTS.md";
  const init = ["init", "--project", "node", "--add-tools", "agents-md"];

  /**
   * Returns the text under one heading, with each wrapped line joined to the one before it.
   */
  const section = (text: string, heading: string) =>
    (text.split(`## ${heading}\n`)[1] ?? "").split("\n## ")[0]?.replaceAll(/\n {2}/g, " ") ?? "";

  it("lists the commands the project has, its generated files, and its entry files", async () => {
    const scripts = { build: "node build.js", test: 'echo "Error: no test specified" && exit 1' };
    const root = tempProject({
      "package.json": `${JSON.stringify({ name: "app", private: true, type: "module", scripts }, null, 2)}\n`,
    });

    await succeed(root, ...init);

    const text = read(root, guide);

    for (const script of ["lint", "lint:fix", "format:check", "format", "build"]) {
      expect(section(text, "Commands")).toContain(`- \`npm run ${script}\`: `);
    }

    expect(section(text, "Commands")).toContain("npx lefthook install");
    expect(section(text, "Commands")).not.toContain("npm run test");
    expect(section(text, "Commands")).not.toContain("composer");
    expect(section(text, "Project layout")).toContain("`.js` files are ES modules");
    expect(section(text, "Generated files")).toContain(
      "Configra generates `.editorconfig`, `lefthook.yml`, and everything",
    );
    expect(section(text, "Generated files")).toContain("`eslint.config.js`");
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);

    await succeed(root, "update", "--tools", "editorconfig,agents-md");
    expect(section(read(root, guide), "Commands")).not.toContain("npm run lint");
    expect(section(read(root, guide), "Commands")).not.toContain("lefthook");
  });

  it("gives each nested directory's own commands and settings", async () => {
    const root = tempProject(mixedProject());
    const config = join(root, "..", "selections.json");

    writeFileSync(config, JSON.stringify(mixedSelections()));
    await succeed(root, "init", "--config", config, "--add-tools", "agents-md");

    const text = read(root, guide);

    expect(section(text, "Project layout")).toContain("- `apps/web app`: the Node.js preset, with TypeScript and CSS.");
    expect(section(text, "Project layout")).toContain("- `services/billing`: the Node.js preset, with PHP.");

    const [, billing = ""] = section(text, "Commands").split("In `services/billing`:");

    expect(billing).toContain("composer install");
    expect(section(text, "Commands").split("composer install")).toHaveLength(2);
    expect(existsSync(join(root, "packages/api", guide))).toBe(false);
  });

  it.each([
    ["plain", "lefthook", "Add the contributor guide"],
    ["conventional", "lefthook", "docs: add agent guidance"],
    ["conventional", "lefthook,commitlint", "docs: add agent guidance"],
    ["off", "lefthook", undefined],
    ["plain", "prettier", undefined],
  ])("gives the subject rule the hook checks with %s messages and %s", async (mode, tools, example) => {
    const root = tempProject();

    await succeed(root, "init", "--commit-messages", mode, "--tools", `${tools},agents-md`);

    const policy = section(read(root, guide), "Commits");
    const hook = existsSync(join(root, "lefthook.yml")) && read(root, "lefthook.yml").includes("commit-msg:");

    expect(hook).toBe(example !== undefined);
    expect(policy.includes("Write the subject")).toBe(hook);
    expect(policy).toContain("Stage only the files that belong to the task.");

    if (example !== undefined) {
      expect(policy).toContain(example);
    }
  });

  it("tells agents to commit on their own only when the project chooses it", async () => {
    const root = tempProject();

    await succeed(root, ...init);
    expect(section(read(root, guide), "Commits")).toContain("Commit only when you're asked to.");

    await succeed(root, "update", "--agent-commits", "when-verified");
    expect(section(read(root, guide), "Commits")).toContain(
      "Commit each completed task once `npm run lint` and `npm run format:check` pass.",
    );
    expect(JSON.parse(read(root, ".configra/config.json"))).toMatchObject({ agentCommits: "when-verified" });

    const unknown = await runJson(["update", "--agent-commits", "always"], root);

    expect(unknown.code).toBe(1);
  });

  it("never replaces the project's own file, and proposes its guide instead", async () => {
    const root = tempProject({ [guide]: "# Ours\n" });
    const first = await succeed(root, ...init, "--on-conflict", "replace");

    expect(read(root, guide)).toBe("# Ours\n");
    expect(first.conflicts).toEqual([]);
    expect(first.proposals).toEqual([
      expect.objectContaining({ path: guide, content: expect.stringContaining("## Commands") as string }),
    ]);
    expect(first.proposals[0]?.content).not.toContain("Managed by Configra");
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);

    const named = await runJson(["update", "--decision", `${guide}=replace`], root);

    expect(named.document.diagnostics).toContainEqual(expect.objectContaining({ code: "PLAN_DECISION_UNKNOWN" }));
    expect(read(root, guide)).toBe("# Ours\n");

    // A project that adopts the guide as proposed has nothing left to compare, and keeps the file.
    writeFileSync(join(root, guide), first.proposals[0]?.content ?? "");
    expect((await succeed(root, "update")).proposals).toEqual([]);

    await succeed(root, "update", "--remove-tools", "agents-md");
    expect(existsSync(join(root, guide))).toBe(true);
  });

  it("raises a conflict for its own file once it's edited, and leaves a retained one to the project", async () => {
    const root = tempProject();

    await succeed(root, ...init);
    writeFileSync(join(root, guide), "# Ours now\n");

    const edited = await runJson(["update"], root);

    expect(edited.code).toBe(2);
    expect(edited.document.conflicts).toEqual([expect.objectContaining({ id: guide, kind: "edited-owned" })]);

    await succeed(root, "update", "--decision", `${guide}=retain`);
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);

    await succeed(root, "update", "--on-conflict", "replace");
    expect(read(root, guide)).toBe("# Ours now\n");
  });
});
