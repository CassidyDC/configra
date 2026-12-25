/**
 * Resolves project defaults, language and UI selections, formatting, and file scopes once per plan.
 */

import { dirname, join, posix } from "node:path";
import semver from "semver";
import type { FormatSettings, LanguageId, ModuleType, ResolvedSettings, Selections, StandardId } from "../contracts.js";
import { composerRanges, npmRanges } from "../components/dependency-ranges.js";
import { repositoryExclusion, userExclusion } from "../components/exclusions.js";
import { languages, presetExclusions, projects, tools } from "../components/registry.js";
import { workflowDirectory, workflowFile } from "../components/tools/github-actions.js";
import { environmentNames, minimums } from "../constants.js";
import type { Snapshot } from "../platform/filesystem.js";
import type { ProjectReader } from "../platform/project.js";
import { composerDirectories } from "../platform/package-managers/composer.js";
import { hasTypeDependentScripts } from "./discover.js";
import { tomlSetup } from "./linters.js";
import { nativeSettings } from "./native.js";
import { pythonSettings } from "./python.js";
import { defaultPhpTargetVersion } from "./wordpress.js";
import { xcodeSettings } from "./xcode.js";
import { parseJson, readJson } from "../platform/json.js";

/** Formatting defaults for each standard. The WordPress values match `@wordpress/prettier-config`. */
export const formattingDefaults: Record<StandardId, FormatSettings> = {
  community: {
    indentStyle: "space",
    indentSize: 2,
    lineWidth: 80,
    endOfLine: "lf",
    quoteStyle: "double",
    semicolons: true,
    trailingCommas: "all",
    bracketSpacing: true,
  },
  wordpress: {
    indentStyle: "tab",
    indentSize: 4,
    lineWidth: 80,
    endOfLine: "lf",
    quoteStyle: "single",
    semicolons: true,
    trailingCommas: "es5",
    bracketSpacing: true,
  },
};

/**
 * Finds the nearest `package.json` above the project and returns its explicit module type.
 */
function enclosingModuleType(root: string, reader: ProjectReader): ModuleType | undefined {
  let current = dirname(root);

  for (;;) {
    try {
      const text = reader.readFile(join(current, "package.json"));

      if (text !== undefined) {
        const manifest = parseJson(text) as { type?: unknown };

        return manifest.type === "module" || manifest.type === "commonjs" ? manifest.type : undefined;
      }
    } catch {
      // No readable manifest here; keep looking upward.
    }

    const parent = dirname(current);

    if (parent === current) {
      return undefined;
    }

    current = parent;
  }
}

/**
 * Decides the module type of the planned root manifest. Existing manifests keep their type. A fresh
 * project with no JavaScript and no enclosing module setting defaults to ESM. A manifest added to
 * existing code carries forward the enclosing package's explicit type, or stays unset.
 */
export function planModuleType(snapshot: Snapshot, pending?: ReadonlySet<string>): ModuleType | undefined {
  const manifest = readJson(snapshot, "package.json");

  if (manifest) {
    return manifest.type === "module" || manifest.type === "commonjs" ? manifest.type : undefined;
  }

  const enclosing = enclosingModuleType(snapshot.root, snapshot.reader);

  if (enclosing) {
    return enclosing;
  }

  return hasTypeDependentScripts(snapshot, pending) ? undefined : "module";
}

/**
 * Returns the standard that decides formatting: the JavaScript standard when scripts are selected, then
 * CSS, then PHP, then the preset's standard.
 */
function formattingStandard(selections: Selections): StandardId {
  const { standards } = selections;

  return (
    standards.javascript ??
    standards.typescript ??
    standards.css ??
    standards.php ??
    projects[selections.project].standard
  );
}

/**
 * Returns the lowest Node.js version that both `engines.node` and the generated checks accept. A project
 * that names none, or an older one, gets the checks' own minimum.
 */
