/**
 * The shared init and update workflow: read inputs, normalize selections, plan, and report or apply.
 */

import { join, resolve } from "node:path";
import type {
  CommandName,
  CommandSpec,
  Conflict,
  ConflictAction,
  Diagnostic,
  PackageOverrides,
  PlannedCommand,
  PythonInstaller,
  ResolvedSettings,
  Selections,
  WordPressPackageSettings,
} from "../contracts.js";
import { projects, tools } from "../components/registry.js";
import type { ToolDefinition } from "../components/tools/types.js";
import { lfOnlyExtensions } from "../components/tools/gitattributes.js";
import { workflowFile } from "../components/tools/github-actions.js";
import { hookSummary } from "../components/tools/lefthook.js";
import { pythonTools } from "../components/tools/python/shared.js";
import { tsconfigFile } from "../components/tools/tsc.js";
import { error, warning } from "../diagnostics.js";
import {
  acquireLock,
  applyWrites,
  releaseLock,
  runFiles,
  writeState,
  type ApplyHooks,
  type RunFiles,
} from "./apply.js";
import {
  checkPrerequisites,
  discover,
  registeredWorkspaces,
  suggestedPackages,
  unregisteredWorkspaces,
  unsupportedPackageManagers,
  type PythonSetup,
} from "./discover.js";
import { activateHooks, activateHooksCommand, hookCleanupAdvice } from "./activate-hooks.js";
import { installWith } from "./install.js";
import { plannedMinimumPhp, plannedTools, preflight } from "./preflight.js";
import { namedPackagePaths, normalizeSelections } from "./normalize.js";
import { composerInstallerPlugin, configPath, schemaUrlFor, statePath, uvSync } from "../constants.js";
import { beforePendingRuns, readPendingRuns, withPendingRuns } from "./pending.js";
import { buildGraph, type PackageGraph } from "./graph.js";
import { emptyDependencies, mergeDependencies, sortDependencies } from "./plan/dependencies.js";
import { createPlan, type PackagePlan, type Plan } from "./plan/index.js";
import { aggregateScripts } from "./plan/scripts.js";
import { serializeState } from "./serialize.js";
import { resolveSettings } from "./resolve.js";
import { withPythonInstaller } from "./python.js";
import { isPackageFile, withDetectedDefaults } from "./wordpress.js";
import {
  duplicateWorkspaces,
  earlierDirectories,
  isFolderName,
  keyedBySelection,
  readEntry,
  scopedName,
  type EntryContext,
  type Workspace,
} from "./workspaces.js";
import { configSchema, type SavedConfig } from "../schemas/config.js";
import { stateSchema, type OwnershipState } from "../schemas/state.js";
import { parseVersioned } from "../schemas/validate.js";
import {
  normalizeProjectPath,
  realSpelling,
  Snapshot,
  textHash,
  toProjectPath,
  unreadablePaths,
  unsupportedPathCharacter,
} from "../platform/filesystem.js";
import { isGitBoundary } from "../platform/git.js";
import { diskReader, type ProjectReader } from "../platform/project.js";
import {
  composerInstall,
  composerInstallFromLock,
  composerPackagesInstalled,
} from "../platform/package-managers/composer.js";
import { enclosingWorkspaceRoot, npmInstall } from "../platform/package-managers/npm.js";
import { environmentVersions, findEnvironment, pipInstall } from "../platform/package-managers/python.js";
import type { ProcessRunner } from "../platform/process.js";
import type { OutputDocument } from "../schemas/output.js";
import { withSqlDialect } from "./linters.js";
import { withXcodeScheme } from "./xcode.js";

/**
 * The environment a workflow runs in. Injected so tests control the terminal, processes, and paths.
 */
export interface WorkflowEnvironment {
  /** The caller's working directory, which relative --cwd and --config paths resolve from. */
  cwd: string;
  version: string;
  runner: ProcessRunner;
  interactive: boolean;

  /** Conflict decisions answered in prompts, by conflict ID. They take precedence over --on-conflict. */
  decisions?: Record<string, ConflictAction>;

  /** WordPress text domains and prefixes answered in the wizard, which have no flags. */
  wordpressPackages?: Record<string, WordPressPackageSettings>;

  /** Test hooks for the apply phase. */
  applyHooks?: ApplyHooks;

  /** Where the project is read from. Defaults to the disk. */
  reader?: ProjectReader;
}

/**
 * What a run was asked to do. The CLI builds it from flags or wizard answers.
 */
export interface WorkflowRequest {
  /** The target directory, relative to the caller's working directory. */
  cwd?: string;

  /** A config file to use instead of the saved one, relative to the caller's working directory. */
  config?: string;
  project?: string;
  layout?: string;
  packages?: string[];
  languages?: string[];
  ui?: string[];
  standards?: string[];
  tools?: string[];

  /**
   * Whether `tools` and `addTools` come from flags, so a tool with nothing to check is an error, which is the
   * default. The wizard turns it off, because its questions can still give the tool something to check.
   */
  toolsPassed?: boolean;

  /** Tools `--add-tools` adds to the tool list, and `--remove-tools` takes out of it. */
  addTools?: string[];
  removeTools?: string[];
  commitMessages?: string;
  agentCommits?: string;

  /** What installs the Python tools, and the virtual environment pip installs into. */
  pythonInstaller?: string;
  pythonEnvironment?: string;

  /** The scheme the Xcode build builds. */
  xcodeScheme?: string;

  /** The dialect SQLFluff reads. */
  sqlDialect?: string;
  onConflict?: string;

  /** Decisions for individual conflicts from `--decision`, by conflict ID. They outrank `onConflict`. */
  decisions?: Record<string, ConflictAction>;
  dryRun: boolean;
  exitCode: boolean;
  install: boolean;
  installHooks: boolean;

  /** Install and activation output goes to stderr, so stdout holds only the JSON document. */
  json: boolean;
}

/**
 * The outcome of a run: the fields of the output document the workflow decides.
 */
export type WorkflowReport = Omit<OutputDocument, "version" | "configra" | "command" | "dryRun">;

export interface WorkflowResult {
  command: CommandName;
  dryRun: boolean;

  /** The Configra version that ran. */
  configra: string;
  report: WorkflowReport;

  /** The target root, shown in the text preview. */
  target: string;
}

/**
 * Returns an empty report, which a run fills in as it goes.
 */
export function emptyReport(): WorkflowReport {
  return {
    status: "ok",
    exitCode: 0,
    changes: [],
    conflicts: [],
    proposals: [],
    dependencies: emptyDependencies(),
    scripts: [],
    hooks: [],
    prerequisites: [],
    commands: [],
    diagnostics: [],
  };
}

/**
 * A planned run ready for the apply phase.
 */
export interface PlannedWorkflow extends WorkflowResult {
  /** The saved selections or `--config` file the run started from. */
  saved?: SavedConfig;
  plan?: Plan;
  state?: OwnershipState;
  snapshot?: Snapshot;
  runFiles?: RunFiles;
}

/**
 * The `$schema` URL for saved selections, pinned to the installed Configra version.
 */
export function schemaUrl(version: string): string {
  return schemaUrlFor("config.v1.json", version);
}

/**
 * Finishes a report with an error status from its diagnostics.
 */
function fail(report: WorkflowReport, diagnostics: Diagnostic[]): WorkflowReport {
  report.diagnostics.push(...diagnostics);
  report.status = "error";
  report.exitCode = 1;

  return report;
}

