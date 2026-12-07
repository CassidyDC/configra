/**
 * Combines tool contributions against the captured snapshot and ownership state into a deterministic plan
 * of file changes, conflicts, dependency changes, and the next ownership state. Each planner returns its
 * part of the plan, and this module only sequences them.
 */

import type { Contribution, ResolvedSettings } from "../../contracts.js";
import { tools } from "../../components/registry.js";
import type { Snapshot } from "../../platform/filesystem.js";
import type { DependencyChanges, ScriptSummary } from "../../schemas/output.js";
import { planChecks } from "./checks.js";
import { planCompeting } from "./competing.js";
import { absorb, startPlanning, type FileWrite, type Plan, type PlanInput } from "./context.js";
import { emptyDependencies, managedNames, mergeDependencies, sortDependencies } from "./dependencies.js";
import { planEntry } from "./entries.js";
import { planOwnedFile } from "./files.js";
import { lineFiles, planLines } from "./lines.js";
import { planManifest, type ManifestPlan } from "./manifest.js";
import { planRemovals } from "./removals.js";
import { scriptFields, settingFields } from "./scripts.js";
import { planSelections } from "./selections.js";

export type { FileWrite, Plan, PlanInput };
export type { DependencyChanges, ScriptSummary };

/**
 * Builds the plan.
 */
export function createPlan(input: PlanInput): Plan {
  const { settings, snapshot } = input;
  const selections = { ...settings.selections, decisions: { ...settings.selections.decisions } };
  const context = startPlanning({ input, selections, previous: input.state?.files ?? {} });
  const checks = settings.tools.flatMap((id) => tools[id].checks(settings));
  const contributions: Contribution[] = settings.tools.map((id) => tools[id].render(settings, checks));

  // Tools can share a helper, such as the PHP tool runner, so each path is planned once.
  const files = [
    ...new Map(contributions.flatMap((contribution) => contribution.files).map((file) => [file.path, file])).values(),
  ];

  const desiredPaths = new Set<string>();
  const { fields: scripts, summary } = scriptFields(checks);

  context.diagnostics.push(...planChecks(input));
  context.diagnostics.push(...contributions.flatMap((contribution) => contribution.diagnostics));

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

  for (const { path, lines, reason, rules } of lineFiles(contributions)) {
    desiredPaths.add(path);
    absorb(context, planLines(context, path, lines, reason, rules));
  }

  const dependencies = emptyDependencies();
  const takeManifest = (manifest: ManifestPlan) => {
    absorb(context, manifest);
    mergeDependencies(dependencies, manifest.dependencies);
  };

  const setting = settingFields(snapshot, settings);

  context.diagnostics.push(...setting.diagnostics);

  const packageFields = [
    ...setting.fields,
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
    tools: settings.tools,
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
 * Keeps the last write for each path, so no path is written twice.
 */
function mergeWrites(writes: FileWrite[]): FileWrite[] {
  const byPath = new Map<string, FileWrite>();

  for (const write of writes) {
    byPath.set(write.path, write);
  }

  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}
