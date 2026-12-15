/**
 * Plans the keys and array items Configra manages in a shared JSON file with comments, such as
 * `.vscode/settings.json`. The file belongs to the project, and Configra owns only what it adds.
 */

import type { ChangeDetail, Contribution, JsonValue, SettingContribution } from "../../contracts.js";
import { byteOrderMark } from "../../platform/json.js";
import { fromPointer, getAt, jsonEqual, toPointer } from "../edits.js";
import { addJsoncItem, parseJsonc, removeJsoncItem, removeJsoncKey, setJsoncKey, type JsoncStyle } from "../jsonc.js";
import {
  addConflict,
  isPending,
  resultOf,
  savedRetain,
  startPlanning,
  unwritable,
  type PlanContext,
  type PlanResult,
} from "./context.js";

/**
 * Groups the tools' settings by file, in path order. A key or an item several tools set is planned once, as
 * the first tool sets it.
 */
export function settingFiles(contributions: readonly Contribution[]): Map<string, SettingContribution[]> {
  const files = new Map<string, Map<string, SettingContribution>>();

  for (const setting of contributions.flatMap((contribution) => contribution.settings)) {
    const settings = files.get(setting.path) ?? new Map<string, SettingContribution>();
    const id = settingId(setting);

    if (!settings.has(id)) {
      settings.set(id, setting);
    }

    files.set(setting.path, settings);
  }

  return new Map(
    [...files].sort(([a], [b]) => a.localeCompare(b)).map(([path, settings]) => [path, [...settings.values()]]),
  );
}

/**
 * Returns the part of a conflict ID after the file's path: the key as a JSON Pointer, followed by the item
 * when the setting is one.
 */
function settingId(setting: Pick<SettingContribution, "key" | "item">): string {
  return `#${toPointer(setting.item === undefined ? setting.key : [...setting.key, setting.item])}`;
}

/**
 * Plans the settings of one shared JSON file: the ones the selected tools set, and the owned ones they no
 * longer need.
 */
