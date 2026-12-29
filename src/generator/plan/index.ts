/**
 * Combines tool contributions against the captured snapshot and ownership state into a deterministic plan
 * of file changes, conflicts, dependency changes, and the next ownership state. Each planner returns its
 * part of the plan, and this module only sequences them.
 */

import type { Contribution, Diagnostic, ResolvedSettings } from "../../contracts.js";
import { tools } from "../../components/registry.js";
import { pythonPackages } from "../../components/tools/python/shared.js";
import type { ToolDefinition, ToolPrerequisite } from "../../components/tools/types.js";
import type { Snapshot } from "../../platform/filesystem.js";
import type { DependencyChanges, ScriptSummary } from "../../schemas/output.js";
import { planChecks } from "./checks.js";
import { planCompeting } from "./competing.js";
import {
  absorb,
  startPlanning,
  type FileWrite,
  type PackagePlan,
  type Plan,
  type PlanInput,
  type PlanResult,
} from "./context.js";
import { emptyDependencies, managedNames, mergeDependencies, sortDependencies } from "./dependencies.js";
import { planEntry } from "./entries.js";
import { planOwnedFile } from "./files.js";
import { lineFiles, planLines } from "./lines.js";
import { planManifest, type ManifestPlan } from "./manifest.js";
import { planRemovals } from "./removals.js";
import { scriptFields, settingFields } from "./scripts.js";
import { planSelections } from "./selections.js";
import { planSettings, settingFiles } from "./settings.js";
import { toPointer } from "../edits.js";
import { toSavedConfig } from "../normalize.js";

export type { FileWrite, PackagePlan, Plan, PlanInput };
export type { DependencyChanges, ScriptSummary };

/**
 * Builds the plan.
 */
