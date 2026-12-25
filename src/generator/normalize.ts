/**
 * Normalizes prompts, flags, and saved selections into one typed request. Explicit flags override saved
 * values, preset defaults fill omitted values, and an explicit empty list clears a selection. List fields
 * (languages, ui, tools, packages) replace; standards merge by language. `addTools` and `removeTools`
 * change the tool list that results.
 */

import type {
  AgentCommitMode,
  CommitMessageMode,
  Diagnostic,
  LanguageId,
  LayoutId,
  PackageOverrides,
  PresetId,
  PythonInstaller,
  PythonSelections,
  Selections,
  StandardId,
  ToolId,
  UiId,
} from "../contracts.js";
import {
  defaultStandard,
  languages as languageRegistry,
  presetExclusions,
  projects,
  sharedStandardGroups,
  supportedStandardCombinations,
  tools,
  uis,
  universalTools,
} from "../components/registry.js";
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
import { exclusionProblem } from "../components/exclusions.js";
import type { ToolDefinition } from "../components/tools/types.js";
import { normalizeProjectPath, unsupportedPathCharacter } from "../platform/filesystem.js";
import type { SavedConfig } from "../schemas/config.js";
import { scopedName } from "./workspaces.js";
import { isSchemeName } from "./xcode.js";

/**
 * Selection values supplied on the command line or by the wizard, before validation.
 */
export interface SelectionInput {
  project?: string;
  layout?: string;
  packages?: string[];
  languages?: string[];
  ui?: string[];
  standards?: string[];
  tools?: string[];

  /** Tools to add to the list that `tools`, the saved config, or the defaults give. */
  addTools?: string[];

  /** Tools to take out of that list. */
  removeTools?: string[];
  commitMessages?: string;
  agentCommits?: string;
  pythonInstaller?: string;

  /** The virtual environment pip installs into. An empty value clears the saved one. */
  pythonEnvironment?: string;

  /** The scheme the Xcode build builds. An empty value clears the saved one. */
  xcodeScheme?: string;

  /** The dialect SQLFluff reads. */
  sqlDialect?: string;
}

export interface NormalizeResult {
  selections?: Selections;
  diagnostics: Diagnostic[];
}

/**
 * The default tools: the universal set plus the tools for each selected language, without the opt-in ones
 * the preset doesn't turn on.
 */
export function defaultTools(languages: readonly LanguageId[], project: PresetId): ToolId[] {
  const selected = new Set<ToolId>(universalTools);
  const { add = [], remove = [] } = projects[project].tools ?? {};

  for (const id of toolIds) {
    const tool: ToolDefinition = tools[id];

    const isDefault =
      (tool.presets === undefined || tool.presets.includes(project)) &&
      (add.includes(id) || (tool.optIn !== true && !remove.includes(id)));

    if (isDefault && tool.languages.some((language) => languages.includes(language))) {
      selected.add(id);
    }
  }

  return toolIds.filter((id) => selected.has(id));
}

/**
 * Validates a list of IDs, reports unknown ones, and returns the known IDs in registry order.
 */
function pickIds<T extends string>(
  values: readonly string[],
  allowed: readonly T[],
  label: string,
  diagnostics: Diagnostic[],
): T[] {
  for (const value of values) {
    if (!allowed.includes(value as T)) {
      diagnostics.push({
        code: "SELECTION_UNKNOWN_ID",
        severity: "error",
        message: `Unknown ${label} "${value}". Use ${allowed.join(", ")}.`,
      });
    }
  }

  return allowed.filter((id) => values.includes(id));
}

/**
 * Names presets as prose, such as `the web-frontend and wordpress-plugin presets`.
 */
function presetList(presets: readonly PresetId[]): string {
  const names =
    presets.length < 3 ? presets.join(" and ") : `${presets.slice(0, -1).join(", ")}, and ${presets.at(-1)}`;

  return `the ${names} preset${presets.length > 1 ? "s" : ""}`;
}

/**
 * Formats the supported standard combinations for diagnostics.
 */
function supportedCombinationsText(): string {
  return supportedStandardCombinations
    .map((row) =>
      Object.entries(row)
        .map(([language, standard]) => `${language}=${standard}`)
        .join(" with "),
    )
    .join("; ");
}

/**
 * Returns the normalized path of a virtual environment that can be saved, or undefined for one that isn't a
 * directory inside the project.
 */
export function environmentPath(environment: string): string | undefined {
  const path = normalizeProjectPath(environment);

  return path === undefined || path === "." || unsupportedPathCharacter(path) !== undefined ? undefined : path;
}

