/**
 * Plans the keys and array items Configra manages in a shared file, such as `.vscode/settings.json` or
 * `pyproject.toml`. The file belongs to the project, and Configra owns only what it adds.
 */

import type { ChangeDetail, Contribution, JsonValue, SettingContribution } from "../../contracts.js";
import { requirementName } from "../../platform/package-managers/python.js";
import { documentFormat, requirementsKey } from "../documents.js";
import { fromPointer, getAt, jsonEqual, toPointer } from "../edits.js";
import {
  addConflict,
  isPending,
  resultOf,
  savedRetain,
  startPlanning,
  unwritable,
  type PlanContext,
} from "./context.js";
import { emptyDependencies } from "./dependencies.js";
import type { ManifestPlan } from "./manifest.js";

/** The lists that hold Python requirements, by JSON Pointer. */
const requirementLists = new Set([toPointer(["dependency-groups", "dev"]), toPointer(requirementsKey)]);

/**
 * Returns the package an item of a requirement list names, or undefined for any other item.
 */
function packageOf(key: readonly string[], item: JsonValue): string | undefined {
  return typeof item === "string" && requirementLists.has(toPointer(key)) ? requirementName(item) : undefined;
}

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
 * when the setting is one. A requirement goes by its package, so its ID stays the same when the version changes.
 */
function settingId({ key, item }: Pick<SettingContribution, "key" | "item">): string {
  return `#${toPointer(item === undefined ? key : [...key, packageOf(key, item) ?? item])}`;
}

/**
 * Plans the settings of one shared file: the ones the selected tools set, and the owned ones they no longer
 * need. The requirements it adds and removes are returned as dependency changes.
 */