/**
 * Reports each selected tool that has nothing to check or can't build the project. The tool stays saved and comes
 * back when a later run can set it up, so a caller can keep one tool list while packages come and go. Only a tool
 * passed with `--tools` or `--add-tools` in this run is an error.
 */
function idleDiagnostics(
  idle: ResolvedSettings["idle"],
  args: WorkflowRequest,
  packages: readonly PackagePlan[] = [],
): Diagnostic[] {
  // In the nested layout, the project keeps a tool selected for the packages that inherit it.
  const used = idle.filter(({ tool }) => !packages.some((item) => item.plan.tools.includes(tool)));

  return used.map(({ tool, reason }) => {
    const { label, idleRemedy: remedy, scripts }: ToolDefinition = tools[tool];
    const problem = `${label} ${scripts === undefined ? "has nothing to check" : "can't build this project"} because ${reason}`;

    const flag =
      args.toolsPassed === false
        ? undefined
        : args.tools?.includes(tool)
          ? "--tools"
          : args.addTools?.includes(tool)
            ? "--add-tools"
            : undefined;

    return flag !== undefined
      ? error(
          "SELECTION_TOOL_NOTHING_TO_CHECK",
          `${problem}. ${remedy ?? "Select a plugin or theme directory with --package"}, or leave ${tool} out of ${flag}.`,
        )
      : warning(
          "SELECTION_TOOL_NOTHING_TO_CHECK",
          `${problem}. Configra leaves it out of the setup but keeps it in the saved tool list, so a later run sets it up once that changes.`,
        );
  });
}

/**
 * Gathers what tells a workspace's name from a directory's path among the entries of `packages`.
 */
function packageEntryContext(
  snapshot: Snapshot,
  saved: readonly string[],
  recorded: ReadonlySet<string>,
): EntryContext {
  const workspaces = registeredWorkspaces(snapshot);

  return {
    workspaces,
    earlier: earlierDirectories(saved, recorded, workspaces),

    // Apart from a must-use plugin, a selected path is a directory. A link is refused later, by its path.
    isPath: (path) => {
      const { kind } = snapshot.entry(path);

      return kind === "directory" || kind === "symlink" || (kind === "file" && isPackageFile(path));
    },
  };
}

/**
 * Resolves each selected npm workspace from the name the project registers it under to its directory, so everything
 * after this goes by paths, and records what each one is saved as. A workspace whose name is only its folder's is
 * saved by its path, which stays right when its `package.json` comes or goes. In the nested layout, a workspace with a
 * name of its own must be selected by that name where the name is clear, and the registered names must be unique.
 */
function resolveWorkspaces(
  snapshot: Snapshot,
  selections: Selections,
  context: EntryContext,
): { selections: Selections; diagnostics: Diagnostic[] } {
  const nested = selections.layout === "nested";
  const { workspaces: registered, earlier, isPath } = context;
  const spelled = new Map(
    selections.packages.map((entry) => [entry, realSpelling(snapshot.root, entry, snapshot.reader)]),
  );
  const selected = new Set(spelled.values());

  // A selected directory becomes a workspace once the nested layout adds its `package.json`.
  const upcoming = nested ? unregisteredWorkspaces(snapshot).filter(({ path }) => selected.has(path)) : [];
  const diagnostics = duplicateWorkspaces(
    nested ? [...registered, ...upcoming] : registered.filter(({ name }) => selected.has(name) && !isPath(name)),
  );
  const paths = new Map<string, string>();
  const workspaces: Record<string, string> = {};

  /**
   * Returns whether a workspace has to be selected by its name: the name can't mean anything else, and no earlier run
   * saved the path because the name wasn't clear then. Another checkout may not have the directory that shares it.
   */
  function isSelectedByName(workspace: Workspace, entry: string): boolean {
    const { name, path } = workspace;

    return (
      scopedName.test(name) || (earlier.get(entry) !== path && readEntry(name, name, selected, context) === workspace)
    );
  }

  for (const [entry, path] of spelled) {
    const meaning = readEntry(entry, path, selected, context);

    if (typeof meaning === "object") {
      const problem = unsupportedPathCharacter(meaning.path);

      paths.set(entry, meaning.path);
      workspaces[meaning.path] = isFolderName(meaning) ? meaning.path : meaning.name;

      if (problem !== undefined) {
        diagnostics.push({
          code: "SELECTION_INVALID_PACKAGE",
          severity: "error",
          path: entry,
          message: `The npm workspace ${entry} is in ${JSON.stringify(meaning.path)}, and that path ${problem}. The generated globs and scripts use package paths as written, so they may hold only letters, digits, spaces, ".", "_", and "-". Rename the directory to select it.`,
        });
      }

      continue;
    }

    if (scopedName.test(entry)) {
      diagnostics.push({
        code: "SELECTION_PACKAGE_NOT_FOUND",
        severity: "error",
        path: entry,
        message: `${entry} isn't an npm workspace that this project's package.json registers.`,
      });

      continue;
    }

    paths.set(entry, path);

    const own = [...registered, ...upcoming].find((workspace) => workspace.path === path);
    const named = registered.find((workspace) => workspace.name === entry && workspace.path !== path);

    if (named !== undefined && !isPath(path)) {
      diagnostics.push({
        code: "SELECTION_PACKAGE_NOT_FOUND",
        severity: "error",
        path: entry,
        message: `${entry} isn't a directory in the project anymore. To select the npm workspace that has its name instead, pass ${named.path}.`,
      });
    } else if (named !== undefined && meaning === "unclear") {
      diagnostics.push({
        code: "SELECTION_WORKSPACE_DUPLICATE",
        severity: "error",
        path: entry,
        message: `${JSON.stringify(entry)} is a directory and also the name of the npm workspace in ${named.path}, so Configra can't tell which one you mean. Pass ${named.path} to select the workspace, or give the workspace another name to select the directory.`,
      });
    } else if (nested && own !== undefined && !isFolderName(own) && isSelectedByName(own, entry)) {
      diagnostics.push({
        code: "SELECTION_WORKSPACE_BY_PATH",
        severity: "error",
        path: entry,
        message: `${entry} is the npm workspace ${own.name}, and a workspace is selected by its name. Pass --package ${own.name} along with the other selected packages, or list ${JSON.stringify(own.name)} under packages. Configra keeps the settings saved for ${entry}.`,
      });
    } else if (nested && own !== undefined) {
      workspaces[path] = path;
    }
  }

  const resolved = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).map(([entry, value]) => [paths.get(entry) ?? entry, value]));

  return {
    diagnostics,
    selections: {
      ...selections,
      packages: [...new Set(selections.packages.map((entry) => paths.get(entry) ?? entry))].sort(),
      overrides: resolved(selections.overrides),
      wordpress: { ...selections.wordpress, packages: resolved(selections.wordpress.packages) },
      workspaces,
    },
  };
}

/**
 * Selects the directories a preset gives their own tooling when the request and the saved selections name
 * none: a Wails app's frontend. A project that already uses the preset keeps what it saved.
 */
function withSuggestedPackages(
  command: CommandName,
  selections: Selections,
  args: WorkflowRequest,
  saved: SavedConfig | undefined,
  snapshot: Snapshot,
): Selections {
  const isOpen =
    args.packages === undefined &&
    saved?.packages === undefined &&
    (command === "init" || saved?.project !== selections.project) &&
    (args.layout ?? saved?.layout) !== "single";
  const packages = isOpen ? suggestedPackages(selections.project, snapshot) : [];

  return packages.length === 0 ? selections : { ...selections, layout: "nested", packages };
}

