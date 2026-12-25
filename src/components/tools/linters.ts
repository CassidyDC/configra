/**
 * The opt-in linters and formatters for shell scripts, SQL, Dockerfiles, and PowerShell. npm provides none of
 * them, so the developer installs them. They take no exclusions that follow Configra's, so a generated helper
 * finds their files, and each one reads its settings from a file the project owns.
 */

import type { Contribution, FormatSettings, ResolvedCheck, ResolvedSettings, ToolId } from "../../contracts.js";
import { goVersions, programVersions } from "../dependency-ranges.js";
import { configraFile, emptyContribution, fileHelper, goInstall, wholeProjectPresets } from "./shared.js";
import type { ToolDefinition } from "./types.js";

/** The tools that the generated helper runs. */
type Program = "shellcheck" | "shfmt" | "sqlfluff" | "hadolint" | "psscriptanalyzer";

/** The generated helper that runs each program on the files the checks cover. */
const lintersScript = configraFile("scripts/linters");

/** The extensions of the shell scripts ShellCheck and shfmt read. */
export const shellExtensions = ["sh", "bash"];

const powershellExtensions = ["ps1", "psm1", "psd1"];

/** The names of the files Hadolint reads, as the helper knows them. */
const dockerfileGlobs = [
  "**/{Dockerfile,Containerfile}",
  "**/{Dockerfile,Containerfile}.*",
  "**/*.{Dockerfile,dockerfile}",
];

/**
 * Returns a check that runs a program on the project's files through the helper.
 */
function linterCheck(
  tool: Program,
  script: string,
  files: Pick<ResolvedCheck, "extensions" | "globs">,
  { options = [], fixes = false }: { options?: string[]; fixes?: boolean } = {},
): ResolvedCheck {
  return {
    id: tool,
    tool,
    script,
    command: { executable: "node", args: [lintersScript, tool, ...options] },
    ...(fixes ? { fixCommand: { executable: "node", args: [lintersScript, tool, "--fix", ...options] } } : {}),
    hook: "pre-commit",
    ...files,
    stagedArgs: [lintersScript, tool, ...options],
    usesStagedFiles: true,
    direct: true,
    aggregate: script === "format:check" ? "format" : "lint",
  };
}

/**
 * Starts a tool's contribution with the generated helper.
 */
function withHelper(tool: ToolId, settings: ResolvedSettings): Contribution {
  const contribution = emptyContribution();

  contribution.files.push(
    ...fileHelper(
      tool,
      settings,
      new URL("./assets/linters.mjs", import.meta.url),
      lintersScript,
      "Runs the linters and formatters that npm doesn't provide on the project's files",
    ),
  );

  return contribution;
}

/**
 * Starts a contribution with the helper and the settings file that belongs to the project from the start.
 */
function withSettingsFile(tool: Program, settings: ResolvedSettings, path: string, lines: string[]): Contribution {
  const contribution = withHelper(tool, settings);

  contribution.files.push({
    tool,
    path,
    ownership: "entry",
    content: `${lines.join("\n")}\n`,
    reason: `Project settings file for ${tool}`,
  });

  return contribution;
}

export const shellcheckTool: ToolDefinition = {
  id: "shellcheck",
  label: "ShellCheck",
  description: "Lints Bash and POSIX shell scripts. Install ShellCheck yourself, because npm doesn't provide it.",
  languages: [],
  presets: wholeProjectPresets,
  optIn: true,
  prerequisites: [
    {
      name: "shellcheck",
      args: ["--version"],
      neededFor: "shell script linting",
      workflowInstall: ["command -v shellcheck || brew install shellcheck"],
    },
  ],
  checks: () => [linterCheck("shellcheck", "lint:shell", { extensions: shellExtensions })],
  render: (settings) => {
    const contribution = withSettingsFile("shellcheck", settings, ".shellcheckrc", [
      "# ShellCheck configuration.",
      "# See https://github.com/koalaman/shellcheck/blob/master/shellcheck.1.md#rc-files",
      "",
      "# Follow the files that a script sources, relative to the script.",
      "external-sources=true",
      "source-path=SCRIPTDIR",
    ]);

    contribution.competing.push({ tool: "shellcheck", path: "shellcheckrc" });

    return contribution;
  },
};

/**
 * Returns the options that format like the generated `.editorconfig`, for a project without one. shfmt reads
 * EditorConfig only when it gets no formatting option.
 */
function shfmtOptions({ formatting, tools }: ResolvedSettings): string[] {
  return tools.includes("editorconfig")
    ? []
    : [
        `--indent=${formatting.indentStyle === "tab" ? 0 : formatting.indentSize}`,
        "--binary-next-line",
        "--case-indent",
      ];
}

export const shfmtTool: ToolDefinition = {
  id: "shfmt",
  label: "shfmt",
  description: "Formats Bash and POSIX shell scripts. Install shfmt yourself, because npm doesn't provide it.",
  languages: [],
  presets: wholeProjectPresets,
  optIn: true,
  prerequisites: [
    {
      name: "shfmt",
      args: ["--version"],
      neededFor: "shell script formatting",
      workflowInstall: [
        goInstall(`mvdan.cc/sh/v3/cmd/shfmt@${goVersions.shfmt}`),
        'echo "$(go env GOPATH)/bin" >> "$GITHUB_PATH"',
      ],
    },
  ],
  checks: (settings) => [
    linterCheck(
      "shfmt",
      "format:check",
      { extensions: shellExtensions },
      { options: shfmtOptions(settings), fixes: true },
    ),
  ],
  render: (settings) => withHelper("shfmt", settings),
};