export function createPlan(input: PlanInput): Plan {
  const { settings, snapshot } = input;
  const selections = { ...settings.selections, decisions: { ...settings.selections.decisions } };
  const context = startPlanning({ input, selections, previous: input.state?.files ?? {} });
  const packages = input.packages ?? [];
  const checks = settings.tools.flatMap((id) => tools[id].checks(settings));
  const programs = requiredPrograms([settings, ...packages.map((item) => item.settings)]);
  const projectScripts = settings.tools.flatMap((id) => (tools[id] as ToolDefinition).scripts?.(settings) ?? []);
  const { fields: scripts, summary } = scriptFields(checks, input.children ?? [], projectScripts);
  const contributions: Contribution[] = [];

  for (const id of settings.tools) {
    contributions.push(
      tools[id].render(settings, checks, {
        packages,
        programs,
        scripts: summary.map((script) => script.name),
        files: contributions.flatMap((contribution) => contribution.files),
        settingFiles: contributions
          .flatMap((contribution) => contribution.settings)
          .flatMap((setting) => (setting.starter === undefined ? [] : [setting.path])),
      }),
    );
  }

  // Tools can share a helper, such as the PHP tool runner, so each path is planned once.
  const files = [
    ...new Map(contributions.flatMap((contribution) => contribution.files).map((file) => [file.path, file])).values(),
  ];

  // Tools can declare the same field, such as TypeScript for ESLint and the type check, so each field is
  // planned once, as the first tool declares it.
  const declared = new Set<string>();

  const toolFields = contributions
    .flatMap((contribution) => contribution.fields)
    .filter((field) => {
      const key = `${field.manifest}#${toPointer(field.path)}`;
      const first = !declared.has(key);

      declared.add(key);

      return first;
    });

  const desiredPaths = new Set<string>();
  const dependencies = emptyDependencies();

  // Each nested package planned its own directory, including what it no longer needs there. Its decisions
  // are saved with the project's, under paths from the project root.
  for (const path of [...Object.keys(context.previous), ...Object.keys(selections.decisions)]) {
    if (packages.some((item) => path.startsWith(`${item.path}/`))) {
      desiredPaths.add(path);
      delete selections.decisions[path];
    }
  }

  // Each package declares and installs its own dependencies, so they stay out of the project's.
  for (const { path, plan } of packages) {
    absorb(context, relocate(plan, path));

    for (const id of Object.keys(plan.selections.decisions)) {
      selections.decisions[`${path}/${id}`] = "retain";
    }
  }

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

  const takeManifest = (manifest: ManifestPlan) => {
    absorb(context, manifest);
    mergeDependencies(dependencies, manifest.dependencies);
  };

  for (const { path, lines, reason, rules } of lineFiles(contributions)) {
    desiredPaths.add(path);
    absorb(context, planLines(context, path, lines, reason, rules));
  }

  for (const [path, contributed] of settingFiles(contributions)) {
    desiredPaths.add(path);
    takeManifest(planSettings(context, path, contributed, "Settings for the selected tools"));
  }

  const setting = settingFields(snapshot, settings);

  context.diagnostics.push(...setting.diagnostics);

  const packageFields = [...setting.fields, ...scripts, ...toolFields].filter(
    (field) => field.manifest === "package.json",
  );

  if (packageFields.length > 0 || context.previous["package.json"] || competing.fieldRemovals.length > 0) {
    desiredPaths.add("package.json");
    takeManifest(planManifest(context, "package.json", packageFields, competing.fieldRemovals));
  }

  const composerFields = toolFields.filter((field) => field.manifest === "composer.json");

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

  // A nested package's selections and state are saved with the project's.
  const {
    result: saved,
    config,
    state,
  } = input.nested
    ? {
        result: undefined,
        config: toSavedConfig(selections, input.schemaUrl),
        state: {
          version: 1 as const,
          configraVersion: input.configraVersion,
          files: context.files,
          ...(pendingComposer.length > 0 ? { pendingComposer } : {}),
        },
      }
    : planSelections(context, context, pendingComposer);

  if (saved) {
    absorb(context, saved);
  }

  const byPath = (a: { path: string }, b: { path: string }) => a.path.localeCompare(b.path);

  return {
    selections,
    python: settings.python,
    tools: settings.tools,
    config,
    changes: context.changes.sort(byPath),
    conflicts: context.conflicts.sort((a, b) => a.id.localeCompare(b.id)),
    diagnostics: context.diagnostics,
    proposals: context.proposals,
    checks,
    scripts: summary,
    dependencies,
    managedPackages: {
      npm: managedNames(contributions, "package.json"),
      composer: managedNames(contributions, "composer.json"),
      python: settings.python.installer === undefined ? [] : pythonPackages(settings).map(({ name }) => name),
    },
    writes: withNewFileLineEndings(mergeWrites(context.writes), snapshot, settings.formatting.endOfLine),
    state,
    packages,
  };
}

/**
 * Lists the programs the setups' tools call that Configra never installs, each once.
 */
function requiredPrograms(setups: readonly ResolvedSettings[]): ToolPrerequisite[] {
  const programs = setups.flatMap((settings) =>
    settings.tools.flatMap((id) => (tools[id] as ToolDefinition).prerequisites ?? []),
  );

  return programs.filter((program, index) => programs.findIndex((other) => other.name === program.name) === index);
}

/**
 * Returns a nested package's results with their paths and conflict IDs made relative to the project root.
 */
function relocate(plan: Plan, directory: string): PlanResult {
  const within = (path: string) => `${directory}/${path}`;

  return {
    changes: plan.changes.map((change) => ({ ...change, path: within(change.path) })),
    conflicts: plan.conflicts.map((conflict) => ({
      ...conflict,
      id: within(conflict.id),
      path: within(conflict.path),
    })),
    diagnostics: plan.diagnostics.map((diagnostic): Diagnostic => ({
      ...diagnostic,
      path: diagnostic.path === undefined ? directory : within(diagnostic.path),
    })),
    proposals: plan.proposals.map((proposal) => ({ ...proposal, path: within(proposal.path) })),
    writes: plan.writes.map((write) => ({ ...write, path: within(write.path) })),
    files: Object.fromEntries(Object.entries(plan.state.files).map(([path, entry]) => [within(path), entry])),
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
