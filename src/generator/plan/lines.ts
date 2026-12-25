/**
 * Plans the lines Configra owns in a shared file, such as `.gitignore`, next to the project's own lines.
 */

import type { ChangeDetail, Contribution, Diagnostic, LinesContribution } from "../../contracts.js";
import { editLines, splitLines, type LinePosition } from "../edits.js";
import {
  addConflict,
  resultOf,
  savedRetain,
  startPlanning,
  unwritable,
  type PlanContext,
  type PlanResult,
} from "./context.js";

/**
 * How the lines of one line-based file treat the project's other lines.
 */
export interface LineRules {
  /** Describes an existing project line that contradicts Configra's lines, as for `.gitattributes`. */
  contradicts?: LinesContribution["contradicts"];

  /** Where new lines go. They go at the end of the file unless a tool says otherwise. */
  position?: LinePosition;

  /** Whether a new line overrides another line in the file, so it goes after that one. */
  follows?: LinesContribution["follows"];

  /** Notes reported when the plan adds lines. */
  notices?: Diagnostic[];
}

/**
 * The lines every selected tool needs in one line-based file.
 */
export interface LineFile {
  path: string;
  lines: string[];
  reason: string;
  rules: LineRules;
}

/**
 * Combines the tools' lines by file, in path order, keeping each line once in the order tools add it.
 */
export function lineFiles(contributions: readonly Contribution[]): LineFile[] {
  const byPath = new Map<string, { lines: string[]; reasons: string[]; rules: LineRules }>();

  for (const contribution of contributions.flatMap((item) => item.lines)) {
    const existing = byPath.get(contribution.path) ?? { lines: [], reasons: [], rules: { notices: [] } };

    existing.lines.push(...contribution.lines.filter((line) => !existing.lines.includes(line)));
    existing.reasons.push(contribution.reason);

    if (contribution.contradicts) {
      existing.rules.contradicts = contribution.contradicts;
    }

    if (contribution.position) {
      existing.rules.position = contribution.position;
    }

    if (contribution.follows) {
      existing.rules.follows = contribution.follows;
    }

    if (contribution.notice) {
      existing.rules.notices?.push(contribution.notice);
    }

    byPath.set(contribution.path, existing);
  }

  return [...byPath]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, { lines, reasons, rules }]) => ({ path, lines, reason: reasons.join("; "), rules }));
}

/**
 * Plans the lines Configra adds to one line-based file.
 */
export function planLines(
  base: PlanContext,
  path: string,
  desired: string[],
  reason: string,
  rules: LineRules = {},
): PlanResult {
  const context = startPlanning(base);

  if (unwritable(context, path)) {
    return resultOf(context);
  }

  const current = context.input.snapshot.read(path);
  const currentLines = splitLines(current ?? "");
  const previous = context.previous[path];
  const owned = previous?.kind === "lines" ? previous.lines : [];
  const add: string[] = [];
  const keep: string[] = [];
  const replaced: string[] = [];
  let blocked = false;

  // A project line that contradicts Configra's lines keeps them out until it's replaced.
  for (const line of currentLines) {
    const message = desired.includes(line) || owned.includes(line) ? undefined : rules.contradicts?.(line);

    if (message === undefined) {
      continue;
    }

    const decision = addConflict(context, { id: `${path}#${line}`, path, kind: "unowned-content", message });

    if (decision === "replace") {
      replaced.push(line);
    } else {
      blocked = true;
    }
  }

  for (const line of blocked ? [] : desired) {
    if (currentLines.includes(line)) {
      if (owned.includes(line)) {
        keep.push(line);
      }

      continue;
    }

    if (owned.includes(line) || savedRetain(context, `${path}#${line}`)) {
      const decision = addConflict(context, {
        id: `${path}#${line}`,
        path,
        kind: "deleted-owned",
        message: `Configra added "${line}" to ${path}, and it has since been removed.`,
      });

      if (decision !== "replace") {
        continue;
      }
    }

    add.push(line);
  }

  const remove = [
    ...owned.filter((line) => (blocked || !desired.includes(line)) && currentLines.includes(line)),
    ...replaced,
  ];

  if (add.length > 0) {
    context.diagnostics.push(...(rules.notices ?? []));
  }

  if (add.length > 0 || remove.length > 0) {
    const details: ChangeDetail[] = [
      ...add.map((line) => ({ kind: "add-line" as const, target: line })),
      ...remove.map((line) => ({ kind: "remove-line" as const, target: line })),
    ];

    const content = editLines(current, add, remove, rules.position, rules.follows);

    if (
      content === "" &&
      current !== undefined &&
      splitLines(current).every((line) => remove.includes(line) || line.trim() === "")
    ) {
      context.changes.push({ path, action: "delete", ownership: "lines", reason: "Remove Configra's lines", details });
      context.writes.push({ path, content: null });
    } else {
      context.changes.push({
        path,
        action: current === undefined ? "create" : "update",
        ownership: "lines",
        reason,
        details,
      });
      context.writes.push({ path, content });
    }
  }

  // Record lines in the planned order, wherever they sit in the file, so the next run sees no change.
  const nowOwned = desired.filter((line) => keep.includes(line) || add.includes(line));

  if (nowOwned.length > 0) {
    context.files[path] = { kind: "lines", lines: nowOwned };
  }

  return resultOf(context);
}
