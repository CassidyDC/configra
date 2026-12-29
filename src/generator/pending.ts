/**
 * The pending-run marker: what an apply is about to write, recorded before its first change. When a run
 * stops partway, the next one reads the marker to learn which files, lines, fields, and settings Configra
 * put there, so it neither reports its own content as a conflict nor claims the project's.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";
import type { JsonValue } from "../contracts.js";
import { normalizeProjectPath, Snapshot, textHash } from "../platform/filesystem.js";
import { parseJson } from "../platform/json.js";
import { withoutFiles } from "../platform/project.js";
import { stateEntry, statePackages, type OwnershipState, type StateEntry } from "../schemas/state.js";
import { documentFormat } from "./documents.js";
import { fromPointer, getAt, jsonEqual, splitLines } from "./edits.js";
import type { FileWrite } from "./plan/context.js";

const pendingRunSchema = Type.Object({
  configraVersion: Type.String(),

  /**
   * Each file the run writes: the hash of its new content, or null for a deletion, what Configra owns in it, and
   * whether the run creates it.
   */
  writes: Type.Record(
    Type.String(),
    Type.Object({
      hash: Type.Union([Type.String(), Type.Null()]),
      entry: Type.Optional(stateEntry),
      created: Type.Optional(Type.Literal(true)),
    }),
  ),

  /** The Composer packages the run's own composer.json changes leave to install, and the nested packages'. */
  pendingComposer: Type.Optional(Type.Array(Type.String())),
  packages: Type.Optional(statePackages),
});

const markerSchema = Type.Object({ version: Type.Literal(1), runs: Type.Array(pendingRunSchema) });

/**
 * One run that hasn't finished.
 */
export type PendingRun = Static<typeof pendingRunSchema>;

/**
 * Describes a run from its writes, the ownership state they lead to, and the project before the first write.
 */
export function pendingRun(writes: readonly FileWrite[], state: OwnershipState, snapshot: Snapshot): PendingRun {
  const { configraVersion, pendingComposer, packages } = state;

  return {
    configraVersion,
    ...(pendingComposer ? { pendingComposer } : {}),
    ...(packages ? { packages } : {}),
    writes: Object.fromEntries(
      writes.map(({ path, content }) => {
        const entry = state.files[path];

        return [
          path,
          {
            hash: content === null ? null : textHash(content),
            ...(entry ? { entry } : {}),
            ...(content === null || snapshot.exists(path) ? {} : { created: true as const }),
          },
        ];
      }),
    ),
  };
}

/**
 * Returns the marker's text for the runs that haven't finished, oldest first.
 */
export function serializePendingRuns(runs: readonly PendingRun[]): string {
  return `${JSON.stringify({ version: 1, runs }, null, 2)}\n`;
}

/**
 * Reads a leftover marker, returning the runs that didn't finish, oldest first, or undefined when there's no
 * marker. A marker that can't be used still says that a run stopped, so it returns no runs.
 */
export function readPendingRuns(marker: string): PendingRun[] | undefined {
  let text: string;

  try {
    text = readFileSync(marker, "utf8");
  } catch {
    return undefined;
  }

  try {
    const parsed = parseJson(text);

    if (!Value.Check(markerSchema, parsed)) {
      return [];
    }

    // The planner may delete what these paths name, so none may lead outside the project.
    const safe = parsed.runs.every((run) =>
      Object.keys({ ...run.writes, ...run.packages }).every(
        (path) => normalizeProjectPath(path) === path && path !== ".",
      ),
    );

    return safe ? parsed.runs : [];
  } catch {
    return [];
  }
}

/**
 * Returns the project without the files that the unfinished runs created, so a repeated run detects the same
 * workspaces and presets as the first one. A created file that has been edited since counts as the project's.
 */
export function beforePendingRuns(runs: readonly PendingRun[], snapshot: Snapshot): Snapshot {
  const created = runs.flatMap(({ writes }) => Object.keys(writes).filter((path) => writes[path]?.created));
  const unchanged = created.filter((path) => {
    const content = snapshot.read(path);

    return content !== undefined && runs.some(({ writes }) => writes[path]?.hash === textHash(content));
  });

  return unchanged.length === 0
    ? snapshot
    : new Snapshot(
        snapshot.root,
        withoutFiles(snapshot.reader, new Set(unchanged.map((path) => join(snapshot.root, path)))),
      );
}

/**
 * Returns the ownership state with what the unfinished runs changed on disk: the content they added is owned,
 * and the content they removed no longer is. Content they hadn't written yet, or that has been edited since,
 * keeps the ownership it had. The Composer packages a run was going to leave for the next install count once its
 * composer.json changes are there, because the next plan no longer sees those as changes.
 */