/**
 * Validates the Python installer and virtual environment, from flags or the saved selections. An environment
 * outside the project differs on every machine, so it can't be saved.
 */
function pythonSelections(
  input: SelectionInput,
  saved: SavedConfig["python"],
  diagnostics: Diagnostic[],
): PythonSelections {
  const installer = input.pythonInstaller ?? saved?.installer;
  const environment = input.pythonEnvironment ?? saved?.environment;

  if (installer !== undefined && !pythonInstallers.includes(installer as PythonInstaller)) {
    diagnostics.push({
      code: "SELECTION_UNKNOWN_ID",
      severity: "error",
      message: `Unknown Python installer "${installer}". Use ${pythonInstallers.join(" or ")}.`,
    });
  }

  const path = environment === undefined || environment === "" ? undefined : environmentPath(environment);

  if (environment !== undefined && environment !== "" && path === undefined) {
    diagnostics.push({
      code: "SELECTION_INVALID_PYTHON_ENVIRONMENT",
      severity: "error",
      path: environment,
      message: `The Python environment ${JSON.stringify(environment)} must be a directory inside the project whose path holds only letters, digits, spaces, ".", "_", and "-". To use one elsewhere, leave the environment out and activate it before you run Configra and the checks.`,
    });
  }

  if (path !== undefined && installer === "uv") {
    diagnostics.push({
      code: "SELECTION_PYTHON_ENVIRONMENT_UNUSED",
      severity: "warning",
      path,
      message: `uv manages the project's .venv itself, so the saved environment ${path} isn't used. Select it with --python-installer pip, or clear it with --python-environment=.`,
    });
  }

  return {
    ...(installer === undefined ? {} : { installer: installer as PythonInstaller }),
    ...(path === undefined ? {} : { environment: path }),
  };
}

/**
 * Normalizes and validates one request.
 */
