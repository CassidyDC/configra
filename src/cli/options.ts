/**
 * The command and option table. It drives argument parsing, help output, and validation messages.
 */

import { configPath } from "../constants.js";
import type { CommandName } from "../contracts.js";
import {
  agentCommitModes,
  commitMessageModes,
  languageIds,
  layoutIds,
  presetIds,
  pythonInstallers,
  sqlDialects,
  standardIds,
  toolIds,
  uiIds,
} from "../ids.js";

export interface OptionSpec {
  name: string;
  short?: string;
  type: "boolean" | "string";
  multiple?: boolean;

  /** Takes a comma-separated list, whose entries the selection validator checks instead of the parser. */
  list?: boolean;

  /** The value placeholder shown in help, such as `<path>`. */
  placeholder?: string;

  /** `all` options work with every command and with no command. */
  commands: "all" | CommandName[];
  description: string;

  /** Accepted values, read from the same registry the validator uses. */
  values?: readonly string[];
  defaultText?: string;

  /** Options this one can't be combined with. */
  conflicts?: string[];

  /** Options this one needs. */
  requires?: string[];
}

export interface CommandDefinition {
  name: CommandName;
  summary: string;
  description: string[];
  examples: Array<{ command: string; description: string }>;
}

export const commands: CommandDefinition[] = [
  {
    name: "init",
    summary: "Set up a new or existing project.",
    description: [
      "In a terminal with no saved config and no selection flags, init opens the setup wizard.",
      "Otherwise it uses saved selections from --config, the flags, and the preset defaults. Without",
      "--project it uses the node preset, or stops and suggests the matching preset when the target looks",
      "like a project that another preset sets up, such as a Next.js app, a Python package, or a WordPress",
      "plugin. It stops and points to update when the target already has",
      `${configPath}.`,
    ],
    examples: [
      {
        command: "configra init --cwd ./site --project wordpress-site --dry-run",
        description: "Report on a site without writing anything",
      },
      { command: "configra init --project node --dry-run --json", description: "Print the generation plan as JSON" },
      {
        command:
          "configra init --project wordpress-site --package wp-content/plugins/example --package wp-content/themes/example",
        description: "Set up a WordPress site that checks one plugin and one theme",
      },
      {
        command: "configra init --project web-frontend --ui react --add-tools vite",
        description: "Set up a React app with a Vite build",
      },
      {
        command: "configra init --project laravel --add-tools phpstan",
        description: "Set up a Laravel application with Pint, and PHPStan with Larastan",
      },
      {
        command: "configra init --project wordpress-plugin",
        description: "Set up a plugin's own repository",
      },
      {
        command: "configra init --project django --add-tools mypy --install",
        description: "Set up a Django project with Ruff, mypy, and Django's own checks",
      },
      {
        command: "configra init --project wordpress-plugin --add-tools wp-scripts",
        description: "Set up a plugin whose blocks build with @wordpress/scripts",
      },
      {
        command:
          "configra init --project wordpress-site --layout nested --package wp-content/plugins/example --package wp-content/themes/example",
        description: "Set up a site whose plugin and theme each carry their own setup",
      },
      {
        command: "configra init --project node --layout nested --package apps/web --package services/billing",
        description: "Set up a project whose app and service each carry their own setup",
      },
    ],
  },
  {
    name: "update",
    summary: "Reapply or change an existing setup, or apply saved selections on a fresh checkout.",
    description: [
      `Requires ${configPath} at the target root. Flags change the saved selections, and the`,
      "result is saved back to the config. Rerun with --install to retry dependency installation.",
    ],
    examples: [
      { command: "configra update --dry-run --exit-code", description: "Fail in CI when generated files have drifted" },
      { command: "configra update --install", description: "Apply saved selections and install dependencies" },
      {
        command: "configra update --tools=editorconfig,gitignore,gitattributes,prettier",
        description: "Replace the tool list",
      },
      {
        command: "configra update --languages javascript,typescript --add-tools tsc",
        description: "Add TypeScript and its opt-in type check",
      },
    ],
  },
];

const workflow: CommandName[] = ["init", "update"];