export function withPendingRuns(
  state: OwnershipState | undefined,
  runs: readonly PendingRun[],
  snapshot: Snapshot,
): OwnershipState | undefined {
  const files = { ...state?.files };
  const packages = { ...state?.packages };
  let composer = state?.pendingComposer ?? [];

  for (const run of runs) {
    const landed = new Set<string>();

    for (const [path, { hash, entry }] of Object.entries(run.writes)) {
      const content = snapshot.read(path);
      const written = (content === undefined ? null : textHash(content)) === hash;
      const owned = written ? entry : partlyWritten(path, content, files[path], entry);

      if (written || !isDeepStrictEqual(owned, files[path])) {
        landed.add(path);
      }

      if (owned) {
        files[path] = owned;
      } else {
        delete files[path];
      }
    }

    if (landed.has("composer.json")) {
      composer = union(composer, run.pendingComposer);
    }

    for (const [directory, { pendingComposer }] of Object.entries(run.packages ?? {})) {
      if ([...landed].some((path) => path.startsWith(`${directory}/`))) {
        const added = landed.has(`${directory}/composer.json`) ? pendingComposer : [];
        const names = union(packages[directory]?.pendingComposer ?? [], added);

        packages[directory] = names.length > 0 ? { pendingComposer: names } : {};
      }
    }
  }

  if (!state && Object.keys(files).length === 0) {
    return undefined;
  }

  return {
    version: 1,
    configraVersion: state?.configraVersion ?? runs.at(-1)?.configraVersion ?? "",
    files,
    ...(composer.length > 0 ? { pendingComposer: composer } : {}),
    ...(Object.keys(packages).length > 0 ? { packages } : {}),
  };
}

/**
 * Returns both lists' names, each once.
 */
function union(first: readonly string[], second: readonly string[] = []): string[] {
  return [...new Set([...first, ...second])];
}

/**
 * Returns what Configra owns in a file that doesn't hold what a run was going to write, from its ownership
 * before the run and the ownership the run was going to record. A file Configra owns whole, or an entry file,
 * keeps the ownership it had, and lines, fields, and settings are compared one by one.
 */
function partlyWritten(
  path: string,
  content: string | undefined,
  before: StateEntry | undefined,
  after: StateEntry | undefined,
): StateEntry | undefined {
  const kind = after?.kind ?? before?.kind;

  if (content === undefined || (before && before.kind !== kind)) {
    return before;
  }

  if (kind === "lines") {
    const linesOf = (entry: StateEntry | undefined) => (entry?.kind === "lines" ? entry.lines : []);
    const lines = mergeItems(splitLines(content), linesOf(before), linesOf(after));

    return lines.length > 0 ? { kind, lines } : undefined;
  }

  if (kind === "fields") {
    const parsed = parseManifest(content);

    if (parsed === undefined) {
      return before;
    }

    const fieldsOf = (entry: StateEntry | undefined) => (entry?.kind === "fields" ? entry.fields : {});
    const fields = mergeValues(parsed, fieldsOf(before), fieldsOf(after));

    return Object.keys(fields).length > 0 ? { kind, fields } : undefined;
  }

  if (kind === "settings") {
    const parsed = documentFormat(path).parse(content);

    if (parsed === undefined) {
      return before;
    }

    const settingsOf = (entry: StateEntry | undefined) => (entry?.kind === "settings" ? entry : undefined);
    const [old, planned] = [settingsOf(before), settingsOf(after)];
    const keys = mergeValues(parsed, old?.keys ?? {}, planned?.keys ?? {});
    const pointers = new Set([...Object.keys(old?.items ?? {}), ...Object.keys(planned?.items ?? {})]);
    const starter = old?.starter ?? planned?.starter;

    const items = Object.fromEntries(
      [...pointers].flatMap((pointer) => {
        const list = getAt(parsed, fromPointer(pointer));
        const merged = mergeItems(
          Array.isArray(list) ? list : [],
          old?.items[pointer] ?? [],
          planned?.items[pointer] ?? [],
        );

        return merged.length > 0 ? [[pointer, merged]] : [];
      }),
    );

    return Object.keys(keys).length + Object.keys(items).length > 0
      ? { kind, keys, items, ...(starter === undefined ? {} : { starter }) }
      : undefined;
  }

  return before;
}

/**
 * Returns the owned lines or list items: the ones owned before, without those the run removed, and the ones it
 * added. One that was owned before and still planned stays owned when it's missing, because the project
 * removed it.
 */
function mergeItems(current: readonly unknown[], before: readonly string[], after: readonly string[]): string[] {
  return [
    ...before.filter((item) => current.includes(item) || after.includes(item)),
    ...after.filter((item) => current.includes(item) && !before.includes(item)),
  ];
}

/**
 * Returns the owned values by JSON Pointer, as `mergeItems` does for lists. A value the run changed is owned
 * as the document holds it now.
 */
function mergeValues(
  document: JsonValue,
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
): Record<string, JsonValue> {
  const merged: Record<string, JsonValue> = {};

  for (const pointer of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const current = getAt(document, fromPointer(pointer));

    if (current !== undefined && pointer in after && jsonEqual(current, after[pointer] as JsonValue)) {
      merged[pointer] = current;
    } else if (pointer in before && (current !== undefined || pointer in after)) {
      merged[pointer] = before[pointer] as JsonValue;
    }
  }

  return merged;
}

/**
 * Parses a manifest, or returns undefined when it isn't valid JSON, which the plan then reports.
 */
function parseManifest(content: string): JsonValue | undefined {
  try {
    return parseJson(content) as JsonValue;
  } catch {
    return undefined;
  }
}
