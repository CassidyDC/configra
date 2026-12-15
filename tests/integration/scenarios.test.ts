/**
 * Plan and preview snapshots for existing projects: updates, removals, conflicts, unusual checkouts, and
 * the site layout Devella creates. Each scenario sets up a project, previews one run, and compares the
 * JSON plan and the text preview with `tests/scenarios/<name>/`. A scenario that ends successfully is then
 * applied, and a second run must plan no changes. One that ends in an error must write nothing.
 *
 * Regenerate the snapshots with `npm run examples:update`.
 */

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ApplyHooks } from "../../src/generator/apply.js";
import { run } from "../../src/cli/main.js";
import type { OutputDocument } from "../../src/cli/output/document.js";
import { createStyle, renderText } from "../../src/cli/output/text.js";
import { devellaPackages, devellaSelections, devellaSite, pluginFile, siteWith } from "../fixtures/wordpress.js";
import { fakeRunner, fixtureDocument, parseDocument, tempProject, writeFiles } from "../helpers.js";

const scenariosRoot = fileURLToPath(new URL("../scenarios/", import.meta.url));
const update = process.env.UPDATE_EXAMPLES === "1";

interface Step {
  argv: string[];

  /** Selections written to `selections.json` beside the project, for `--config selections.json`. */
  config?: Record<string, unknown>;

  /** Test hooks for the apply phase, such as one that stops the run partway. */
  hooks?: ApplyHooks;
}

interface Scenario {
  name: string;
  description: string;
  files?: Record<string, string>;

  /** Runs applied before the previewed run, such as the `init` that sets the project up. */
  setup?: Step[];

  /** Changes to the project between the setup and the previewed run. */
  edit?: (root: string) => void;

  /** The previewed run. `--dry-run` is added for the snapshot and left out to apply it. */
  run: Step;

  /** The diagnostic code a scenario that ends in an error reports. */
  error?: string;
}

/**
 * Writes text to a project file, creating its directories.
 */
function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Edits `package.json` in place.
 */
function editManifest(root: string, change: (manifest: Record<string, unknown>) => void): void {
  const manifest = JSON.parse(read(root, "package.json")) as Record<string, unknown>;

  change(manifest);
  write(root, "package.json", `${JSON.stringify(manifest, null, 2)}\n`);
}

const nodeInit: Step = { argv: ["init", "--project", "node"] };

/** Conflict scenarios, each run with both decisions. */
const conflicts: Array<{
  kind: string;
  description: string;
  files?: Record<string, string>;
  setup?: Step[];
  edit?: (root: string) => void;
  command: "init" | "update";
  retainError?: string;
}> = [
  {
    kind: "unowned-file",
    description: "An existing .editorconfig with the project's own content.",
    files: { ".editorconfig": "root = true\n\n[*]\nindent_style = tab\n" },
    command: "init",
  },
  {
    kind: "unowned-field",
    description: "An existing lint script in package.json.",
    files: { "package.json": '{\n  "name": "app",\n  "scripts": {\n    "lint": "eslint src"\n  }\n}\n' },
    command: "init",
  },
  {
    kind: "edited-owned-file",
    description: "lefthook.yml, which Configra owns, edited after Configra wrote it.",
    setup: [nodeInit],
    edit: (root) => write(root, "lefthook.yml", `${read(root, "lefthook.yml")}\n# Edited by hand\n`),
    command: "update",
  },
  {
    kind: "edited-owned-field",
    description: "The lint script Configra set, edited after Configra wrote it.",
    setup: [nodeInit],
    edit: (root) =>
      editManifest(root, (manifest) => {
        (manifest.scripts as Record<string, string>).lint = "npm run lint:js";
      }),
    command: "update",
  },
  {
    kind: "deleted-owned-file",
    description: ".editorconfig, which Configra owns, deleted after Configra wrote it.",
    setup: [nodeInit],
    edit: (root) => rmSync(join(root, ".editorconfig")),
    command: "update",
  },
  {
    kind: "deleted-owned-line",
    description: "The .cache/ line Configra added to .gitignore, removed after Configra wrote it.",
    setup: [nodeInit],
    edit: (root) => write(root, ".gitignore", read(root, ".gitignore").replace(".cache/\n", "")),
    command: "update",
  },
  {
    kind: "deleted-owned-field",
    description: "The lint script Configra set, removed after Configra wrote it.",
    setup: [nodeInit],
    edit: (root) =>
      editManifest(root, (manifest) => {
        delete (manifest.scripts as Record<string, string>).lint;
      }),
    command: "update",
  },
  {
    kind: "competing-config",
    description: "A .prettierrc that Prettier would read instead of Configra's file.",
    files: { ".prettierrc": '{ "semi": false }\n' },
    command: "init",
    retainError: "PLAN_RETAINED_CONFIG_INCOMPATIBLE",
  },
];

