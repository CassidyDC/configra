import { describe, expect, it } from "vitest";
import { createPlan } from "../../../src/generator/plan/index.js";
import type { OwnershipState } from "../../../src/schemas/state.js";
import { applied, inputFor, selectionsFor } from "../../fixtures/memory.js";

const files = { "src/index.js": "export {};\n" };
const withoutMarkdownlint = selectionsFor({
  tools: selectionsFor().tools.filter((tool) => tool !== "markdownlint"),
});

/**
 * Applies a first plan and returns the project and the state it wrote.
 */
function firstRun(start: Record<string, string>): { after: Record<string, string>; state: OwnershipState } {
  const after = applied(start, createPlan(inputFor(start)));

  return { after, state: JSON.parse(after[".configra/state.json"] ?? "{}") as OwnershipState };
}

describe("planning removals", () => {
  it("deletes the files of a removed tool and warns about the project's entry file", () => {
    const { after, state } = firstRun(files);
    const plan = createPlan(inputFor(after, withoutMarkdownlint, { state }));
    const removed = plan.changes.find((change) => change.path === ".configra/markdownlint-cli2.mjs");

    expect(removed).toMatchObject({ action: "delete", ownership: "file" });
    expect(plan.writes).toContainEqual({ path: ".configra/markdownlint-cli2.mjs", content: null });
    expect(plan.changes.map((change) => change.path)).not.toContain(".markdownlint-cli2.mjs");
    expect(plan.diagnostics).toContainEqual(
      expect.objectContaining({ code: "ENTRY_ORPHANED", path: ".markdownlint-cli2.mjs" }),
    );
    expect(plan.state.files[".configra/markdownlint-cli2.mjs"]).toBeUndefined();
  });

  it("raises a conflict before deleting an owned file the project edited", () => {
    const { after, state } = firstRun(files);

    after[".configra/markdownlint-cli2.mjs"] += "// Edited.\n";

    const kept = createPlan(inputFor(after, withoutMarkdownlint, { state }));
    const replaced = createPlan(inputFor(after, withoutMarkdownlint, { state, onConflict: "replace" }));

    expect(kept.conflicts.map((conflict) => [conflict.id, conflict.kind])).toEqual([
      [".configra/markdownlint-cli2.mjs", "edited-owned"],
    ]);
    expect(kept.writes.map((write) => write.path)).not.toContain(".configra/markdownlint-cli2.mjs");
    expect(replaced.writes).toContainEqual({ path: ".configra/markdownlint-cli2.mjs", content: null });
  });

  it("plans nothing for an owned file that's already gone", () => {
    const { after, state } = firstRun(files);

    delete after[".configra/markdownlint-cli2.mjs"];

    const plan = createPlan(inputFor(after, withoutMarkdownlint, { state }));

    expect(plan.changes.map((change) => change.path)).not.toContain(".configra/markdownlint-cli2.mjs");
    expect(plan.conflicts).toEqual([]);
  });

  it("removes owned lines and fields when every tool that needed them is gone", () => {
    const { after, state } = firstRun(files);
    const plan = createPlan(inputFor(after, selectionsFor({ tools: ["editorconfig"] }), { state }));
    const actions = Object.fromEntries(plan.changes.map((change) => [change.path, change.action]));

    expect(actions[".gitignore"]).toBe("delete");
    expect(actions["lefthook.yml"]).toBe("delete");
    expect(plan.dependencies.npm.remove).toEqual(
      expect.arrayContaining(["eslint", "lefthook", "markdownlint-cli2", "prettier"]),
    );
    expect(plan.state.files[".editorconfig"]?.kind).toBe("file");
  });

  it("gives the reason for removing owned lines from a file the project keeps", () => {
    const { after, state } = firstRun({ ...files, ".prettierignore": "fixtures/\n" });
    const tools = selectionsFor().tools.filter((tool) => tool !== "prettier");
    const plan = createPlan(inputFor(after, selectionsFor({ tools }), { state }));

    expect(plan.changes.find((change) => change.path === ".prettierignore")).toMatchObject({
      action: "update",
      reason: "No longer needed by the selected tools",
    });
  });
});
