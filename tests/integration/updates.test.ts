/**
 * Updates to an existing setup: tools leaving and coming back, missing state, and saved decisions.
 */

import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runJson, tempProject } from "../helpers.js";

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

const withoutLefthook = "editorconfig,gitignore,gitattributes,prettier,markdownlint,eslint";
const withLefthook = `${withoutLefthook},lefthook`;

describe("entry files without a reference", () => {
  it("adopts the project's lefthook-project.yml when Lefthook is selected again", async () => {
    const root = tempProject();

    expect((await runJson(["init"], root)).code).toBe(0);

    const removed = await runJson(["update", "--tools", withoutLefthook], root);
    const orphaned = removed.document.diagnostics.find((diagnostic) => diagnostic.code === "ENTRY_ORPHANED");

    expect(orphaned?.message).toContain("lefthook.yml");
    expect(orphaned?.message).not.toContain("loads a Configra file");

    const own = "# The project's hooks\npre-commit:\n  commands:\n    eslint:\n      skip: true\n";

    writeFileSync(join(root, "lefthook-project.yml"), own);

    const added = await runJson(["update", "--tools", withLefthook], root);

    expect(added.code).toBe(0);
    expect(added.document.conflicts).toEqual([]);
    expect(read(root, "lefthook-project.yml")).toBe(own);
  });

  it("updates generated files without conflicts when the ownership state is missing", async () => {
    const root = tempProject();

    expect((await runJson(["init"], root)).code).toBe(0);
    rmSync(join(root, ".configra/state.json"));

    const update = await runJson(["update"], root);

    expect(update.code).toBe(0);
    expect(update.document.conflicts).toEqual([]);
  });
});

describe("saved decisions", () => {
  it("keeps only the decisions whose conflict the run raised", async () => {
    const root = tempProject();

    expect((await runJson(["init"], root)).code).toBe(0);

    // A stale retain for a file Configra owns and that matches, so no conflict raises it.
    const config = JSON.parse(read(root, ".configra/config.json")) as Record<string, unknown>;

    writeFileSync(
      join(root, ".configra/config.json"),
      JSON.stringify({ ...config, decisions: { ".editorconfig": "retain" } }),
    );

    expect((await runJson(["update"], root)).code).toBe(0);
    expect(JSON.parse(read(root, ".configra/config.json"))).not.toHaveProperty("decisions");

    // A later, unrelated conflict on the same path is left for the user to decide.
    writeFileSync(join(root, ".editorconfig"), "root = true\n");

    const later = await runJson(["update", "--dry-run"], root);

    expect(later.document.conflicts.map((conflict) => [conflict.id, conflict.decision])).toEqual([
      [".editorconfig", undefined],
    ]);
  });
});

describe("retained removals", () => {
  it("leaves an edited script and package to the project without saving the decision", async () => {
    const root = tempProject();

    expect((await runJson(["init", "--languages", "javascript,css"], root)).code).toBe(0);

    const manifest = JSON.parse(read(root, "package.json")) as Record<string, Record<string, string>>;

    writeFileSync(
      join(root, "package.json"),
      `${JSON.stringify(
        {
          ...manifest,
          scripts: { ...manifest.scripts, "lint:css": "stylelint custom" },
          devDependencies: { ...manifest.devDependencies, stylelint: "18.0.0" },
        },
        null,
        2,
      )}\n`,
    );

    const removed = await runJson(["update", "--remove-tools", "stylelint", "--on-conflict", "retain"], root);

    expect(removed.code, JSON.stringify(removed.document.diagnostics)).toBe(0);
    expect(removed.document.conflicts.map((conflict) => [conflict.id, conflict.kind, conflict.decision])).toEqual([
      ["package.json#/devDependencies/stylelint", "edited-owned", "retain"],
      ["package.json#/scripts/lint:css", "edited-owned", "retain"],
    ]);
    expect(JSON.parse(read(root, ".configra/config.json"))).not.toHaveProperty("decisions");

    const kept = JSON.parse(read(root, "package.json")) as Record<string, Record<string, string>>;

    expect(kept.scripts?.["lint:css"]).toBe("stylelint custom");
    expect(kept.devDependencies?.stylelint).toBe("18.0.0");

    // The fields are the project's now, so the next run has nothing to ask or change.
    const next = await runJson(["update", "--dry-run", "--exit-code"], root);

    expect(next.code, JSON.stringify(next.document.changes)).toBe(0);
    expect(next.document.conflicts).toEqual([]);
  });
});

