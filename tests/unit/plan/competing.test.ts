import { describe, expect, it } from "vitest";
import { createPlan } from "../../../src/generator/plan/index.js";
import type { OwnershipState } from "../../../src/schemas/state.js";
import { applied, inputFor, selectionsFor } from "../../fixtures/memory.js";

const files = { "src/index.js": "export {};\n" };

/**
 * Applies a first plan and returns the project and the state it wrote.
 */
function firstRun(start: Record<string, string>): { after: Record<string, string>; state: OwnershipState } {
  const after = applied(start, createPlan(inputFor(start)));

  return { after, state: JSON.parse(after[".configra/state.json"] ?? "{}") as OwnershipState };
}

/**
 * Moves the project's Prettier entry file to `prettier.config.js`, as an earlier release named it.
 */
function renamedEntry(start: Record<string, string>): { after: Record<string, string>; state: OwnershipState } {
  const { after, state } = firstRun(start);

  after["prettier.config.js"] = after["prettier.config.mjs"] ?? "";
  delete after["prettier.config.mjs"];
  state.files["prettier.config.js"] = { kind: "entry" };
  delete state.files["prettier.config.mjs"];

  return { after, state };
}

describe("planning competing configuration", () => {
  it("raises a conflict for a competing file and deletes it only when replaced", () => {
    const start = { ...files, ".prettierrc": "{}\n" };
    const retained = createPlan(inputFor(start, selectionsFor(), { onConflict: "retain" }));
    const replaced = createPlan(inputFor(start, selectionsFor(), { onConflict: "replace" }));

    expect(retained.conflicts.map((conflict) => [conflict.id, conflict.kind])).toEqual([
      [".prettierrc", "competing-config"],
    ]);
    expect(retained.diagnostics).toContainEqual(
      expect.objectContaining({ code: "PLAN_RETAINED_CONFIG_INCOMPATIBLE", severity: "error", path: ".prettierrc" }),
    );
    expect(retained.conflicts[0]?.message).toMatch(/Replacing it deletes the file, and Configra keeps no copy\.$/);
    expect(replaced.changes.find((change) => change.path === ".prettierrc")).toMatchObject({
      action: "delete",
      reason: "Remove competing configuration",
    });
    expect(replaced.writes).toContainEqual({ path: ".prettierrc", content: null });
  });

  it("ignores competing fields in a manifest that isn't valid JSON", () => {
    const plan = createPlan(inputFor({ ...files, "package.json": '{ "prettier": {}, }\n' }));

    expect(plan.conflicts).toEqual([]);
  });

  it("keeps an entry file it adopted under another name and suggests the new name", () => {
    const { after, state } = renamedEntry(files);
    const plan = createPlan(inputFor(after, selectionsFor(), { state }));
    const suggestion = plan.diagnostics.find((diagnostic) => diagnostic.code === "ENTRY_RENAME_SUGGESTED");

    expect(plan.conflicts).toEqual([]);
    expect(plan.changes.map((change) => change.path)).not.toContain("prettier.config.mjs");
    expect(plan.state.files["prettier.config.js"]).toEqual({ kind: "entry" });
    expect(suggestion).toMatchObject({ path: "prettier.config.js", severity: "warning" });
    expect(suggestion?.message).toMatch(/still loads, but prettier\.config\.mjs/);
  });

  it("raises a conflict for a file that names Configra's file only in a comment", () => {
    const start = {
      ...files,
      "prettier.config.js": '// import configra from "./.configra/prettier.mjs";\nexport default {};\n',
    };

    expect(createPlan(inputFor(start)).conflicts.map((conflict) => conflict.id)).toEqual(["prettier.config.js"]);
  });

  it("says the adopted entry file no longer loads once package.json declares CommonJS", () => {
    const { after, state } = renamedEntry({ ...files, "package.json": '{\n  "type": "commonjs"\n}\n' });
    const plan = createPlan(inputFor(after, selectionsFor(), { state }));
    const suggestion = plan.diagnostics.find((diagnostic) => diagnostic.code === "ENTRY_RENAME_SUGGESTED");

    expect(suggestion?.message).toMatch(/no longer loads now that package\.json declares "type": "commonjs"/);
  });
});
