import { describe, expect, it } from "vitest";
import type { Selections, SettingContribution } from "../../../src/contracts.js";
import { startPlanning, type PlanInput, type PlanResult } from "../../../src/generator/plan/context.js";
import { planSettings } from "../../../src/generator/plan/settings.js";
import { inputFor, selectionsFor } from "../../fixtures/memory.js";

const path = ".vscode/settings.json";

const desired: SettingContribution[] = [
  { tool: "prettier", path, key: ["[css]", "editor.defaultFormatter"], value: "acme.prettier" },
  { tool: "eslint", path, key: ["eslint.enable"], value: true },
  { tool: "eslint", path, key: ["recommendations"], item: "acme.eslint", unlessIn: ["unwantedRecommendations"] },
];

interface Run {
  result: PlanResult;
  selections: Selections;

  /** The file after the run. */
  text: string | undefined;
}

/**
 * Plans the settings of one file, with the ownership and the saved decisions an earlier run left.
 */
function plan(
  text: string | undefined,
  settings: SettingContribution[],
  options: Partial<PlanInput> & { after?: Run } = {},
): Run {
  const { after, ...extra } = options;
  const selections = after?.selections ?? selectionsFor();
  const input = { ...inputFor(text === undefined ? {} : { [path]: text }, selections), ...extra };
  const context = startPlanning({ input, selections, previous: after?.result.files ?? {} });
  const result = planSettings(context, path, settings, "Editor settings");
  const write = result.writes[0];

  return { result, selections, text: write === undefined ? text : (write.content ?? undefined) };
}

const ids = (run: Run) => run.result.conflicts.map((conflict) => [conflict.id, conflict.kind]);

describe("planning shared settings", () => {
  it("creates the file, finds nothing to change on the next run, and deletes it with the last setting", () => {
    const first = plan(undefined, desired);

    expect(JSON.parse(first.text ?? "")).toEqual({
      "[css]": { "editor.defaultFormatter": "acme.prettier" },
      "eslint.enable": true,
      recommendations: ["acme.eslint"],
    });
    expect(first.result.changes).toMatchObject([{ path, action: "create", ownership: "settings" }]);

    const second = plan(first.text, desired, { after: first });

    expect(second.result.changes).toEqual([]);
    expect(second.result.files).toEqual(first.result.files);

    const removed = plan(first.text, [], { after: second });

    expect(removed.result.changes).toMatchObject([{ action: "delete" }]);
    expect(removed.text).toBeUndefined();
    expect(removed.result.files).toEqual({});
  });

  it("owns only what it adds to an existing file and leaves the rest, comments included", () => {
    const text = '{\n  // Ours.\n  "eslint.enable": true,\n  "recommendations": ["acme.own"]\n}\n';
    const first = plan(text, desired);

    expect(first.result.conflicts).toEqual([]);
    expect(first.text).toContain("// Ours.");
    expect(first.text).toContain('"recommendations": ["acme.own", "acme.eslint"]');

    // The project set eslint.enable itself, so removing the tools leaves it.
    expect(plan(first.text, [], { after: first }).text).toBe(text);
  });

  it("raises a conflict for the project's own value and for an edited or removed one", () => {
    const own = plan('{ "eslint.enable": false }\n', desired);

    expect(ids(own)).toEqual([[`${path}#/eslint.enable`, "unowned-content"]]);

    const first = plan(undefined, desired);
    const edited = first.text?.replace("acme.prettier", "acme.other").replace('["acme.eslint"]', "[]");

    expect(ids(plan(edited, desired, { after: first }))).toEqual([
      [`${path}#/[css]/editor.defaultFormatter`, "edited-owned"],
      [`${path}#/recommendations/acme.eslint`, "deleted-owned"],
    ]);

    const replaced = plan(edited, desired, { after: first, onConflict: "replace" });

    expect(JSON.parse(replaced.text ?? "")).toEqual(JSON.parse(first.text ?? ""));
  });

  it("keeps a retained removal on later runs, for a setting and for the whole file", () => {
    const first = plan(undefined, desired);
    const without = first.text?.replace('["acme.eslint"]', "[]");
    const retained = plan(without, desired, { after: first, onConflict: "retain" });
    const later = plan(without, desired, { after: retained });

    expect(later.text).toBe(without);
    expect(later.result.conflicts).toMatchObject([{ decision: "retain" }]);

    const deleted = plan(undefined, desired, { after: plan(undefined, desired), onConflict: "retain" });

    expect(ids(deleted)).toEqual([[path, "deleted-owned"]]);
    expect(plan(undefined, desired, { after: deleted }).text).toBeUndefined();
    expect(plan(undefined, desired, { after: deleted, onConflict: "replace" }).text).toBe(first.text);
  });

  it("leaves an edited setting it no longer needs to the project without saving the decision", () => {
    const first = plan(undefined, desired);
    const edited = first.text?.replace("acme.prettier", "acme.other");
    const removed = plan(edited, [], { after: first, onConflict: "retain" });

    expect(JSON.parse(removed.text ?? "")).toEqual({ "[css]": { "editor.defaultFormatter": "acme.other" } });
    expect(removed.selections.decisions).toEqual({});
    expect(removed.result.files).toEqual({});
  });

  it("doesn't add an item the project refuses", () => {
    const run = plan('{ "unwantedRecommendations": ["acme.eslint"] }\n', desired);

    expect(JSON.parse(run.text ?? "")).not.toHaveProperty("recommendations");
    expect(run.result.conflicts).toEqual([]);
  });

  it("stops on a file it can't read as settings", () => {
    for (const text of ["[]", '{ "a": ', '{ "[css]": true }', '{ "recommendations": "acme.own" }']) {
      const run = plan(text, desired);

      expect(run.result.diagnostics, text).toMatchObject([{ code: "PLAN_SETTINGS_INVALID", severity: "error" }]);
    }
  });
});