export function planSettings(
  base: PlanContext,
  path: string,
  desired: readonly SettingContribution[],
  reason: string,
): PlanResult {
  const context = startPlanning(base);

  if (unwritable(context, path)) {
    return resultOf(context);
  }

  const { snapshot, settings } = context.input;
  const style: JsoncStyle = settings.formatting;
  const current = snapshot.read(path);
  const previous = context.previous[path];
  let ownedKeys: Record<string, JsonValue> =
    previous?.kind === "settings" ? (previous.keys as Record<string, JsonValue>) : {};
  let ownedItems: Record<string, string[]> = previous?.kind === "settings" ? previous.items : {};

  // A deleted file is one decision, not one for each setting in it.
  if (current === undefined && (previous?.kind === "settings" || savedRetain(context, path))) {
    if (desired.length === 0) {
      return resultOf(context);
    }

    const decision = addConflict(context, {
      id: path,
      path,
      kind: "deleted-owned",
      message: `Configra added settings to ${path}, and the file has since been deleted.`,
    });

    if (decision !== "replace") {
      return resultOf(context);
    }

    ownedKeys = {};
    ownedItems = {};
  }

  const parsed = parseJsonc(current ?? "");

  if (parsed === undefined) {
    context.diagnostics.push({
      code: "PLAN_SETTINGS_INVALID",
      severity: "error",
      path,
      message: `${path} isn't a valid JSON object with comments, so Configra can't update its settings.`,
    });

    return resultOf(context);
  }

  const details: ChangeDetail[] = [];
  const keys: Record<string, JsonValue> = {};
  const items: Record<string, string[]> = {};
  let text = current ?? "";

  const own = (setting: SettingContribution) => {
    const pointer = toPointer(setting.key);

    if (setting.item === undefined) {
      keys[pointer] = setting.value;
    } else {
      items[pointer] = [...(items[pointer] ?? []), setting.item];
    }
  };

  for (const setting of desired) {
    const pointer = toPointer(setting.key);
    const id = `${path}${settingId(setting)}`;
    const value = getAt(parsed, setting.key);
    const name = setting.key.join(".");
    const blocking = blockingParent(parsed, setting);

    if (blocking !== undefined) {
      context.diagnostics.push({
        code: "PLAN_SETTINGS_INVALID",
        severity: "error",
        path,
        message: `${blocking.join(".")} in ${path} isn't ${blocking.length < setting.key.length ? "an object" : "an array"}, so Configra can't add ${JSON.stringify(setting.item ?? setting.key.at(-1))} to it.`,
      });

      continue;
    }

    const isOwned =
      setting.item === undefined ? pointer in ownedKeys : (ownedItems[pointer]?.includes(setting.item) ?? false);
    const present =
      setting.item === undefined ? value !== undefined : (value as JsonValue[] | undefined)?.includes(setting.item);

    // The project's own list of what it doesn't want, such as `unwantedRecommendations`, has the last word.
    if (present !== true && setting.item !== undefined && setting.unlessIn !== undefined) {
      const refused = getAt(parsed, setting.unlessIn);

      if (Array.isArray(refused) && refused.includes(setting.item)) {
        continue;
      }
    }

    if (present !== true) {
      if (isOwned || savedRetain(context, id)) {
        const decision = addConflict(context, {
          id,
          path,
          kind: "deleted-owned",
          message:
            setting.item === undefined
              ? `Configra set ${name} in ${path}, and it has since been removed.`
              : `Configra added ${setting.item} to ${name} in ${path}, and it has since been removed.`,
        });

        if (decision !== "replace") {
          continue;
        }
      }

      if (setting.item === undefined) {
        text = setJsoncKey(text, setting.key, setting.value, style);
        details.push({ kind: "set-field", target: pointer, value: setting.value });
      } else {
        text = addJsoncItem(text, setting.key, setting.item, style);
        details.push({ kind: "add-item", target: pointer, value: setting.item });
      }

      own(setting);

      continue;
    }

    if (setting.item !== undefined || jsonEqual(value, setting.value)) {
      if (isOwned || isPending(context, path)) {
        own(setting);
      }

      continue;
    }

    if (!isOwned || !jsonEqual(value, ownedKeys[pointer])) {
      const decision = addConflict(context, {
        id,
        path,
        kind: isOwned ? "edited-owned" : "unowned-content",
        message: isOwned
          ? `${name} in ${path} has been edited since Configra set it to ${JSON.stringify(ownedKeys[pointer])}.`
          : `${name} in ${path} is already ${JSON.stringify(value)}; Configra would set ${JSON.stringify(setting.value)}.`,
      });

      if (decision !== "replace") {
        continue;
      }
    }

    text = setJsoncKey(text, setting.key, setting.value, style);
    details.push({ kind: "set-field", target: pointer, value: setting.value, previous: value as JsonValue });
    own(setting);
  }

  const wanted = new Set(desired.map(settingId));

  for (const [pointer, ownedValue] of Object.entries(ownedKeys)) {
    const key = fromPointer(pointer);
    const value = getAt(parsed, key);

    if (wanted.has(settingId({ key })) || value === undefined) {
      continue;
    }

    if (!jsonEqual(value, ownedValue)) {
      const id = `${path}#${pointer}`;

      const decision = addConflict(context, {
        id,
        path,
        kind: "edited-owned",
        message: `${key.join(".")} in ${path} is no longer needed but has been edited since Configra set it.`,
      });

      // A retained setting leaves Configra's ownership here, so there's no decision to save for later runs.
      delete context.selections.decisions[id];

      if (decision !== "replace") {
        continue;
      }
    }

    text = removeJsoncKey(text, key);
    details.push({ kind: "remove-field", target: pointer, previous: value });
  }

  for (const [pointer, listed] of Object.entries(ownedItems)) {
    const key = fromPointer(pointer);
    const value = getAt(parsed, key);

    for (const item of listed) {
      if (wanted.has(settingId({ key, item })) || !Array.isArray(value) || !value.includes(item)) {
        continue;
      }

      text = removeJsoncItem(text, key, item, style);
      details.push({ kind: "remove-item", target: pointer, previous: item });
    }
  }

  if (details.length > 0) {
    const empty = /^\{\s*\}$/.test(text.replace(byteOrderMark, "").trim());

    context.changes.push({
      path,
      action: current === undefined ? "create" : empty ? "delete" : "update",
      ownership: "settings",
      reason: empty ? "Remove Configra's settings" : reason,
      details,
    });
    context.writes.push({ path, content: empty ? null : text });
  }

  if (Object.keys(keys).length > 0 || Object.keys(items).length > 0) {
    context.files[path] = { kind: "settings", keys, items };
  }

  return resultOf(context);
}

/**
 * Returns the path of the existing value that keeps a setting out because it has the wrong type: a parent
 * that isn't an object, or a list that isn't an array.
 */
function blockingParent(parsed: JsonValue, setting: SettingContribution): string[] | undefined {
  for (let depth = 1; depth < setting.key.length; depth++) {
    const parent = getAt(parsed, setting.key.slice(0, depth));

    if (parent !== undefined && (parent === null || typeof parent !== "object" || Array.isArray(parent))) {
      return setting.key.slice(0, depth);
    }
  }

  const value = getAt(parsed, setting.key);

  return setting.item !== undefined && value !== undefined && !Array.isArray(value) ? setting.key : undefined;
}