/**
 * Returns what puts a path outside the project: a symbolic link, which Configra doesn't follow, or a Git repository
 * of its own.
 */
function leavesProject(snapshot: Snapshot, path: string): "link" | "repository" | undefined {
  const { kind } = snapshot.entry(path);

  if (kind === "symlink") {
    return "link";
  }

  return kind === "directory" && isGitBoundary(join(snapshot.root, path), snapshot.reader) ? "repository" : undefined;
}

/**
 * Validates selected plugin and theme paths against the project before resolving settings, and returns
 * them spelled the way the filesystem spells them.
 */
function validatePackages(
  snapshot: Snapshot,
  selections: Selections,
): { packages: string[]; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const packages = [
    ...new Set(selections.packages.map((path) => realSpelling(snapshot.root, path, snapshot.reader))),
  ].sort();

  for (const path of packages) {
    const parts = path.split("/");

    // Only the nested layout writes in the selected directories, so only there does each directory above count.
    const outside = parts
      .map((_, index) => parts.slice(0, index + 1).join("/"))
      .slice(selections.layout === "nested" ? 0 : -1)
      .find((parent) => leavesProject(snapshot, parent) !== undefined);

    if (outside !== undefined) {
      const linked = leavesProject(snapshot, outside) === "link";
      const subject = outside === path ? `${path} is` : `${path} is in ${outside},`;

      diagnostics.push({
        code: linked ? "SELECTION_PACKAGE_SYMLINK" : "SELECTION_PACKAGE_OUTSIDE_PROJECT",
        severity: "error",
        path,
        message: linked
          ? `${subject} a symbolic link, and Configra doesn't follow links out of the project. Run Configra in the linked directory's own repository instead.`
          : `${subject} its own Git repository, so it's outside this project. Run Configra there instead.`,
      });

      continue;
    }

    const { kind } = snapshot.entry(path);

    // Only a site checks a single file, such as a must-use plugin. A nested package is a directory.
    const site = projects[selections.project].usesPackages;
    const isMuPluginFile = kind === "file" && isPackageFile(path) && site;

    if (kind !== "directory" && !isMuPluginFile) {
      diagnostics.push({
        code: "SELECTION_PACKAGE_NOT_FOUND",
        severity: "error",
        path,
        message: `${path} isn't a directory${site ? " or a single-file must-use plugin" : ""} in the project.`,
      });
    }
  }

  return { packages, diagnostics };
}

/**
 * Reports each `--decision` the plan can't use: one for a conflict the run doesn't raise, and one whose
 * action the conflict doesn't offer. Either stops the run, so a caller plans again instead of applying a
 * decision it made for an older state of the project.
 */
export function decisionDiagnostics(
  decisions: Readonly<Record<string, ConflictAction>>,
  conflicts: readonly Conflict[],
): Diagnostic[] {
  return Object.entries(decisions).flatMap(([id, action]) => {
    const conflict = conflicts.find((candidate) => candidate.id === id);

    if (conflict === undefined) {
      return [
        error(
          "PLAN_DECISION_UNKNOWN",
          `--decision names ${JSON.stringify(id)}, but this run raises no conflict with that ID. Run again without it, or with --dry-run --json to list the conflicts.`,
        ),
      ];
    }

    return conflict.options.includes(action)
      ? []
      : [
          error(
            "PLAN_DECISION_NOT_OFFERED",
            `--decision ${id}=${action} isn't an action that conflict offers. Use ${conflict.options.join(" or ")}.`,
            conflict.path,
          ),
        ];
  });
}

/**
 * Returns the entries of a record whose keys are paths inside a directory, with the keys made relative to
 * it. Paths inside one of the `deeper` directories belong to a package nested further in, so they're left out.
 */
function inside<T>(
  record: Readonly<Record<string, T>>,
  directory: string,
  deeper: readonly string[],
): Record<string, T> {
  const prefix = `${directory}/`;

  return Object.fromEntries(
    Object.entries(record).flatMap(([path, value]) =>
      path.startsWith(prefix) && !deeper.some((other) => path.startsWith(`${other}/`))
        ? [[path.slice(prefix.length), value]]
        : [],
    ),
  );
}

/**
 * Lists the aggregate scripts each package directly inside `parent` has, for the parent's own to run.
 */
function childScripts(
  children: readonly string[],
  parent: string,
  plans: readonly PackagePlan[],
): Array<{ path: string; scripts: string[] }> {
  return children.map((path) => {
    const directory = parent === "." ? path : `${parent}/${path}`;
    const names = plans.find((item) => item.path === directory)?.plan.scripts.map((script) => script.name) ?? [];

    return { path, scripts: aggregateScripts.filter((name) => names.includes(name)) };
  });
}

/**
 * Returns the names of the scripts Configra owns in a `package.json`.
 */
function ownedScripts(state: OwnershipState | undefined, manifest: string): Set<string> {
  const entry = state?.files[manifest];
  const fields = entry?.kind === "fields" ? Object.keys(entry.fields) : [];

  return new Set(fields.flatMap((field) => /^\/scripts\/(.+)$/.exec(field)?.[1] ?? []));
}

/**
 * Returns the text domains and prefixes answered in the wizard, by path, without those of a directory that's no
 * longer selected. The wizard names an npm workspace the way it's saved.
 */
function answeredNames(
  answered: Record<string, WordPressPackageSettings>,
  selections: Selections,
): Record<string, WordPressPackageSettings> {
  const paths = new Map(Object.entries(selections.workspaces).map(([path, name]) => [name, path]));
  const selected = namedPackagePaths(selections.project, selections.layout, selections.packages);

  return Object.fromEntries(
    Object.entries(answered)
      .map(([id, names]) => [paths.get(id) ?? id, names] as const)
      .filter(([path]) => selected.includes(path)),
  );
}

/**
 * Returns whether this run deletes the workflow Configra generated: nothing selects it anymore, and the project
 * hasn't edited it or lets Configra replace the edits.
 */
function removesWorkflow(
  selections: Selections,
  snapshot: Snapshot,
  state: OwnershipState | undefined,
  decisions: Readonly<Record<string, ConflictAction>>,
  onConflict: ConflictAction | undefined,
): boolean {
  const entry = state?.files[workflowFile];
  const current = snapshot.read(workflowFile);

  if (selections.tools.includes("github-actions") || entry?.kind !== "file" || current === undefined) {
    return false;
  }

  return textHash(current) === entry.hash || (decisions[workflowFile] ?? onConflict) === "replace";
}

/**
 * Plans each nested package in its own directory, the innermost first, so every package knows the scripts
 * of the packages inside it. Each plan reads the part of the project's state and decisions that lies in its
 * directory, and ignores the files an unfinished run wrote there when it chooses the module type.
 */
