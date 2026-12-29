/**
 * Tombi, which formats and validates TOML files. The `tombi` npm package is Tombi's own build. Configra owns the
 * shared settings, and the project's `tombi.toml` extends them, so its settings win.
 */

import type { ResolvedSettings } from "../../contracts.js";
import { emptyContribution, exclusionGlobs, managedHeader, npmDependency, wholeProjectPresets } from "./shared.js";
import type { ToolDefinition } from "./types.js";

/** Tombi extends only a file with one of its own names. */
const managed = ".configra/tombi.toml";

const entryFile = "tombi.toml";

/**
 * Renders the Configra-owned settings. Tombi reads an extended file's globs from the directory of the file that
 * extends it.
 */
function renderConfig(settings: ResolvedSettings): string {
  const { formatting } = settings;

  return [
    `# ${managedHeader(entryFile)}`,
    "",
    "[files]",
    "exclude = [",
    ...exclusionGlobs(settings).map((glob) => `  ${JSON.stringify(glob)},`),
    "]",
    "",
    "[format.rules]",
    `indent-style = ${JSON.stringify(formatting.indentStyle)}`,
    `indent-width = ${formatting.indentSize}`,
    `line-ending = ${JSON.stringify(formatting.endOfLine)}`,
    `line-width = ${formatting.lineWidth}`,
    "",
  ].join("\n");
}

export const tombiTool: ToolDefinition = {
  id: "tombi",
  label: "Tombi",
  description: "Formats TOML files and validates the ones with a published schema, such as pyproject.toml.",
  languages: [],
  presets: wholeProjectPresets,
  optIn: true,
  checks: () => [
    {
      id: "tombi",
      tool: "tombi",
      script: "lint:toml",
      command: { executable: "tombi", args: ["lint"] },
      hook: "pre-commit",
      extensions: ["toml"],
      stagedArgs: ["lint"],
      usesStagedFiles: true,
      readsGlobs: true,
      aggregate: "lint",
    },
    {
      id: "tombi-format",
      tool: "tombi",
      script: "format:check",
      command: { executable: "tombi", args: ["format", "--check"] },
      fixCommand: { executable: "tombi", args: ["format"] },
      hook: "pre-commit",
      extensions: ["toml"],
      stagedArgs: ["format", "--check"],
      usesStagedFiles: true,
      readsGlobs: true,
      aggregate: "format",
    },
  ],
  render: (settings) => {
    const contribution = emptyContribution();
    const { taplo, tombiTable } = settings.tomlSetup;

    contribution.files.push(
      {
        tool: "tombi",
        path: managed,
        ownership: "file",
        content: renderConfig(settings),
        reason: "Tombi formatting and exclusions",
      },
      {
        tool: "tombi",
        path: entryFile,
        ownership: "entry",
        content: [
          "# Tombi configuration.",
          "#",
          `# Configra manages ${managed}, and the settings in this file override it.`,
          "# See https://tombi-toml.github.io/tombi/docs/configuration",
          "",
          `extends = [${JSON.stringify(managed)}]`,
          "",
        ].join("\n"),
        reason: `Project Tombi entry file that loads ${managed}`,
        reference: managed,
      },
    );

    contribution.fields.push(npmDependency("tombi", "tombi", settings.npmRange("tombi")));
    contribution.competing.push({ tool: "tombi", path: ".tombi.toml" });

    if (taplo !== undefined) {
      contribution.diagnostics.push({
        code: "PLAN_TOML_SETUP_FOUND",
        severity: "warning",
        path: taplo,
        message: `${taplo} sets up Taplo, which formats the same files as Tombi and would undo its formatting. Configra leaves Taplo as it is. Move its settings to ${entryFile}, then remove ${taplo} and the scripts that run it, or remove tombi from the tool list to keep it.`,
      });
    }

    if (tombiTable) {
      contribution.diagnostics.push({
        code: "PLAN_TOML_SETUP_FOUND",
        severity: "warning",
        path: "pyproject.toml",
        message: `pyproject.toml has a [tool.tombi] table, which Tombi ignores next to ${entryFile}. Move its settings there.`,
      });
    }

    return contribution;
  },
};
