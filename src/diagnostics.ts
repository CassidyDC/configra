/**
 * The diagnostic code catalog. Codes are part of the stable JSON contract, so each one is declared here
 * with what it reports, and a typo in a code fails type checking. The published schema keeps `code` a plain
 * string.
 */

/**
 * What each code reports, keyed by code and grouped by the phase that reports it. The README's diagnostic
 * reference lists the same codes.
 */
export const diagnosticCatalog = {
  ARG_CONFLICT: "Two options that can't be combined were passed.",
  ARG_INTERACTIVE_NO_TERMINAL: "`--interactive` was passed without a terminal to prompt in.",
  ARG_INVALID: "The arguments couldn't be parsed.",
  ARG_INVALID_OPTION_VALUE: "An option that takes no value was given one, or one that needs a value wasn't.",
  ARG_INVALID_VALUE: "An option's value isn't one it accepts.",
  ARG_MISSING_COMMAND: "`--json` was passed without a command.",
  ARG_OPTION_NOT_SUPPORTED: "The command doesn't accept the option.",
  ARG_REQUIRES: "An option needs another option that wasn't passed.",
  ARG_UNEXPECTED_ARGUMENT: "A positional argument was passed where none is accepted.",
  ARG_UNKNOWN_COMMAND: "The command name isn't `init` or `update`.",
  ARG_UNKNOWN_OPTION: "An option isn't one Configra knows.",
  TARGET_NOT_FOUND: "The `--cwd` target isn't an existing directory.",
  CONFIG_NOT_FOUND: "The config file given with `--config` can't be read.",
  CONFIG_PARSE_ERROR: "The saved config isn't valid JSON.",
  CONFIG_UNSUPPORTED_VERSION: "The saved config has no schema version, or one this release doesn't read.",
  CONFIG_INVALID: "The saved config doesn't match the config schema.",
  STATE_PARSE_ERROR: "The ownership state isn't valid JSON.",
  STATE_UNSUPPORTED_VERSION: "The ownership state has no schema version, or one this release doesn't read.",
  STATE_INVALID: "The ownership state doesn't match its schema.",
  STATE_VERSION_DIFFERS: "Another Configra release last wrote the project, and the plan changes it.",
  STATE_VERSION_NEWER: "A newer Configra release last wrote the project, so this one stops.",
  INIT_CONFIG_EXISTS: "`init` found a saved config. Use `update`.",
  INIT_WORDPRESS_DETECTED: "`init` without `--project` found a WordPress site, plugin, or theme.",
  INIT_PRESET_DETECTED: "`init` without `--project` found a project another preset sets up.",
  UPDATE_CONFIG_MISSING: "`update` found no saved config. Use `init`.",
  SELECTION_UNKNOWN_ID: "A preset, language, UI framework, standard, or tool ID isn't supported.",
  SELECTION_INVALID_STANDARD: "A standard is set for a language that doesn't have it.",
  SELECTION_UNSUPPORTED_STANDARDS: "The selected standards can't be combined.",
  SELECTION_STANDARD_UNUSED: "A standard is set for a language that isn't selected.",
  SELECTION_TOOL_NEEDS_LANGUAGE: "A selected tool needs a language that isn't selected.",
  SELECTION_LANGUAGE_WITHOUT_TOOLS: "An added language's default tools aren't in the saved tool list.",
  SELECTION_UI_NEEDS_LANGUAGE: "A UI framework needs JavaScript or TypeScript.",
  SELECTION_UI_STANDARD_UNSUPPORTED: "A UI framework isn't set up for the selected JavaScript standard.",
  SELECTION_UI_PRESET_UNSUPPORTED: "A UI framework doesn't work with the project preset.",
  SELECTION_COMMITLINT_NEEDS_CONVENTIONAL: "commitlint is selected with a commit-message mode other than conventional.",
  SELECTION_COMMIT_MESSAGES_NEED_LEFTHOOK: "A commit-message mode is set without the lefthook tool.",
  SELECTION_PACKAGES_UNSUPPORTED: "Packages were selected for a preset that doesn't use them.",
  SELECTION_INVALID_PACKAGE: "A package path has a character the generated globs and scripts can't hold.",
  SELECTION_PACKAGE_OUTSIDE_PROJECT: "A package path leaves the project.",
  SELECTION_PACKAGE_NOT_FOUND:
    "A package isn't an existing directory, must-use plugin file, or registered npm workspace.",
  SELECTION_PACKAGE_SYMLINK: "A package path is a symbolic link, which Configra doesn't follow.",
  SELECTION_WORKSPACE_BY_PATH: "An npm workspace was selected by its path instead of its registered name.",
  SELECTION_WORKSPACE_DUPLICATE: "An npm workspace has the name of another workspace or the path of another package.",
  SELECTION_PACKAGE_PRESET_UNSUPPORTED: "A nested package has a preset that can't be nested.",
  SELECTION_PACKAGE_TOOL_ROOT_ONLY: "A nested package lists a tool that only the project root sets up.",
  SELECTION_OVERRIDE_UNUSED: "The overrides name a package that isn't selected.",
  SELECTION_TOOL_PRESET_UNSUPPORTED: "A selected tool doesn't work with the project preset.",
  SELECTION_TOOLS_CONFLICT: "Two selected tools write the same files or scripts.",
  SELECTION_TOOL_NOTHING_TO_CHECK:
    "A selected tool has nothing to check, or the project doesn't meet its requirements, so it's saved but not set up.",
  SELECTION_INVALID_PYTHON_ENVIRONMENT: "The selected Python environment isn't a directory path inside the project.",
  SELECTION_INVALID_XCODE_SCHEME: "The Xcode scheme's name holds a character the generated scripts can't use.",
  SELECTION_PYTHON_ENVIRONMENT_UNUSED: "A Python environment is selected with uv, which manages its own.",
  SELECTION_PHP_VERSIONS_DIFFER: "The selected packages require different PHP versions.",
  SELECTION_WORDPRESS_VERSIONS_DIFFER: "The selected packages require different WordPress versions.",
  SELECTION_INVALID_EXCLUSION: "An exclusion isn't one of the accepted forms.",
  SELECTION_UNKNOWN_EXCLUSION: "An exclusion to remove isn't a default exclusion.",
  SELECTION_INVALID_REPOSITORY: "A saved repository path has a character the generated globs can't hold.",
  DISCOVERY_REPOSITORY_UNSUPPORTED: "A nested Git repository can't be saved, so the checks don't skip it.",
  PLAN_MANIFEST_INVALID: "`package.json` or `composer.json` isn't a JSON object.",
  PLAN_SETTINGS_INVALID: "A shared settings file, such as `.vscode/settings.json`, can't take Configra's settings.",
  PLAN_PATH_NOT_A_FILE: "A path Configra writes is a directory or another non-file.",
  PLAN_PATH_UNREADABLE: "A path Configra reads can't be read, or a file it edits isn't UTF-8 text.",
  PLAN_RETAINED_CONFIG_INCOMPATIBLE: "A retained competing config would replace Configra's.",
  PLAN_ENGINES_BELOW_MINIMUM: "`engines.node` allows a Node.js version the generated checks don't support.",
  PLAN_PYTHON_INSTALLER_UNSELECTED:
    "Configra can't tell how the project installs its Python packages, so it doesn't declare the Python tools.",
  PLAN_PYTHON_BELOW_MINIMUM: "The project supports a Python version that a selected tool doesn't run on.",
  PLAN_TOML_SETUP_FOUND: "The project sets up Taplo, or has Tombi settings that `tombi.toml` hides.",
  PLAN_VITE_WORDPRESS_VERSION: "The code supports a WordPress version without the script modules a Vite build needs.",
  PLAN_WORKFLOW_EMPTY: "The GitHub Actions workflow isn't generated, because no selected tool has a check to run.",
  PLAN_WORKFLOW_PACKAGE_MANAGER:
    "The generated workflow installs with npm, and the project uses another package manager without an npm lockfile.",
  PLAN_WORKFLOW_NOT_GIT_ROOT:
    "GitHub won't run the workflow, because the project isn't the root of its Git repository.",
  PLAN_COMPOSER_PLUGIN_DENIED: "`composer.json` denies the plugin that registers PHP_CodeSniffer standards.",
  PLAN_COMPOSER_DIRECTORY_UNSUPPORTED: "Composer's vendor or bin directory is outside the project.",
  PLAN_LINE_ENDINGS_RENORMALIZE: "The line-ending rule is new, so existing files may need renormalizing.",
  PLAN_PHPSTAN_VERSION_RAISED: "The PHP target is below the lowest version PHPStan accepts.",
  PLAN_DECISION_UNKNOWN: "A `--decision` names a conflict the run doesn't raise.",
  PLAN_DECISION_NOT_OFFERED: "A `--decision` names an action its conflict doesn't offer.",
  PLAN_PACKAGE_TOOLING_REMOVED: "A directory's own tooling is removed, and the files Configra doesn't own stay there.",
  ENTRY_MISSING_REFERENCE: "A project entry file doesn't load the file Configra manages for it.",
  ENTRY_ORPHANED: "A project entry file stays, but the file it extends is being removed.",
  ENTRY_RENAME_SUGGESTED: "An entry file's name doesn't match the project's module type.",
  APPLY_CONFLICTS_UNRESOLVED: "Undecided conflicts kept the plan from applying.",
  APPLY_PENDING_RUN: "An earlier run stopped before it finished.",
  APPLY_LOCKED: "Another Configra run holds the project's lock.",
  APPLY_PROJECT_CHANGED: "The project changed after the plan was made.",
  APPLY_UNSAFE_PATH: "A write would follow a symbolic link or leave the project.",
  APPLY_WRITE_FAILED: "Writing a file failed.",
  PREREQUISITE_MISSING: "A program a requested phase needs isn't installed.",
  PREREQUISITE_UNSUPPORTED: "A program a requested phase needs is older than the supported minimum.",
  INSTALL_PACKAGE_MANAGER_UNSUPPORTED: "The project uses a package manager other than npm.",
  INSTALL_OUTSIDE_SCOPE: "npm would install in an enclosing workspace root.",
  INSTALL_COMPOSER_PLUGIN_DENIED: "Composer would refuse the plugin that registers PHP_CodeSniffer standards.",
  INSTALL_PYTHON_INSTALLER_UNSELECTED: "`--install` was passed without a choice between uv and pip.",
  INSTALL_PYTHON_ENVIRONMENT_MISSING: "pip has no virtual environment to install the Python tools into.",
  INSTALL_FAILED: "Installing dependencies failed.",
  HOOKS_NOT_SELECTED: "`--install-hooks` was passed without the lefthook tool.",
  HOOKS_NO_REPOSITORY: "The project isn't in a Git repository.",
  HOOKS_NOT_GIT_ROOT: "The project isn't the root of its Git repository.",
  HOOKS_PATH_CUSTOM: "Git's `core.hooksPath` points to another hook manager.",
  HOOKS_EXISTING: "The repository has hooks that Lefthook would replace.",
  HOOKS_LEFTHOOK_MISSING: "The Lefthook binary isn't installed.",
  HOOKS_ACTIVATION_FAILED: "Activating the Git hooks failed.",
  HOOKS_CLEANUP: "Lefthook's hooks stay installed after the lefthook tool is removed.",
  INTERNAL_ERROR: "An unexpected error stopped the run.",
} as const satisfies Record<string, string>;

