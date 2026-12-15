/**
 * Plans the fields Configra manages in a JSON manifest, `package.json` or `composer.json`.
 */

import type { ChangeDetail, JsonObject, JsonValue, ManifestFieldContribution } from "../../contracts.js";
import type { DependencyChanges } from "../../schemas/output.js";
import { deleteAt, fromPointer, getAt, jsonEqual, serializeJson, setAt, toPointer } from "../edits.js";
import {
  addConflict,
  isPending,
  parseManifest,
  resultOf,
  savedRetain,
  startPlanning,
  unwritable,
  type PlanContext,
  type PlanResult,
} from "./context.js";
import { compatibleRange, dependencyName, emptyDependencies, managerOf, newerRange, record } from "./dependencies.js";

/**
 * One manifest's plan and the dependency declarations it adds, changes, or removes.
 */
export interface ManifestPlan extends PlanResult {
  dependencies: DependencyChanges;
}

/**
 * Plans the managed fields of one JSON manifest in one pass: the fields the selected tools set, the owned
 * fields they no longer need, and the competing fields the project chose to remove. Dependency changes are
 * recorded as their fields are set or removed.
 */
export function planManifest(
  base: PlanContext,
  manifestPath: string,
  fields: readonly ManifestFieldContribution[],
  removals: readonly (readonly string[])[] = [],
): ManifestPlan {
  const context = startPlanning(base);
  const dependencies = emptyDependencies();
  const manager = managerOf(manifestPath);
  const { snapshot } = context.input;
  const finish = (): ManifestPlan => ({ ...resultOf(context), dependencies });

  if (unwritable(context, manifestPath)) {
    return finish();
  }

  const text = snapshot.read(manifestPath);
  let manifest: JsonObject = {};

  if (text !== undefined) {
    const parsed = parseManifest(text);

    if (parsed !== undefined) {
      manifest = parsed;
    } else {
      context.diagnostics.push({
        code: "PLAN_MANIFEST_INVALID",
        severity: "error",
        path: manifestPath,
        message: `${manifestPath} isn't a valid JSON object, so Configra can't update its fields.`,
      });

      return finish();
    }
  }

  const previous = context.previous[manifestPath];
  const ownedFields: Record<string, unknown> = previous?.kind === "fields" ? previous.fields : {};
  const nextOwned: Record<string, JsonValue> = {};
  const details: ChangeDetail[] = [];
  let updated = manifest;
  let competingRemoved = 0;
  const desiredPointers = new Set(fields.map((field) => toPointer(field.path)));

  const set = (path: string[], value: JsonValue, own: boolean) => {
    const pointer = toPointer(path);
    const previousValue = getAt(updated, path);

    updated = setAt(updated, path, value);
    details.push({
      kind: "set-field",
      target: pointer,
      value,
      ...(previousValue !== undefined ? { previous: previousValue } : {}),
    });

    if (own) {
      nextOwned[pointer] = value;
    }

    record(dependencies, manager, path, value);
  };

  for (const field of fields) {
    const pointer = toPointer(field.path);
    const current = getAt(manifest, field.path);
    const isOwned = pointer in ownedFields;

    if (field.kind === "setting") {
      if (current === undefined) {
        set(field.path, field.value, false);
      }

      continue;
    }

    if (field.kind === "permission") {
      const parent = getAt(manifest, field.path.slice(0, -1));

      // An existing denial stays, and a blanket allowance already covers the entry.
      if (current === false || typeof parent === "boolean") {
        if (current === false || parent === false) {
          context.diagnostics.push({
            code: "PLAN_COMPOSER_PLUGIN_DENIED",
            severity: "warning",
            path: manifestPath,
            message: `${manifestPath} denies the ${field.path.at(-1) ?? ""} Composer plugin, so Composer won't register the installed coding standards with PHP_CodeSniffer. Configra leaves the denial in place; allow the plugin under config.allow-plugins to use them.`,
          });
        }

        continue;
      }
    }

    if (field.kind === "dependency") {
      const name = field.path[1] as string;
      const productionKey = manifestPath === "composer.json" ? "require" : "dependencies";
      const production = getAt(manifest, [productionKey, name]);

      if (production !== undefined) {
        if (!compatibleRange(production, field.value as string)) {
          const decision = addConflict(context, {
            id: `${manifestPath}#${toPointer([productionKey, name])}`,
            path: manifestPath,
            kind: "unowned-content",
            message: `${productionKey}.${name} is ${JSON.stringify(production)}, which isn't within the tested range ${String(field.value)}.`,
          });

          if (decision === "replace") {
            set([productionKey, name], field.value, false);
          }
        }

        continue;
      }
    }

    if (current === undefined) {
      if (isOwned || savedRetain(context, `${manifestPath}#${pointer}`)) {
        const decision = addConflict(context, {
          id: `${manifestPath}#${pointer}`,
          path: manifestPath,
          kind: "deleted-owned",
          message: `Configra set ${field.path.join(".")} in ${manifestPath}, and it has since been removed.`,
        });

        if (decision !== "replace") {
          continue;
        }
      }

      set(field.path, field.value, true);

      continue;
    }

    if (jsonEqual(current, field.value)) {
      if (isOwned || isPending(context, manifestPath)) {
        nextOwned[pointer] = field.value;
      }

      continue;
    }

    if (field.kind === "dependency" && !isOwned && compatibleRange(current, field.value as string)) {
      continue;
    }

    if (isOwned && jsonEqual(current, ownedFields[pointer] as JsonValue)) {
      set(field.path, field.value, true);

      continue;
    }

    const decision = addConflict(context, {
      id: `${manifestPath}#${pointer}`,
      path: manifestPath,
      kind: isOwned ? "edited-owned" : "unowned-content",
      message: isOwned
        ? `${field.path.join(".")} in ${manifestPath} has been edited since Configra set it to ${JSON.stringify(ownedFields[pointer])}.`
        : [
            `${field.path.join(".")} in ${manifestPath} is already ${JSON.stringify(current)}; Configra would set ${JSON.stringify(field.value)}.`,
            ...(field.newerNote && newerRange(current, field.value as string) ? [field.newerNote] : []),
          ].join(" "),
    });

    if (decision === "replace") {
      set(field.path, field.value, true);
    }
  }

  for (const [pointer, ownedValue] of Object.entries(ownedFields)) {
    if (desiredPointers.has(pointer)) {
      continue;
    }

    const path = fromPointer(pointer);
    const current = getAt(manifest, path);

    if (current === undefined) {
      continue;
    }

    if (!jsonEqual(current, ownedValue as JsonValue)) {
      const decision = addConflict(context, {
        id: `${manifestPath}#${pointer}`,
        path: manifestPath,
        kind: "edited-owned",
        message: `${path.join(".")} in ${manifestPath} is no longer needed but has been edited since Configra set it.`,
      });

      // A retained field leaves Configra's ownership here, so there's no decision to save for later runs.
      delete context.selections.decisions[`${manifestPath}#${pointer}`];

      if (decision !== "replace") {
        continue;
      }
    }

    updated = deleteAt(updated, path);
    details.push({ kind: "remove-field", target: pointer, previous: current });
    record(dependencies, manager, path);
  }

  // Competing fields the project chose to replace.
  for (const path of removals) {
    const current = getAt(updated, path);

    if (current === undefined) {
      continue;
    }

    updated = deleteAt(updated, path);
    details.push({ kind: "remove-field", target: toPointer(path), previous: current });
    competingRemoved += 1;
  }

  if (Object.keys(nextOwned).length > 0) {
    context.files[manifestPath] = { kind: "fields", fields: nextOwned };
  }

  if (details.length > 0) {
    const scripts = details.filter((detail) => detail.target.startsWith("/scripts/")).length;
    const declarations = details.filter((detail) => dependencyName(fromPointer(detail.target))).length;
    const parts = [
      declarations > 0 ? `${declarations} dependency declarations` : "",
      scripts > 0 ? `${scripts} scripts` : "",
    ].filter(Boolean);

    context.changes.push({
      path: manifestPath,
      action: text === undefined ? "create" : "update",
      ownership: "fields",
      reason:
        competingRemoved === details.length
          ? "Remove competing configuration"
          : parts.length > 0
            ? `${text === undefined ? "Add" : "Update"} ${parts.join(" and ")}`
            : text === undefined
              ? "Add project settings"
              : "Update project settings",
      details,
    });

    const { formatting } = context.input.settings;
    const indent = formatting.indentStyle === "tab" ? "\t" : " ".repeat(formatting.indentSize);

    context.writes.push({ path: manifestPath, content: serializeJson(updated, text, indent) });
  }

  return finish();
}
