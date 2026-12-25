/**
 * Plans the project's configuration that competes with Configra's, such as a `.prettierrc` file or a
 * `prettier` field in `package.json`, which the tool would read instead of Configra's settings.
 */

import type { Contribution, Diagnostic, FileContribution, JsonValue } from "../../contracts.js";
import { tools } from "../../components/registry.js";
import { getAt, toPointer } from "../edits.js";
import { addConflict, resultOf, startPlanning, type PlanContext, type PlanResult } from "./context.js";
import { loadsReference } from "./entries.js";
import { parseJson } from "../../platform/json.js";

/**
 * The competing configuration's plan and what it means for the rest of the plan.
 */
export interface CompetingPlan extends PlanResult {
  /** Tools whose existing entry file the plan adopted under another name, so they get no new one. */
  adoptedEntries: Set<string>;

  /** The competing `package.json` fields the project chose to remove. */
  fieldRemovals: string[][];
}

/**
 * Returns whether JSON text has a value at a key path. Invalid JSON has no fields.
 */
function hasJsonField(text: string | undefined, path: readonly string[]): boolean {
  if (text === undefined) {
    return false;
  }

  try {
    return getAt(parseJson(text) as JsonValue, path) !== undefined;
  } catch {
    return false;
  }
}

/**
 * Reports that keeping competing configuration leaves the tool unusable as configured.
 */
function retainedCompetingDiagnostic(tool: keyof typeof tools, id: string): Diagnostic {
  const problem = `Keeping ${id} means ${tools[tool].label} won't load Configra's settings.`;

  return {
    code: "PLAN_RETAINED_CONFIG_INCOMPATIBLE",
    severity: "error",
    path: id,
    message: `${problem} Remove ${tool} from the tool list, or replace the existing configuration.`,
    wizard: `${problem} Remove ${tool} under "Tools", or exit and run Configra again to replace the existing configuration.`,
  };
}

/**
 * Plans each competing file and field once. A path Configra plans itself doesn't compete.
 */
export function planCompeting(
  base: PlanContext,
  contributions: readonly Contribution[],
  files: readonly FileContribution[],
): CompetingPlan {
  const context = startPlanning(base);
  const plannedFiles = new Set(files.map((file) => file.path));
  const adoptedEntries = new Set<string>();
  const fieldRemovals: string[][] = [];
  const seen = new Set<string>();

  for (const competing of contributions.flatMap((contribution) => contribution.competing)) {
    const key = `${competing.path}#${competing.field?.join(".") ?? ""}`;

    if (seen.has(key) || plannedFiles.has(competing.path)) {
      continue;
    }

    seen.add(key);

    if (competing.field) {
      if (!hasJsonField(context.input.snapshot.read(competing.path), competing.field)) {
        continue;
      }

      const id = `${competing.path}#${toPointer(competing.field)}`;

      const decision = addConflict(context, {
        id,
        path: competing.path,
        kind: "competing-config",
        message: `${competing.path} has a "${competing.field.join(".")}" field that ${tools[competing.tool].label} reads instead of Configra's file. Replacing it removes the field, and Configra keeps no copy.`,
      });

      if (decision === "replace") {
        fieldRemovals.push(competing.field);
      } else if (decision === "retain") {
        context.diagnostics.push(retainedCompetingDiagnostic(competing.tool, id));
      }

      continue;
    }

    if (!context.input.snapshot.exists(competing.path)) {
      continue;
    }

    const current = context.input.snapshot.read(competing.path) ?? "";

    // An entry file that already loads Configra's file is the project's, even when Configra has no record of it,
    // as after the tool was removed and added back.
    const loadsConfigra = files.some(
      (file) =>
        file.tool === competing.tool &&
        file.reference !== undefined &&
        loadsReference(competing.path, current, file.reference),
    );

    if (context.previous[competing.path]?.kind === "entry" || loadsConfigra) {
      adoptedEntries.add(competing.tool);
      context.files[competing.path] = { kind: "entry" };
      const suggested =
        files.find((file) => file.tool === competing.tool && file.ownership === "entry")?.path ?? "another name";

      // A `.js` entry file with ESM syntax fails to load once package.json declares CommonJS. Without a
      // declared type, Node.js detects the syntax and still loads it.
      context.diagnostics.push({
        code: "ENTRY_RENAME_SUGGESTED",
        severity: "warning",
        path: competing.path,
        message:
          context.input.settings.moduleType === "commonjs" && competing.path.endsWith(".js")
            ? `${competing.path} is the project's ${tools[competing.tool].label} entry file, and it uses ESM syntax, so it no longer loads now that package.json declares "type": "commonjs". Rename it to ${suggested}.`
            : `${competing.path} is the project's ${tools[competing.tool].label} entry file. It still loads, but ${suggested} matches the package's module type. Rename it if you like.`,
      });

      continue;
    }

    const decision = addConflict(context, {
      id: competing.path,
      path: competing.path,
      kind: "competing-config",
      message: `${competing.path} is ${tools[competing.tool].label} configuration that competes with Configra's. Replacing it deletes the file, and Configra keeps no copy.`,
    });

    if (decision === "replace") {
      context.changes.push({
        path: competing.path,
        action: "delete",
        ownership: "file",
        reason: "Remove competing configuration",
        details: [],
      });
      context.writes.push({ path: competing.path, content: null });
    } else if (decision === "retain") {
      context.diagnostics.push(retainedCompetingDiagnostic(competing.tool, competing.path));
    }
  }

  return { ...resultOf(context), adoptedEntries, fieldRemovals };
}
