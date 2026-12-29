/**
 * The Python installers Configra runs, the requirements they read, and the virtual environments they fill.
 */

import { dirname, join, relative, sep } from "node:path";
import { environmentNames } from "../../constants.js";
import type { CommandSpec } from "../../contracts.js";
import { diskReader, type ProjectReader } from "../project.js";

/** The development requirements files Configra looks for, in the order it prefers them. */
const requirementsFiles = [
  "requirements-dev",
  "dev-requirements",
  "requirements_dev",
  "requirements/dev",
  "requirements/development",
  "requirements/local",
].flatMap((name) => [`${name}.in`, `${name}.txt`]);

/**
 * Returns the package a requirement such as `django-stubs[compatible-mypy]>=6,<7` names, in its normalized
 * form, or undefined for a line that names none, such as `-r base.txt`.
 */
export function requirementName(requirement: string): string | undefined {
  return /^[A-Za-z0-9](?:[\w.-]*[A-Za-z0-9])?/
    .exec(requirement.trim())?.[0]
    .replaceAll(/[-_.]+/g, "-")
    .toLowerCase();
}

/**
 * Lists the requirements in a requirements file, without comments and options.
 */
export function requirementLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/(?:^|\s)#.*$/, "").trim())
    .filter((line) => line !== "");
}

/**
 * Returns the development requirements file the project has, or the one Configra creates.
 */
export function developmentRequirements(exists: (path: string) => boolean): string {
  return requirementsFiles.find(exists) ?? "requirements-dev.txt";
}

/**
 * Returns the Python interpreter of a virtual environment, relative to the same directory as the environment.
 */
export function environmentPython(environment: string, platform: NodeJS.Platform = process.platform): string {
  return `${environment}/${platform === "win32" ? "Scripts/python.exe" : "bin/python"}`;
}

/**
 * Finds the virtual environment of a directory: the selected one, then `.venv` or `venv` there or in a
 * directory above it up to the repository's root, and then the activated one. The path is relative to the
 * directory, or absolute for an activated environment outside it.
 */
export function findEnvironment(
  directory: string,
  selected: string | undefined,
  reader: ProjectReader = diskReader,
  activated: string | undefined = process.env.VIRTUAL_ENV,
): string | undefined {
  const holds = (path: string) => reader.readFile(join(path, "pyvenv.cfg")) !== undefined;

  if (selected !== undefined) {
    return holds(join(directory, selected)) ? selected : undefined;
  }

  for (let current = directory; ; current = dirname(current)) {
    const name = environmentNames.find((candidate) => holds(join(current, candidate)));

    if (name !== undefined) {
      return relative(directory, join(current, name)).split(sep).join("/");
    }

    if (reader.entry(join(current, ".git")).kind !== "missing" || dirname(current) === current) {
      break;
    }
  }

  return activated !== undefined && activated !== "" && holds(activated) ? activated.split(sep).join("/") : undefined;
}

/**
 * The Python and pip versions of a virtual environment, or null for one it doesn't have.
 */
export interface EnvironmentVersions {
  python: string | null;
  pip: string | null;
}

/**
 * Reads the Python and pip versions of a virtual environment from its files. It doesn't start the interpreter,
 * because the environment sits in the project, and a dry run starts no program from there.
 */
export function environmentVersions(environment: string, reader: ProjectReader = diskReader): EnvironmentVersions {
  const settings = reader.readFile(join(environment, "pyvenv.cfg")) ?? "";

  // Windows keeps the packages in `Lib/site-packages`, and other systems in `lib/python3.12/site-packages`.
  const versioned = reader.list(join(environment, "lib")).map(({ name }) => join(environment, "lib", name));
  const packages = [join(environment, "Lib"), ...versioned].flatMap((path) => reader.list(join(path, "site-packages")));
  const pip = packages.flatMap(({ name }) => /^pip-(\d.*)\.dist-info$/.exec(name)?.[1] ?? [])[0];

  return {
    python: /^version(?:_info)?\s*=\s*(\d+\.\d+(?:\.\d+)?)/m.exec(settings)?.[1] ?? null,
    pip: pip ?? null,
  };
}

/**
 * Returns the command that installs the development requirements with an environment's own pip.
 */
export function pipInstall(environment: string, files: readonly string[]): CommandSpec {
  return {
    executable: environmentPython(environment),
    args: ["-m", "pip", "install", "--disable-pip-version-check", ...files.flatMap((file) => ["-r", file])],
  };
}