const scenarios: Scenario[] = [
  {
    name: "tool-removal",
    description: "Removing ESLint from a Node.js project deletes its files, scripts, and dependencies.",
    setup: [nodeInit],
    run: { argv: ["update", "--tools", "editorconfig,gitignore,gitattributes,prettier,markdownlint,lefthook"] },
  },
  {
    name: "preset-switch",
    description: "Switching a site from the node preset to wordpress-site with one selected plugin.",
    files: siteWith({ "wp-content/plugins/shop/shop.php": pluginFile("Shop", " * Requires PHP: 8.1\n") }),
    setup: [nodeInit],
    run: { argv: ["update", "--project", "wordpress-site", "--package", "wp-content/plugins/shop"] },
  },
  {
    name: "module-type-change",
    description: "package.json switched from ESM to CommonJS after Configra named its files for ESM.",
    setup: [nodeInit],
    edit: (root) =>
      editManifest(root, (manifest) => {
        manifest.type = "commonjs";
      }),
    run: { argv: ["update"] },
  },
  ...conflicts.flatMap((conflict) =>
    (["retain", "replace"] as const).map((decision): Scenario => ({
      name: `conflict-${conflict.kind}-${decision}`,
      description: `${conflict.description} Settled with --on-conflict ${decision}.`,
      ...(conflict.files ? { files: conflict.files } : {}),
      ...(conflict.setup ? { setup: conflict.setup } : {}),
      ...(conflict.edit ? { edit: conflict.edit } : {}),
      run: {
        argv: [
          conflict.command,
          ...(conflict.command === "init" ? ["--project", "node"] : []),
          "--on-conflict",
          decision,
        ],
      },
      ...(decision === "retain" && conflict.retainError ? { error: conflict.retainError } : {}),
    })),
  ),
  {
    name: "crlf-checkout",
    description: "A checkout that converted every file Configra wrote to CRLF line endings.",
    setup: [nodeInit],
    // .gitattributes normalizes the repository's files, so the CRLF input is written here.
    edit: (root) => {
      for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
        if (entry.isFile()) {
          const path = join(entry.parentPath, entry.name);

          writeFileSync(path, readFileSync(path, "utf8").replaceAll(/\r?\n/g, "\r\n"));
        }
      }
    },
    run: { argv: ["update"] },
  },
  {
    name: "pending-run",
    description: "An init that stopped after writing some files, run again.",
    setup: [
      {
        argv: ["init", "--project", "node"],
        hooks: {
          beforeWrite: (path) => {
            if (path === "lefthook.yml") {
              throw new Error("Simulated failure");
            }
          },
        },
      },
    ],
    run: { argv: ["init", "--project", "node"] },
  },
  {
    name: "devella-site",
    description: "The site Devella creates, set up the way Devella calls Configra.",
    files: devellaSite(),
    run: { argv: ["init"], config: devellaSelections() },
  },
  {
    name: "devella-site-nested",
    description:
      "The site Devella creates with child-local tooling: the nested layout, where the plugin and the theme each carry their own setup.",
    files: devellaSite(),
    run: { argv: ["init"], config: devellaSelections(true, "nested") },
  },
  {
    name: "devella-site-no-packages",
    description:
      "The site Devella creates before it has packages of its own. The PHP tools stay saved but aren't set up.",
    files: devellaSite(),
    run: { argv: ["init"], config: devellaSelections(false) },
  },
];

/**
 * Runs the CLI in-process with --json against `project/` inside the caller directory.
 */
async function cli(
  caller: string,
  step: Step,
  extra: string[] = [],
): Promise<{ code: number; document: OutputDocument }> {
  if (step.config) {
    writeFileSync(join(caller, "selections.json"), `${JSON.stringify(step.config, null, 2)}\n`);
  }

  const argv = [...step.argv, ...(step.config ? ["--config", "selections.json"] : []), "--cwd", "project"];
  let stdout = "";

  const code = await run([...argv, ...extra, "--json"], {
    stdout: (text) => (stdout += text),
    stderr: () => undefined,
    cwd: caller,
    stdinIsTTY: false,
    stdoutIsTTY: false,
    env: {},
    runner: fakeRunner,
    ...(step.hooks ? { applyHooks: step.hooks } : {}),
  });

  return { code, document: parseDocument(stdout) };
}