function planPackages(
  graph: PackageGraph,
  project: ResolvedSettings,
  snapshot: Snapshot,
  state: OwnershipState | undefined,
  decisions: Readonly<Record<string, ConflictAction>>,
  pending: ReadonlySet<string> | undefined,
  input: { configraVersion: string; schemaUrl: string; onConflict?: ConflictAction },
): PackagePlan[] {
  const plans: PackagePlan[] = [];
  const resolved = new Map([[".", project]]);
  const deeperThan = (path: string) =>
    graph.packages.map((other) => other.path).filter((other) => other.startsWith(`${path}/`));

  // Parents come first in the graph, so each package can read the settings of the one around it.
  for (const node of graph.packages) {
    const pendingHere = pending
      ? new Set(
          Object.keys(
            inside(Object.fromEntries([...pending].map((path) => [path, true])), node.path, deeperThan(node.path)),
          ),
        )
      : undefined;

    const parent = resolved.get(node.parent);

    const settings = resolveSettings(node.selections, snapshot.within(node.path), pendingHere, {
      children: node.children,
      ownedScripts: ownedScripts(state, `${node.path}/package.json`),
      ...(node.scanParents.length > 0 ? { scanParents: node.scanParents } : {}),
      ...(node.generated.length > 0 ? { generated: node.generated } : {}),
      ...(parent && project.tools.includes("gitattributes") ? { enclosingLfOnly: lfOnlyExtensions(parent) } : {}),
    });

    resolved.set(node.path, settings);
  }

  for (const node of [...graph.packages].reverse()) {
    const deeper = deeperThan(node.path);
    const settings = resolved.get(node.path) as ResolvedSettings;
    const pendingComposer = state?.packages?.[node.path]?.pendingComposer;
    const decided = inside(decisions, node.path, deeper);

    const plan = createPlan({
      ...input,
      snapshot: snapshot.within(node.path),
      settings,
      state: state && {
        version: 1,
        configraVersion: state.configraVersion,
        files: inside(state.files, node.path, deeper),
        ...(pendingComposer ? { pendingComposer } : {}),
      },
      ...(Object.keys(decided).length > 0 ? { decisions: decided } : {}),
      nested: true,
      children: childScripts(node.children, node.path, plans),
    });

    plans.push({ path: node.path, plan, settings, ...(node.workspace ? { workspace: true } : {}) });
  }

  return plans.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Returns the entry files a directory's own tooling left there that load a Configra file. A `tsconfig.json`
 * loads none and may have been the project's all along, so it isn't one of them.
 */
function loadingEntryFiles(directory: string, state: OwnershipState, snapshot: Snapshot): string[] {
  const inner = Object.keys(state.packages ?? {}).filter((other) => other.startsWith(`${directory}/`));

  return Object.entries(state.files)
    .filter(([path, entry]) => entry.kind === "entry" && path.startsWith(`${directory}/`))
    .map(([path]) => path)
    .filter((path) => !inner.some((other) => path.startsWith(`${other}/`)))
    .filter((path) => path.split("/").at(-1) !== tsconfigFile && snapshot.read(path) !== undefined)
    .sort();
}

/**
 * Notes each directory whose own tooling this run removes, because it's no longer a nested package. The
 * files Configra doesn't own stay there, and the entry files named in the note load files that are gone.
 */
function removedToolingNotes(
  selections: Selections,
  state: OwnershipState | undefined,
  graph: PackageGraph,
  snapshot: Snapshot,
): Diagnostic[] {
  if (state === undefined) {
    return [];
  }

  const nested = new Set(graph.packages.map((node) => node.path));

  return Object.keys(state.packages ?? {})
    .filter((path) => !nested.has(path))
    .sort()
    .map((path) => {
      const { project: _project, python: _python, xcode: _xcode, ...overrides } = selections.overrides[path] ?? {};
      const settings = Object.keys(overrides);
      const selected = selections.packages.includes(path);

      // The nearest package that still has its own tooling takes the directory in, and otherwise the project does.
      const container = [...nested]
        .filter((other) => path.startsWith(`${other}/`))
        .sort((a, b) => b.length - a.length)[0];

      const checkedBy =
        container !== undefined
          ? `The tooling of ${container} now checks it with that directory's settings.`
          : !selected && projects[selections.project].usesPackages
            ? "It's no longer selected, so nothing checks it."
            : `The project's tooling now checks it with the project's settings.${
                selected && settings.length > 0
                  ? ` Its own ${settings.join(", ")} settings stay saved, so --layout nested restores them.`
                  : ""
              }`;

      const entries = loadingEntryFiles(path, state, snapshot);
      const broken = entries.length > 0 ? `${entries.join(", ")}, which load files this run removes, and ` : "";

      return {
        code: "PLAN_PACKAGE_TOOLING_REMOVED" as const,
        severity: "warning" as const,
        path,
        message: `${path} no longer has its own tooling. ${checkedBy} Configra leaves the files it doesn't own there. Delete ${broken}the package.json, composer.json, lockfiles, node_modules/, and vendor/ that nothing else needs.`,
      };
    });
}

/**
 * Returns the Python settings a nested package saves: its own, with the installer its plan uses.
 */
function savedPython(selections: Selections, own: PackageOverrides | undefined): Pick<PackageOverrides, "python"> {
  const { installer } = selections.python;

  return installer === undefined || !selections.tools.some((tool) => pythonTools.includes(tool))
    ? {}
    : { python: { ...own?.python, installer } };
}

/**
 * Lists the directories whose plans run Python tools, each with the versions in its virtual environment.
 */
function pythonSetups(root: string, plan: Plan, reader: ProjectReader): PythonSetup[] {
  return [{ path: ".", plan }, ...plan.packages]
    .filter((owner) => owner.plan.tools.some((tool) => pythonTools.includes(tool)))
    .map(({ path, plan: { python } }) => {
      const directory = join(root, path);
      const environment = findEnvironment(directory, python.environment, reader);

      return {
        ...(python.installer === undefined ? {} : { installer: python.installer }),
        ...(environment === undefined
          ? { python: null, pip: null }
          : environmentVersions(resolve(directory, environment), reader)),
      };
    });
}

/**
 * Returns the command that installs a plan's Python packages, if any: after a change to their declarations,
 * or when the run installs.
 */
function pythonCommand(
  plan: Plan,
  args: WorkflowRequest,
  snapshot: Snapshot,
): (CommandSpec & { manager: PythonInstaller }) | undefined {
  const { installer, environment, requirements } = plan.python;
  const { add, remove } = plan.dependencies.python;
  const isChanged = Object.keys(add).length > 0 || remove.length > 0;
  const managed = plan.managedPackages.python.length > 0;

  if (installer === undefined || !(isChanged || (args.install && managed))) {
    return undefined;
  }

  if (installer === "uv") {
    return { manager: installer, ...uvSync, args: [...uvSync.args] };
  }

  // pip doesn't remove the packages a requirements file no longer lists.
  return managed
    ? {
        manager: installer,
        ...pipInstall(
          findEnvironment(snapshot.root, environment, snapshot.reader) ?? environment ?? ".venv",
          requirements,
        ),
      }
    : undefined;
}

/**
 * Lists the commands later phases would run, marked approved only when their flag was passed. The install
 * runs where npm would run it, which is the enclosing workspace root when the project is a workspace member.
 */
function plannedCommands(plan: Plan, args: WorkflowRequest, snapshot: Snapshot): PlannedCommand[] {
  const root = snapshot.root;
  const commands: PlannedCommand[] = [];
  const changed = (path: string) => plan.changes.some((change) => change.path === path);
  const manifestChanged = (nested: Plan) => nested.changes.some((change) => change.path === "package.json");

  // npm installs a workspace's packages from the project root, which holds the lockfile.
  const workspaceChanged = plan.packages.some((item) => item.workspace === true && manifestChanged(item.plan));

  if (changed("package.json") || workspaceChanged || args.install) {
    const workspaceRoot = enclosingWorkspaceRoot(root, snapshot.reader);

    commands.push({
      phase: "install",
      manager: "npm",
      ...npmInstall,
      args: [...npmInstall.args],
      cwd: workspaceRoot === undefined ? "." : toProjectPath(root, workspaceRoot),
      approved: args.install,
    });
  }

  const composer = composerCommand(plan, args, snapshot);

  if (composer) {
    commands.push({ phase: "install", manager: "composer", ...composer, cwd: ".", approved: args.install });
  }

  const python = pythonCommand(plan, args, snapshot);

  if (python) {
    commands.push({ phase: "install", ...python, cwd: ".", approved: args.install });
  }

  // Each nested package installs its own tools in its own directory, except a workspace's npm packages.
  for (const { path, plan: nested, workspace } of plan.packages) {
    const independent = workspace !== true && nested.managedPackages.npm.length > 0;

    if (independent && (manifestChanged(nested) || args.install)) {
      commands.push({
        phase: "install",
        manager: "npm",
        ...npmInstall,
        args: [...npmInstall.args],
        cwd: path,
        approved: args.install,
      });
    }

    const nestedComposer = composerCommand(nested, args, snapshot.within(path));

    if (nestedComposer) {
      commands.push({ phase: "install", manager: "composer", ...nestedComposer, cwd: path, approved: args.install });
    }

    const nestedPython = pythonCommand(nested, args, snapshot.within(path));

    if (nestedPython) {
      commands.push({ phase: "install", ...nestedPython, cwd: path, approved: args.install });
    }
  }

  if (
    plan.tools.includes("lefthook") &&
    (args.installHooks || plan.changes.some((change) => change.path === "lefthook.yml" && change.action === "create"))
  ) {
    commands.push({
      phase: "activate-hooks",
      ...activateHooksCommand,
      args: [...activateHooksCommand.args],
      cwd: ".",
      approved: args.installHooks,
    });
  }

  return commands;
}

/**
 * Returns the dependency changes of the project and its nested packages together, for the report.
 */
function allDependencies(plan: Plan): Plan["dependencies"] {
  const total = emptyDependencies();

  for (const owner of [plan, ...plan.packages.map((item) => item.plan)]) {
    mergeDependencies(total, owner.dependencies);
  }

  total.npm.remove = [...new Set(total.npm.remove)];
  total.composer.remove = [...new Set(total.composer.remove)];
  total.python.remove = [...new Set(total.python.remove)];

  return sortDependencies(total);
}

/**
 * Chooses the Composer command, if any. A run that changes composer.json, or follows one whose Composer
 * install hasn't succeeded yet, updates the managed and pending packages. Otherwise `--install` installs
 * from the lock when the managed tools are missing and skips Composer when they're installed, so repeating
 * it leaves composer.lock untouched.
 */
function composerCommand(plan: Plan, args: WorkflowRequest, snapshot: Snapshot): CommandSpec | undefined {
  const managed = plan.managedPackages.composer;
  const pending = plan.state.pendingComposer ?? [];

  if (plan.changes.some((change) => change.path === "composer.json") || pending.length > 0) {
    // Composer 2.7 refuses to run while a locked plugin isn't allowed, which is the case for the installer
    // plugin from the run that removed it until this update drops it, so plugins stay off for that update.
    const plugins = !pending.includes(composerInstallerPlugin) || managed.includes(composerInstallerPlugin);

    return composerInstall(snapshot.exists("composer.lock"), [...new Set([...managed, ...pending])], { plugins });
  }

  if (args.install && managed.length > 0 && !composerPackagesInstalled(snapshot.root, managed, snapshot.reader)) {
    return { ...composerInstallFromLock, args: [...composerInstallFromLock.args] };
  }

  return undefined;
}

/**
 * Plans an init or update run and, outside dry-run mode, hands the plan to the apply phase.
 */
export function planWorkflow(
  command: CommandName,
  args: WorkflowRequest,
  environment: WorkflowEnvironment,
): PlannedWorkflow {
  const root = resolve(environment.cwd, args.cwd ?? ".");
  const report = emptyReport();
  const result: PlannedWorkflow = {
    command,
    dryRun: args.dryRun,
    configra: environment.version,
    report,
    target: args.cwd ?? ".",
  };
  const reader = environment.reader ?? diskReader;

  if (!reader.isDirectory(root)) {
    fail(report, [
      { code: "TARGET_NOT_FOUND", severity: "error", message: `--cwd ${args.cwd ?? "."} isn't an existing directory.` },
    ]);

    return result;
  }

  const snapshot = new Snapshot(root, reader);
  const hasTargetConfig = snapshot.exists(configPath);

  if (command === "init" && hasTargetConfig) {
    fail(report, [
      {
        code: "INIT_CONFIG_EXISTS",
        severity: "error",
        path: configPath,
        message: `This project already has ${configPath}. Use \`configra update\` to reapply or change it.`,
      },
    ]);

    return result;
  }

  if (command === "update" && !hasTargetConfig) {
    fail(report, [
      {
        code: "UPDATE_CONFIG_MISSING",
        severity: "error",
        path: configPath,
        message: `This project has no ${configPath}. Use \`configra init\` to set it up.`,
      },
    ]);

    return result;
  }

  let saved: SavedConfig | undefined;
  const configSource = args.config
    ? resolve(environment.cwd, args.config)
    : hasTargetConfig
      ? join(root, configPath)
      : undefined;

  if (configSource) {
    const text = args.config ? reader.readFile(configSource) : snapshot.read(configPath);

    if (text === undefined) {
      fail(report, [
        {
          code: "CONFIG_NOT_FOUND",
          severity: "error",
          path: args.config ?? configPath,
          message: `Can't read ${args.config ?? configPath}.`,
        },
      ]);

      return result;
    }

    const parsed = parseVersioned<SavedConfig>(text, configSchema, args.config ?? configPath, "CONFIG");

    if (!parsed.value) {
      fail(report, parsed.diagnostics);

      return result;
    }

    saved = parsed.value;
    result.saved = saved;
  }

  let state: OwnershipState | undefined;
  const stateText = snapshot.read(statePath);

  if (stateText !== undefined) {
    const parsed = parseVersioned<OwnershipState>(stateText, stateSchema, statePath, "STATE");

    if (!parsed.value) {
      fail(report, parsed.diagnostics);

      return result;
    }

    // State paths are only ever planned for removal, so a path outside the project must never reach the planner.
    const invalid = Object.keys(parsed.value.files).filter(
      (path) => normalizeProjectPath(path) !== path || path === ".",
    );

    if (invalid.length > 0) {
      fail(
        report,
        invalid.map((path) => ({
          code: "STATE_INVALID",
          severity: "error" as const,
          path: statePath,
          message: `${statePath} lists ${JSON.stringify(path)}, which isn't a normalized path inside the project. Restore the file from version control, or delete the entry. Don't delete the whole file, because Configra would then treat the files it generated as the project's own.`,
        })),
      );

      return result;
    }

    state = parsed.value;
  }

  // What the last finished run recorded, before a run that stopped partway is taken into account.
  const recordedPackages = new Set(Object.keys(state?.packages ?? {}));
  const files = runFiles(root, environment.runner);
  const pending = readPendingRuns(files.marker);
  const pendingPaths = pending && new Set(pending.flatMap((run) => Object.keys(run.writes)));

  const original = beforePendingRuns(pending ?? [], snapshot);

  if (pending) {
    state = withPendingRuns(state, pending, snapshot);
  }

  const discovery = discover(snapshot);

  if (!args.project && !saved) {
    const { kind } = discovery.wordpress;

    if (kind !== "none") {
      fail(report, [
        {
          code: "INIT_WORDPRESS_DETECTED",
          severity: "error",
          message:
            kind === "plugin" || kind === "theme"
              ? `This looks like a WordPress ${kind}. Pass --project wordpress-${kind} to set it up as one, or pass --project node to set up a Node.js project.`
              : "This looks like a WordPress site. Pass --project wordpress-site and select directories with --package, or pass --project node to set up a Node.js project.",
        },
      ]);

      report.discovery = discovery;

      return result;
    }

    if (discovery.project !== "node") {
      const { label } = projects[discovery.project];

      report.discovery = discovery;
      fail(report, [
        {
          code: "INIT_PRESET_DETECTED",
          severity: "error",
          message: `This project matches the ${label} preset. Pass --project ${discovery.project} to use it, or pass --project node to set up a Node.js project.`,
        },
      ]);

      return result;
    }
  }

  const entryContext = packageEntryContext(snapshot, saved?.packages ?? [], recordedPackages);

  if (saved?.overrides !== undefined || saved?.wordpress?.packages !== undefined) {
    const { overrides, packages = [], wordpress } = saved;
    const keyed = <T>(record: Record<string, T>) =>
      keyedBySelection(record, packages, args.packages ?? packages, entryContext);

    saved = {
      ...saved,
      ...(overrides ? { overrides: keyed(overrides) } : {}),
      ...(wordpress?.packages ? { wordpress: { ...wordpress, packages: keyed(wordpress.packages) } } : {}),
    };
  }

  const normalized = normalizeSelections(
    {
      ...(args.project !== undefined ? { project: args.project } : {}),
      ...(args.layout !== undefined ? { layout: args.layout } : {}),
      ...(args.packages !== undefined ? { packages: args.packages } : {}),
      ...(args.languages !== undefined ? { languages: args.languages } : {}),
      ...(args.ui !== undefined ? { ui: args.ui } : {}),
      ...(args.standards !== undefined ? { standards: args.standards } : {}),
      ...(args.tools !== undefined ? { tools: args.tools } : {}),
      ...(args.addTools !== undefined ? { addTools: args.addTools } : {}),
      ...(args.removeTools !== undefined ? { removeTools: args.removeTools } : {}),
      ...(args.commitMessages !== undefined ? { commitMessages: args.commitMessages } : {}),
      ...(args.agentCommits !== undefined ? { agentCommits: args.agentCommits } : {}),
      ...(args.pythonInstaller !== undefined ? { pythonInstaller: args.pythonInstaller } : {}),
      ...(args.pythonEnvironment !== undefined ? { pythonEnvironment: args.pythonEnvironment } : {}),
      ...(args.xcodeScheme !== undefined ? { xcodeScheme: args.xcodeScheme } : {}),
      ...(args.sqlDialect !== undefined ? { sqlDialect: args.sqlDialect } : {}),
    },
    saved,
    "node",
  );

  report.diagnostics.push(...normalized.diagnostics);

  if (!normalized.selections) {
    return { ...result, report: fail(report, []) };
  }

  const resolved = resolveWorkspaces(
    snapshot,
    withSuggestedPackages(command, normalized.selections, args, saved, snapshot),
    entryContext,
  );

  if (resolved.diagnostics.length > 0) {
    return { ...result, report: fail(report, resolved.diagnostics) };
  }

  const validated = validatePackages(snapshot, resolved.selections);

  if (validated.diagnostics.length > 0) {
    return { ...result, report: fail(report, validated.diagnostics) };
  }

  const repositories = savedRepositories(resolved.selections, discovery.repositories);

  report.diagnostics.push(...repositories.diagnostics);

  // A path typed in another case is saved the way the filesystem spells it, with its overrides.
  const respelled = new Map(
    resolved.selections.packages.map((path) => [path, realSpelling(snapshot.root, path, snapshot.reader)]),
  );

  const spelled = {
    ...resolved.selections,
    packages: validated.packages,
    overrides: Object.fromEntries(
      Object.entries(resolved.selections.overrides).map(([path, value]) => [respelled.get(path) ?? path, value]),
    ),
    repositories: repositories.paths,
  };

  // Fill the WordPress settings the saved selections leave unset from the selected directories' headers.
  const answered = environment.wordpressPackages
    ? {
        ...spelled,
        wordpress: {
          ...spelled.wordpress,
          packages: { ...spelled.wordpress.packages, ...answeredNames(environment.wordpressPackages, spelled) },
        },
      }
    : spelled;

  const { selections: filled, diagnostics: versionDiagnostics } = withDetectedDefaults(answered, snapshot);

  report.diagnostics.push(...versionDiagnostics);

  // A later run keeps the installer open once a run set up the Python tools without one.
  const isSetUp = command === "update" && (saved?.tools ?? []).some((tool) => pythonTools.includes(tool));
  const installed = withPythonInstaller(filled, snapshot, !isSetUp);
  const detected = { selections: withSqlDialect(withXcodeScheme(installed, snapshot), snapshot) };

  const graph: PackageGraph =
    detected.selections.layout === "nested"
      ? buildGraph(detected.selections, snapshot, detected.selections.repositories, recordedPackages, original)
      : { packages: [], children: [], diagnostics: [] };

  if (graph.diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    return { ...result, report: fail(report, graph.diagnostics) };
  }

  report.diagnostics.push(...graph.diagnostics);

  // Each nested package saves its preset, Python installer, Xcode scheme, and SQL dialect with the project, so a later
  // run doesn't detect them again, and a plugin or theme saves its text domain and prefix there, as a site's selected directories do.
  const selections: Selections = {
    ...detected.selections,
    overrides: {
      ...detected.selections.overrides,
      ...Object.fromEntries(
        graph.packages.map((node) => [
          node.path,
          {
            ...node.detected,
            ...detected.selections.overrides[node.path],
            project: node.selections.project,
            ...savedPython(node.selections, detected.selections.overrides[node.path]),
            ...(node.selections.xcode.scheme === undefined ? {} : { xcode: node.selections.xcode }),

            // A package inherits the dialect, so it saves only one of its own.
            ...(node.selections.sql.dialect === detected.selections.sql.dialect ? {} : { sql: node.selections.sql }),
          },
        ]),
      ),
    },
    wordpress: {
      ...detected.selections.wordpress,
      packages: {
        ...detected.selections.wordpress.packages,
        ...Object.fromEntries(graph.packages.flatMap((node) => (node.names ? [[node.path, node.names]] : []))),
      },
    },
  };

  report.diagnostics.push(...removedToolingNotes(selections, state, graph, snapshot));

  // A prompt answers only the conflicts the flags left undecided, so the two never name the same one.
  const decisions = { ...args.decisions, ...environment.decisions };

  const planInput = {
    configraVersion: environment.version,
    schemaUrl: schemaUrl(environment.version),
    ...(args.onConflict ? { onConflict: args.onConflict as ConflictAction } : {}),
  };

  const settings = resolveSettings(selections, snapshot, pendingPaths, {
    children: graph.children,
    ownedScripts: ownedScripts(state, "package.json"),
    removesWorkflow: removesWorkflow(selections, snapshot, state, decisions, planInput.onConflict),
  });
  const packagePlans = planPackages(graph, settings, snapshot, state, decisions, pendingPaths, planInput);
  const idle = idleDiagnostics(settings.idle, args, packagePlans);

  if (idle.some((diagnostic) => diagnostic.severity === "error")) {
    return { ...result, report: fail(report, idle) };
  }

  report.diagnostics.push(...idle);

  if (pending !== undefined) {
    report.diagnostics.push({
      code: "APPLY_PENDING_RUN",
      severity: "warning",
      message: args.dryRun
        ? "An earlier Configra run stopped before it finished. The next run that writes files picks up what it wrote and leaves your own content alone."
        : "An earlier Configra run stopped before it finished. This run picks up what it wrote and leaves your own content alone.",
    });
  }

  const plan = createPlan({
    ...planInput,
    snapshot,
    settings,
    state,
    ...(Object.keys(decisions).length > 0 ? { decisions } : {}),
    packages: packagePlans,
    children: childScripts(graph.children, ".", packagePlans),
  });

  plan.diagnostics.push(...decisionDiagnostics(args.decisions ?? {}, plan.conflicts));

  // A file Configra couldn't read could be planned as missing, so the run stops before trusting the plan.
  for (const { path, error } of unreadablePaths(snapshot)) {
    plan.diagnostics.push({
      code: "PLAN_PATH_UNREADABLE",
      severity: "error",
      path,
      message: `Configra can't read ${path} (${error}). Fix its permissions, then run Configra again.`,
    });
  }

  // Configra would write such a file back with other characters. Replacing a whole file is safe.
  for (const { path, ownership } of plan.changes) {
    const edits = ownership === "lines" || ownership === "fields" || ownership === "settings";

    if (edits && snapshot.entry(path).undecodable) {
      plan.diagnostics.push({
        code: "PLAN_PATH_UNREADABLE",
        severity: "error",
        path,
        message: `${path} isn't UTF-8 text, so Configra can't edit it without changing your content. Convert it to UTF-8, then run Configra again.`,
      });
    }
  }

  const { $schema: _schema, ...savedSelections } = plan.config;

  report.selections = savedSelections;
  report.changes = plan.changes;
  report.conflicts = plan.conflicts;
  report.proposals = plan.proposals;
  report.dependencies = allDependencies(plan);
  report.scripts = [
    ...plan.scripts,
    ...packagePlans.flatMap((item) => item.plan.scripts.map((script) => ({ ...script, package: item.path }))),
  ];
  report.hooks = hookSummary(settings, plan.checks, packagePlans);
  report.commands = plannedCommands(plan, args, snapshot);
  report.diagnostics.push(...plan.diagnostics);

  const others = unsupportedPackageManagers(discovery.packageManagers);

  if (others.length > 0 && !args.install) {
    report.diagnostics.push({
      code: "INSTALL_PACKAGE_MANAGER_UNSUPPORTED",
      severity: "warning",
      message: `This project uses ${others.join(" and ")}. Configra declares the dependencies in package.json; install them with ${others[0]}.`,
    });
  }

  const cleanup = hookCleanupAdvice(root, plan, environment.runner);

  if (cleanup) {
    report.diagnostics.push(cleanup);
  }

  const requested = args.install || args.installHooks;
  const prerequisites = checkPrerequisites(
    plannedTools(plan),
    environment.runner,
    root,
    plannedMinimumPhp(plan),
    process.versions.node,
    pythonSetups(root, plan, reader),
  );

  report.prerequisites = prerequisites;

  if (requested) {
    const problems = preflight(root, plan, args, discovery.packageManagers, prerequisites, environment.runner);

    // A dry run reports what would stop the requested phases as the real run would, so it fails too.
    report.diagnostics.push(...problems);
  }

  if (args.dryRun) {
    report.discovery = discovery;
  }

  const hasErrors = report.diagnostics.some((diagnostic) => diagnostic.severity === "error");
  const unresolved = plan.conflicts.some((conflict) => !conflict.decision);

  report.status = hasErrors ? "error" : unresolved ? "conflicts" : plan.changes.length > 0 ? "changes" : "ok";

  if (hasErrors) {
    report.exitCode = 1;
  } else if (args.dryRun && args.exitCode && (plan.changes.length > 0 || unresolved)) {
    // A conflict settled by a saved decision stays in the report, but it isn't drift.
    report.exitCode = 3;
  }

  return { ...result, plan, snapshot, runFiles: files, ...(state ? { state } : {}) };
}

/**
 * Adds the nested Git repositories discovery found to the saved ones, so every check skips them. A
 * WordPress site checks only its selected packages, so it records only the repositories inside its selected
 * directories, in either layout. Saved entries are never dropped, and a discovered path the generated ignore
 * rules can't hold gets a warning instead.
 */
function savedRepositories(
  selections: Selections,
  discovered: string[],
): { paths: string[]; diagnostics: Diagnostic[] } {
  const paths = [...selections.repositories];
  const diagnostics: Diagnostic[] = [];
  const directories = selections.packages.filter((path) => !isPackageFile(path));

  const checked = (path: string) =>
    !projects[selections.project].usesPackages || directories.some((directory) => path.startsWith(`${directory}/`));

  for (const path of discovered.filter(checked)) {
    const problem = unsupportedPathCharacter(path);

    if (problem !== undefined) {
      diagnostics.push({
        code: "DISCOVERY_REPOSITORY_UNSUPPORTED",
        severity: "warning",
        path,
        message: `${path} is a nested Git repository, but its path ${problem}, so the generated checks can't skip it. Rename the directory or move it out of the project.`,
      });
    } else if (!paths.includes(path)) {
      paths.push(path);
    }
  }

  return { paths: paths.sort(), diagnostics };
}

/**
 * Explains how to finish an interrupted run: `update` once this run has saved its selections, or the same command,
 * which still has them.
 */
function retryAdvice(args: WorkflowRequest, configWritten: boolean): string {
  if (!configWritten) {
    return "Run the same command again to finish.";
  }

  return `Run \`${["configra update", cwdFlag(args)].filter(Boolean).join(" ")}\` to finish.`;
}

/**
 * Reported when a run would apply a plan whose conflicts still need decisions.
 */
export const unresolvedConflictsDiagnostic: Diagnostic = {
  code: "APPLY_CONFLICTS_UNRESOLVED",
  severity: "error",
  message:
    "Configra wrote nothing because conflicts need decisions. Pass --on-conflict retain or replace, or --decision <id>=<action> for each one.",
};

/**
 * How an approved run applies its plan.
 */
export interface ApplyOptions {
  /** Write only .configra/config.json, for the wizard's Save config only outcome. */
  saveOnly?: boolean;

  /** Test hooks for the apply phase. */
  hooks?: ApplyHooks;
}

/**
 * Applies a planned, approved run and records the outcome of each phase in its report.
 */
export function applyWorkflow(
  args: WorkflowRequest,
  planned: PlannedWorkflow,
  runner: ProcessRunner,
  options: ApplyOptions = {},
): void {
  const { report, snapshot } = planned;
  const plan = planned.plan && options.saveOnly ? saveOnlyPlan(planned.plan) : planned.plan;

  if (!plan || !snapshot || !planned.runFiles) {
    return;
  }

  if (options.saveOnly) {
    args = { ...args, install: false, installHooks: false };
  }

  // A plan with undecided conflicts never applies, whichever path approved it. Save config only writes just
  // the saved selections and leaves the conflicts to a later run.
  if (!options.saveOnly && plan.conflicts.some((conflict) => !conflict.decision)) {
    report.diagnostics.push(unresolvedConflictsDiagnostic);
    report.status = "conflicts";
    report.exitCode = 2;

    return;
  }

  const phases: NonNullable<WorkflowReport["phases"]> = [];
  const lockFiles = planned.runFiles;

  report.phases = phases;

  // One lock covers the writes and every requested phase, so two runs never install in the project at once.
  const lockError = acquireLock(lockFiles);

  if (lockError) {
    report.diagnostics.push(lockError);
    phases.push({ phase: "apply", status: "failed", message: "Another Configra run holds the lock." });
    skipPhases(phases, args, { report, plan }, "Skipped because another Configra run holds the lock.");
    report.status = "error";
    report.exitCode = 1;

    return;
  }

  try {
    applyPhases(args, { ...planned, plan, snapshot, runFiles: lockFiles }, runner, phases, options);
  } finally {
    releaseLock(lockFiles);
  }
}

/**
 * Runs the approved phases in order while the workflow holds the lock: the writes, then the installs, then
 * hook activation. A failed phase skips the ones after it.
 */
function applyPhases(
  args: WorkflowRequest,
  planned: PlannedWorkflow & Required<Pick<PlannedWorkflow, "plan" | "snapshot" | "runFiles">>,
  runner: ProcessRunner,
  phases: NonNullable<WorkflowReport["phases"]>,
  { saveOnly = false, hooks }: ApplyOptions,
): void {
  const { report, plan, snapshot } = planned;
  const target = args.json ? "stderr" : "inherit";
  const pending = readPendingRuns(planned.runFiles.marker) !== undefined;
  const failRun = () => {
    report.status = "error";
    report.exitCode = 1;
  };

  if (plan.writes.length === 0 && (saveOnly || !pending)) {
    phases.push({ phase: "apply", status: "skipped", message: "Everything is up to date." });
  } else {
    const result = applyWrites(snapshot, plan.writes, saveOnly ? undefined : plan.state, planned.runFiles, hooks);

    if (result.ok) {
      phases.push({
        phase: "apply",
        status: "done",
        message: `Wrote ${result.written.length} ${result.written.length === 1 ? "file" : "files"}.`,
      });
    } else {
      const retry = result.written.length > 0 ? ` ${retryAdvice(args, result.written.includes(configPath))}` : "";

      report.diagnostics.push(...result.diagnostics);
      phases.push({
        phase: "apply",
        status: "failed",
        message: `Wrote ${result.written.length} of ${plan.writes.length} files.${retry}`,
      });
      skipPhases(phases, args, planned, "Skipped because writing files failed.");
      failRun();

      return;
    }
  }

  // The plan each install command belongs to: the project's, or a nested package's by its directory.
  const ownerOf = (cwd: string) => plan.packages.find((item) => item.path === cwd);
  const within = (cwd: string) => packageDirectory(plan, cwd);
  let state = plan.state;

  for (const [index, command] of installCommands(args, report).entries()) {
    const outcome = installWith(runner, snapshot.root, command, target, ownerOf(command.cwd)?.plan ?? plan);
    const manager = command.manager ?? "npm";

    if (!outcome.ok) {
      const retry = ["configra update --install", args.installHooks ? "--install-hooks" : "", cwdFlag(args)]
        .filter(Boolean)
        .join(" ");

      report.diagnostics.push({
        code: "INSTALL_FAILED",
        severity: "error",
        message: `Installing dependencies failed. The generated files are in place. Fix the problem, then run \`${retry}\`.`,
      });
      phases.push({ phase: "install", manager, status: "failed", message: outcome.message, ...within(command.cwd) });
      skipPhases(phases, args, planned, "Skipped because an earlier installation failed.", index + 1);
      failRun();

      return;
    }

    phases.push({ phase: "install", manager, status: "done", message: outcome.message, ...within(command.cwd) });

    const reconciled = manager === "composer" ? withoutPendingComposer(state, ownerOf(command.cwd)?.path) : state;

    if (reconciled !== state) {
      const problem = writeState(snapshot.root, planned.runFiles, serializeState(reconciled));

      if (problem) {
        report.diagnostics.push(problem);
        skipPhases(phases, args, planned, "Skipped because writing the state file failed.", index + 1);
        failRun();

        return;
      }

      state = reconciled;
    }
  }

  for (const owner of args.install ? [{ path: ".", plan }, ...plan.packages] : []) {
    const composerPlanned = report.commands.some(
      (command) => command.manager === "composer" && command.cwd === owner.path,
    );

    if (!composerPlanned && owner.plan.managedPackages.composer.length > 0) {
      phases.push({
        phase: "install",
        manager: "composer",
        status: "skipped",
        message: "The PHP tools are already installed from composer.lock.",
        ...within(owner.path),
      });
    }
  }

  if (args.installHooks) {
    const outcome = activateHooks(runner, snapshot.root, target);

    phases.push({ phase: "activate-hooks", status: outcome.ok ? "done" : "failed", message: outcome.message });

    if (!outcome.ok) {
      report.diagnostics.push({
        code: "HOOKS_ACTIVATION_FAILED",
        severity: "error",
        message: `Activating Git hooks failed. Run \`npx lefthook install\` once the problem is fixed.`,
      });
      failRun();
    }
  }
}

/**
 * Returns the state without the Composer packages a successful install just reconciled, in the project or
 * in one nested package, or the same state when nothing was pending there.
 */
function withoutPendingComposer(state: OwnershipState, directory: string | undefined): OwnershipState {
  if (directory === undefined) {
    const { pendingComposer, ...rest } = state;

    return pendingComposer === undefined ? state : rest;
  }

  if (state.packages?.[directory]?.pendingComposer === undefined) {
    return state;
  }

  return { ...state, packages: { ...state.packages, [directory]: {} } };
}

/**
 * Narrows a plan to its saved selections, leaving every other file and the ownership state untouched.
 */
function saveOnlyPlan(plan: Plan): Plan {
  return { ...plan, writes: plan.writes.filter((write) => write.path === configPath) };
}

/**
 * Returns the --cwd flag that targets the same project, or an empty string.
 */
function cwdFlag(args: WorkflowRequest): string {
  return args.cwd !== undefined ? `--cwd ${JSON.stringify(args.cwd)}` : "";
}

/**
 * Returns the install commands the run was approved to run, in order.
 */
function installCommands(args: WorkflowRequest, report: WorkflowReport): PlannedCommand[] {
  return args.install ? report.commands.filter((command) => command.phase === "install") : [];
}

/**
 * Returns the `cwd` of an install phase, which names the directory only when it's a nested package's.
 */
function packageDirectory(plan: Plan, cwd: string): { cwd?: string } {
  return plan.packages.some((item) => item.path === cwd) ? { cwd } : {};
}

/**
 * Records the requested phases that won't run: each install command from the given one on, so a caller finds
 * a phase for every approved command, and the hook activation.
 */
function skipPhases(
  phases: NonNullable<WorkflowReport["phases"]>,
  args: WorkflowRequest,
  planned: { report: WorkflowReport; plan: Plan },
  message: string,
  from = 0,
): void {
  for (const command of installCommands(args, planned.report).slice(from)) {
    phases.push({
      phase: "install",
      manager: command.manager ?? "npm",
      status: "skipped",
      message,
      ...packageDirectory(planned.plan, command.cwd),
    });
  }

  if (args.installHooks) {
    phases.push({ phase: "activate-hooks", status: "skipped", message });
  }
}