export type DiagnosticCode = keyof typeof diagnosticCatalog;

export type Severity = "error" | "warning" | "info";

/** Every code in the catalog, in catalog order. */
export const diagnosticCodes = Object.keys(diagnosticCatalog) as DiagnosticCode[];

/**
 * A stable, machine-readable message about the request, the project, or the plan.
 */
export interface Diagnostic {
  code: DiagnosticCode;
  severity: Severity;
  message: string;
  path?: string;

  /**
   * The message for the wizard, when its fix differs from the one `message` gives with flags. It isn't part
   * of the JSON document.
   */
  wizard?: string;
}

/**
 * A message worded twice: for a run with flags, and for the wizard, where an answer or an action fixes the
 * problem instead of a flag.
 */
export interface Wording {
  flags: string;
  wizard: string;
}

/**
 * Builds a diagnostic, leaving out an undefined path.
 */
function make(severity: Severity, code: DiagnosticCode, message: string | Wording, path?: string): Diagnostic {
  const text = typeof message === "string" ? { message } : { message: message.flags, wizard: message.wizard };

  return { code, severity, ...text, ...(path === undefined ? {} : { path }) };
}

/**
 * Builds an error, which stops the run.
 */
export function error(code: DiagnosticCode, message: string | Wording, path?: string): Diagnostic {
  return make("error", code, message, path);
}

/**
 * Builds a warning, which the run reports and continues past.
 */
export function warning(code: DiagnosticCode, message: string | Wording, path?: string): Diagnostic {
  return make("warning", code, message, path);
}

/**
 * Builds an informational note.
 */
export function info(code: DiagnosticCode, message: string | Wording, path?: string): Diagnostic {
  return make("info", code, message, path);
}

/**
 * Returns a diagnostic as the JSON document publishes it, without the wizard's wording.
 */
export function published({ wizard: _wizard, ...diagnostic }: Diagnostic): Diagnostic {
  return diagnostic;
}
