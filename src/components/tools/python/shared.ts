/**
 * What the Python tools share: the packages they need, how the project declares and installs them, and the
 * helper that runs them in the project's virtual environment.
 */

import { environmentNames } from "../../../constants.js";
import type { FileContribution, ResolvedSettings, SettingContribution, ToolId } from "../../../contracts.js";
import { presetIds } from "../../../ids.js";
import { pythonRanges } from "../../dependency-ranges.js";
import { configraFile, renderCommand, scriptAsset } from "../shared.js";

/** The generated helper that runs a Python tool in the project's virtual environment. */
export const pythonToolScript = configraFile("scripts/python-tool");

/** The tools uv or pip installs. */
export const pythonPackageTools: readonly ToolId[] = ["ruff", "mypy"];

/** Every tool that runs in the project's Python environment. */
export const pythonTools: readonly ToolId[] = [...pythonPackageTools, "django-check"];

/**
 * The presets the Python tools work with. A WordPress site checks only its selected directories, and these
 * tools check the whole project.
 */
export const pythonPresets = presetIds.filter((id) => id !== "wordpress-site");

type PythonPackage = keyof typeof pythonRanges;

/** The lowest Python each package runs on, when a supported project can target an older one. */
const minimumPythons: Partial<Record<PythonPackage, string>> = { mypy: "3.10", "django-stubs": "3.11" };

/**
 * Lists the packages the selected tools need, without the ones a development setup already installs from the
 * project's own declarations.
 */
export function pythonPackages(
  settings: ResolvedSettings,
): Array<{ tool: ToolId; name: PythonPackage; requirement: string }> {
  const { tools, selections, python } = settings;

  const names: Array<[ToolId, PythonPackage]> = [];

  if (tools.includes("ruff")) {
    names.push(["ruff", "ruff"]);
  }

  if (tools.includes("mypy")) {
    names.push(
      ["mypy", "mypy"],
      ...(selections.project === "django" ? ([["mypy", "django-stubs"]] as Array<[ToolId, PythonPackage]>) : []),
    );
  }

  return names
    .filter(([, name]) => !python.declared.includes(name))
    .map(([tool, name]) => {
      // The extra holds mypy to the releases the Django plugin works with.
      const extra = name === "django-stubs" ? "[compatible-mypy]" : "";

      // A range the project sets in another group decides the version, because uv locks every group together.
      return {
        tool,
        name,
        requirement: `${name}${extra}${python.declaredElsewhere.includes(name) ? "" : pythonRanges[name]}`,
      };
    });
}

/**
 * Returns the highest Python version the selected tools' packages need.
 */
export function packagesMinimumPython(settings: ResolvedSettings): string | undefined {
  return pythonPackages(settings)
    .flatMap(({ name }) => minimumPythons[name] ?? [])
    .sort((a, b) => Number(a.split(".")[1]) - Number(b.split(".")[1]))
    .at(-1);
}

/**
 * Declares one tool's packages where the selected installer reads them: the development dependency group in
 * `pyproject.toml` for uv, or the development requirements file for pip. Nothing is declared until an
 * installer is selected.
 */
export function declarePackages(settings: ResolvedSettings, tool: ToolId): SettingContribution[] {
  const { installer, hasProjectTable, projectName, version, requirementsFile } = settings.python;

  if (installer === undefined) {
    return [];
  }

  const packages = pythonPackages(settings).filter((item) => item.tool === tool);

  if (installer === "pip") {
    return packages.map(({ requirement }) => ({
      tool,
      path: requirementsFile,
      key: ["requirements"],
      item: requirement,
    }));
  }

  // uv locks a project, so one that has no project table yet gets the smallest one uv accepts.
  const table = hasProjectTable
    ? []
    : Object.entries({ name: projectName, version: "0.1.0", "requires-python": `>=${version}` }).map(
        ([name, value]): SettingContribution => ({
          tool,
          path: "pyproject.toml",
          key: ["project", name],
          value,
          fill: true,
        }),
      );

  return packages.length === 0
    ? []
    : [
        ...table,
        ...packages.map(({ requirement }): SettingContribution => ({
          tool,
          path: "pyproject.toml",
          key: ["dependency-groups", "dev"],
          item: requirement,
        })),
      ];
}

/**
 * Returns the command that installs the project's development packages, for messages and guides.
 */
export function installCommandText(settings: ResolvedSettings): string {
  const { installer, requirements } = settings.python;

  return installer === "pip"
    ? renderCommand({
        executable: "python",
        args: ["-m", "pip", "install", ...requirements.flatMap((file) => ["-r", file])],
      })
    : "uv sync";
}

/**
 * Returns what the generated helper says when the environment or a tool is missing.
 */
function installHint(settings: ResolvedSettings): string {
  const { installer, environment } = settings.python;

  if (installer === undefined) {
    return "Create it the way the project's other Python packages are installed, with the selected tools in it.";
  }

  const create =
    installer === "pip"
      ? `Create it with \`python3 -m venv ${environment ?? ".venv"}\` if it's missing, and run`
      : "Run";

  return `${create} \`${installCommandText(settings)}\` first.`;
}

/**
 * The generated helper that runs a Python tool, with the project's environment and install command in it.
 */
export function pythonToolFile(tool: ToolId, settings: ResolvedSettings): FileContribution {
  const { environment } = settings.python;
  const names = environment === undefined ? environmentNames : [environment];

  return {
    tool,
    path: pythonToolScript,
    ownership: "file",
    content: scriptAsset(new URL("./assets/python-tool.mjs", import.meta.url), pythonToolScript)
      .replace(
        /(?<=^export const environments = ).*(?=;$)/m,
        `[${names.map((name) => JSON.stringify(name)).join(", ")}]`,
      )
      .replace(/(?<=^export const installHint = ).*(?=;$)/m, () => JSON.stringify(installHint(settings))),
    reason: "Runs Python tools in the project's virtual environment on every platform",
    executable: true,
  };
}