function lowestNodeVersion(snapshot: Snapshot): string {
  const engines = readJson(snapshot, "package.json")?.engines;
  const range = engines !== null && typeof engines === "object" ? (engines as Record<string, unknown>).node : undefined;
  const lowest = typeof range === "string" && semver.validRange(range) !== null ? semver.minVersion(range) : null;

  return lowest !== null && semver.gt(lowest, minimums.node) ? lowest.version : minimums.node;
}

/**
 * Returns which of `build` and `test` a manifest's own scripts have, without the `test` script npm writes
 * for a project that has no tests and the `owned` ones Configra added. Composer also takes a list of
 * commands.
 */
function projectScripts(
  snapshot: Snapshot,
  manifest: "package.json" | "composer.json",
  owned?: ReadonlySet<string>,
): string[] {
  const scripts = readJson(snapshot, manifest)?.scripts;

  if (scripts === null || typeof scripts !== "object") {
    return [];
  }

  return ["build", "test"].filter((name) => {
    const command = (scripts as Record<string, unknown>)[name];

    if (owned?.has(name)) {
      return false;
    }

    return Array.isArray(command) || (typeof command === "string" && !command.includes("no test specified"));
  });
}

/**
 * Returns whether `@wordpress/build` has something to build: a plugin named in `package.json`, and at least
 * one package in `packages/`.
 */
function hasWordPressPackages(snapshot: Snapshot): boolean {
  const plugin = readJson(snapshot, "package.json")?.wpPlugin;
  const name = plugin !== null && typeof plugin === "object" ? (plugin as Record<string, unknown>).name : undefined;

  return (
    typeof name === "string" &&
    snapshot.reader
      .list(join(snapshot.root, "packages"))
      .some((entry) => snapshot.exists(`packages/${entry.name}/package.json`))
  );
}

/**
 * Where a plan sits in a nested layout.
 */
export interface PackageScope {
  /** The directories of the nested packages directly inside this one, which its own checks skip. */
  children: string[];

  /** For a nested plugin or theme of a site, the content directories PHPStan scans, relative to it. */
  scanParents?: string[];

  /** The directories an app around this package generates inside it, relative to it. */
  generated?: string[];

  /** The extensions that `.gitattributes` keeps at LF in a directory around this package. */
  enclosingLfOnly?: string[];

  /** The scripts in the directory's `package.json` that Configra added in an earlier run. */
  ownedScripts?: ReadonlySet<string>;

  /** Set when this run deletes the workflow file that Configra generated in an earlier run. */
  removesWorkflow?: boolean;
}

/**
 * Resolves every shared setting for a plan. In a nested layout, `scope` names the packages inside this one.
 */
