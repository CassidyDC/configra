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
});
