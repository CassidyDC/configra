/**
 * Combines tool contributions against the captured snapshot and ownership state into a deterministic plan
 * of file changes, conflicts, dependency changes, and the next ownership state.
 */

import semver from "semver";
import type {
  Contribution,
  JsonValue,
  ManifestFieldContribution,
  ResolvedCheck,
  ResolvedSettings,
  Selections,
} from "../../contracts.js";
import { tools } from "../../components/registry.js";
import { phpstanMinimumVersion, phpstanTargetVersion } from "../../components/tools/php.js";
import { renderCommand } from "../../components/tools/shared.js";
import type { Snapshot } from "../../platform/filesystem.js";
import { composerDirectories } from "../../platform/package-managers/composer.js";
import { getAt } from "../edits.js";
import type { DependencyChanges, ScriptSummary } from "../../schemas/output.js";
import { minimums, nodeEngineRange, packageName, statePath } from "../../constants.js";

import { parseManifest, absorb, type Context, type FileWrite, type Plan, type PlanInput } from "./context.js";
import { emptyDependencies, managedNames, mergeDependencies, sortDependencies } from "./dependencies.js";
import { planCompeting } from "./competing.js";
import { planEntry } from "./entries.js";
import { planOwnedFile } from "./files.js";
import { planLines, type LineRules } from "./lines.js";
import { planManifest, type ManifestPlan } from "./manifest.js";
import { planRemovals } from "./removals.js";
import { planSelections } from "./selections.js";

export type { FileWrite, Plan, PlanInput };
export type { DependencyChanges, ScriptSummary };

/**
 * Builds the package scripts from the resolved checks.
 */
