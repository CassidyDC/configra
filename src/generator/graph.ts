/**
 * The package graph of a nested layout: each selected directory with the package that contains it, its
 * preset, and the selections it ends up with after inheriting from its parent. Every later step reads the
 * graph, so settings, scripts, hooks, and installs agree on where each package's checks run.
 */

import { posix } from "node:path";
import type {
  Diagnostic,
  LanguageId,
  PackageOverrides,
  PresetId,
  Selections,
  StandardId,
  ToolId,
  WordPressPackageSettings,
} from "../contracts.js";
import { defaultStandard, projects, tools } from "../components/registry.js";
import type { ToolDefinition } from "../components/tools/types.js";
import { languageIds, toolIds } from "../ids.js";
import type { Snapshot } from "../platform/filesystem.js";
import type { SavedConfig } from "../schemas/config.js";
import { detectPackagePreset, discover } from "./discover.js";
import { detectRootPackage } from "./headers.js";
import { withSqlDialect } from "./linters.js";
import { nativeSettings } from "./native.js";
import { defaultTools, normalizeSelections } from "./normalize.js";
import { suggestInstaller, withPythonInstaller } from "./python.js";
import { composerPhpVersion, declaredVersions, isPackageFile, withDetectedDefaults } from "./wordpress.js";
import { withXcodeScheme } from "./xcode.js";

/**
 * One selected directory of a nested layout.
 */
export interface PackageNode {
  /** The package's entry in the saved `packages`: its path, or its registered name for an npm workspace. */
  id: string;

  /** Whether it's an npm workspace of the project, so the project's npm install covers its packages. */
  workspace: boolean;

  /** Its directory, relative to the project root. */
  path: string;

  /** The directory of the nearest selected package that contains it, or `.` for the project. */
  parent: string;

  /** The directories of the packages directly inside it, relative to it. */
  children: string[];

  /** The selections its plan uses, after inheritance and its own overrides. */
  selections: Selections;

  /** For a plugin or theme of a site, the content directories PHPStan scans, relative to the package. */
  scanParents: string[];

  /** The directories the app around it generates inside it, relative to the package. */
  generated: string[];

  /** For a new frontend of a Wails app, the languages and UI frameworks its files use, which the project saves. */
  detected?: Pick<PackageOverrides, "languages" | "ui">;

  /**
   * The text domain and prefix the project saves for it. A package inside a plugin or theme takes that
   * plugin's or theme's instead, so it has none of its own.
   */
  names?: WordPressPackageSettings;
}

export interface PackageGraph {
  /** The nested packages, parents before their children. */
  packages: PackageNode[];

  /** The project's own direct children, relative to its root. */
  children: string[];
  diagnostics: Diagnostic[];
}

/**
 * Chooses the preset of a nested package that doesn't name one: a plugin or theme by where it sits in a
 * site or by its header, a Laravel, PHP, or Node.js package by its manifests, and otherwise the preset of the
 * package that contains it.
 */
function detectPreset(snapshot: Snapshot, path: string, parent: PresetId): PresetId {
  const kind = detectRootPackage(snapshot.within(path));

  if (!projects[parent].usesPackages) {
    return kind === undefined ? (detectPackagePreset(snapshot.within(path)) ?? parent) : `wordpress-${kind}`;
  }

  if (/(?:^|\/)themes\/[^/]+$/.test(path)) {
    return "wordpress-theme";
  }

  return /(?:^|\/)(?:plugins|mu-plugins)\/[^/]+$/.test(path) || kind !== "theme"
    ? "wordpress-plugin"
    : "wordpress-theme";
}

/** The languages Configra sets up in an app's frontend directory. */
const frontendLanguages: readonly LanguageId[] = ["javascript", "typescript", "css", "scss"];

/**
 * Returns what an app's frontend directory is set up with: the web frontend preset's languages, and the
 * languages and UI frameworks its files use.
 */
function frontendSelections(snapshot: Snapshot): Pick<PackageOverrides, "languages" | "ui"> {
  const found = discover(snapshot);
  const defaults = projects["web-frontend"].languages;

  return {
    languages: languageIds.filter(
      (id) => defaults.includes(id) || (frontendLanguages.includes(id) && found.languages.includes(id)),
    ),
    ...(found.ui.length > 0 ? { ui: found.ui } : {}),
  };
}

/**
 * Rebases a parent's exclusion onto a package inside it. A directory path anchored to the parent's root
 * applies only when it lies inside the package.
 */
function rebaseExclusion(entry: string, relative: string): string | undefined {
  if (!entry.endsWith("/") || !entry.slice(0, -1).includes("/")) {
    return entry;
  }

  return entry.startsWith(`${relative}/`) && entry !== `${relative}/` ? entry.slice(relative.length + 1) : undefined;
}

/**
 * Returns the tools a package inherits: the parent's tools that apply to its languages, plus the default
 * tools of a language the parent doesn't have.
 */