export function resolveSettings(
  selections: Selections,
  snapshot: Snapshot,
  pending?: ReadonlySet<string>,
  scope: PackageScope = { children: [] },
): ResolvedSettings {
  const project = projects[selections.project];
  const moduleType = planModuleType(snapshot, pending);
  const standard = formattingStandard(selections);
  const extensions: Partial<Record<LanguageId, string[]>> = {};

  for (const language of selections.languages) {
    const definition = languages[language];
    const uiExtensions = selections.ui.flatMap((ui) => definition.uiExtensions[ui] ?? []);

    extensions[language] = [...definition.extensions, ...uiExtensions];
  }

  const composer = composerDirectories(readJson(snapshot, "composer.json"));

  const python = pythonSettings(selections, snapshot);
  const native = nativeSettings(selections.project, snapshot);

  const named = presetExclusions(selections.project, selections.tools).filter(
    (entry) => !selections.exclusions.remove.includes(entry),
  );

  // A default such as `dist/` already covers a generated directory of that name.
  const generated = [...native.generated, ...(scope.generated ?? [])].filter(
    (path) => !named.includes(`${posix.basename(path)}/`),
  );

  // A custom vendor directory or virtual environment holds third-party code too, so every check skips it.
  const exclusions = [
    ...named.map(userExclusion),
    ...selections.exclusions.add.map(userExclusion),
    ...selections.repositories.map(repositoryExclusion),
    ...generated.map(repositoryExclusion),
    // A nested package has tooling of its own, so the checks of the package that contains it skip it.
    ...scope.children.map(repositoryExclusion),
    ...(composer.vendor === "vendor" ? [] : [repositoryExclusion(composer.vendor)]),
    ...(python.environment === undefined ||
    python.environment.startsWith("../") ||
    environmentNames.includes(python.environment)
      ? []
      : [repositoryExclusion(python.environment)]),
  ].filter((entry, index, all) => all.indexOf(entry) === index);

  const nested = selections.layout === "nested";

  // Selected single files, such as a must-use plugin, are checked directly instead of through a prefix.
  const scopeFiles = project.usesPackages ? selections.packages.filter((path) => path.endsWith(".php")) : [];

  // In the nested layout, a site's selected directories are packages with tooling of their own.
  const directories =
    project.usesPackages && !nested ? selections.packages.filter((path) => !path.endsWith(".php")) : [];

  const scopePrefixes = !project.usesPackages
    ? ["**/"]
    : selections.packages.length === 0 || nested
      ? [""]
      : directories.map((path) => `${path}/**/`);

  // PHPStan scans the content directories that hold the selected ones, whichever layout the site uses.
  const contentBases = [
    ...new Set(
      selections.packages
        .map((path) => /^(.*?)(?:plugins|mu-plugins|themes)\/[^/]+$/.exec(path)?.[1])
        .filter((base): base is string => base !== undefined),
    ),
  ];

  const scanParents =
    scope.scanParents ??
    contentBases
      .flatMap((base) => ["plugins", "mu-plugins", "themes"].map((directory) => `${base}${directory}`))
      .sort();

  const settings: ResolvedSettings = {
    selections,
    tools: selections.tools,
    idle: [],
    globals: project.globals,
    moduleType,
    entryExtension: moduleType === "module" ? ".js" : ".mjs",
    formatting: { ...formattingDefaults[standard], ...project.formatting, ...selections.formatting },
    formattingStandard: standard,
    extensions,
    exclusions,
    scopeFiles,
    children: scope.children,
    enclosingLfOnly: scope.enclosingLfOnly ?? [],
    phpPaths: project.usesPackages ? [...directories, ...scopeFiles].sort() : ["."],
    phpTargetVersion: selections.php.targetVersion ?? defaultPhpTargetVersion,
    nodeVersion: lowestNodeVersion(snapshot),
    projectScripts: {
      npm: projectScripts(snapshot, "package.json", scope.ownedScripts),
      composer: projectScripts(snapshot, "composer.json"),
    },
    hasWorkflows: snapshot.reader
      .list(join(snapshot.root, workflowDirectory))
      .some(({ name }) => /\.ya?ml$/.test(name) && !(scope.removesWorkflow && name === posix.basename(workflowFile))),
    hasWordPressPackages: hasWordPressPackages(snapshot),
    scanParents,
    scanSiblings: scope.scanParents !== undefined,
    scanExcluded: [...selections.php.scanDirectories.remove].sort(),
    composerDirectories: { vendor: composer.vendor, bin: composer.bin },
    python,
    native,
    xcode: xcodeSettings(selections, snapshot),
    tomlSetup: tomlSetup(snapshot),
    scopePrefixes,
    npmRange: (name, rangeStandard) => {
      const set: Record<string, string> = npmRanges[rangeStandard ?? standard];
      const range = set[name] ?? (npmRanges.community as Record<string, string>)[name];

      if (!range) {
        throw new Error(`No shipped npm range for ${name}`);
      }

      return range;
    },
    composerRange: (name, rangeStandard) => {
      const set: Record<string, string> = composerRanges[rangeStandard ?? standard];
      const range = set[name] ?? (composerRanges.community as Record<string, string>)[name];

      if (!range) {
        throw new Error(`No shipped Composer range for ${name}`);
      }

      return range;
    },
  };

  // A tool with nothing to check, such as PHP checks before a site selects a plugin, stays selected but isn't set up.
  const idle = selections.tools.flatMap((id) => {
    const reason = tools[id].idle?.(settings);

    return reason === undefined ? [] : [{ tool: id, reason }];
  });

  return { ...settings, tools: selections.tools.filter((id) => !idle.some((entry) => entry.tool === id)), idle };
}
