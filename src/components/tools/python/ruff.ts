/**
 * Ruff, which lints and formats Python. Configra owns the shared settings, and the project's own Ruff
 * configuration extends them, so its settings win.
 */

import type { ResolvedCheck, ResolvedSettings } from "../../../contracts.js";
import { pythonExclusions } from "../../exclusions.js";
import { emptyContribution, wholeProjectPresets } from "../shared.js";
import type { ToolDefinition } from "../types.js";
import { declarePackages, pythonToolFile, pythonToolScript } from "./shared.js";

const managed = ".configra/ruff.toml";

/** The Ruff configuration a project starts with. */
export const ruffEntryFile = "ruff.toml";

/** Ruff also reads notebooks, which Python's own tools don't. */
const extensions = ["py", "pyi", "ipynb"];

const starter = [
  "# Ruff configuration.",
  "#",
  `# Configra manages ${managed}, and the settings in this file override it.`,
  "# See https://docs.astral.sh/ruff/configuration/",
  "",
  "",
].join("\n");

/**
 * Translates an exclusion to Ruff's syntax. A name matches at any depth, and a path is relative to the
 * managed file, so one anchored to the project goes up a directory.
 */
function ruffExclusion(entry: string): string {
  const path = entry.replace(/\/$/, "");

  return path.startsWith("/") ? `..${path}` : path;
}

/**
 * Renders the Configra-owned Ruff configuration.
 */
function renderConfig(settings: ResolvedSettings): string {
  const { formatting, exclusions } = settings;

  return [
    `# Managed by Configra. Put your changes in ${settings.python.ruffConfig.path}.`,
    "",
    `line-length = ${formatting.lineWidth}`,
    'cache-dir = "../.cache/ruff"',
    "exclude = [",
    ...[".git/", ...exclusions].map((entry) => `    ${JSON.stringify(ruffExclusion(entry))},`),
    "]",
    "",
    "[lint]",
    "# Sort imports, besides Ruff's default rules.",
    'extend-select = ["I"]',
    "",
    "[format]",
    `line-ending = "${formatting.endOfLine === "crlf" ? "cr-lf" : "lf"}"`,
    `quote-style = "${formatting.quoteStyle}"`,
    "",
  ].join("\n");
}

export const ruffTool: ToolDefinition = {
  id: "ruff",
  label: "Ruff",
  description: "Lints and formats Python files.",
  languages: ["python"],
  exclusions: pythonExclusions,
  presets: wholeProjectPresets,
  checks: (): ResolvedCheck[] => {
    const shared = {
      tool: "ruff",
      hook: "pre-commit",
      extensions,
      usesStagedFiles: true,
      direct: true,
    } as const;

    const command = (...args: string[]) => ({ executable: "node", args: [pythonToolScript, "ruff", ...args] });

    return [
      {
        ...shared,
        extensions,
        id: "ruff",
        script: "lint:python",
        command: command("check"),
        fixCommand: command("check", "--fix"),
        stagedArgs: [pythonToolScript, "ruff", "check", "--force-exclude"],
        aggregate: "lint",
      },
      {
        ...shared,
        extensions,
        id: "ruff-format",
        script: "format:check",
        command: command("format", "--check"),
        fixCommand: command("format"),
        stagedArgs: [pythonToolScript, "ruff", "format", "--check", "--force-exclude"],
        aggregate: "format",
      },
    ];
  },
  render: (settings) => {
    const contribution = emptyContribution();
    const { path, table } = settings.python.ruffConfig;

    contribution.files.push(
      {
        tool: "ruff",
        path: managed,
        ownership: "file",
        content: renderConfig(settings),
        reason: "Ruff's shared lint and format settings",
      },
      pythonToolFile("ruff", settings),
    );

    contribution.settings.push(
      { tool: "ruff", path, key: [...table, "extend"], value: managed, starter },
      ...declarePackages(settings, "ruff"),
    );

    return contribution;
  },
};
