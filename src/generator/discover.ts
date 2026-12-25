import { basename, join } from "node:path";
import semver from "semver";
import { tools as registry } from "../components/registry.js";
import { composerTools } from "../components/tools/php/shared.js";
import type { ToolDefinition } from "../components/tools/types.js";
import { minimums, tauriDirectory } from "../constants.js";
import type {
  DiscoveryReport,
  LanguageId,
  Prerequisite,
  PresetId,
  PythonInstaller,
  ToolId,
  UiId,
} from "../contracts.js";
import { toProjectPath, unsupportedPathCharacter, type Snapshot } from "../platform/filesystem.js";
import { isGitBoundary } from "../platform/git.js";
import type { EnvironmentVersions } from "../platform/package-managers/python.js";
import { probeVersion, type ProcessRunner } from "../platform/process.js";
import { detectRootPackage } from "./headers.js";
import type { ProjectReader } from "../platform/project.js";
import { languageIds } from "../ids.js";
import { readJson } from "../platform/json.js";
import { detectAppPreset, wailsFrontend } from "./native.js";
import { detectPythonPreset } from "./python.js";
import { isMacApp } from "./xcode.js";
import { matchWorkspaces, type Workspace } from "./workspaces.js";

/** Directories the scanner never enters. Recursive checks treat them as out of scope too. */
export const skippedDirectories = new Set([
  ".git",
  ".cache",
  ".configra",
  "node_modules",
  "vendor",
  "bower_components",
  "build",
  "dist",
  "coverage",
  "wp-admin",
  "wp-includes",
  "uploads",
  ".venv",
  "venv",
  ".build",
  "DerivedData",
  "__pycache__",
  "site-packages",
  ".tox",
  ".nox",
]);

const maxDepth = 6;
const maxEntries = 20_000;

const languageByExtension: Record<string, LanguageId> = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "typescript",
  css: "css",
  scss: "scss",
  php: "php",
  py: "python",
  pyi: "python",
  go: "go",
  rs: "rust",
  swift: "swift",
};

const typeDependentExtensions = new Set(["js", "jsx", "ts", "tsx"]);

/** The files that mark a directory as a package of its own, which the nested layout can set up. */
const manifestNames = new Set([
  "package.json",
  "composer.json",
  "pyproject.toml",
  "setup.py",
  "manage.py",
  "go.mod",
  "Cargo.toml",
]);

/**
 * What a bounded project scan found.
 */
interface Scan {
  extensions: Set<string>;

  /** Project-relative paths of nested Git repositories, which the scan doesn't enter. */
  repositories: string[];

  /** Project-relative paths of scripts whose module system follows the root `package.json#type`. */
  typeDependent: string[];

  /** Project-relative paths of the directories below the root that hold a manifest of their own. */
  manifests: string[];

  /** The ones among them that hold a `package.json`. */
  npmManifests: string[];

  /** Project-relative paths of every directory below the root that the scan read. */
  directories: string[];
}

/**
 * Walks the project within fixed bounds and collects the file extensions it finds.
 */
