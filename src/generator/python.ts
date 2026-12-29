/**
 * What a directory says about its Python setup: who installs its packages, where its tools are configured,
 * and which Python and Django settings it names. Everything comes from committed files except the virtual
 * environment, which only an install and a first setup look for.
 */

import { basename, posix } from "node:path";
import { environmentNames } from "../constants.js";
import type { JsonValue, PresetId, PythonInstaller, PythonSettings, Selections } from "../contracts.js";
import { pythonTools } from "../components/tools/python/shared.js";
import { developmentRequirements, requirementLines, requirementName } from "../platform/package-managers/python.js";
import type { Snapshot } from "../platform/filesystem.js";
import { getAt } from "./edits.js";
import { parseToml } from "./toml.js";

/** The Python version a project that names none is set up for. */
const defaultPythonVersion = "3.12";

/** The files another installer, or pip on its own, works from. */
const otherInstallerFiles = ["poetry.lock", "pdm.lock", "Pipfile", "setup.py", "setup.cfg", "environment.yml"];

/**
 * Reads a TOML file, returning an empty object when it's missing or invalid. The planner reports an invalid
 * file when it has something to change in it.
 */
function readToml(snapshot: Snapshot, path: string): JsonValue {
  return parseToml(snapshot.read(path) ?? "") ?? {};
}

/**
 * Returns whether the directory's committed files say that uv manages the project.
 */
function usesUv(snapshot: Snapshot): boolean {
  return snapshot.exists("uv.lock") || getAt(readToml(snapshot, "pyproject.toml"), ["tool", "uv"]) !== undefined;
}

/**
 * Returns whether the directory shows any sign of another installation workflow: its files, or a virtual
 * environment that uv's lockfile doesn't explain.
 */
function usesAnotherInstaller(snapshot: Snapshot): boolean {
  return (
    otherInstallerFiles.some((path) => snapshot.exists(path)) ||
    snapshot.list(".").some(({ name }) => /^(?:requirements|dev-requirements).*\.(?:txt|in)$/.test(name)) ||
    snapshot.isDirectory("requirements") ||
    ["poetry", "pdm", "hatch"].some(
      (tool) => getAt(readToml(snapshot, "pyproject.toml"), ["tool", tool]) !== undefined,
    ) ||
    environmentNames.some((name) => snapshot.list(name).some((entry) => entry.name === "pyvenv.cfg"))
  );
}

/**
 * Chooses the installer for a directory that names none: uv when it already uses it, and uv for a fresh
 * setup with no sign of another workflow. Otherwise the choice is the project's.
 */
export function suggestInstaller(snapshot: Snapshot, fresh: boolean): PythonInstaller | undefined {
  return usesUv(snapshot) || (fresh && !usesAnotherInstaller(snapshot)) ? "uv" : undefined;
}

/**
 * Fills in the Python installer the selections leave unset. A selected virtual environment means pip.
 * `fresh` is false when an earlier run already set up the Python tools without one, so a later run doesn't
 * choose differently on a machine that has no virtual environment yet.
 */
export function withPythonInstaller(selections: Selections, snapshot: Snapshot, fresh: boolean): Selections {
  const { installer, environment } = selections.python;

  if (installer !== undefined || !selections.tools.some((tool) => pythonTools.includes(tool))) {
    return selections;
  }

  const chosen = environment !== undefined ? "pip" : suggestInstaller(snapshot, fresh);

  return chosen === undefined ? selections : { ...selections, python: { ...selections.python, installer: chosen } };
}

/**
 * Finds where the project configures Ruff, in the order Ruff itself looks.
 */
function ruffConfig(snapshot: Snapshot): PythonSettings["ruffConfig"] {
  const standalone = [".ruff.toml", "ruff.toml"].find((path) => snapshot.exists(path));

  if (standalone === undefined && getAt(readToml(snapshot, "pyproject.toml"), ["tool", "ruff"]) !== undefined) {
    return { path: "pyproject.toml", table: ["tool", "ruff"] };
  }

  return { path: standalone ?? "ruff.toml", table: [] };
}