export const options: OptionSpec[] = [
  {
    name: "help",
    short: "h",
    type: "boolean",
    commands: "all",
    description: "Show the overview or command help. Help is always text, even with --json.",
  },
  {
    name: "version",
    short: "v",
    type: "boolean",
    commands: "all",
    description: "Print the installed Configra version.",
  },
  {
    name: "cwd",
    type: "string",
    placeholder: "<path>",
    commands: "all",
    description: "Target an existing directory. Relative paths resolve from the current directory.",
    defaultText: "the current directory",
  },
  {
    name: "json",
    type: "boolean",
    commands: "all",
    description: "Print one versioned JSON result on stdout and suppress prompts.",
    conflicts: ["interactive"],
  },
  {
    name: "config",
    type: "string",
    placeholder: "<file>",
    commands: workflow,
    description: "Read selections from a JSON file and save the result as the project's config.",
    defaultText: `${configPath} under the target, when present`,
  },
  {
    name: "project",
    type: "string",
    placeholder: "<id>",
    commands: workflow,
    description: "Choose the project preset.",
    values: presetIds,
  },
  {
    name: "package",
    type: "string",
    multiple: true,
    placeholder: "<path>",
    commands: workflow,
    description:
      "Select a plugin or theme directory, relative to the target, or with --layout nested any project directory, or an npm workspace by its name. Repeat for more. Pass --package= to clear the list.",
  },
  {
    name: "layout",
    type: "string",
    placeholder: "<id>",
    commands: workflow,
    description:
      "Check the selected directories from the root with one set of settings (single), or set each one up as its own project that inherits the root's settings (nested).",
    values: layoutIds,
    defaultText: "single",
  },
  {
    name: "languages",
    list: true,
    type: "string",
    placeholder: "<ids>",
    commands: workflow,
    description: "Set the comma-separated language list. Pass --languages= to clear it.",
    values: languageIds,
    defaultText: "the preset's languages",
  },
  {
    name: "ui",
    list: true,
    type: "string",
    placeholder: "<ids>",
    commands: workflow,
    description: "Set the comma-separated UI list. Pass --ui= to clear it.",
    values: uiIds,
    defaultText: "none",
  },
  {
    name: "standard",
    type: "string",
    multiple: true,
    placeholder: "<language>=<id>",
    commands: workflow,
    description: "Override the coding standard for one language, such as php=wordpress. Repeat for more.",
    values: standardIds,
    defaultText: "the preset's standard",
  },
  {
    name: "tools",
    list: true,
    type: "string",
    placeholder: "<ids>",
    commands: workflow,
    description: "Set the comma-separated tool list.",
    values: toolIds,
    defaultText: "the universal tools plus the tools for the selected languages",
  },
  {
    name: "add-tools",
    list: true,
    type: "string",
    placeholder: "<ids>",
    commands: workflow,
    description:
      "Add the comma-separated tools to the tool list, such as the opt-in tsc, stylelint-scss, php-compatibility, mypy, commitlint, actionlint, vscode, github-actions, and agents-md.",
    values: toolIds,
  },
  {
    name: "remove-tools",
    list: true,
    type: "string",
    placeholder: "<ids>",
    commands: workflow,
    description: "Take the comma-separated tools out of the tool list.",
    values: toolIds,
  },
  {
    name: "commit-messages",
    type: "string",
    placeholder: "<mode>",
    commands: workflow,
    description: "Check commit subjects as plain sentences, Conventional Commits, or not at all.",
    values: commitMessageModes,
    defaultText: "plain",
  },
  {
    name: "agent-commits",
    type: "string",
    placeholder: "<mode>",
    commands: workflow,
    description:
      "Have the generated AGENTS.md tell agents to commit only when asked, or each task once the checks pass.",
    values: agentCommitModes,
    defaultText: "on-request",
  },
  {
    name: "python-installer",
    type: "string",
    placeholder: "<id>",
    commands: workflow,
    description:
      "Declare and install the Python tools with uv, or with the pip of a virtual environment the project has.",
    values: pythonInstallers,
    defaultText: "uv for a fresh setup or a project that uses it",
  },
  {
    name: "python-environment",
    type: "string",
    placeholder: "<path>",
    commands: workflow,
    description:
      "Select the virtual environment pip installs into, relative to the target. Pass --python-environment= to clear it.",
    defaultText: ".venv, venv, or the activated one",
  },
  {
    name: "xcode-scheme",
    type: "string",
    placeholder: "<name>",
    commands: workflow,
    description: "Select the scheme the xcodebuild tool builds. Pass --xcode-scheme= to clear it.",
    defaultText: "the only scheme the project shares",
  },
  {
    name: "sql-dialect",
    type: "string",
    placeholder: "<dialect>",
    commands: workflow,
    description: "Select the dialect the sqlfluff tool reads.",
    values: sqlDialects,
    defaultText: "the one the project's .sqlfluff names",
  },
  {
    name: "interactive",
    type: "boolean",
    commands: workflow,
    description: "Open the setup wizard with saved selections and flags prefilled. Needs a terminal.",
    conflicts: ["dry-run", "json", "decision"],
  },
  {
    name: "yes",
    type: "boolean",
    commands: workflow,
    description:
      "Approve the preview without prompting. Unsettled conflicts still stop the run unless --on-conflict or --decision settles them.",
  },
  {
    name: "on-conflict",
    type: "string",
    placeholder: "<action>",
    commands: workflow,
    description:
      "Settle every conflict that has no --decision, without prompting. retain keeps the existing content and records the decision; replace overwrites it and takes ownership.",
    values: ["retain", "replace"],
  },
  {
    name: "decision",
    type: "string",
    multiple: true,
    placeholder: "<id>=<action>",
    commands: workflow,
    description:
      "Settle one conflict by its ID from the JSON output, such as .editorconfig=replace. It outranks --on-conflict, which settles the rest.",
    values: ["retain", "replace"],
    conflicts: ["interactive"],
  },
  {
    name: "dry-run",
    type: "boolean",
    commands: workflow,
    description:
      "Preview changes, conflicts, and commands without writing anything. Also reports detected languages, UI, and candidate directories.",
  },
  {
    name: "exit-code",
    type: "boolean",
    commands: workflow,
    description: "With --dry-run, exit with code 3 when the plan has changes or conflicts.",
    requires: ["dry-run"],
  },
  {
    name: "install",
    type: "boolean",
    commands: workflow,
    description: "Install the declared dependencies after generating files.",
  },
  {
    name: "install-hooks",
    type: "boolean",
    commands: workflow,
    description: "Activate the Git hooks. Needs a Git repository and an available Lefthook binary.",
  },
];

export const exitCodes: Array<{ code: number; description: string }> = [
  { code: 0, description: "Success, including a dry run that found changes without --exit-code." },
  {
    code: 1,
    description:
      "Argument, validation, or execution failure, including a dry run with --install or --install-hooks that would stop.",
  },
  { code: 2, description: "Unresolved conflicts blocked the run." },
  { code: 3, description: "--dry-run --exit-code found pending changes or conflicts." },
  { code: 130, description: "The run was interrupted or canceled before writing, including a declined approval." },
];

/**
 * Returns whether a command accepts an option.
 */
export function acceptsOption(option: OptionSpec, command: CommandName | undefined): boolean {
  if (option.commands === "all") {
    return true;
  }

  return command !== undefined && option.commands.includes(command);
}
