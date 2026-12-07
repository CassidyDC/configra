/**
 * Plans the `package.json` fields Configra derives from the selections: the check scripts, and the
 * settings of a manifest it creates.
 */

import semver from "semver";
import type {
  Diagnostic,
  JsonValue,
  ManifestFieldContribution,
  ResolvedCheck,
  ResolvedSettings,
} from "../../contracts.js";
import { renderCommand } from "../../components/tools/shared.js";
import { minimums, nodeEngineRange } from "../../constants.js";
import type { Snapshot } from "../../platform/filesystem.js";
import type { ScriptSummary } from "../../schemas/output.js";
import { getAt } from "../edits.js";
import { parseManifest } from "./context.js";

/**
 * Builds the package scripts from the resolved checks.
 */
export function scriptFields(checks: readonly ResolvedCheck[]): {
  fields: ManifestFieldContribution[];
  summary: ScriptSummary[];
} {
  const summary: ScriptSummary[] = [];
  const lintChecks = checks.filter((check) => check.aggregate === "lint");
  const formatCheck = checks.find((check) => check.aggregate === "format");

  for (const check of lintChecks) {
    summary.push({ name: check.script, command: renderCommand(check.command), writes: false });
  }

  if (lintChecks.length > 0) {
    summary.push({
      name: "lint",
      command: lintChecks.map((check) => `npm run ${check.script}`).join(" && "),
      writes: false,
    });
  }

  const fixes = lintChecks.filter((check) => check.fixCommand);

  if (fixes.length > 0) {
    summary.push({
      name: "lint:fix",
      command: fixes.map((check) => renderCommand(check.fixCommand as ResolvedCheck["command"])).join(" && "),
      writes: true,
    });
  }

  if (formatCheck) {
    summary.push({ name: "format:check", command: renderCommand(formatCheck.command), writes: false });

    if (formatCheck.fixCommand) {
      summary.push({ name: "format", command: renderCommand(formatCheck.fixCommand), writes: true });
    }
  }

  const fields = summary.map((script) => ({
    tool: "configra" as const,
    manifest: "package.json" as const,
    path: ["scripts", script.name],
    value: script.command,
    reason: "Check script",
    kind: "script" as const,
  }));

  return { fields, summary };
}

/**
 * Fields for a manifest Configra creates. An existing manifest never gets `engines.node`, because hosting
 * platforms read it to choose the runtime. The preview's prerequisites show the minimum instead.
 */
export function settingFields(
  snapshot: Snapshot,
  settings: ResolvedSettings,
): { fields: ManifestFieldContribution[]; diagnostics: Diagnostic[] } {
  const manifestText = snapshot.read("package.json");
  const field = (path: string[], value: JsonValue, reason: string): ManifestFieldContribution => ({
    tool: "configra",
    manifest: "package.json",
    path,
    value,
    reason,
    kind: "setting",
  });

  if (manifestText === undefined) {
    const fields = [
      field(["private"], true, "A tooling manifest isn't published"),
      ...(settings.moduleType ? [field(["type"], settings.moduleType, "Module type for JavaScript files")] : []),
      field(["engines", "node"], nodeEngineRange, "Node.js version the generated checks need"),
    ];

    return { fields, diagnostics: [] };
  }

  // planManifest reports a manifest that isn't a JSON object.
  const manifest = parseManifest(manifestText);

  if (manifest === undefined) {
    return { fields: [], diagnostics: [] };
  }

  const engines = getAt(manifest, ["engines", "node"]);

  if (engines === undefined) {
    return { fields: [], diagnostics: [] };
  }

  if (
    typeof engines !== "string" ||
    semver.validRange(engines) === null ||
    !semver.subset(engines, `>=${minimums.node}`)
  ) {
    return {
      fields: [],
      diagnostics: [
        {
          code: "PLAN_ENGINES_BELOW_MINIMUM",
          severity: "warning",
          path: "package.json",
          message: `engines.node is ${JSON.stringify(engines)}, but the generated checks need Node.js ${nodeEngineRange.slice(2)} or later. Configra leaves it unchanged.`,
        },
      ],
    };
  }

  return { fields: [], diagnostics: [] };
}