function scanProject(root: string, reader: ProjectReader): Scan {
  const found = new Set<string>();
  const typeDependent: string[] = [];
  const repositories: string[] = [];
  const manifests = new Set<string>();
  const npmManifests = new Set<string>();
  const directories: string[] = [];
  const queue: Array<{ path: string; depth: number }> = [{ path: root, depth: 0 }];
  let seen = 0;

  while (queue.length > 0 && seen < maxEntries) {
    const current = queue.shift() as { path: string; depth: number };

    const entries = reader.list(current.path);

    // A virtual environment can have any name, and so can a cache, such as the one Cargo builds into.
    if (entries.some((entry) => entry.name === "pyvenv.cfg" || entry.name === "CACHEDIR.TAG")) {
      continue;
    }

    if (current.depth > 0) {
      directories.push(toProjectPath(root, current.path));
    }

    for (const entry of entries) {
      seen += 1;

      if (entry.symlink) {
        continue;
      }

      const absolute = join(current.path, entry.name);

      if (entry.directory) {
        if (skippedDirectories.has(entry.name)) {
          continue;
        }

        // An Xcode project is a directory too, and belongs to the one around it.
        if (entry.name.endsWith(".xcodeproj")) {
          if (current.depth > 0) {
            manifests.add(toProjectPath(root, current.path));
          }

          continue;
        }

        if (isGitBoundary(absolute, reader)) {
          repositories.push(toProjectPath(root, absolute));
        } else if (current.depth < maxDepth) {
          queue.push({ path: absolute, depth: current.depth + 1 });
        }

        continue;
      }

      // A Tauri app's crate is part of the app, which the directory above it holds.
      const isAppCrate = entry.name === "Cargo.toml" && basename(current.path) === tauriDirectory;

      if (manifestNames.has(entry.name) && current.depth > 0 && !isAppCrate) {
        manifests.add(toProjectPath(root, current.path));

        if (entry.name === "package.json") {
          npmManifests.add(toProjectPath(root, current.path));
        }
      }

      if (entry.name.endsWith(".d.ts") || /\.min\.(js|css)$/.test(entry.name)) {
        continue;
      }

      const extension = entry.name.includes(".") ? entry.name.slice(entry.name.lastIndexOf(".") + 1) : "";

      found.add(extension);

      if (typeDependentExtensions.has(extension)) {
        typeDependent.push(toProjectPath(root, absolute));
      }
    }
  }

  // A script's module system follows the nearest package.json, so one in a nested package isn't the root's.
  const inNested = (path: string) => [...npmManifests].some((directory) => path.startsWith(`${directory}/`));

  return {
    extensions: found,
    typeDependent: typeDependent.filter((path) => !inNested(path)),
    repositories: repositories.sort(),
    manifests: [...manifests].filter((path) => unsupportedPathCharacter(path) === undefined).sort(),
    npmManifests: [...npmManifests].sort(),
    directories,
  };
}

/**
 * Detects whether the target is a full WordPress checkout, a `wp-content` project, a single plugin or
 * theme, or none of them, and lists plugin and theme directories a site could check. Suggestions never
 * select anything on their own.
 */
function detectWordPress(snapshot: Snapshot): DiscoveryReport["wordpress"] {
  const hasCore = snapshot.isDirectory("wp-includes") || snapshot.exists("wp-config.php");
  const hasContentRoot = snapshot.isDirectory("plugins") || snapshot.isDirectory("themes");

  const kind: DiscoveryReport["wordpress"]["kind"] =
    hasCore && hasContentRoot ? "ambiguous" : hasCore ? "site" : hasContentRoot ? "wp-content" : "none";

  if (kind === "none") {
    return { kind: detectRootPackage(snapshot) ?? kind, candidates: [], links: [] };
  }

  const base = kind === "wp-content" ? "" : "wp-content/";

  return { kind, candidates: wordpressCandidates(snapshot, base), links: wordpressLinks(snapshot, base) };
}

/**
 * Lists the plugins, must-use plugins, and themes under a content directory that are symbolic links,
 * which the checks don't follow.
 */
function wordpressLinks(snapshot: Snapshot, base: string): string[] {
  return ["plugins", "mu-plugins", "themes"].flatMap((parent) =>
    snapshot
      .list(`${base}${parent}`)
      .filter((entry) => entry.symlink && !entry.name.startsWith("."))
      .map((entry) => `${base}${parent}/${entry.name}`),
  );
}

/**
 * Lists the plugin, must-use plugin, and theme directories under a content directory, such as
 * `wp-content/` in a full site or the root of a `wp-content` project. Single-file must-use plugins are
 * listed by file.
 */
export function wordpressCandidates(snapshot: Snapshot, base: string): string[] {
  const candidates: string[] = [];

  for (const parent of ["plugins", "mu-plugins", "themes"]) {
    const directory = `${base}${parent}`;

    for (const entry of snapshot.list(directory)) {
      const path = `${directory}/${entry.name}`;

      if (entry.symlink || entry.name.startsWith(".")) {
        continue;
      }

      if (entry.directory && !isGitBoundary(join(snapshot.root, path), snapshot.reader)) {
        candidates.push(path);
      } else if (!entry.directory && parent === "mu-plugins" && entry.name.endsWith(".php")) {
        candidates.push(path);
      }
    }
  }

  return candidates;
}

