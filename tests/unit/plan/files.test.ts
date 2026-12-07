import { describe, expect, it } from "vitest";
import { createPlan } from "../../../src/generator/plan/index.js";
import { textHash } from "../../../src/platform/filesystem.js";
import type { OwnershipState } from "../../../src/schemas/state.js";
import { applied, inputFor, selectionsFor } from "../../fixtures/memory.js";

const files = { "src/index.js": "export {};\n" };
const owned = ".configra/prettier.mjs";
const entry = "prettier.config.mjs";

/**
 * Applies a first plan and returns the project and the state it wrote.
 */
function firstRun(start: Record<string, string> = files): { after: Record<string, string>; state: OwnershipState } {
  const after = applied(start, createPlan(inputFor(start)));

  return { after, state: JSON.parse(after[".configra/state.json"] ?? "{}") as OwnershipState };
}

/**
 * Returns the conflicts of a plan as id and kind pairs.
 */
function conflictsOf(plan: ReturnType<typeof createPlan>): string[][] {
  return plan.conflicts.map((conflict) => [conflict.id, conflict.kind]);
}

describe("planning owned files", () => {
  it("creates owned files, marks scripts executable, and owns them by their hash", () => {
    const plan = createPlan(inputFor(files));
    const write = plan.writes.find((item) => item.path === owned);

    expect(plan.changes.find((change) => change.path === owned)).toMatchObject({ action: "create", ownership: "file" });
    expect(plan.state.files[owned]).toEqual({ kind: "file", hash: textHash(write?.content ?? "") });
    expect(plan.writes.find((item) => item.path === ".configra/scripts/commit-msg.mjs")?.mode).toBe(0o755);
  });

  it("updates an unedited owned file and keeps its line endings", () => {
    const { after, state } = firstRun();
    const old = "export default {};\r\n";

    after[owned] = old;
    state.files[owned] = { kind: "file", hash: textHash(old) };

    const plan = createPlan(inputFor(after, selectionsFor(), { state }));
    const write = plan.writes.find((item) => item.path === owned);

    expect(plan.conflicts).toEqual([]);
    expect(plan.changes.find((change) => change.path === owned)?.action).toBe("update");
    expect(write?.content).toContain("\r\n");
    expect(write?.content?.replaceAll("\r\n", "\n")).not.toContain("\r");
  });

  it("raises conflicts for an owned file that was edited or deleted", () => {
    const edited = firstRun();
    const deleted = firstRun();

    edited.after[owned] += "// Edited.\n";
    delete deleted.after[owned];

    expect(conflictsOf(createPlan(inputFor(edited.after, selectionsFor(), { state: edited.state })))).toEqual([
      [owned, "edited-owned"],
    ]);
    expect(conflictsOf(createPlan(inputFor(deleted.after, selectionsFor(), { state: deleted.state })))).toEqual([
      [owned, "deleted-owned"],
    ]);

    const recreated = createPlan(
      inputFor(deleted.after, selectionsFor(), { state: deleted.state, onConflict: "replace" }),
    );

    expect(recreated.changes.find((change) => change.path === owned)?.reason).toMatch(/recreating a deleted file/);
  });

  it("raises a conflict for an existing file it doesn't own, and owns it once replaced", () => {
    const start = { ...files, [owned]: "export default {};\n" };
    const kept = createPlan(inputFor(start));
    const replaced = createPlan(inputFor(start, selectionsFor(), { onConflict: "replace" }));

    expect(conflictsOf(kept)).toEqual([[owned, "unowned-content"]]);
    expect(kept.state.files[owned]).toBeUndefined();
    expect(replaced.state.files[owned]?.kind).toBe("file");
  });
});

describe("planning entry files", () => {
  it("creates an entry file and adopts one that already loads Configra's file", () => {
    const first = createPlan(inputFor(files));
    const content = first.writes.find((item) => item.path === entry)?.content ?? "";
    const adopted = createPlan(inputFor({ ...files, [entry]: `// Project settings.\n${content}` }));

    expect(first.changes.find((change) => change.path === entry)).toMatchObject({
      action: "create",
      ownership: "entry",
    });
    expect(adopted.changes.map((change) => change.path)).not.toContain(entry);
    expect(adopted.conflicts).toEqual([]);
  });

  it("warns when an owned entry file stops loading Configra's file", () => {
    const { after, state } = firstRun();

    after[entry] = "export default {};\n";

    const plan = createPlan(inputFor(after, selectionsFor(), { state }));

    expect(plan.conflicts).toEqual([]);
    expect(plan.diagnostics).toContainEqual(expect.objectContaining({ code: "ENTRY_MISSING_REFERENCE", path: entry }));
    expect(plan.state.files[entry]).toEqual({ kind: "entry" });
  });

  it("raises a conflict for an existing entry file that doesn't load Configra's file", () => {
    const start = { ...files, [entry]: "export default {};\n" };
    const retained = createPlan(inputFor(start, selectionsFor(), { onConflict: "retain" }));
    const replaced = createPlan(inputFor(start, selectionsFor(), { onConflict: "replace" }));

    expect(conflictsOf(retained)).toEqual([[entry, "unowned-content"]]);
    expect(retained.diagnostics).toContainEqual(
      expect.objectContaining({ code: "ENTRY_MISSING_REFERENCE", path: entry }),
    );
    expect(replaced.changes.find((change) => change.path === entry)?.reason).toMatch(/replacing existing content/);
  });

  it("adopts a standalone entry file whatever it holds", () => {
    const plan = createPlan(inputFor({ ...files, "lefthook-project.yml": "pre-commit:\n  jobs: []\n" }));

    expect(plan.conflicts).toEqual([]);
    expect(plan.changes.map((change) => change.path)).not.toContain("lefthook-project.yml");
    expect(plan.state.files["lefthook-project.yml"]).toEqual({ kind: "entry" });
  });
});