export function normalizeSelections(
  input: SelectionInput,
  saved: SavedConfig | undefined,
  fallbackProject: PresetId,
): NormalizeResult {
  const diagnostics: Diagnostic[] = [];
  const projectValue = input.project ?? saved?.project ?? fallbackProject;

  if (!presetIds.includes(projectValue as PresetId)) {
    diagnostics.push({
      code: "SELECTION_UNKNOWN_ID",
      severity: "error",
      message: `Unknown project preset "${projectValue}". Use ${presetIds.join(", ")}.`,
    });

    return { diagnostics };
  }

  const project = projectValue as PresetId;
  const preset = projects[project];
  const layoutValue = input.layout ?? saved?.layout ?? "single";

  if (!layoutIds.includes(layoutValue as LayoutId)) {
    diagnostics.push({
      code: "SELECTION_UNKNOWN_ID",
      severity: "error",
      message: `Unknown layout "${layoutValue}". Use ${layoutIds.join(", ")}.`,
    });
  }

  const layout = layoutValue as LayoutId;
  const languages = pickIds<LanguageId>(
    input.languages ?? saved?.languages ?? preset.languages,
    languageIds,
    "language",
    diagnostics,
  );
  const ui = pickIds<UiId>(input.ui ?? saved?.ui ?? preset.ui, uiIds, "UI", diagnostics);
  const removedTools = pickIds<ToolId>(input.removeTools ?? [], toolIds, "tool", diagnostics);
  const toolList = pickIds<ToolId>(
    [...(input.tools ?? saved?.tools ?? defaultTools(languages, project)), ...(input.addTools ?? [])],
    toolIds,
    "tool",
    diagnostics,
  ).filter((id) => !removedTools.includes(id));

  // The saved tool list wins over a new language's defaults, so say which tools would check it.
  if (input.languages !== undefined && input.tools === undefined && saved?.tools !== undefined) {
    const known = saved.languages ?? preset.languages;
    const missing = (language: LanguageId) =>
      defaultTools([language], project).filter(
        (id) => tools[id].languages.includes(language) && !toolList.includes(id) && !removedTools.includes(id),
      );
    const unchecked = languages.filter((language) => !known.includes(language) && missing(language).length > 0);
    const suggested = toolIds.filter((id) => unchecked.some((language) => missing(language).includes(id)));

    if (unchecked.length > 0) {
      diagnostics.push({
        code: "SELECTION_LANGUAGE_WITHOUT_TOOLS",
        severity: "warning",
        message: `The saved tool list stays as it is when a language is added, so ${new Intl.ListFormat("en").format(unchecked)} ${unchecked.length > 1 ? "don't get their" : "doesn't get its"} default tools. Pass --add-tools ${suggested.join(",")} to set them up.`,
      });
    }
  }

  // commitlint checks Conventional Commits, so selecting it for a new setup selects that mode. Otherwise the
  // checks run through Lefthook, so they're off by default without it.
  const commitDefault = toolList.includes("commitlint")
    ? "conventional"
    : toolList.includes("lefthook")
      ? "plain"
      : "off";
  const commitValue = input.commitMessages ?? saved?.commitMessages ?? commitDefault;

  if (!commitMessageModes.includes(commitValue as CommitMessageMode)) {
    diagnostics.push({
      code: "SELECTION_UNKNOWN_ID",
      severity: "error",
      message: `Unknown commit-message mode "${commitValue}". Use ${commitMessageModes.join(", ")}.`,
    });
  }

  const agentCommitValue = input.agentCommits ?? saved?.agentCommits ?? "on-request";

  if (!agentCommitModes.includes(agentCommitValue as AgentCommitMode)) {
    diagnostics.push({
      code: "SELECTION_UNKNOWN_ID",
      severity: "error",
      message: `Unknown agent commit mode "${agentCommitValue}". Use ${agentCommitModes.join(" or ")}.`,
    });
  }

  // Standards merge by language: the preset's standard, then saved values, then flags.
  const merged: Partial<Record<LanguageId, StandardId>> = Object.fromEntries(
    languages.map((language) => [language, defaultStandard(language, preset.standard)]),
  );
  const explicit = new Set<LanguageId>();

  for (const [language, standard] of Object.entries(saved?.standards ?? {})) {
    merged[language as LanguageId] = defaultStandard(language as LanguageId, standard);
  }

  for (const entry of input.standards ?? []) {
    const match = /^([^=]+)=(.+)$/.exec(entry);

    if (!match) {
      diagnostics.push({
        code: "SELECTION_INVALID_STANDARD",
        severity: "error",
        message: `--standard expects <language>=<id>, such as php=wordpress, not "${entry}".`,
      });

      continue;
    }

    const [, language, standard] = match as unknown as [string, LanguageId, StandardId];

    if (!languageIds.includes(language)) {
      diagnostics.push({
        code: "SELECTION_UNKNOWN_ID",
        severity: "error",
        message: `Unknown language "${language}" in --standard. Use ${languageIds.join(", ")}.`,
      });
    } else if (!standardIds.includes(standard)) {
      diagnostics.push({
        code: "SELECTION_UNKNOWN_ID",
        severity: "error",
        message: `Unknown standard "${standard}" in --standard. Use ${standardIds.join(", ")}.`,
      });
    } else if (languageRegistry[language].standards[standard] === undefined) {
      diagnostics.push({
        code: "SELECTION_INVALID_STANDARD",
        severity: "error",
        message: `${languageRegistry[language].label} has only the ${Object.keys(languageRegistry[language].standards).join(" and ")} standard, not ${standard}.`,
      });
    } else {
      merged[language] = standard;
      explicit.add(language);
    }
  }

  const standards: Partial<Record<LanguageId, StandardId>> = {};

  for (const language of languageIds) {
    const standard = merged[language];

    if (standard && languages.includes(language)) {
      standards[language] = standard;
    } else if (standard && explicit.has(language)) {
      diagnostics.push({
        code: "SELECTION_STANDARD_UNUSED",
        severity: "warning",
        message: `--standard ${language}=${standard} has no effect because ${language} isn't selected.`,
      });
    }
  }

  for (const group of sharedStandardGroups) {
    const used = new Set(group.languages.map((language) => standards[language]).filter(Boolean));

    if (used.size > 1) {
      diagnostics.push({
        code: "SELECTION_UNSUPPORTED_STANDARDS",
        severity: "error",
        message: `${group.languages.join(" and ")} share one ${group.installation} installation, so they must use the same standard. Supported combinations: ${supportedCombinationsText()}.`,
      });
    }
  }

  for (const id of toolList) {
    const tool = tools[id];

    if (tool.languages.length > 0 && !tool.languages.some((language) => languages.includes(language))) {
      diagnostics.push({
        code: "SELECTION_TOOL_NEEDS_LANGUAGE",
        severity: "error",
        message: `${tool.label} needs ${tool.languages.join(" or ")} in the language list.`,
      });
    }
  }

  const scriptStandard = standards.javascript ?? standards.typescript;

  for (const id of ui) {
    const framework = uis[id];

    if (preset.onlyUi !== undefined && !preset.onlyUi.includes(id)) {
      diagnostics.push({
        code: "SELECTION_UI_PRESET_UNSUPPORTED",
        severity: "error",
        message: `${framework.label} doesn't work with the ${project} preset. Leave ${id} out of --ui.`,
        wizard: `${framework.label} doesn't work with the ${preset.label} preset. Clear it under "UI frameworks".`,
      });
    }

    if (scriptStandard === undefined) {
      diagnostics.push({
        code: "SELECTION_UI_NEEDS_LANGUAGE",
        severity: "error",
        message: `${framework.label} needs javascript or typescript in the language list.`,
      });
    } else if (framework.standard !== undefined && framework.standard !== scriptStandard) {
      diagnostics.push({
        code: "SELECTION_UI_STANDARD_UNSUPPORTED",
        severity: "error",
        message: `${framework.label} is set up for the ${framework.standard} JavaScript standard only. The ${scriptStandard} rules are written for React. Pass ${languages
          .filter((language) => language === "javascript" || language === "typescript")
          .map((language) => `--standard ${language}=${framework.standard}`)
          .join(" ")}, or leave ${id} out of --ui.`,
        wizard: `${framework.label} is set up for the ${framework.standard} JavaScript standard only. Choose it under "Coding standards", or clear ${framework.label} under "UI frameworks".`,
      });
    }
  }

  for (const id of toolList) {
    const { label, presets, conflicts = [] }: ToolDefinition = tools[id];

    if (presets !== undefined && !presets.includes(project)) {
      diagnostics.push({
        code: "SELECTION_TOOL_PRESET_UNSUPPORTED",
        severity: "error",
        message: `${label} works only with ${presetList(presets)}, not ${project}. Leave ${id} out of the tool list, such as with --remove-tools ${id}.`,
        wizard: `${label} works only with ${presetList(presets)}. Clear it under "Tools".`,
      });
    }

    for (const other of conflicts.filter((conflict) => toolList.includes(conflict))) {
      diagnostics.push({
        code: "SELECTION_TOOLS_CONFLICT",
        severity: "error",
        message: `${label} and ${tools[other].label} write the same files or scripts, so select one of them. Leave ${id} or ${other} out of the tool list, such as with --remove-tools ${other}.`,
        wizard: `${label} and ${tools[other].label} write the same files or scripts. Clear one of them under "Tools".`,
      });
    }
  }

  if (toolList.includes("commitlint") && commitValue !== "conventional") {
    diagnostics.push({
      code: "SELECTION_COMMITLINT_NEEDS_CONVENTIONAL",
      severity: "error",
      message: `commitlint checks Conventional Commits, so it needs --commit-messages conventional, not ${commitValue}. Pass it, or leave commitlint out of the tool list.`,
      wizard: `commitlint checks Conventional Commits. Choose that under "Commit messages", or clear commitlint under "Tools".`,
    });
  }

  const packageValues = input.packages ?? saved?.packages ?? [];
  const packages: string[] = [];

  for (const value of packageValues) {
    // A scoped name selects an npm workspace, which the workflow resolves to its directory.
    if (scopedName.test(value)) {
      if (!packages.includes(value)) {
        packages.push(value);
      }

      continue;
    }

    const normalized = normalizeProjectPath(value);
    const problem = normalized === undefined ? undefined : unsupportedPathCharacter(normalized);

    if (normalized === undefined || normalized === ".") {
      diagnostics.push({
        code: "SELECTION_INVALID_PACKAGE",
        severity: "error",
        path: value,
        message: `Package path "${value}" must be a directory or file inside the project, relative to its root.`,
      });
    } else if (problem !== undefined) {
      diagnostics.push({
        code: "SELECTION_INVALID_PACKAGE",
        severity: "error",
        path: value,
        message: `Package path ${JSON.stringify(value)} ${problem}. The generated globs and scripts use package paths as written, so they may hold only letters, digits, spaces, ".", "_", and "-". Rename the directory to select it.`,
      });
    } else if (!packages.includes(normalized)) {
      packages.push(normalized);
    }
  }

  if (packages.length > 0 && !preset.usesPackages && layout !== "nested") {
    diagnostics.push({
      code: "SELECTION_PACKAGES_UNSUPPORTED",
      severity: "error",
      message: `The ${project} preset checks the whole project in the single layout, so it takes no selected directories. Use --layout nested to give each one its own tooling, or clear them with --package=.`,
    });
  }

  // A package's settings stay saved while it's selected, whichever layout applies them.
  const overrides: Record<string, PackageOverrides> = {};

  for (const [key, value] of Object.entries(saved?.overrides ?? {})) {
    const path = normalizeProjectPath(key) ?? key;

    if (packages.includes(path)) {
      overrides[path] = value;
    } else if (Object.keys(value).some((setting) => setting !== "project" && setting !== "python")) {
      // An entry that holds only the preset and Python installer Configra filled in goes without a note.
      diagnostics.push({
        code: "SELECTION_OVERRIDE_UNUSED",
        severity: "warning",
        path: key,
        message: `overrides lists ${JSON.stringify(key)}, which isn't a selected package, so Configra drops the entry.`,
      });
    }
  }

  for (const entry of saved?.exclusions?.add ?? []) {
    const problem = exclusionProblem(entry);

    if (problem !== undefined) {
      diagnostics.push({ code: "SELECTION_INVALID_EXCLUSION", severity: "error", path: entry, message: problem });
    }
  }

  const defaults = presetExclusions(project, toolList);

  for (const entry of saved?.exclusions?.remove ?? []) {
    if (!defaults.includes(entry)) {
      diagnostics.push({
        code: "SELECTION_UNKNOWN_EXCLUSION",
        severity: "warning",
        path: entry,
        message: `exclusions.remove lists ${JSON.stringify(entry)}, which isn't a default exclusion, so it has no effect. The defaults are ${defaults.join(", ")}.`,
      });
    }
  }

  const repositories: string[] = [];

  for (const value of saved?.repositories ?? []) {
    const normalized = normalizeProjectPath(value);
    const problem = normalized === undefined ? undefined : unsupportedPathCharacter(normalized);

    if (normalized === undefined || normalized === "." || problem !== undefined) {
      diagnostics.push({
        code: "SELECTION_INVALID_REPOSITORY",
        severity: "error",
        path: value,
        message:
          problem === undefined
            ? `Repository path ${JSON.stringify(value)} must be a directory inside the project, relative to its root.`
            : `Repository path ${JSON.stringify(value)} ${problem}. The generated ignore rules use repository paths as written, so they may hold only letters, digits, spaces, ".", "_", and "-". Rename the directory or move it out of the project.`,
      });
    } else if (!repositories.includes(normalized)) {
      repositories.push(normalized);
    }
  }

  repositories.sort();

  if (commitValue !== "off" && !toolList.includes("lefthook")) {
    diagnostics.push({
      code: "SELECTION_COMMIT_MESSAGES_NEED_LEFTHOOK",
      severity: "warning",
      message: "Commit-message checks run through Lefthook, which isn't selected, so no commit-msg hook is generated.",
    });
  }

  const python = pythonSelections(input, saved?.python, diagnostics);
  const scheme = input.xcodeScheme ?? saved?.xcode?.scheme ?? "";

  const dialectValue = input.sqlDialect ?? saved?.sql?.dialect;
  const dialect = sqlDialects.find((id) => id === dialectValue);

  if (dialectValue !== undefined && dialect === undefined) {
    diagnostics.push({
      code: "SELECTION_UNKNOWN_ID",
      severity: "error",
      message: `Unknown SQL dialect "${dialectValue}". Use ${sqlDialects.slice(0, -1).join(", ")}, or ${String(sqlDialects.at(-1))}.`,
    });
  }

  if (scheme !== "" && !isSchemeName(scheme)) {
    diagnostics.push({
      code: "SELECTION_INVALID_XCODE_SCHEME",
      severity: "error",
      message: `The Xcode scheme ${JSON.stringify(scheme)} goes into the generated scripts, so it must start with a letter or digit and hold only letters, digits, spaces, ".", "_", "-", "+", "(", and ")". Rename the scheme in Xcode.`,
    });
  }

  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    return { diagnostics };
  }

  const wordpressPackages = saved?.wordpress?.packages ?? {};

  const namedPaths = namedPackagePaths(project, layout, packages);

  return {
    diagnostics,
    selections: {
      project,
      layout,
      packages: packages.sort(),
      overrides,
      workspaces: {},
      languages,
      ui,
      standards,
      tools: toolList,
      commitMessages: commitValue as CommitMessageMode,
      agentCommits: agentCommitValue as AgentCommitMode,
      exclusions: { add: saved?.exclusions?.add ?? [], remove: saved?.exclusions?.remove ?? [] },
      repositories,
      formatting: { ...saved?.formatting },
      php: {
        ...(saved?.php?.targetVersion ? { targetVersion: saved.php.targetVersion } : {}),
        ...(saved?.php?.phpstanLevel !== undefined ? { phpstanLevel: saved.php.phpstanLevel } : {}),
        scanDirectories: { remove: saved?.php?.scanDirectories?.remove ?? [] },
      },
      python,
      xcode: scheme === "" ? {} : { scheme },
      sql: dialect === undefined ? {} : { dialect },
      wordpress: {
        ...(saved?.wordpress?.minimumVersion ? { minimumVersion: saved.wordpress.minimumVersion } : {}),
        packages: Object.fromEntries(Object.entries(wordpressPackages).filter(([path]) => namedPaths.includes(path))),
      },
      decisions: { ...saved?.decisions },
    },
  };
}

