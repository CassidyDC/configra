/**
 * Builds planner inputs on the memory project source, so planner tests need no temporary directories.
 */

import { resolve } from "node:path";
import type { Selections } from "../../src/contracts.js";
import { normalizeSelections, type SelectionInput } from "../../src/generator/normalize.js";
import { createPlan, type Plan, type PlanInput } from "../../src/generator/plan/index.js";
import { resolveSettings } from "../../src/generator/resolve.js";
import { Snapshot } from "../../src/platform/filesystem.js";
import { memoryReader } from "../../src/platform/project.js";
import type { OwnershipState } from "../../src/schemas/state.js";

export const root = resolve("/memory/project");

export const version = "0.1.0";

export const schemaUrl = (configra: string) =>
  `https://unpkg.com/@cassidydc/configra@${configra}/dist/schemas/config.v1.json`;

/**
 * Returns the selections a flag run with these inputs would plan.
 */
export function selectionsFor(input: SelectionInput = {}): Selections {
  const { selections, diagnostics } = normalizeSelections(input, undefined, "node");

  if (!selections || diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw new Error(JSON.stringify(diagnostics));
  }

  return selections;
}

/**
 * Returns a snapshot of a project held in memory. Keys ending in `/` are empty directories, and keys may be
 * absolute, such as a `package.json` above the project.
 */
export function memorySnapshot(files: Record<string, string>): Snapshot {
  return new Snapshot(root, memoryReader(files, root));
}

/**
 * Returns a plan input for a project held in memory.
 */
export function inputFor(
  files: Record<string, string>,
  selections: Selections = selectionsFor(),
  extra: Partial<Omit<PlanInput, "snapshot" | "settings">> = {},
): PlanInput {
  const snapshot = memorySnapshot(files);

  return {
    snapshot,
    settings: resolveSettings(selections, snapshot),
    state: extra.state,
    configraVersion: extra.configraVersion ?? version,
    schemaUrl: extra.schemaUrl ?? schemaUrl(extra.configraVersion ?? version),
    ...(extra.onConflict ? { onConflict: extra.onConflict } : {}),
    ...(extra.decisions ? { decisions: extra.decisions } : {}),
    ...(extra.pending ? { pending: extra.pending } : {}),
  };
}

/**
 * Plans a memory project and returns the files its writes would leave, merged over the inputs.
 */
export function applied(files: Record<string, string>, plan: Plan): Record<string, string> {
  const result = { ...files };

  for (const write of plan.writes) {
    if (write.content === null) {
      delete result[write.path];
    } else {
      result[write.path] = write.content;
    }
  }

  return result;
}

/**
 * Plans a memory project, applies the writes in memory, and plans again with the state it wrote.
 */
export function replan(files: Record<string, string>, selections: Selections = selectionsFor()): Plan {
  const first = createPlan(inputFor(files, selections));
  const after = applied(files, first);

  return createPlan(
    inputFor(after, selections, { state: JSON.parse(after[".configra/state.json"] ?? "{}") as OwnershipState }),
  );
}