function scriptFields(checks: ResolvedCheck[]): { fields: ManifestFieldContribution[]; summary: ScriptSummary[] } {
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
function settingFields(context: Context, settings: ResolvedSettings): ManifestFieldContribution[] {
  const manifestText = context.input.snapshot.read("package.json");
  const field = (path: string[], value: JsonValue, reason: string): ManifestFieldContribution => ({
    tool: "configra",
    manifest: "package.json",
    path,
    value,
    reason,
    kind: "setting",
  });

  if (manifestText === undefined) {
    return [
      field(["private"], true, "A tooling manifest isn't published"),
      ...(settings.moduleType ? [field(["type"], settings.moduleType, "Module type for JavaScript files")] : []),
      field(["engines", "node"], nodeEngineRange, "Node.js version the generated checks need"),
    ];
  }

  // planManifest reports a manifest that isn't a JSON object.
  const manifest = parseManifest(manifestText);

  if (manifest === undefined) {
    return [];
  }

  const engines = getAt(manifest, ["engines", "node"]);

  if (engines === undefined) {
    return [];
  }

  if (
    typeof engines !== "string" ||
    semver.validRange(engines) === null ||
    !semver.subset(engines, `>=${minimums.node}`)
  ) {
    context.diagnostics.push({
      code: "PLAN_ENGINES_BELOW_MINIMUM",
      severity: "warning",
      path: "package.json",
      message: `engines.node is ${JSON.stringify(engines)}, but the generated checks need Node.js ${nodeEngineRange.slice(2)} or later. Configra leaves it unchanged.`,
    });
  }

  return [];
}

/**
 * Builds the plan.
 */
export function createPlan(input: PlanInput): Plan {
  const { settings, snapshot } = input;
  const selections: Selections = { ...settings.selections, decisions: { ...settings.selections.decisions } };

  const context: Context = {
    input,
    selections,
    changes: [],
    conflicts: [],
    diagnostics: [],
    writes: [],
    files: {},
    previous: input.state?.files ?? {},
  };

  const stateVersion = input.state?.configraVersion;

  // A newer release may have written state or files this one can't read correctly, so it stops.
  if (
    stateVersion !== undefined &&
    semver.valid(stateVersion) !== null &&
    semver.valid(input.configraVersion) !== null &&
    semver.gt(stateVersion, input.configraVersion)
  ) {
    context.diagnostics.push({
      code: "STATE_VERSION_NEWER",
      severity: "error",
      path: statePath,
      message: `Configra ${stateVersion} last wrote this project, which is newer than this release (${input.configraVersion}). Run Configra ${stateVersion} or later, such as with \`npx ${packageName}@${stateVersion}\`.`,
    });
  }

  const checks = selections.tools.flatMap((id) => tools[id].checks(settings));
  const contributions: Contribution[] = selections.tools.map((id) => tools[id].render(settings, checks));

  // Tools can share a helper, such as the PHP tool runner, so each path is planned once.
  const files = [
    ...new Map(contributions.flatMap((contribution) => contribution.files).map((file) => [file.path, file])).values(),
  ];
  const desiredPaths = new Set<string>();
  const { fields: scripts, summary } = scriptFields(checks);

  context.diagnostics.push(...contributions.flatMap((contribution) => contribution.diagnostics));

  if (
    selections.tools.includes("phpstan") &&
    phpstanTargetVersion(settings.phpTargetVersion) !== settings.phpTargetVersion
  ) {
    context.diagnostics.push({
      code: "PLAN_PHPSTAN_VERSION_RAISED",
      severity: "warning",
      path: ".configra/phpstan.neon",
      message: `The checked code targets PHP ${settings.phpTargetVersion}, but PHPStan analyses for PHP ${phpstanMinimumVersion} and later, so PHPStan targets ${phpstanMinimumVersion}. Code that only older PHP versions accept may not be reported.`,
    });
  }

  const composerTools = selections.tools.filter((id) => id === "phpcs" || id === "phpstan");
  const composerManifest = snapshot.read("composer.json");

  if (composerTools.length > 0 && composerManifest !== undefined) {
    let manifest: unknown;

    try {
      manifest = JSON.parse(composerManifest);
    } catch {
      manifest = undefined;
    }

    for (const key of composerDirectories(manifest).unsupported) {
      context.diagnostics.push({
        code: "PLAN_COMPOSER_DIRECTORY_UNSUPPORTED",
        severity: "error",
        path: "composer.json",
        message: `composer.json sets config.${key} to a directory outside the project, which Configra's PHP setup can't reach. Use a directory inside the project, or remove the PHP tools.`,
      });
    }
  }

  const competing = planCompeting(context, contributions, files);

  absorb(context, competing);

  for (const path of Object.keys(competing.files)) {
    desiredPaths.add(path);
  }

  for (const file of files) {
    desiredPaths.add(file.path);
    absorb(
      context,
      file.ownership === "entry" ? planEntry(context, file, competing.adoptedEntries) : planOwnedFile(context, file),
    );
  }

  const linesByPath = new Map<string, { lines: string[]; reasons: string[]; rules: LineRules }>();

  for (const contribution of contributions.flatMap((item) => item.lines)) {
    const existing = linesByPath.get(contribution.path) ?? { lines: [], reasons: [], rules: { notices: [] } };

    existing.lines.push(...contribution.lines.filter((line) => !existing.lines.includes(line)));
    existing.reasons.push(contribution.reason);

    if (contribution.contradicts) {
      existing.rules.contradicts = contribution.contradicts;
    }

    if (contribution.notice) {
      existing.rules.notices?.push(contribution.notice);
    }

    linesByPath.set(contribution.path, existing);
  }

  for (const [path, { lines, reasons, rules }] of [...linesByPath].sort(([a], [b]) => a.localeCompare(b))) {
    desiredPaths.add(path);
    absorb(context, planLines(context, path, lines, reasons.join("; "), rules));
  }

  const dependencies = emptyDependencies();
  const takeManifest = (manifest: ManifestPlan) => {
    absorb(context, manifest);
    mergeDependencies(dependencies, manifest.dependencies);
  };

  const packageFields = [
    ...settingFields(context, settings),
    ...scripts,
    ...contributions.flatMap((contribution) => contribution.fields),
  ].filter((field) => field.manifest === "package.json");

  if (packageFields.length > 0 || context.previous["package.json"] || competing.fieldRemovals.length > 0) {
    desiredPaths.add("package.json");
    takeManifest(planManifest(context, "package.json", packageFields, competing.fieldRemovals));
  }

  const composerFields = contributions
    .flatMap((contribution) => contribution.fields)
    .filter((field) => field.manifest === "composer.json");

  if (composerFields.length > 0 || context.previous["composer.json"]) {
    desiredPaths.add("composer.json");
    takeManifest(planManifest(context, "composer.json", composerFields));
  }

  takeManifest(planRemovals(context, desiredPaths));
  sortDependencies(dependencies);

  // Keep every Composer package whose declaration changed until a Composer install reconciles composer.lock,
  // so a generate-only or failed run still updates them on the next install.
  const pendingComposer = [
    ...new Set([
      ...(input.state?.pendingComposer ?? []),
      ...Object.keys(dependencies.composer.add),
      ...dependencies.composer.remove,
    ]),
  ].sort();

  const { result: saved, config, state } = planSelections(context, context, pendingComposer);

  absorb(context, saved);

  const byPath = (a: { path: string }, b: { path: string }) => a.path.localeCompare(b.path);

  return {
    selections,
    config,
    changes: context.changes.sort(byPath),
    conflicts: context.conflicts.sort((a, b) => a.id.localeCompare(b.id)),
    diagnostics: context.diagnostics,
    checks,
    scripts: summary,
    dependencies,
    managedPackages: {
      npm: managedNames(contributions, "package.json"),
      composer: managedNames(contributions, "composer.json"),
    },
    writes: withNewFileLineEndings(mergeWrites(context.writes), snapshot, settings.formatting.endOfLine),
    state,
  };
}

/**
 * Writes every new file with the configured line ending. An existing file keeps the line ending it has.
 */
function withNewFileLineEndings(
  writes: FileWrite[],
  snapshot: Snapshot,
  endOfLine: ResolvedSettings["formatting"]["endOfLine"],
): FileWrite[] {
  if (endOfLine !== "crlf") {
    return writes;
  }

  return writes.map((write) =>
    write.content !== null && snapshot.read(write.path) === undefined
      ? { ...write, content: write.content.replaceAll(/\r?\n/g, "\r\n") }
      : write,
  );
}

/**
 * Keeps the last write for each path, so later planners can refine earlier writes.
 */
function mergeWrites(writes: FileWrite[]): FileWrite[] {
  const byPath = new Map<string, FileWrite>();

  for (const write of writes) {
    byPath.set(write.path, write);
  }

  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}
