/**
 * The plan the wizard starts from: the saved selections and flags, without the saved packages that can't be
 * selected anymore.
 */

import type { Diagnostic, DiagnosticCode, PresetId } from "../../contracts.js";
import type { PlannedWorkflow } from "../../generator/workflow.js";
import { isFolderName, type Workspace } from "../../generator/workspaces.js";
import type { ParsedArgs } from "../args.js";

/** The errors that ask for the preset Configra detected, which the wizard suggests anyway. */
const presetErrors: readonly DiagnosticCode[] = ["INIT_PRESET_DETECTED", "INIT_WORDPRESS_DETECTED"];

/** The errors that say a selected package is gone or can't be selected the way it's saved. */
const packageErrors: readonly DiagnosticCode[] = [
  "SELECTION_INVALID_PACKAGE",
  "SELECTION_PACKAGE_NOT_FOUND",
  "SELECTION_PACKAGE_OUTSIDE_PROJECT",
  "SELECTION_PACKAGE_SYMLINK",
  "SELECTION_WORKSPACE_BY_PATH",
];

/**
 * Where the wizard starts.
 */
export interface WizardStart {
  /** The plan of the selections it starts from, or one with the errors that stop it. */
  planned: PlannedWorkflow;

  /** Whether only the preset is open, because `init` detected one and no flag selects anything. */
  detected: boolean;

  /** What it can't keep from the saved selections. */
  changes: string[];
}

/**
 * Plans the saved selections and flags. A saved package that was deleted or can't be selected anymore is left
 * out and named, and a saved path that became an npm workspace is replaced by its name, so every other selection
 * stays. Any other error stays in the plan, as does one about a package that `--package` names.
 */
export function startingPlan(
  plan: (args: ParsedArgs) => PlannedWorkflow,
  args: ParsedArgs,
  discover: () => { project: PresetId; workspaces: Workspace[] },
): WizardStart {
  const changes: string[] = [];
  let current = args;
  let planned = plan(current);

  if (hasOnly(planned, presetErrors)) {
    if (!args.hasSelectionFlags) {
      return { planned, detected: true, changes };
    }

    current = { ...current, project: discover().project };
    planned = plan(current);
  }

  let packages = args.packages === undefined ? (planned.saved?.packages ?? []) : [];

  while (packages.length > 0 && hasOnly(planned, packageErrors)) {
    const { workspaces } = discover();
    const kept: string[] = [];

    for (const entry of packages) {
      const path = workspaces.find((workspace) => workspace.name === entry && !isFolderName(workspace))?.path ?? entry;
      const problem = errorsOf(planned).find((error) => error.path === entry || error.path === path);
      const name = workspaces.find((workspace) => workspace.path === entry)?.name;

      if (problem === undefined) {
        kept.push(entry);
      } else if (problem.code === "SELECTION_WORKSPACE_BY_PATH" && name !== undefined) {
        kept.push(name);
        changes.push(`${entry} is now selected by its npm workspace name, ${name}.`);
      } else {
        changes.push(problem.message);
      }
    }

    // An error about something else in the saved selections would come back.
    if (kept.every((entry, index) => entry === packages[index]) && kept.length === packages.length) {
      break;
    }

    packages = kept;
    planned = plan({ ...current, packages });
  }

  return { planned, detected: false, changes };
}

/**
 * Lists the errors in a plan.
 */
function errorsOf(planned: PlannedWorkflow): Diagnostic[] {
  return planned.report.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
}

/**
 * Returns whether a plan has errors, all with one of the given codes.
 */
function hasOnly(planned: PlannedWorkflow, codes: readonly DiagnosticCode[]): boolean {
  const errors = errorsOf(planned);

  return errors.length > 0 && errors.every((error) => codes.includes(error.code));
}