/**
 * Renders the starter `.sqlfluff`. The generated commands pass the dialect too, so a changed selection applies
 * without an edit here.
 */
function sqlfluffLines(dialect: string, formatting: FormatSettings): string[] {
  return [
    "# SQLFluff configuration.",
    "# See https://docs.sqlfluff.com/en/stable/configuration/",
    "",
    "[sqlfluff]",
    "# Editors read the dialect here, and the npm scripts pass the one saved in .configra/config.json.",
    `dialect = ${dialect}`,
    "# Set this to jinja or dbt for templated SQL.",
    "templater = raw",
    `max_line_length = ${formatting.lineWidth}`,
    "",
    "[sqlfluff:indentation]",
    `indent_unit = ${formatting.indentStyle}`,
    `tab_space_size = ${formatting.indentSize}`,
  ];
}

export const sqlfluffTool: ToolDefinition = {
  id: "sqlfluff",
  label: "SQLFluff",
  description: "Lints and formats SQL files in one dialect. Install SQLFluff yourself, such as with uv or pipx.",
  languages: [],
  presets: wholeProjectPresets,
  optIn: true,
  prerequisites: [
    {
      name: "sqlfluff",
      args: ["--version"],
      neededFor: "SQL linting",
      workflowInstall: [`pipx install sqlfluff==${programVersions.sqlfluff}`],
    },
  ],
  idle: ({ selections }) => (selections.sql.dialect === undefined ? "no SQL dialect is selected" : undefined),
  idleRemedy: "Select one with `--sql-dialect <dialect>`",
  checks: ({ selections }) => [
    linterCheck(
      "sqlfluff",
      "lint:sql",
      { extensions: ["sql"] },
      { options: [`--dialect=${selections.sql.dialect ?? "ansi"}`], fixes: true },
    ),
  ],
  render: (settings) =>
    withSettingsFile(
      "sqlfluff",
      settings,
      ".sqlfluff",
      sqlfluffLines(settings.selections.sql.dialect ?? "ansi", settings.formatting),
    ),
};

export const hadolintTool: ToolDefinition = {
  id: "hadolint",
  label: "Hadolint",
  description: "Lints Dockerfiles. Install Hadolint yourself, because npm doesn't provide it.",
  languages: [],
  presets: wholeProjectPresets,
  optIn: true,
  prerequisites: [
    {
      name: "hadolint",
      args: ["--version"],
      neededFor: "Dockerfile linting",

      // The image holds only the program. Hadolint publishes it for Linux, and Homebrew has it for macOS.
      workflowInstall: [
        'if [ "$RUNNER_OS" = macOS ]; then',
        "  brew install hadolint",
        "else",
        `  container="$(docker create ${programVersions.hadolint})"`,
        '  sudo docker cp "$container:/bin/hadolint" /usr/local/bin/hadolint',
        "fi",
      ],
    },
  ],
  checks: () => [linterCheck("hadolint", "lint:docker", { extensions: [], globs: dockerfileGlobs })],
  render: (settings) => {
    const contribution = withSettingsFile("hadolint", settings, ".hadolint.yaml", [
      "# Hadolint configuration.",
      "# See https://github.com/hadolint/hadolint#configure",
      "failure-threshold: info",
      "# ignored:",
      "#   - DL3008",
    ]);

    contribution.competing.push({ tool: "hadolint", path: ".hadolint.yml" });

    return contribution;
  },
};

/** Prints the module's version, and fails when PowerShell doesn't have it. */
const moduleVersion =
  "$module = Get-Module -ListAvailable PSScriptAnalyzer | Select-Object -First 1; if (-not $module) { exit 1 }; $module.Version.ToString()";

export const psscriptanalyzerTool: ToolDefinition = {
  id: "psscriptanalyzer",
  label: "PSScriptAnalyzer",
  description: "Lints PowerShell scripts. Install PowerShell 7 and the PSScriptAnalyzer module yourself.",
  languages: [],
  presets: wholeProjectPresets,
  optIn: true,
  prerequisites: [
    {
      name: "PSScriptAnalyzer",
      executable: "pwsh",
      args: ["-NoProfile", "-NonInteractive", "-Command", moduleVersion],
      neededFor: "PowerShell linting",
      workflowInstall: [
        "pwsh -NoProfile -Command 'if (-not (Get-Module -ListAvailable PSScriptAnalyzer)) { Install-Module PSScriptAnalyzer -Force -Scope CurrentUser }'",
      ],
    },
  ],
  checks: () => [
    linterCheck("psscriptanalyzer", "lint:powershell", { extensions: powershellExtensions }, { fixes: true }),
  ],
  render: (settings) =>
    withSettingsFile("psscriptanalyzer", settings, "PSScriptAnalyzerSettings.psd1", [
      "# PSScriptAnalyzer configuration.",
      "# See https://learn.microsoft.com/powershell/utility-modules/psscriptanalyzer/using-scriptanalyzer",
      "@{",
      "    Severity = @('Error', 'Warning')",
      "    # ExcludeRules = @('PSAvoidUsingWriteHost')",
      "}",
    ]),
};