/**
 * Returns the paths whose text domain and prefix are saved: a site's and a nested layout's selected packages,
 * and the root of a single plugin or theme.
 */
export function namedPackagePaths(project: PresetId, layout: LayoutId, packages: string[]): string[] {
  const preset = projects[project];

  return [...(preset.usesPackages || layout === "nested" ? packages : []), ...(preset.rootPackage ? ["."] : [])];
}

/**
 * Converts normalized selections to the saved config shape, keeping only settings that carry information.
 */
export function toSavedConfig(selections: Selections, schemaUrl: string): SavedConfig {
  // An npm workspace with a name of its own is saved under that name, and every other package under its path.
  const saved = (path: string) => selections.workspaces[path] ?? path;
  const renamed = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).map(([path, value]) => [saved(path), value]));

  const config: SavedConfig = {
    $schema: schemaUrl,
    version: 1,
    project: selections.project,
    ...(selections.layout === "nested" ? { layout: selections.layout } : {}),
    ...(selections.packages.length > 0 || projects[selections.project].usesPackages
      ? { packages: selections.packages.map(saved).sort() }
      : {}),
    ...(Object.keys(selections.overrides).length > 0
      ? {
          overrides: Object.fromEntries(
            Object.entries(renamed(selections.overrides)).sort(([a], [b]) => a.localeCompare(b)),
          ),
        }
      : {}),
    languages: selections.languages,
    ui: selections.ui,
    standards: selections.standards,
    tools: selections.tools,
    commitMessages: selections.commitMessages,

    // Only AGENTS.md reads it, so it isn't saved at its default without that tool.
    ...(selections.tools.includes("agents-md") || selections.agentCommits !== "on-request"
      ? { agentCommits: selections.agentCommits }
      : {}),
  };

  if (selections.exclusions.add.length > 0 || selections.exclusions.remove.length > 0) {
    config.exclusions = {
      ...(selections.exclusions.add.length > 0 ? { add: selections.exclusions.add } : {}),
      ...(selections.exclusions.remove.length > 0 ? { remove: selections.exclusions.remove } : {}),
    };
  }

  if (selections.repositories.length > 0) {
    config.repositories = selections.repositories;
  }

  if (Object.keys(selections.formatting).length > 0) {
    config.formatting = selections.formatting;
  }

  const php = {
    ...(selections.php.targetVersion ? { targetVersion: selections.php.targetVersion } : {}),
    ...(selections.php.phpstanLevel !== undefined ? { phpstanLevel: selections.php.phpstanLevel } : {}),
    ...(selections.php.scanDirectories.remove.length > 0
      ? { scanDirectories: { remove: selections.php.scanDirectories.remove } }
      : {}),
  };

  if (Object.keys(php).length > 0) {
    config.php = php;
  }

  if (Object.keys(selections.python).length > 0) {
    config.python = selections.python;
  }

  if (selections.xcode.scheme !== undefined) {
    config.xcode = selections.xcode;
  }

  if (selections.sql.dialect !== undefined) {
    config.sql = selections.sql;
  }

  const wordpress = {
    ...(selections.wordpress.minimumVersion ? { minimumVersion: selections.wordpress.minimumVersion } : {}),
    ...(Object.keys(selections.wordpress.packages).length > 0
      ? { packages: renamed(selections.wordpress.packages) }
      : {}),
  };

  if (Object.keys(wordpress).length > 0) {
    config.wordpress = wordpress;
  }

  if (Object.keys(selections.decisions).length > 0) {
    config.decisions = Object.fromEntries(Object.entries(selections.decisions).sort(([a], [b]) => a.localeCompare(b)));
  }

  return config;
}