/**
 * Finds where the project configures mypy, in the order mypy itself looks, and whether that names what to
 * check.
 */
function mypyConfig(snapshot: Snapshot): PythonSettings["mypyConfig"] {
  const scope = /^(?:files|packages|modules)\s*=/m;
  const standalone = ["mypy.ini", ".mypy.ini"].find((path) => snapshot.exists(path));

  if (standalone !== undefined) {
    return { path: standalone, namesFiles: scope.test(snapshot.read(standalone) ?? "") };
  }

  const table = getAt(readToml(snapshot, "pyproject.toml"), ["tool", "mypy"]);

  if (table !== null && typeof table === "object") {
    return { path: "pyproject.toml", namesFiles: ["files", "packages", "modules"].some((key) => key in table) };
  }

  const section = /^\[mypy\][^[]*/m.exec(snapshot.read("setup.cfg") ?? "")?.[0];

  return section === undefined ? undefined : { path: "setup.cfg", namesFiles: scope.test(section) };
}

/**
 * Finds `manage.py`, in the directory or one level below it.
 */
function managePath(snapshot: Snapshot): string | undefined {
  return [
    "manage.py",
    ...snapshot
      .list(".")
      .filter((entry) => entry.directory && /^[A-Za-z]/.test(entry.name) && entry.name !== "node_modules")
      .map((entry) => `${entry.name}/manage.py`),
  ].find((path) => snapshot.exists(path) && /DJANGO_SETTINGS_MODULE/.test(snapshot.read(path) ?? ""));
}

/**
 * Returns the lowest Python version the project names, such as `3.12`, from `requires-python` or
 * `.python-version`.
 */
function namedVersion(snapshot: Snapshot, pyproject: JsonValue): string | undefined {
  const requires = getAt(pyproject, ["project", "requires-python"]);

  return (
    /(?:>=|==|~=)\s*(3\.\d+)/.exec(typeof requires === "string" ? requires : "")?.[1] ??
    /^\s*(?:cpython-)?(3\.\d+)/.exec(snapshot.read(".python-version") ?? "")?.[1]
  );
}

/**
 * Makes a project name uv accepts from the directory's.
 */
function projectName(root: string): string {
  return (
    basename(root)
      .toLowerCase()
      .replaceAll(/[^a-z0-9._-]+/g, "-")
      .replaceAll(/^[^a-z0-9]+|[^a-z0-9]+$/g, "") || "project"
  );
}

/**
 * Lists the names of the packages in a TOML list of requirements.
 */
function requirementNames(list: JsonValue | undefined): string[] {
  return Array.isArray(list)
    ? list.flatMap((item) => (typeof item === "string" ? (requirementName(item) ?? []) : []))
    : [];
}

/**
 * Lists the dependency groups a development setup installs: `dev`, uv's default groups, and the groups those
 * include.
 */
function developmentGroups(pyproject: JsonValue): Set<string> {
  const defaults = getAt(pyproject, ["tool", "uv", "default-groups"]);
  const groups = getAt(pyproject, ["dependency-groups"]);
  const every = groups !== null && typeof groups === "object" ? Object.keys(groups) : [];
  const found = new Set<string>(["dev"]);

  for (const name of defaults === "all" ? every : Array.isArray(defaults) ? defaults : []) {
    found.add(String(name));
  }

  // A set visits what's added to it while it's read, so this follows an included group's own includes.
  for (const name of found) {
    const items = getAt(pyproject, ["dependency-groups", name]);

    for (const item of Array.isArray(items) ? items : []) {
      const included = getAt(item, ["include-group"]);

      if (typeof included === "string") {
        found.add(included);
      }
    }
  }

  return found;
}

/**
 * Lists a requirements file's lines with those of the files it includes, except the lines of `own`.
 */
function includedRequirements(snapshot: Snapshot, files: readonly string[], own: string): string[] {
  const found = new Set(files);
  const lines: string[] = [];

  for (const file of found) {
    for (const line of requirementLines(snapshot.read(file) ?? "")) {
      const included = /^(?:-r|--requirement)[\s=]*(\S+)$/.exec(line)?.[1];
      const path = included === undefined ? undefined : posix.join(posix.dirname(file), included);

      if (path !== undefined && !path.startsWith("../")) {
        found.add(path);
      } else if (file !== own) {
        lines.push(line);
      }
    }
  }

  return lines;
}

/**
 * Lists the packages the project declares itself outside the list Configra adds to, split by whether a
 * development setup installs them.
 */
function declaredPackages(
  snapshot: Snapshot,
  pyproject: JsonValue,
  requirements: readonly string[],
  own: string,
): Pick<PythonSettings, "declared" | "declaredElsewhere"> {
  const installed = developmentGroups(pyproject);
  const groups = getAt(pyproject, ["dependency-groups"]);
  const extras = getAt(pyproject, ["project", "optional-dependencies"]);
  const entries = (table: JsonValue | undefined) =>
    table !== null && typeof table === "object" && !Array.isArray(table) ? Object.entries(table) : [];
  const other = entries(groups).filter(([name]) => name !== "dev");

  return {
    declared: [
      ...requirementNames(getAt(pyproject, ["project", "dependencies"])),
      ...requirementNames(getAt(pyproject, ["tool", "uv", "dev-dependencies"])),
      ...other.filter(([name]) => installed.has(name)).flatMap(([, list]) => requirementNames(list)),
      ...requirementNames(includedRequirements(snapshot, requirements, own)),
    ],
    declaredElsewhere: [...other.filter(([name]) => !installed.has(name)), ...entries(extras)].flatMap(([, list]) =>
      requirementNames(list),
    ),
  };
}

/**
 * Resolves a directory's Python setup for its selections.
 */
export function pythonSettings(selections: Selections, snapshot: Snapshot): PythonSettings {
  const { installer, environment } = selections.python;
  const pyproject = readToml(snapshot, "pyproject.toml");
  const requirementsFile = developmentRequirements((path) => snapshot.exists(path));
  const runtime = snapshot.exists("requirements.txt") ? ["requirements.txt"] : [];
  const dependencies = getAt(pyproject, ["project", "dependencies"]);
  const manage = managePath(snapshot);

  const version = namedVersion(snapshot, pyproject);
  const mypy = mypyConfig(snapshot);

  const settingsModule =
    manage === undefined
      ? undefined
      : /DJANGO_SETTINGS_MODULE["']\s*,\s*["']([\w.]+)["']/.exec(snapshot.read(manage) ?? "")?.[1];

  return {
    ...(installer === undefined ? {} : { installer }),

    // uv fills its own environment, so only pip has one to select.
    ...(environment === undefined || installer === "uv" ? {} : { environment }),
    requirementsFile,
    requirements: [...runtime, requirementsFile],
    installsProject: runtime.length === 0 && Array.isArray(dependencies) && dependencies.length > 0,
    ...declaredPackages(snapshot, pyproject, [...runtime, requirementsFile], requirementsFile),
    hasProjectTable: getAt(pyproject, ["project"]) !== undefined,
    projectName: projectName(snapshot.root),
    version: version ?? defaultPythonVersion,
    namesVersion: version !== undefined,
    ruffConfig: ruffConfig(snapshot),
    ...(mypy === undefined ? {} : { mypyConfig: mypy }),
    ...(manage === undefined ? {} : { manage }),
    ...(settingsModule === undefined ? {} : { djangoSettings: settingsModule }),
  };
}

/**
 * Returns the Python preset a directory's files name: Django for one with a `manage.py` that names Django
 * settings, and Python for one with a project file of its own.
 */
export function detectPythonPreset(snapshot: Snapshot): PresetId | undefined {
  if (/DJANGO_SETTINGS_MODULE/.test(snapshot.read("manage.py") ?? "")) {
    return "django";
  }

  return ["pyproject.toml", "setup.py", "Pipfile"].some((path) => snapshot.exists(path)) ? "python" : undefined;
}