/**
 * Detects the JavaScript package managers whose lockfiles or `packageManager` field the project uses.
 */
export function detectPackageManagers(snapshot: Snapshot): string[] {
  const managers = new Set<string>();

  const lockfiles: Array<[string, string]> = [
    ["package-lock.json", "npm"],
    ["npm-shrinkwrap.json", "npm"],
    ["yarn.lock", "yarn"],
    ["pnpm-lock.yaml", "pnpm"],
    ["bun.lock", "bun"],
    ["bun.lockb", "bun"],
  ];

  for (const [file, manager] of lockfiles) {
    if (snapshot.exists(file)) {
      managers.add(manager);
    }
  }

  const manifest = readJson(snapshot, "package.json");
  const declared = typeof manifest?.packageManager === "string" ? manifest.packageManager.split("@")[0] : undefined;

  if (declared) {
    managers.add(declared);
  }

  return [...managers].sort();
}

/**
 * Returns the JavaScript package managers other than npm that the project uses.
 */
export function unsupportedPackageManagers(packageManagers: readonly string[]): string[] {
  return packageManagers.filter((manager) => manager !== "npm");
}

const scans = new WeakMap<Snapshot, Scan>();

/**
 * Scans the project once per snapshot.
 */
function projectScan(snapshot: Snapshot): Scan {
  let scan = scans.get(snapshot);

  if (!scan) {
    scan = scanProject(snapshot.root, snapshot.reader);
    scans.set(snapshot, scan);
  }

  return scan;
}

/**
 * Lists the npm workspaces the project's root `package.json` registers. Patterns with wildcards find the
 * directories the bounded project scan reaches.
 */
export function registeredWorkspaces(snapshot: Snapshot): Workspace[] {
  return matchWorkspaces(readJson(snapshot, "package.json"), projectScan(snapshot).npmManifests, (path) =>
    snapshot.exists(`${path}/package.json`) ? (readJson(snapshot, `${path}/package.json`) ?? {}) : undefined,
  );
}

/**
 * Lists the directories that the project's workspace patterns cover and that hold no `package.json`. Each one
 * becomes a workspace once the nested layout adds a `package.json` to it.
 */
export function unregisteredWorkspaces(snapshot: Snapshot): Workspace[] {
  return matchWorkspaces(readJson(snapshot, "package.json"), projectScan(snapshot).directories, (path) =>
    snapshot.isDirectory(path) && !snapshot.exists(`${path}/package.json`) ? {} : undefined,
  );
}

/**
 * Lists the directories a preset gives their own tooling unless the selections say otherwise: the frontend
 * of a Wails app. An npm workspace goes by the name the project registers it under.
 */
export function suggestedPackages(project: PresetId, snapshot: Snapshot): string[] {
  const frontend = project === "wails" ? wailsFrontend(snapshot) : undefined;

  if (
    frontend === undefined ||
    snapshot.entry(frontend).kind !== "directory" ||
    isGitBoundary(join(snapshot.root, frontend), snapshot.reader)
  ) {
    return [];
  }

  return [registeredWorkspaces(snapshot).find(({ path }) => path === frontend)?.name ?? frontend];
}

/**
 * Returns whether the project has script files whose module system follows `package.json#type`. Files
 * such as `.mjs` and `.cjs` declare their own module system, so a new manifest can't change how they run.
 * Paths an interrupted Configra run wrote are ignored, so a retry plans the same module type.
 */
export function hasTypeDependentScripts(snapshot: Snapshot, ignored: ReadonlySet<string> = new Set()): boolean {
  return projectScan(snapshot).typeDependent.some((path) => !ignored.has(path));
}

/**
 * Returns whether the directory's `package.json` depends on an npm package.
 */