export function planSettings(
  base: PlanContext,
  path: string,
  desired: readonly SettingContribution[],
  reason: string,
): ManifestPlan {
  const context = startPlanning(base);
  const dependencies = emptyDependencies();
  const finish = (): ManifestPlan => ({ ...resultOf(context), dependencies });

  if (unwritable(context, path)) {
    return finish();
  }

  const { snapshot, settings } = context.input;
  const style = settings.formatting;
  const format = documentFormat(path);
  const current = snapshot.read(path);
  const previous = context.previous[path];
  let ownedKeys: Record<string, JsonValue> =
    previous?.kind === "settings" ? (previous.keys as Record<string, JsonValue>) : {};
  let ownedItems: Record<string, string[]> = previous?.kind === "settings" ? previous.items : {};

  // A deleted file is one decision, not one for each setting in it.
  if (current === undefined && (previous?.kind === "settings" || savedRetain(context, path))) {
    if (desired.length === 0) {
      return finish();
    }

    const decision = addConflict(context, {
      id: path,
      path,
      kind: "deleted-owned",
      message: `Configra added settings to ${path}, and the file has since been deleted.`,
    });

    if (decision !== "replace") {
      return finish();
    }

    ownedKeys = {};
    ownedItems = {};
  }

  const parsed = format.parse(current ?? "");

  if (parsed === undefined) {
    context.diagnostics.push({
      code: "PLAN_SETTINGS_INVALID",
      severity: "error",
      path,
      message: `${path} isn't ${format.description}, so Configra can't update its settings.`,
    });

    return finish();
  }

  const details: ChangeDetail[] = [];
  const keys: Record<string, JsonValue> = {};
  const items: Record<string, string[]> = {};
  let text = current ?? desired.find((setting) => setting.starter !== undefined)?.starter ?? "";

  /** Takes an edit's result, or reports the setting the document's layout has no place for. */
  const edit = (edited: string | undefined, setting: Pick<SettingContribution, "key" | "item">): boolean => {
    if (edited === undefined) {
      const message = `Configra can't change ${setting.key.join(".")} in ${path} without rewriting the lines around it, such as an inline table. Give it a table or a list of its own, then run Configra again.`;

      // Two items of one list fail for the same reason.
      if (!context.diagnostics.some((diagnostic) => diagnostic.message === message)) {
        context.diagnostics.push({ code: "PLAN_SETTINGS_INVALID", severity: "error", path, message });
      }

      return false;
    }

    text = edited;

    return true;
  };

  /** Records an added requirement, or a removed one when it's given without a setting. */
  const recordItem = (key: readonly string[], item: string, added: boolean) => {
    const name = packageOf(key, item);

    if (name !== undefined && added) {
      dependencies.python.add[name] = item.replace(/^[\w.-]+/, "");
    } else if (name !== undefined) {
      dependencies.python.remove.push(name);
    }
  };

  const own = (setting: SettingContribution) => {
    const pointer = toPointer(setting.key);

    if (setting.item === undefined) {
      // A value that only fills a gap, such as a new project's name, is the project's from then on.
      if (setting.fill !== true) {
        keys[pointer] = setting.value;
      }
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

    if (setting.item === undefined && setting.fill === true && value !== undefined) {
      continue;
    }

    const listed = setting.item === undefined ? [] : ((value as JsonValue[] | undefined) ?? []);
    const packageName = setting.item === undefined ? undefined : packageOf(setting.key, setting.item);

    // A requirement stands for its package, whichever version it names.
    const matches = (item: JsonValue) =>
      item === setting.item || (packageName !== undefined && packageOf(setting.key, item) === packageName);
    const owned = (ownedItems[pointer] ?? []).filter(matches);
    const isOwned = setting.item === undefined ? pointer in ownedKeys : owned.length > 0;
    const existing = listed.find(matches);
    const present = setting.item === undefined ? value !== undefined : existing !== undefined;

    if (setting.item !== undefined && existing !== undefined && existing !== setting.item) {
      // The project's own declaration of a package stays, and only Configra's moves to another version.
      if (!owned.includes(existing as string)) {
        continue;
      }

      const removed = format.removeItem(text, setting.key, existing as string, style);

      if (edit(removed && format.addItem(removed, setting.key, setting.item, style), setting)) {
        details.push(
          { kind: "remove-item", target: pointer, previous: existing },
          { kind: "add-item", target: pointer, value: setting.item },
        );
        recordItem(setting.key, setting.item, true);
      }

      own(setting);

      continue;
    }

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
        if (edit(format.setKey(text, setting.key, setting.value, style), setting)) {
          details.push({ kind: "set-field", target: pointer, value: setting.value });
        }
      } else if (edit(format.addItem(text, setting.key, setting.item, style), setting)) {
        details.push({ kind: "add-item", target: pointer, value: setting.item });
        recordItem(setting.key, setting.item, true);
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

    if (edit(format.setKey(text, setting.key, setting.value, style), setting)) {
      details.push({ kind: "set-field", target: pointer, value: setting.value, previous: value as JsonValue });
    }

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

    if (edit(format.removeKey(text, key), { key })) {
      details.push({ kind: "remove-field", target: pointer, previous: value });
    }
  }

  for (const [pointer, listed] of Object.entries(ownedItems)) {
    const key = fromPointer(pointer);
    const value = getAt(parsed, key);

    for (const item of listed) {
      if (wanted.has(settingId({ key, item })) || !Array.isArray(value) || !value.includes(item)) {
        continue;
      }

      if (edit(format.removeItem(text, key, item, style), { key, item })) {
        details.push({ kind: "remove-item", target: pointer, previous: item });
        recordItem(key, item, false);
      }
    }
  }

  if (details.length > 0) {
    // A file that holds only the comments Configra started it with is empty too.
    const starter = previous?.kind === "settings" ? (previous.starter ?? "") : "";
    const empty = format.isEmpty(text.startsWith(starter) ? text.slice(starter.length) : text);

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
    const starter =
      current === undefined
        ? desired.find((setting) => setting.starter !== undefined)?.starter
        : previous?.kind === "settings"
          ? previous.starter
          : undefined;

    context.files[path] = { kind: "settings", keys, items, ...(starter === undefined ? {} : { starter }) };
  }

  return finish();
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
