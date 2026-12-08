/**
 * Plans the saved selections in `.configra/config.json` and the ownership state in `.configra/state.json`,
 * after every other planner has run.
 */

import { configPath, statePath } from "../../constants.js";
import type { JsonValue } from "../../contracts.js";
import { textHash } from "../../platform/filesystem.js";
import type { SavedConfig } from "../../schemas/config.js";
import type { OwnershipState } from "../../schemas/state.js";
import { jsonEqual } from "../edits.js";
import { toSavedConfig } from "../normalize.js";
import { serializeConfig, serializeState } from "../serialize.js";
import { resultOf, startPlanning, type PlanContext, type PlanResult } from "./context.js";
import { parseJson } from "../../platform/json.js";

/**
 * Returns a JSON object without one key, for comparisons that ignore it.
 */
function withoutKey(value: JsonValue, key: string): JsonValue {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return value;
  }

  return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
}

/**
 * Plans both files from the other planners' total. Decisions whose conflict didn't come up are dropped, and
 * the release stamps change only alongside another change.
 */
export function planSelections(
  base: PlanContext,
  total: PlanResult,
  pendingComposer: readonly string[],
): { result: PlanResult; config: SavedConfig; state: OwnershipState } {
  const context = startPlanning(base);
  const { input, selections } = context;
  const { snapshot } = input;
  const stateVersion = input.state?.configraVersion;

  // Keep only the decisions whose conflict this run raised, so a stale retain can't settle a later,
  // unrelated conflict with the same ID. A retained deletion raises its conflict on every run, so it stays.
  const raised = new Set(total.conflicts.map((conflict) => conflict.id));

  selections.decisions = Object.fromEntries(Object.entries(selections.decisions).filter(([id]) => raised.has(id)));

  const config = toSavedConfig(selections, input.schemaUrl);
  const configText = snapshot.read(configPath);
  let configChanged = true;
  let configStampChanged = false;

  if (configText !== undefined) {
    try {
      const saved = parseJson(configText) as JsonValue;

      configChanged = !jsonEqual(withoutKey(saved, "$schema"), withoutKey(config, "$schema"));
      configStampChanged = !jsonEqual(saved, config);
    } catch {
      configChanged = true;
    }
  }

  // Every nested package is recorded, so a later run knows which directories had their own tooling.
  const packages = Object.fromEntries(
    (input.packages ?? []).map(({ path, plan }) => [
      path,
      plan.state.pendingComposer ? { pendingComposer: plan.state.pendingComposer } : {},
    ]),
  );

  const stateFor = (configraVersion: string): OwnershipState => ({
    version: 1,
    configraVersion,
    files: total.files,
    ...(pendingComposer.length > 0 ? { pendingComposer: [...pendingComposer] } : {}),
    ...(Object.keys(packages).length > 0 ? { packages } : {}),
  });

  const state = stateFor(input.configraVersion);
  const stateText = snapshot.read(statePath);
  const stateContent = serializeState(state);

  // The release stamps, the config's `$schema` URL and the state's version, change with every release.
  // They're written only alongside another change, so a new release alone doesn't read as drift.
  const stateChanged =
    stateText === undefined ||
    textHash(stateText) !== textHash(serializeState(stateFor(stateVersion ?? input.configraVersion)));

  const changed = total.changes.length > 0 || configChanged || stateChanged;

  if (changed && stateVersion !== undefined && stateVersion !== input.configraVersion) {
    context.diagnostics.push({
      code: "STATE_VERSION_DIFFERS",
      severity: "warning",
      path: statePath,
      message: `Configra ${stateVersion} last wrote this project; this is ${input.configraVersion}. Review range and file changes in the preview.`,
    });
  }

  if (configChanged || (changed && configStampChanged)) {
    context.changes.push({
      path: configPath,
      action: configText === undefined ? "create" : "update",
      ownership: "selections",
      reason: "Saved selections",
      details: [],
    });

    context.writes.push({ path: configPath, content: serializeConfig(config, configText) });
  }

  if (changed && (stateText === undefined || textHash(stateText) !== textHash(stateContent))) {
    context.changes.push({
      path: statePath,
      action: stateText === undefined ? "create" : "update",
      ownership: "state",
      reason: "Ownership state for Configra's files, lines, and fields",
      details: [],
    });

    context.writes.push({ path: statePath, content: stateContent });
  }

  return { result: resultOf(context), config, state };
}
