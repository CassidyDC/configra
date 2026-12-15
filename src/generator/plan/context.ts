/**
 * The planning context every planner reads, the result each one returns, and the shared helpers that
 * decide conflicts and check targets.
 */

import type {
  Conflict,
  ConflictAction,
  Diagnostic,
  JsonObject,
  JsonValue,
  PlannedChange,
  Proposal,
  PythonSettings,
  ResolvedCheck,
  ResolvedSettings,
  Selections,
  ToolId,
} from "../../contracts.js";
import type { Snapshot } from "../../platform/filesystem.js";
import type { SavedConfig } from "../../schemas/config.js";
import type { DependencyChanges, ScriptSummary } from "../../schemas/output.js";
import type { OwnershipState, StateEntry } from "../../schemas/state.js";
import { parseJson } from "../../platform/json.js";

/**
 * A file write the apply phase performs. Null content deletes the file.
 */
export interface FileWrite {
  path: string;
  content: string | null;
  mode?: number;
}

export interface PlanInput {
  snapshot: Snapshot;
  settings: ResolvedSettings;
  state: OwnershipState | undefined;
  configraVersion: string;
  schemaUrl: string;

  /** Applies to every conflict without its own decision. */
  onConflict?: ConflictAction;

  /** Decisions made for individual conflicts, such as from the wizard. */
  decisions?: Record<string, ConflictAction>;

  /**
   * Paths listed in a leftover pending-run marker. Content at these paths that matches the plan is taken
   * into ownership, because the interrupted run wrote it.
   */
  pending?: ReadonlySet<string>;

  /**
   * Set for a nested package. The project saves its selections and its state, so the plan writes neither,
   * and its paths are relative to the package.
   */
  nested?: boolean;

  /** The nested packages directly inside this one, whose aggregate scripts its own delegate to. */
  children?: ChildScripts[];

  /** Every nested package's plan, which the project's plan takes in. Only the project's plan has them. */
  packages?: PackagePlan[];
}

/**
 * A nested package directly inside the planned one, with the aggregate scripts it has, such as `lint`.
 */
export interface ChildScripts {
  /** The package's directory, relative to the planned one. */
  path: string;
  scripts: string[];
}

/**
 * The plan of one nested package.
 */
export interface PackagePlan {
  /** The package's directory, relative to the project root. */
  path: string;

  /** Its plan, with paths relative to the package. */
  plan: Plan;
  settings: ResolvedSettings;

  /** Set for an npm workspace of the project, whose npm packages the project's install covers. */
  workspace?: boolean;
}

export interface Plan {
  selections: Selections;

  /** The directory's Python setup, which its installs read. */
  python: PythonSettings;

  /** The selected tools the plan sets up: those with something to check. */
  tools: ToolId[];
  config: SavedConfig;
  changes: PlannedChange[];
  conflicts: Conflict[];
  diagnostics: Diagnostic[];
  proposals: Proposal[];
  checks: ResolvedCheck[];
  scripts: ScriptSummary[];
  dependencies: DependencyChanges;

  /** Every dependency the selected tools declare, per package manager, including reused declarations. */
  managedPackages: { npm: string[]; composer: string[]; python: string[] };
  writes: FileWrite[];
  state: OwnershipState;

  /** The nested packages' plans, which this plan's changes, conflicts, writes, and state already include. */
  packages: PackagePlan[];
}

/**
 * What every planner reads: the input and the selections being saved. Planners record conflict decisions in
 * `selections.decisions`, so the saved config keeps them.
 */
export interface PlanContext {
  input: PlanInput;
  selections: Selections;

  /** The ownership state the last run wrote, by path. */
  previous: Record<string, StateEntry>;
}

/**
 * What a planner returns: its changes, conflicts, diagnostics, proposals, and writes, and the entries Configra owns
 * afterwards, by path.
 */
export interface PlanResult {
  changes: PlannedChange[];
  conflicts: Conflict[];
  diagnostics: Diagnostic[];
  proposals: Proposal[];
  writes: FileWrite[];
  files: Record<string, StateEntry>;
}