function inheritedTools(parent: Selections, languages: readonly LanguageId[], project: PresetId): ToolId[] {
  const added = languages.filter((language) => !parent.languages.includes(language));
  const defaults = defaultTools(added, project);

  return toolIds.filter((id) => {
    const { languages: needs, presets }: ToolDefinition = tools[id];

    if (presets !== undefined && !presets.includes(project)) {
      return false;
    }

    const applies = needs.length === 0 || needs.some((language) => languages.includes(language));

    return applies && (parent.tools.includes(id) || (needs.length > 0 && defaults.includes(id)));
  });
}

/**
 * Builds the selections of one package from its parent's and its own overrides, as a saved config the
 * normal validation reads.
 */
function packageConfig(
  root: Selections,
  parent: Selections,
  path: string,
  relative: string,
  project: PresetId,
  overrides: PackageOverrides,
  versions: { php?: string; wordpress?: string },
  repositories: readonly string[],
): { config: SavedConfig; rootOnly: ToolId[]; ownNames: boolean } {
  const preset = projects[project];

  // A site's selections are made for its plugins and themes. Elsewhere, a package with another preset
  // starts from that preset's defaults.
  const inherits = projects[parent.project].usesPackages || parent.project === project;
  const base: Pick<Selections, "languages" | "ui" | "standards" | "tools"> = inherits
    ? parent
    : {
        languages: preset.languages,
        ui: preset.ui,
        standards: Object.fromEntries(
          preset.languages.map((language) => [language, defaultStandard(language, preset.standard)]),
        ),
        tools: [
          ...new Set([
            ...defaultTools(preset.languages, project),
            ...parent.tools.filter((tool) => tools[tool].languages.length === 0),
          ]),
        ],
      };

  const languages = overrides.languages ?? base.languages;
  const standards: Partial<Record<LanguageId, StandardId>> = {};

  for (const language of languages) {
    standards[language] =
      overrides.standards?.[language] ?? base.standards[language] ?? defaultStandard(language, preset.standard);
  }

  const selected = overrides.tools ?? inheritedTools({ ...parent, ...base }, languages, project);
  const rootOnly = (overrides.tools ?? []).filter((tool) => tools[tool].rootOnly === true);
  const add = parent.exclusions.add.flatMap((entry) => rebaseExclusion(entry, relative) ?? []);
  const targetVersion = overrides.php?.targetVersion ?? versions.php ?? parent.php.targetVersion;
  const dialect = overrides.sql?.dialect ?? parent.sql.dialect;
  const phpstanLevel = overrides.php?.phpstanLevel ?? parent.php.phpstanLevel;
  const minimumVersion = overrides.wordpress?.minimumVersion ?? versions.wordpress ?? parent.wordpress.minimumVersion;

  // A package inside a plugin or theme is part of it, so it keeps that plugin's or theme's names.
  const inherited = inherits ? parent.wordpress.packages["."] : undefined;
  const names = root.wordpress.packages[path] ?? inherited;
  const scanRemoved = parent.php.scanDirectories.remove.map((entry) => posix.relative(relative, entry));

  const config: SavedConfig = {
    version: 1,
    project,
    languages,
    ui: overrides.ui ?? base.ui,
    standards,
    tools: selected.filter((tool) => tools[tool].rootOnly !== true),
    commitMessages: "off",
    exclusions: { add, remove: parent.exclusions.remove },
    repositories: repositories.map((path) => posix.relative(relative, path)),
    formatting: { ...parent.formatting, ...overrides.formatting },
    php: {
      ...(targetVersion ? { targetVersion } : {}),
      ...(phpstanLevel !== undefined ? { phpstanLevel } : {}),
      ...(scanRemoved.length > 0 ? { scanDirectories: { remove: scanRemoved } } : {}),
    },
    ...(overrides.xcode ? { xcode: overrides.xcode } : {}),
    ...(dialect ? { sql: { dialect } } : {}),
    wordpress: {
      ...(minimumVersion ? { minimumVersion } : {}),
      ...(preset.rootPackage && names ? { packages: { ".": names } } : {}),
    },
  };

  return {
    config,
    rootOnly,
    ownNames: preset.rootPackage !== undefined && (root.wordpress.packages[path] !== undefined || !inherited),
  };
}

/**
 * Returns the content directories PHPStan scans for a plugin or theme of a site, relative to it.
 */
function scanParentsOf(path: string): string[] {
  const base = /^(.*?)(?:plugins|mu-plugins|themes)\/[^/]+$/.exec(path)?.[1];

  if (base === undefined) {
    return [];
  }

  return ["mu-plugins", "plugins", "themes"].map((directory) => posix.relative(path, `${base}${directory}`));
}

/**
 * Adds a package's Python installer and environment: its own, then what its files say, then its parent's.
 * `fresh` is true for a package no earlier run set up.
 */