function dependsOn(snapshot: Snapshot, name: string): boolean {
  const manifest = readJson(snapshot, "package.json");

  return [manifest?.dependencies, manifest?.devDependencies].some(
    (dependencies) => dependencies !== null && typeof dependencies === "object" && name in dependencies,
  );
}

/**
 * Returns the preset a directory's manifests name: Tauri or Wails for an app built with it, the macOS one
 * for an Xcode project that builds for it, Laravel for an
 * application that requires the framework, Next.js for one that depends on it, a web frontend for one whose page
 * Vite serves, Django for one with its `manage.py`, the preset of a language for a directory with only that
 * language's manifest, and none when they don't settle it.
 */
export function detectPackagePreset(snapshot: Snapshot): PresetId | undefined {
  const app = detectAppPreset(snapshot);

  // An app's frontend is usually a Vite project, and its Go or Rust manifest is the app's too.
  if (app !== undefined) {
    return app;
  }

  if (isMacApp(snapshot)) {
    return "macos-app";
  }

  const requires = readJson(snapshot, "composer.json")?.require;

  if (requires !== null && typeof requires === "object" && "laravel/framework" in requires) {
    return "laravel";
  }

  if (dependsOn(snapshot, "next")) {
    return "nextjs";
  }

  // Vite also builds libraries and runs tests. With an index.html at the root, it serves an app.
  if (dependsOn(snapshot, "vite") && snapshot.exists("index.html")) {
    return "web-frontend";
  }

  const python = detectPythonPreset(snapshot);

  // A Django project often has a package.json for its frontend, and its manage.py settles the preset.
  if (python === "django") {
    return python;
  }

  const named: PresetId[] = [
    ...(snapshot.exists("composer.json") ? (["php"] as const) : []),
    ...(snapshot.exists("package.json") ? (["node"] as const) : []),
    ...(python === undefined ? [] : [python]),
    ...(snapshot.exists("go.mod") ? (["go"] as const) : []),
    ...(snapshot.exists("Cargo.toml") ? (["rust"] as const) : []),
  ];

  return named.length === 1 ? named[0] : undefined;
}

/**
 * Returns the preset to suggest for the target.
 */
function suggestedPreset(snapshot: Snapshot, kind: DiscoveryReport["wordpress"]["kind"]): PresetId {
  if (kind === "plugin" || kind === "theme") {
    return `wordpress-${kind}`;
  }

  return kind === "none" ? (detectPackagePreset(snapshot) ?? "node") : "wordpress-site";
}

/**
 * Builds the advisory discovery report. It never executes project configuration or scripts.
 */
export function discover(snapshot: Snapshot): DiscoveryReport {
  const { extensions } = projectScan(snapshot);
  const languages = [
    ...new Set([...extensions].map((extension) => languageByExtension[extension]).filter(Boolean)),
  ] as LanguageId[];
  const manifest = readJson(snapshot, "package.json");

  const dependencies = {
    ...(manifest?.dependencies as Record<string, unknown> | undefined),
    ...(manifest?.devDependencies as Record<string, unknown> | undefined),
    ...(manifest?.peerDependencies as Record<string, unknown> | undefined),
  };

  const ui: UiId[] = [
    ...("react" in dependencies || extensions.has("jsx") || extensions.has("tsx") ? (["react"] as const) : []),
    ...("vue" in dependencies || extensions.has("vue") ? (["vue"] as const) : []),
  ];

  const wordpress = detectWordPress(snapshot);

  return {
    project: suggestedPreset(snapshot, wordpress.kind),
    wordpress,
    packages: projectScan(snapshot).manifests,
    workspaces: registeredWorkspaces(snapshot),
    repositories: projectScan(snapshot).repositories,
    languages: languageIds.filter((language) => languages.includes(language)),
    ui,
    packageManagers: detectPackageManagers(snapshot),
  };
}

/**
 * What one directory that runs Python tools has: its installer and its virtual environment's versions.
 */
export interface PythonSetup extends EnvironmentVersions {
  installer?: PythonInstaller;
}

/**
 * Returns the lowest version the directories have, or null when one of them has none.
 */
