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
import { quoteArg, renderCommand } from "../../components/tools/shared.js";
import { minimums, nodeEngineRange } from "../../constants.js";
import type { Snapshot } from "../../platform/filesystem.js";
import type { ScriptSummary } from "../../schemas/output.js";
import { getAt } from "../edits.js";
import { parseManifest, type ChildScripts } from "./context.js";

/** The scripts that cover every check of a package, which a package that contains it delegates to. */
export const aggregateScripts = ["lint", "lint:fix", "format:check", "format"];

/**
 * Builds the package scripts from the resolved checks. A package with nested packages inside it runs its
 * own checks through `lint:local`, and each aggregate script then runs the same script in each of them. The
 * tools' other scripts, such as a build, follow.
 */
export function scriptFields(
  checks: readonly ResolvedCheck[],
  children: readonly ChildScripts[] = [],
  extra: readonly ScriptSummary[] = [],
): {
  fields: ManifestFieldContribution[];
  summary: ScriptSummary[];
} {
  const summary: ScriptSummary[] = [];
  const lintChecks = checks.filter((check) => check.aggregate === "lint");
  const formatChecks = checks.filter((check) => check.aggregate === "format");
  const local = lintChecks.map((check) => `npm run ${check.script}`);

  // `--prefix` runs the script in the package's directory on every platform, without a shell `cd`.
  const delegated = (name: string) =>
    children
      .filter((child) => child.scripts.includes(name))
      .map((child) => `npm --prefix ${quoteArg(child.path)} run ${name}`);

  const add = (name: string, commands: string[], writes: boolean) => {
    if (commands.length > 0) {
      summary.push({ name, command: commands.join(" && "), writes });
    }
  };

  for (const check of lintChecks) {
    summary.push({ name: check.script, command: renderCommand(check.command), writes: false });
  }

  if (children.length > 0) {
    add("lint:local", local, false);
    add("lint", [...(local.length > 0 ? ["npm run lint:local"] : []), ...delegated("lint")], false);
  } else {
    add("lint", local, false);
  }

  add(
    "lint:fix",
    [
      ...lintChecks.flatMap((check) => (check.fixCommand ? [renderCommand(check.fixCommand)] : [])),
      ...delegated("lint:fix"),
    ],
    true,
  );
  add(
    "format:check",
    [...formatChecks.map((check) => renderCommand(check.command)), ...delegated("format:check")],
    false,
  );
  add(
    "format",
    [
      ...formatChecks.flatMap((check) => (check.fixCommand ? [renderCommand(check.fixCommand)] : [])),
      ...delegated("format"),
    ],
    true,
  );

  summary.push(...extra);

  const fields = summary.map((script) => ({
    tool: "configra" as const,
    manifest: "package.json" as const,
    path: ["scripts", script.name],
    value: script.command,
    reason: extra.includes(script) ? "Project script" : "Check script",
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