function withInheritedPython(
  selections: Selections,
  overrides: PackageOverrides,
  parent: Selections,
  relative: string,
  snapshot: Snapshot,
  fresh: boolean,
): Selections {
  const own = overrides.python ?? {};
  const installer =
    own.installer ??
    (own.environment !== undefined ? "pip" : suggestInstaller(snapshot, false)) ??
    parent.python.installer;
  const inherited = parent.python.environment;
  const environment = own.environment ?? (inherited === undefined ? undefined : posix.relative(relative, inherited));

  return withPythonInstaller(
    {
      ...selections,
      python: {
        ...(installer === undefined ? {} : { installer }),
        ...(environment === undefined ? {} : { environment }),
      },
    },
    snapshot,
    fresh,
  );
}

/**
 * Builds the graph of a nested layout from the project's selections. A package's saved conflict decisions
 * are the project's decisions for paths inside it. `planned` names the packages an earlier run set up, and
 * `original` is the project without what an unfinished run created, which tells the presets.
 */
export function buildGraph(
  root: Selections,
  snapshot: Snapshot,
  repositories: readonly string[],
  planned: ReadonlySet<string> = new Set(),
  original: Snapshot = snapshot,
): PackageGraph {
  const diagnostics: Diagnostic[] = [];
  const packages: PackageNode[] = [];
  const directories = root.packages.filter((path) => !isPackageFile(path)).sort();
  const inside = (path: string, parent: string) => parent === "." || path.startsWith(`${parent}/`);

  for (const path of directories) {
    const parentNode = [...packages].reverse().find((node) => inside(path, node.path));
    const parent = parentNode?.selections ?? root;
    const parentPath = parentNode?.path ?? ".";
    const relative = posix.relative(parentPath === "." ? "" : parentPath, path);
    const directory = snapshot.within(path);
    const { wails, generated } = nativeSettings(parent.project, snapshot.within(parentPath));
    const isFrontend = wails?.frontend === relative;
    const detected = isFrontend && !planned.has(path) ? frontendSelections(directory) : undefined;
    const overrides = { ...detected, ...root.overrides[path] };
    const found = overrides.project ?? detectPreset(original, path, parent.project);

    // A frontend whose files don't name a preset still runs in the app's browser window.
    const project =
      isFrontend && overrides.project === undefined && (found === "node" || found === parent.project)
        ? "web-frontend"
        : found;

    if (projects[project].usesPackages) {
      diagnostics.push({
        code: "SELECTION_PACKAGE_PRESET_UNSUPPORTED",
        severity: "error",
        path,
        message: `${path} can't use the ${project} preset, because a project that selects packages of its own can't be nested. Give it another preset under overrides, or set it up as its own project.`,
      });

      continue;
    }

    const composerPhp = composerPhpVersion(directory);
    const versions = projects[project].rootPackage
      ? declaredVersions(snapshot, path)
      : composerPhp !== undefined
        ? { php: composerPhp }
        : {};
    const nested = repositories.filter((repository) => inside(repository, path));
    const { config, rootOnly, ownNames } = packageConfig(
      root,
      parent,
      path,
      relative,
      project,
      overrides,
      versions,
      nested,
    );

    for (const tool of rootOnly) {
      diagnostics.push({
        code: "SELECTION_PACKAGE_TOOL_ROOT_ONLY",
        severity: "warning",
        path,
        message: `${path} lists ${tool}, which only the project root sets up, so Configra leaves it out of the package.`,
      });
    }

    const normalized = normalizeSelections({}, config, project);

    diagnostics.push(
      ...normalized.diagnostics.map((diagnostic) => ({
        ...diagnostic,
        path,
        message: `In ${path}: ${diagnostic.message}`,
      })),
    );

    if (!normalized.selections) {
      continue;
    }

    // Decisions are saved with the project, keyed by paths from its root.
    const decisions = Object.fromEntries(
      Object.entries(root.decisions).flatMap(([id, decision]) =>
        id.startsWith(`${path}/`) ? [[id.slice(path.length + 1), decision]] : [],
      ),
    );

    const filled = withDetectedDefaults({ ...normalized.selections, decisions }, directory);

    const names = ownNames ? filled.selections.wordpress.packages["."] : undefined;

    diagnostics.push(...filled.diagnostics.map((diagnostic) => ({ ...diagnostic, path })));
    packages.push({
      id: root.workspaces[path] ?? path,
      workspace: root.workspaces[path] !== undefined,
      path,
      parent: parentPath,
      children: [],
      selections: withSqlDialect(
        withXcodeScheme(
          withInheritedPython(filled.selections, overrides, parent, relative, directory, !planned.has(path)),
          directory,
        ),
        directory,
      ),
      scanParents: projects[root.project].usesPackages ? scanParentsOf(path) : [],
      generated: generated.flatMap((entry) =>
        entry.startsWith(`${relative}/`) ? [entry.slice(relative.length + 1)] : [],
      ),
      ...(detected ? { detected } : {}),
      ...(names ? { names } : {}),
    });
    parentNode?.children.push(relative);
  }

  return {
    packages,
    children: packages.filter((node) => node.parent === ".").map((node) => node.path),
    diagnostics,
  };
}