describe("module type changes", () => {
  it("keeps every entry file's import working when the package switches to CommonJS", async () => {
    const root = tempProject();

    expect((await runJson(["init"], root)).code).toBe(0);

    const manifest = JSON.parse(read(root, "package.json")) as Record<string, unknown>;

    writeFileSync(join(root, "package.json"), `${JSON.stringify({ ...manifest, type: "commonjs" }, null, 2)}\n`);

    const switched = await runJson(["update"], root);
    const codes = switched.document.diagnostics.map((diagnostic) => diagnostic.code);

    expect(switched.code, JSON.stringify(switched.document.diagnostics)).toBe(0);
    expect(switched.document.changes.filter((change) => change.action === "delete")).toEqual([]);
    expect(codes).not.toContain("ENTRY_MISSING_REFERENCE");

    for (const entry of ["eslint.config.js", "prettier.config.js", ".markdownlint-cli2.mjs"]) {
      const target = /from "\.\/(\.configra\/[^"]+)"/.exec(read(root, entry))?.[1] as string;

      expect(() => read(root, target), `${entry} imports ${target}`).not.toThrow();
    }

    const rename = switched.document.diagnostics.find((diagnostic) => diagnostic.code === "ENTRY_RENAME_SUGGESTED");

    expect(rename?.message).toContain("no longer loads");
  });

  it("keeps the entry file of a tool that was removed and added back", async () => {
    for (const changeType of ["after", "before"]) {
      const root = tempProject({ "package.json": '{ "name": "example" }\n' });
      const entry = "eslint.config.mjs";

      const useModules = () => {
        const manifest = JSON.parse(read(root, "package.json")) as Record<string, unknown>;

        writeFileSync(join(root, "package.json"), `${JSON.stringify({ ...manifest, type: "module" }, null, 2)}\n`);
      };

      expect((await runJson(["init"], root)).code).toBe(0);
      writeFileSync(join(root, entry), `${read(root, entry)}\n// The project's own rules.\n`);

      const edited = read(root, entry);

      expect((await runJson(["update", "--remove-tools", "eslint"], root)).code).toBe(0);

      if (changeType === "before") {
        useModules();
      }

      expect((await runJson(["update", "--add-tools", "eslint", "--on-conflict", "replace"], root)).code).toBe(0);

      if (changeType === "after") {
        useModules();
      }

      const { code, document } = await runJson(["update", "--on-conflict", "replace"], root);

      expect(code, JSON.stringify(document.diagnostics)).toBe(0);
      expect(document.conflicts).toEqual([]);
      expect(document.diagnostics).toContainEqual(
        expect.objectContaining({ code: "ENTRY_RENAME_SUGGESTED", path: entry }),
      );
      expect(read(root, entry), changeType).toBe(edited);
    }
  });
});

describe("Configra version stamps", () => {
  /**
   * Rewrites the stamps as if another Configra release had written the project.
   */
  function stampAs(root: string, version: string): void {
    const config = JSON.parse(read(root, ".configra/config.json")) as Record<string, unknown>;
    const state = JSON.parse(read(root, ".configra/state.json")) as Record<string, unknown>;

    writeFileSync(
      join(root, ".configra/config.json"),
      `${JSON.stringify({ ...config, $schema: String(config.$schema).replace(/configra@[^/]+/, `configra@${version}`) }, null, 2)}\n`,
    );
    writeFileSync(
      join(root, ".configra/state.json"),
      `${JSON.stringify({ ...state, configraVersion: version }, null, 2)}\n`,
    );
  }

  it("treats a plan whose only differences are the stamps as up to date", async () => {
    const root = tempProject();

    expect((await runJson(["init"], root)).code).toBe(0);
    stampAs(root, "0.0.9");

    const check = await runJson(["update", "--dry-run", "--exit-code"], root);

    expect(check.code).toBe(0);
    expect(check.document.changes).toEqual([]);
    expect(check.document.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain("STATE_VERSION_DIFFERS");

    // Another change writes the new stamps too, and only then reports the version difference.
    const changed = await runJson(["update", "--commit-messages", "conventional"], root);

    expect(changed.code).toBe(0);
    expect(changed.document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("STATE_VERSION_DIFFERS");
    expect(read(root, ".configra/state.json")).not.toContain("0.0.9");
    expect(read(root, ".configra/config.json")).not.toContain("0.0.9");
  });

  it("stops without writing when a newer release wrote the state", async () => {
    const root = tempProject();

    expect((await runJson(["init"], root)).code).toBe(0);
    stampAs(root, "99.0.0");

    const before = read(root, ".configra/state.json");
    const result = await runJson(["update", "--commit-messages", "conventional"], root);
    const newer = result.document.diagnostics.find((diagnostic) => diagnostic.code === "STATE_VERSION_NEWER");

    expect(result.code).toBe(1);
    expect(newer?.message).toContain("99.0.0");
    expect(read(root, ".configra/state.json")).toBe(before);
  });
});