/**
 * Sets a scenario's project up and returns the caller directory and the project root.
 */
async function prepare(scenario: Scenario): Promise<{ caller: string; root: string }> {
  const caller = tempProject();
  const root = join(caller, "project");

  mkdirSync(root);
  writeFiles(root, scenario.files ?? {});

  for (const step of scenario.setup ?? []) {
    await cli(caller, step);
  }

  scenario.edit?.(root);

  return { caller, root };
}

/**
 * Reads every file in the project, so an error scenario can show that nothing changed.
 */
function snapshotTree(root: string): Record<string, string> {
  const files: Record<string, string> = {};

  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name);

      files[
        path
          .slice(root.length + 1)
          .split("\\")
          .join("/")
      ] = readFileSync(path, "utf8");
    }
  }

  return files;
}

describe("existing-project scenarios", () => {
  it.each(scenarios)("$name matches its plan and preview snapshots", async (scenario) => {
    const { caller } = await prepare(scenario);
    const { document } = await cli(caller, scenario.run, ["--dry-run"]);
    const planned = fixtureDocument(document);
    const expected = new Map([
      ["plan.json", `${JSON.stringify(planned, null, 2)}\n`],
      ["preview.txt", renderText(planned, createStyle(false), "project")],
    ]);
    const directory = join(scenariosRoot, scenario.name);

    if (update) {
      rmSync(directory, { recursive: true, force: true });
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, "README.md"), `# ${scenario.name}\n\n${scenario.description}\n`);

      for (const [path, content] of expected) {
        writeFileSync(join(directory, path), content);
      }
    }

    for (const [path, content] of expected) {
      expect(read(directory, path), `${scenario.name}/${path} is out of date; run npm run examples:update`).toBe(
        content,
      );
    }

    if (scenario.error) {
      expect(document.diagnostics.map((diagnostic) => diagnostic.code)).toContain(scenario.error);
    }
  });

  it.each(scenarios.filter((scenario) => !scenario.error))(
    "$name plans no changes on a second run after apply",
    async (scenario) => {
      const { caller } = await prepare(scenario);
      const applied = await cli(caller, scenario.run);

      expect(applied.code, JSON.stringify(applied.document.diagnostics)).toBe(0);

      // A settled conflict stays visible with its decision but isn't drift.
      for (const run of [1, 2]) {
        const again = await cli(caller, { argv: ["update"] }, ["--dry-run", "--exit-code"]);

        expect(again.document.changes, `run ${run}`).toEqual([]);
        expect(again.document.conflicts.filter((conflict) => !conflict.decision)).toEqual([]);
        expect(again.document.conflicts.map((conflict) => [conflict.id, conflict.decision])).toEqual(
          applied.document.conflicts
            .filter((conflict) => conflict.decision === "retain")
            .map((conflict) => [conflict.id, conflict.decision]),
        );
        expect(again.code, `run ${run}`).toBe(0);

        await cli(caller, { argv: ["update"] });
      }
    },
  );

  it.each(scenarios.filter((scenario) => scenario.error))(
    "$name reports its error and writes nothing",
    async (scenario) => {
      const { caller, root } = await prepare(scenario);
      const before = snapshotTree(root);
      const result = await cli(caller, scenario.run);

      expect(result.code).toBe(1);
      expect(result.document.diagnostics.map((diagnostic) => diagnostic.code)).toContain(scenario.error);
      expect(snapshotTree(root)).toEqual(before);
    },
  );

  it("checks only the root files and the selected packages in Devella's site", async () => {
    const scenario = scenarios.find((candidate) => candidate.name === "devella-site") as Scenario;
    const { caller } = await prepare(scenario);
    const { document } = await cli(caller, scenario.run, ["--dry-run"]);
    const packages = Object.values(devellaPackages);

    const paths = [...document.scripts.map((script) => script.command), ...document.hooks.map((hook) => hook.run)]
      .flatMap((command) => command.split(" "))
      .map((token) => token.replaceAll('"', ""))
      .filter(
        (token) =>
          token.includes("/") &&
          !token.startsWith("-") &&
          !token.startsWith(".configra/") &&
          !token.startsWith(".cache/"),
      );

    expect(paths.length).toBeGreaterThan(0);

    for (const path of paths) {
      expect(
        packages.some((selected) => path.startsWith(`${selected}/`)),
        path,
      ).toBe(true);
    }
  });
});