/**
 * A planner's working state: the shared context and the result it fills in.
 */
export type Context = PlanContext & PlanResult;

/**
 * Starts a planner's working state with an empty result.
 */
export function startPlanning(context: PlanContext): Context {
  return {
    input: context.input,
    selections: context.selections,
    previous: context.previous,
    changes: [],
    conflicts: [],
    diagnostics: [],
    proposals: [],
    writes: [],
    files: {},
  };
}

/**
 * Returns the result part of a planner's working state.
 */
export function resultOf(context: Context): PlanResult {
  const { changes, conflicts, diagnostics, proposals, writes, files } = context;

  return { changes, conflicts, diagnostics, proposals, writes, files };
}

/**
 * Adds a planner's result to the plan's running total.
 */
export function absorb(total: PlanResult, result: PlanResult): void {
  total.changes.push(...result.changes);
  total.conflicts.push(...result.conflicts);
  total.diagnostics.push(...result.diagnostics);
  total.proposals.push(...result.proposals);
  total.writes.push(...result.writes);
  Object.assign(total.files, result.files);
}

/**
 * Returns the decision for a conflict: a per-conflict decision, then --on-conflict, then a saved retain.
 */
export function decide(context: PlanContext, id: string): ConflictAction | undefined {
  return (
    context.input.decisions?.[id] ??
    context.input.onConflict ??
    (context.selections.decisions[id] ? "retain" : undefined)
  );
}

/**
 * Returns whether the saved selections retain a conflict. A missing target with a saved retain is a deletion
 * the user chose to keep, so every later run raises the same conflict, already decided, instead of
 * recreating the target.
 */
export function savedRetain(context: PlanContext, id: string): boolean {
  return context.selections.decisions[id] === "retain";
}

/**
 * Returns whether an interrupted run listed the path in its pending-run marker.
 */
export function isPending(context: PlanContext, path: string): boolean {
  return context.input.pending?.has(path) ?? false;
}

/**
 * Records a conflict with its decision and keeps the saved retain decisions in sync.
 */
export function addConflict(
  context: Context,
  conflict: Omit<Conflict, "options" | "decision">,
): ConflictAction | undefined {
  const decision = decide(context, conflict.id);

  context.conflicts.push({ ...conflict, options: ["retain", "replace"], ...(decision ? { decision } : {}) });

  if (decision === "retain") {
    context.selections.decisions[conflict.id] = "retain";
  } else {
    delete context.selections.decisions[conflict.id];
  }

  return decision;
}

/**
 * Matches the line endings of existing content so CRLF checkouts stay CRLF.
 */
export function matchLineEndings(content: string, existing: string | undefined): string {
  return existing?.includes("\r\n") ? content.replaceAll(/\r?\n/g, "\r\n") : content;
}

/**
 * Parses a manifest, returning undefined unless it's a JSON object. Every manifest read goes through it.
 */
export function parseManifest(text: string): JsonObject | undefined {
  try {
    const parsed = parseJson(text) as JsonValue;

    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reports a target that Configra can't write as a regular file: a directory or symbolic link at the path,
 * or a parent that isn't a real directory. Apply refuses these paths too, so the preview reports them first.
 */
export function unwritable(context: Context, path: string): boolean {
  const { snapshot } = context.input;
  const parts = path.split("/");

  for (let index = 1; index <= parts.length; index++) {
    const current = parts.slice(0, index).join("/");
    const kind = snapshot.entry(current).kind;
    const last = index === parts.length;

    // An unreadable file stops the run with its own diagnostic.
    if (kind === "missing" || (last && kind === "unreadable")) {
      return false;
    }

    if ((last && kind !== "file") || (!last && kind !== "directory")) {
      context.diagnostics.push({
        code: "PLAN_PATH_NOT_A_FILE",
        severity: "error",
        path,
        message: last
          ? `${path} is a ${kind}, so Configra can't write it.`
          : `${current} is a ${kind}, so Configra can't write ${path} inside it.`,
      });

      return true;
    }
  }

  return false;
}
