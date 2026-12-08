import { describe, expect, it } from "vitest";
import { createPlan } from "../../../src/generator/plan/index.js";
import type { OwnershipState } from "../../../src/schemas/state.js";
import { applied, inputFor, schemaUrl, selectionsFor } from "../../fixtures/memory.js";

const files = { "src/index.js": "export {};\n" };

/**
 * Returns a project as the plan left it, with the saved config and state stamped by another release.
 */
function stampedAs(configra: string): { after: Record<string, string>; state: OwnershipState } {
  const after = applied(files, createPlan(inputFor(files)));
  const state = { ...(JSON.parse(after[".configra/state.json"] ?? "{}") as OwnershipState), configraVersion: configra };
  const config = { ...(JSON.parse(after[".configra/config.json"] ?? "{}") as object), $schema: schemaUrl(configra) };

  after[".configra/state.json"] = `${JSON.stringify(state, null, 2)}\n`;
  after[".configra/config.json"] = `${JSON.stringify(config, null, 2)}\n`;

  return { after, state };
}

describe("planning the saved selections and the state", () => {
  it("creates both files in a fresh project", () => {
    const plan = createPlan(inputFor(files));
    const kinds = plan.changes.filter(
      (change) => change.path.startsWith(".configra/") && change.path.endsWith(".json"),
    );

    expect(kinds.map((change) => [change.path, change.action, change.ownership])).toEqual([
      [".configra/config.json", "create", "selections"],
      [".configra/state.json", "create", "state"],
    ]);
    expect(plan.state.configraVersion).toBe("0.1.0");
  });

  it("plans nothing when only the release stamps differ", () => {
    const { after, state } = stampedAs("0.0.9");
    const plan = createPlan(inputFor(after, selectionsFor(), { state }));

    expect(plan.changes).toEqual([]);
    expect(plan.writes).toEqual([]);
    expect(plan.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain("STATE_VERSION_DIFFERS");
  });

  it("writes the new stamps with another change and reports the version difference", () => {
    const { after, state } = stampedAs("0.0.9");
    const plan = createPlan(inputFor(after, selectionsFor({ commitMessages: "conventional" }), { state }));
    const written = Object.fromEntries(plan.writes.map((write) => [write.path, write.content ?? ""]));

    expect(plan.diagnostics.map((diagnostic) => diagnostic.code)).toContain("STATE_VERSION_DIFFERS");
    expect(written[".configra/state.json"]).toContain('"configraVersion": "0.1.0"');
    expect(written[".configra/config.json"]).toContain(schemaUrl("0.1.0"));
  });

  it("keeps only the saved decisions whose conflict the run raised", () => {
    const selections = { ...selectionsFor(), decisions: { "stale.txt": "retain" as const } };
    const plan = createPlan(inputFor(files, selections));

    expect(plan.selections.decisions).toEqual({});
    expect(plan.config.decisions).toBeUndefined();
  });

  it("keeps the Composer packages that wait for an install", () => {
    const state: OwnershipState = { version: 1, configraVersion: "0.1.0", files: {}, pendingComposer: ["vendor/tool"] };
    const plan = createPlan(inputFor(files, selectionsFor(), { state }));

    expect(plan.state.pendingComposer).toEqual(["vendor/tool"]);
  });
});