function lowestVersion(found: readonly (string | null)[]): string | null {
  return found.includes(null)
    ? null
    : ([...found].sort((a, b) => semver.compareLoose(semver.coerce(a) ?? "0.0.0", semver.coerce(b) ?? "0.0.0"))[0] ??
        null);
}

/**
 * Checks the executables the generated checks and requested phases need. `minimumPhp` is the lowest PHP the
 * presets' own tools run on, when that's higher than Configra's minimum, and `python` lists the setups that
 * run Python tools.
 */
export function checkPrerequisites(
  tools: readonly ToolId[],
  runner: ProcessRunner,
  cwd: string,
  minimumPhp: string = minimums.php,
  nodeVersion: string = process.versions.node,
  python: readonly PythonSetup[] = [],
): Prerequisite[] {
  const usesComposer = tools.some((tool) => composerTools.includes(tool));
  const usesPhp = usesComposer || tools.includes("php-lint");

  const entries: Array<{ name: string; minimum?: string; found: string | null; neededFor: string[] }> = [
    { name: "node", minimum: minimums.node, found: nodeVersion, neededFor: ["generated checks", "Configra"] },
    {
      name: "npm",
      minimum: minimums.npm,
      found: probeVersion(runner, "npm", ["--version"], cwd),
      neededFor: ["dependency installation", "generated checks"],
    },
    {
      name: "git",
      minimum: minimums.git,
      found: probeVersion(runner, "git", ["--version"], cwd),
      neededFor: ["Git hooks"],
    },
  ];

  if (usesPhp) {
    entries.push({
      name: "php",
      minimum: minimumPhp,
      found: probeVersion(runner, "php", ["-r", "echo PHP_VERSION;"], cwd),
      neededFor: ["PHP checks"],
    });
  }

  if (usesComposer) {
    entries.push({
      name: "composer",
      minimum: minimums.composer,
      found: probeVersion(runner, "composer", ["--version", "--no-ansi"], cwd),
      neededFor: ["PHP tool installation"],
    });
  }

  if (python.some((setup) => setup.installer === "uv")) {
    entries.push({
      name: "uv",
      minimum: minimums.uv,
      found: probeVersion(runner, "uv", ["--version"], cwd),
      neededFor: ["Python tool installation"],
    });
  }

  // uv brings a Python of its own, and the other setups run on the one in their virtual environment.
  const interpreted = python.filter((setup) => setup.installer !== "uv");

  if (interpreted.length > 0) {
    entries.push({
      name: "python",
      minimum: minimums.python,
      found: lowestVersion(interpreted.map(({ python: version }) => version)),
      neededFor: ["Python checks"],
    });

    const installing = interpreted.filter((setup) => setup.installer === "pip");

    if (installing.length > 0) {
      entries.push({
        name: "pip",
        found: lowestVersion(installing.map(({ pip }) => pip)),
        neededFor: ["Python tool installation"],
      });
    }
  }

  // Programs Configra never installs, which the tools that call them declare.
  for (const definition of tools.map((id): ToolDefinition => registry[id])) {
    for (const { name, executable = name, args, minimum, neededFor } of definition.prerequisites ?? []) {
      const known = entries.find((entry) => entry.name === name);

      if (known) {
        known.neededFor.push(neededFor);

        continue;
      }

      entries.push({
        name,
        ...(minimum !== undefined ? { minimum } : {}),
        found: probeVersion(runner, executable, args, cwd),
        neededFor: [neededFor],
      });
    }
  }

  return entries.map((entry) => {
    const coerced = entry.found ? semver.coerce(entry.found) : null;
    const { minimum } = entry;
    const supported =
      minimum === undefined || (coerced !== null && semver.gte(coerced, semver.coerce(minimum) ?? "0.0.0"));

    return {
      name: entry.name,
      required: minimum === undefined ? "any version" : `>=${minimum}`,
      found: entry.found,
      status: entry.found === null ? "missing" : supported ? "ok" : "unsupported",
      neededFor: entry.neededFor,
    };
  });
}
