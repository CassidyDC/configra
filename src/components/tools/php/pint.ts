/**
 * Laravel Pint, installed with Composer, which formats a Laravel application's PHP files.
 */

import type { ResolvedCheck, ResolvedSettings } from "../../../contracts.js";
import { composerDependency, emptyContribution, indentUnit } from "../shared.js";
import type { ToolDefinition } from "../types.js";
import { phpToolFile, phpToolScript } from "./shared.js";

const managed = ".configra/pint.json";
const entryFile = "pint.json";

/**
 * Renders a JSON object with the project's indentation.
 */
function json(settings: ResolvedSettings, value: Record<string, unknown>): string {
  return `${JSON.stringify(value, null, indentUnit(settings.formatting))}\n`;
}

/**
 * Renders the Configra-owned Pint config. Pint's finder matches a directory name at any depth, and needs a
 * regular expression for a path anchored to the project root.
 */
function renderConfig(settings: ResolvedSettings): string {
  const { exclusions } = settings;
  const escape = (text: string) => text.replaceAll(/[.*+?^${}()|[\]\\/-]/g, "\\$&");

  return json(settings, {
    preset: "laravel",
    exclude: exclusions.filter((entry) => /^[^/]+\/$/.test(entry)).map((entry) => entry.slice(0, -1)),
    notPath: exclusions.filter((entry) => entry.startsWith("/")).map((entry) => `/^${escape(entry.slice(1))}/`),
    notName: exclusions.filter((entry) => !entry.endsWith("/")),
  });
}

export const pintTool: ToolDefinition = {
  id: "pint",
  label: "Laravel Pint",
  description: "Formats a Laravel application's PHP files.",
  languages: ["php"],
  presets: ["laravel"],
  optIn: true,
  checks: (): ResolvedCheck[] => [
    {
      id: "pint",
      tool: "pint",
      script: "format:check",
      command: { executable: "node", args: [phpToolScript, "pint", "--test"] },
      fixCommand: { executable: "node", args: [phpToolScript, "pint"] },
      hook: "pre-commit",
      extensions: ["php"],
      stagedArgs: [phpToolScript, "pint", "--test"],
      usesStagedFiles: true,
      direct: true,
      aggregate: "format",
    },
  ],
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.files.push(
      {
        tool: "pint",
        path: managed,
        ownership: "file",
        content: renderConfig(settings),
        reason: "Pint's Laravel preset and the paths it skips",
      },
      {
        tool: "pint",
        path: entryFile,
        ownership: "entry",
        content: json(settings, { extend: managed }),
        reason: `Project Pint entry file that extends ${managed}`,
        reference: managed,
      },
      { ...phpToolFile(), tool: "pint" },
    );

    contribution.fields.push(
      composerDependency("pint", "laravel/pint", settings.composerRange("laravel/pint", "laravel")),
    );

    return contribution;
  },
};
