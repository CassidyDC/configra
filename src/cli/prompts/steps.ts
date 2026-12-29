/**
 * The wizard's steps. Each step asks its question, returns the updated answers, and names the steps that
 * depend on its answer, which the wizard asks again when the answer changes.
 */

import type {
  AgentCommitMode,
  CommitMessageMode,
  DiscoveryReport,
  LanguageId,
  LayoutId,
  PresetId,
  PythonInstaller,
  PythonSelections,
  SqlDialect,
  SqlSelections,
  StandardId,
  ToolId,
  UiId,
  WordPressPackageSettings,
  XcodeSelections,
} from "../../contracts.js";
import { defaultStandard, languages, projects, sharedStandardGroups, tools, uis } from "../../components/registry.js";
import { pythonPackageTools } from "../../components/tools/python/shared.js";
import type { ToolDefinition } from "../../components/tools/types.js";
import { defaultTools, environmentPath } from "../../generator/normalize.js";
import { isPackageFile, wordpressPackagePaths } from "../../generator/wordpress.js";
import { isFolderName, scopedName } from "../../generator/workspaces.js";
import { isSchemeName } from "../../generator/xcode.js";
import {
  agentCommitModes,
  commitMessageModes,
  languageIds,
  presetIds,
  sqlDialects,
  standardIds,
  toolIds,
  uiIds,
} from "../../ids.js";
import { canceled, type Canceled, type Choice, type Prompter } from "./prompter.js";

/**
 * What the wizard knows about the project: the discovery report, plus lookups it makes on demand.
 */
export type Discovery = DiscoveryReport & {
  /** Returns whether the project has a directory at a path. */
  hasDirectory: (path: string) => boolean;

  /** Lists plugin and theme candidates under a content directory, such as `wp-content/`. */
  candidatesUnder: (base: string) => string[];

  /** Suggests the text domain and prefix of a selected directory or npm workspace from its headers and name. */
  suggestNames: (entry: string) => Required<WordPressPackageSettings>;

  /** What the project's files say about its Python setup: its installer, its virtual environment, and where pip reads. */
  python: PythonSelections & { requirementsFile: string };

  /** The Xcode schemes the project shares. */
  schemes: string[];

  /** The dialect the project's own SQLFluff configuration names. */
  sqlDialect?: SqlDialect;

  /** Lists the directories a preset gives their own tooling unless the answers say otherwise. */
  suggestPackages: (project: PresetId) => string[];
};

/**
 * The wizard's answers, which become the same fields the selection flags fill.
 */
export interface Answers {
  project: PresetId;
  packages: string[];
  layout: LayoutId;
  languages: LanguageId[];
  ui: UiId[];
  standards: Partial<Record<LanguageId, StandardId>>;
  tools: ToolId[];
  commitMessages: CommitMessageMode;
  agentCommits: AgentCommitMode;
  python: PythonSelections;
  xcode: XcodeSelections;
  sql: SqlSelections;
  wordpress: Record<string, WordPressPackageSettings>;
}

export type StepId =
  | "project"
  | "packages"
  | "nested"
  | "layout"
  | "customize"
  | "python"
  | "xcode"
  | "sql"
  | "languages"
  | "ui"
  | "standards"
  | "tools"
  | "names"
  | "commitMessages"
  | "agentCommits";

/**
 * One wizard step.
 */
interface Step {
  /** What the review and the error prompt call the step. */
  label: string;

  /** The steps asked again after this one, because its answer changes theirs. */
  dependents?: StepId[];

  /** Asks the step's question and returns the updated answers. */
  ask(answers: Answers, discovery: Discovery, prompter: Prompter): Promise<Answers | Canceled>;
}

/**
 * Returns whether the answers select a directory that can carry its own setup, which is when the wizard
 * asks for the layout.
 */
export function offersLayout(answers: Answers): boolean {
  return projects[answers.project].usesPackages && answers.packages.some((path) => !isPackageFile(path));
}

/**
 * Returns whether the wizard asks a step for these answers.
 */
export function asksStep(step: StepId, answers: Answers, discovery: Discovery): boolean {
  const { usesPackages } = projects[answers.project];

  if (step === "packages") {
    return usesPackages;
  }

  // Another project offers its directories that hold a manifest of their own, and any already selected.
  if (step === "nested") {
    return !usesPackages && (discovery.packages.length > 0 || answers.packages.length > 0);
  }

  if (step === "python") {
    return answers.tools.some((tool) => pythonPackageTools.includes(tool));
  }

  if (step === "xcode") {
    return answers.tools.includes("xcodebuild");
  }

  if (step === "sql") {
    return answers.tools.includes("sqlfluff");
  }

  if (step === "standards") {
    return standardQuestions(answers.languages).length > 0;
  }

  // Only AGENTS.md says when to commit.
  if (step === "agentCommits") {
    return answers.tools.includes("agents-md");
  }

  return step !== "layout" || offersLayout(answers);
}

/**
 * Returns whether the project's files or an earlier answer already settle a step, so the wizard asks it only
 * when the user wants to change it: the Python installer, the scheme of a project that shares only one, or the
 * SQL dialect.
 */
export function isSettled(step: StepId, answers: Answers, discovery: Discovery): boolean {
  if (step === "python") {
    return (answers.python.installer ?? discovery.python.installer) !== undefined;
  }

  if (step === "sql") {
    return (answers.sql.dialect ?? discovery.sqlDialect) !== undefined;
  }

  return step === "xcode" && (answers.xcode.scheme !== undefined || discovery.schemes.length === 1);
}

/**
 * Returns whether the WordPress PHP checks need a text domain and prefix for each selected directory, or
 * for the plugin or theme at the root.
 */
export function needsNames(answers: Answers): boolean {
  return (
    wordpressPackagePaths(answers).length > 0 &&
    answers.languages.includes("php") &&
    answers.standards.php === "wordpress" &&
    answers.tools.includes("phpcs")
  );
}

const commitMessageLabels: Record<CommitMessageMode, Choice<CommitMessageMode>> = {
  plain: { value: "plain", label: "Plain sentences", hint: "Add the login form" },
  conventional: { value: "conventional", label: "Conventional Commits", hint: "feat(auth): add the login form" },
  off: { value: "off", label: "Don't check commit messages" },
};

const agentCommitLabels: Record<AgentCommitMode, Choice<AgentCommitMode>> = {
  "on-request": { value: "on-request", label: "Only when asked" },
  "when-verified": { value: "when-verified", label: "Each completed task, once the checks pass" },
};

/** The names of the dialects whose IDs don't say them. SQLFluff's own names for the others are clear enough. */
const sqlDialectLabels: Partial<Record<SqlDialect, string>> = {
  mysql: "MySQL",
  postgres: "PostgreSQL",
  sqlite: "SQLite",
  mariadb: "MariaDB",
  tsql: "SQL Server (T-SQL)",
  oracle: "Oracle",
  ansi: "Standard SQL (ANSI)",
};

/**
 * Keeps the IDs in their registry order.
 */
function ordered<Id extends string>(order: readonly Id[], ids: Iterable<Id>): Id[] {
  const selected = new Set(ids);

  return order.filter((id) => selected.has(id));
}

/**
 * The tools a selection offers: universal tools and those for a selected language, when the preset fits.
 */
function offeredTools(selected: readonly LanguageId[], project: PresetId): ToolId[] {
  return toolIds.filter((id) => {
    const tool: ToolDefinition = tools[id];

    if (tool.presets !== undefined && !tool.presets.includes(project)) {
      return false;
    }

    return tool.languages.length === 0 || tool.languages.some((language) => selected.includes(language));
  });
}

/**
 * The preset's defaults, with detected languages and UI added as suggestions.
 */
export function presetDefaults(project: PresetId, discovery: Discovery): Answers {
  const preset = projects[project];
  const packages = discovery.suggestPackages(project);

  // What discovery found in an app's frontend directory belongs to that directory's own setup.
  const found = packages.length > 0 ? { languages: [], ui: [] } : discovery;
  const selectedLanguages = ordered(languageIds, [...preset.languages, ...found.languages]);

  return {
    project,
    packages,
    layout: packages.length > 0 ? "nested" : "single",
    languages: selectedLanguages,
    ui: ordered(preset.onlyUi ?? uiIds, [...preset.ui, ...found.ui]),
    standards: Object.fromEntries(
      selectedLanguages.map((language) => [language, defaultStandard(language, preset.standard)]),
    ),
    tools: defaultTools(selectedLanguages, project),
    commitMessages: "plain",
    agentCommits: "on-request",
    python: {},
    xcode: {},
    sql: {},
    wordpress: {},
  };
}

/**
 * Lists the standards a language can use.
 */
function standardsOf(language: LanguageId): StandardId[] {
  return standardIds.filter((id) => languages[language].standards[id] !== undefined);
}

/**
 * Groups the selected languages that share one standard question, such as JavaScript and TypeScript. A
 * language with a single standard has no question.
 */
function standardQuestions(selected: readonly LanguageId[]): LanguageId[][] {
  const questions: LanguageId[][] = [];
  const asked = new Set<LanguageId>();

  for (const language of selected) {
    if (asked.has(language) || standardsOf(language).length < 2) {
      continue;
    }

    const group = sharedStandardGroups.find((shared) => shared.languages.includes(language))?.languages ?? [language];
    const members = group.filter((member) => selected.includes(member));

    members.forEach((member) => asked.add(member));
    questions.push(members);
  }

  return questions;
}

/**
 * Returns the choices for the directories found and the ones already selected, each by the entry Configra saves. An
 * npm workspace with a name of its own is offered by that name, except where the name is also a directory or the
 * workspace is already selected by its path.
 */
function packageChoices(
  found: readonly string[],
  selected: readonly string[],
  discovery: Discovery,
): { choices: Array<Choice<string>>; initial: string[] } {
  const workspaces = discovery.workspaces.filter((workspace) => {
    const { name, path } = workspace;

    if (isFolderName(workspace)) {
      return false;
    }

    return selected.includes(name)
      ? !discovery.packages.includes(name)
      : scopedName.test(name) || !(selected.includes(path) || discovery.hasDirectory(name));
  });
  const names = new Map(workspaces.map(({ name, path }) => [path, name]));
  const directories = new Map(workspaces.map(({ name, path }) => [name, path]));
  const entry = (path: string) => names.get(path) ?? path;
  const initial = [...new Set(selected.map(entry))];

  return {
    choices: [...new Set([...found.map(entry), ...initial])].sort().map((value) => ({
      value,
      label: value,
      ...(directories.has(value) ? { hint: `npm workspace in ${directories.get(value)}` } : {}),
    })),
    initial,
  };
}

/**
 * The steps, by ID.
 */
export const steps: Record<StepId, Step> = {
  project: {
    label: "Project preset",
    dependents: ["packages", "nested", "layout", "customize", "python", "xcode", "sql", "names"],
    async ask(answers, discovery, prompter) {
      const suggested = discovery.project;

      const project = await prompter.select<PresetId>({
        message: "What kind of project is this?",
        choices: presetIds.map((id) => ({
          value: id,
          label: projects[id].label,
          hint: id === suggested && id !== "node" ? `detected, ${projects[id].description}` : projects[id].description,
        })),
        initial: answers.project,
      });

      if (project === canceled) {
        return canceled;
      }

      return project === answers.project
        ? answers
        : {
            ...presetDefaults(project, discovery),
            commitMessages: answers.commitMessages,
            agentCommits: answers.agentCommits,
            python: answers.python,
            xcode: answers.xcode,
            sql: answers.sql,
          };
    },
  },
  packages: {
    label: "Plugin and theme directories",
    dependents: ["layout", "names"],
    async ask(answers, discovery, prompter) {
      let found = discovery.wordpress.candidates;

      // Ask where the plugins and themes are when the layout is unclear.
      if (discovery.wordpress.kind !== "site" && discovery.wordpress.kind !== "wp-content") {
        const base = await prompter.select<"wp-content/" | "root">({
          message: "Where are the site's plugins and themes?",
          choices: [
            { value: "wp-content/", label: "In wp-content/", hint: "a full WordPress site" },
            { value: "root", label: "At the root", hint: "a wp-content directory" },
          ],
          initial: discovery.wordpress.kind === "ambiguous" ? "wp-content/" : "root",
        });

        if (base === canceled) {
          return canceled;
        }

        found = discovery.candidatesUnder(base === "root" ? "" : base);
      }

      const offered = packageChoices(found, answers.packages, discovery);

      if (offered.choices.length === 0) {
        prompter.warn(
          "Configra found no plugin or theme directories, so the checks cover only the root files. To check a directory Configra didn't find, exit and run `configra init --package <path>`.",
        );

        return { ...answers, packages: [] };
      }

      const packages = await prompter.multiselect<string>({
        message: "Which plugin and theme directories should the checks cover?",
        ...offered,
      });

      return packages === canceled ? canceled : { ...answers, packages };
    },
  },
  nested: {
    label: "Directories with their own setup",
    async ask(answers, discovery, prompter) {
      const packages = await prompter.multiselect<string>({
        message:
          "Which directories should get their own config files, scripts, and installed tools? The root checks the rest, and everything when none is selected.",
        ...packageChoices(discovery.packages, answers.packages, discovery),
      });

      // Only the nested layout gives a directory of these projects its own setup.
      return packages === canceled
        ? canceled
        : { ...answers, packages, layout: packages.length > 0 ? "nested" : "single" };
    },
  },
  layout: {
    label: "Layout of the selected directories",
    async ask(answers, _discovery, prompter) {
      const layout = await prompter.select<LayoutId>({
        message: "Where should the checks for the selected directories live?",
        choices: [
          {
            value: "single",
            label: "At the site root",
            hint: "one set of config files, scripts, and installed tools for the whole site",
          },
          {
            value: "nested",
            label: "In each directory",
            hint: "each plugin and theme gets its own config files, scripts, and installed tools, and the root runs them all",
          },
        ],
        initial: answers.layout,
      });

      return layout === canceled ? canceled : { ...answers, layout };
    },
  },
  customize: {
    label: "Defaults or custom selections",
    async ask(answers, discovery, prompter) {
      const summary = [
        answers.languages.map((id) => languages[id].label).join(", ") || "no languages",
        answers.ui.length > 0 ? answers.ui.map((id) => uis[id].label).join(", ") : undefined,
        `${answers.tools.length} tools`,
      ]
        .filter(Boolean)
        .join("; ");
      const choice = await prompter.select<"defaults" | "customize">({
        message: `Use the ${projects[answers.project].label} defaults?`,
        choices: [
          { value: "defaults", label: "Use the defaults", hint: summary },
          { value: "customize", label: "Customize", hint: "languages, UI, standards, tools, and commit messages" },
        ],
        initial: "defaults",
      });

      if (choice === canceled) {
        return canceled;
      }

      if (choice === "defaults") {
        return answers;
      }

      let current = answers;

      // The wizard asks for the text domains and prefixes after this step, so they aren't asked here as well.
      for (const next of ["languages", "ui", "standards", "tools", "commitMessages", "agentCommits"] as const) {
        if (!asksStep(next, current, discovery)) {
          continue;
        }

        const result = await steps[next].ask(current, discovery, prompter);

        if (result === canceled) {
          return canceled;
        }

        current = result;
      }

      return current;
    },
  },
  languages: {
    label: "Languages",
    dependents: ["standards", "tools", "python", "xcode", "sql", "names"],
    async ask(answers, discovery, prompter) {
      const selected = await prompter.multiselect<LanguageId>({
        message: "Which languages should Configra check? Clear them all to keep only the universal tools.",
        choices: languageIds.map((id) => ({
          value: id,
          label: languages[id].label,
          ...(discovery.languages.includes(id) ? { hint: "detected" } : {}),
        })),
        initial: answers.languages,
      });

      if (selected === canceled) {
        return canceled;
      }

      const preset = projects[answers.project];
      const standards = Object.fromEntries(
        selected.map((language) => [
          language,
          answers.standards[language] ?? defaultStandard(language, preset.standard),
        ]),
      );
      const sameLanguages = selected.join() === answers.languages.join();

      return {
        ...answers,
        languages: selected,
        standards,
        tools: sameLanguages ? answers.tools : defaultTools(selected, answers.project),
      };
    },
  },
  ui: {
    label: "UI frameworks",
    async ask(answers, discovery, prompter) {
      const selected = await prompter.multiselect<UiId>({
        message: "Which UI frameworks does the project use?",
        choices: (projects[answers.project].onlyUi ?? uiIds).map((id) => ({
          value: id,
          label: uis[id].label,
          ...(discovery.ui.includes(id) ? { hint: "detected" } : {}),
        })),
        initial: answers.ui,
      });

      return selected === canceled ? canceled : { ...answers, ui: selected };
    },
  },
  standards: {
    label: "Coding standards",
    dependents: ["names"],
    async ask(answers, _discovery, prompter) {
      const standards = { ...answers.standards };

      for (const group of standardQuestions(answers.languages)) {
        const first = group[0] as LanguageId;

        const standard = await prompter.select<StandardId>({
          message: `Which coding standard should ${group.map((id) => languages[id].label).join(" and ")} use?`,
          choices: standardsOf(first).map((id) => ({
            value: id,
            label: id === "wordpress" ? "WordPress" : "Community",
            hint: languages[first].standards[id] ?? "",
          })),
          initial: standards[first] ?? projects[answers.project].standard,
        });

        if (standard === canceled) {
          return canceled;
        }

        group.forEach((language) => (standards[language] = standard));
      }

      return { ...answers, standards };
    },
  },
  tools: {
    label: "Tools",
    dependents: ["python", "xcode", "sql", "names", "agentCommits"],
    async ask(answers, _discovery, prompter) {
      const offered = offeredTools(answers.languages, answers.project);

      const selected = await prompter.multiselect<ToolId>({
        message: "Which tools should Configra set up?",
        choices: offered.map((id) => ({
          value: id,
          label: tools[id].label,
          hint: tools[id].description,
        })),
        initial: answers.tools.filter((id) => offered.includes(id)),
      });

      if (selected === canceled) {
        return canceled;
      }

      // commitlint checks Conventional Commits, so selecting it selects that mode.
      return {
        ...answers,
        tools: ordered(toolIds, selected),
        ...(selected.includes("commitlint") ? { commitMessages: "conventional" as const } : {}),
      };
    },
  },
  python: {
    label: "Python installer",
    async ask(answers, discovery, prompter) {
      const { requirementsFile, environment: found } = discovery.python;
      const current = answers.python.installer ?? discovery.python.installer;

      const installer = await prompter.select<PythonInstaller | "later">({
        message: "What installs this project's Python packages?",
        choices: [
          { value: "uv", label: "uv", hint: "declares the tools in pyproject.toml and locks them in uv.lock" },
          {
            value: "pip",
            label: "pip",
            hint: `declares the tools in ${requirementsFile} and installs into a virtual environment the project has`,
          },

          // A project whose installer is settled has nothing to leave open.
          ...(current === undefined
            ? [{ value: "later" as const, label: "Decide later", hint: "configures the tools without declaring them" }]
            : []),
        ],
        initial: current ?? "uv",
      });

      if (installer === canceled) {
        return canceled;
      }

      if (installer === "later") {
        return answers;
      }

      // uv fills its own environment, and pip finds one in the usual directories without an answer.
      if (installer === "uv" || (found !== undefined && answers.python.environment === undefined)) {
        return { ...answers, python: { installer } };
      }

      const environment = await prompter.text({
        message:
          "Which virtual environment should pip install into? Leave it empty to use .venv, venv, or the activated one.",
        initial: answers.python.environment ?? "",
        validate: (value) =>
          value.trim() === "" || environmentPath(value.trim()) !== undefined
            ? undefined
            : 'Use a directory inside the project whose path holds only letters, digits, spaces, ".", "_", and "-".',
      });

      if (environment === canceled) {
        return canceled;
      }

      const path = environmentPath(environment.trim());

      return { ...answers, python: { installer, ...(path === undefined ? {} : { environment: path }) } };
    },
  },
  xcode: {
    label: "Xcode scheme",
    async ask(answers, discovery, prompter) {
      const { scheme: current = discovery.schemes[0] ?? "" } = answers.xcode;

      const scheme = await prompter.text({
        message:
          discovery.schemes.length > 0
            ? `Which Xcode scheme should the build check build? The project shares ${discovery.schemes.join(", ")}.`
            : "Which Xcode scheme should the build check build? Share it in Xcode, so every checkout has it. Leave it empty to skip the check for now.",
        initial: current,
        validate: (value) =>
          value.trim() === "" || isSchemeName(value.trim())
            ? undefined
            : 'Start with a letter or digit, and use only letters, digits, spaces, ".", "_", "-", "+", "(", and ")".',
      });

      if (scheme === canceled) {
        return canceled;
      }

      return { ...answers, xcode: scheme.trim() === "" ? {} : { scheme: scheme.trim() } };
    },
  },
  sql: {
    label: "SQL dialect",
    async ask(answers, discovery, prompter) {
      const dialect = await prompter.select<SqlDialect>({
        message: "Which SQL dialect should SQLFluff read?",
        choices: sqlDialects.map((id) => ({ value: id, label: sqlDialectLabels[id] ?? id })),
        initial: answers.sql.dialect ?? discovery.sqlDialect ?? "mysql",
      });

      return dialect === canceled ? canceled : { ...answers, sql: { dialect } };
    },
  },
  names: {
    label: "Text domains and prefixes",
    async ask(answers, discovery, prompter) {
      if (!needsNames(answers)) {
        return answers;
      }

      const paths = wordpressPackagePaths(answers);
      const label = (path: string) => (path === "." ? `this ${projects[answers.project].rootPackage}` : path);
      const names = Object.fromEntries(
        paths.map((path) => [path, { ...discovery.suggestNames(path), ...answers.wordpress[path] }]),
      ) as Record<string, Required<WordPressPackageSettings>>;

      prompter.note(
        paths
          .map((path) => `${label(path)}\n  text domain: ${names[path]?.textDomain}\n  prefix: ${names[path]?.prefix}`)
          .join("\n"),
        "WordPress text domains and prefixes",
      );

      const accepted = await prompter.confirm({
        message: "Use these text domains and prefixes for the WordPress checks?",
        initial: true,
      });

      if (accepted === canceled) {
        return canceled;
      }

      if (!accepted) {
        for (const path of paths) {
          const current = names[path] as Required<WordPressPackageSettings>;

          const textDomain = await prompter.text({
            message: `Text domain for ${label(path)}`,
            initial: current.textDomain,
            validate: (value) =>
              /^[a-z0-9_-]+$/.test(value) ? undefined : "Use lowercase letters, digits, hyphens, and underscores.",
          });

          if (textDomain === canceled) {
            return canceled;
          }

          const prefix = await prompter.text({
            message: `Prefix for global functions, classes, and hooks in ${label(path)}`,
            initial: current.prefix,
            validate: (value) =>
              /^[A-Za-z_][A-Za-z0-9_\\]{2,}$/.test(value)
                ? undefined
                : "Use at least three letters, digits, underscores, or namespace separators, starting with a letter.",
          });

          if (prefix === canceled) {
            return canceled;
          }

          names[path] = { textDomain, prefix };
        }
      }

      return { ...answers, wordpress: names };
    },
  },
  commitMessages: {
    label: "Commit-message checks",
    async ask(answers, _discovery, prompter) {
      // commitlint checks only Conventional Commits, so there's nothing to choose.
      if (answers.tools.includes("commitlint")) {
        prompter.note(
          "commitlint checks commit messages as Conventional Commits. Clear it under Tools to choose another mode.",
          "Commit-message checks",
        );

        return { ...answers, commitMessages: "conventional" };
      }

      const mode = await prompter.select<CommitMessageMode>({
        message: "How should the commit-msg hook check commit subjects?",
        choices: commitMessageModes.map((id) => commitMessageLabels[id]),
        initial: answers.commitMessages,
      });

      return mode === canceled ? canceled : { ...answers, commitMessages: mode };
    },
  },
  agentCommits: {
    label: "Agent commits",
    async ask(answers, _discovery, prompter) {
      const mode = await prompter.select<AgentCommitMode>({
        message: "When should AGENTS.md tell coding agents to commit?",
        choices: agentCommitModes.map((id) => agentCommitLabels[id]),
        initial: answers.agentCommits,
      });

      return mode === canceled ? canceled : { ...answers, agentCommits: mode };
    },
  },
};

/**
 * Lists the steps whose answers can change, in the order the wizard asks them.
 */
export function answerSteps(answers: Answers, discovery: Discovery): StepId[] {
  return [
    "project",
    ...(["packages", "nested", "layout"] as const).filter((step) => asksStep(step, answers, discovery)),
    "languages",
    "ui",
    ...(asksStep("standards", answers, discovery) ? (["standards"] as const) : []),
    "tools",
    ...(asksStep("python", answers, discovery) ? (["python"] as const) : []),
    ...(asksStep("xcode", answers, discovery) ? (["xcode"] as const) : []),
    ...(asksStep("sql", answers, discovery) ? (["sql"] as const) : []),
    ...(needsNames(answers) ? (["names"] as const) : []),
    "commitMessages",
    ...(asksStep("agentCommits", answers, discovery) ? (["agentCommits"] as const) : []),
  ];
}

/**
 * Asks a step again, along with the steps that depend on it.
 */
export async function askAgain(
  step: StepId,
  answers: Answers,
  discovery: Discovery,
  prompter: Prompter,
): Promise<Answers | Canceled> {
  let current = answers;

  for (const next of [step, ...(steps[step].dependents ?? [])]) {
    if (!asksStep(next, current, discovery) || (next !== step && isSettled(next, current, discovery))) {
      continue;
    }

    const result = await steps[next].ask(current, discovery, prompter);

    if (result === canceled) {
      return canceled;
    }

    current = result;
  }

  return current;
}

/**
 * Asks which answer to change from the review, or returns the answers unchanged to go back to it.
 */
export async function reviseAnswer(
  answers: Answers,
  discovery: Discovery,
  prompter: Prompter,
): Promise<Answers | Canceled> {
  const step = await prompter.select<StepId | "back" | "cancel">({
    message: "Which answer do you want to change?",
    choices: [
      ...answerSteps(answers, discovery).map((id) => ({ value: id, label: steps[id].label })),
      { value: "back", label: "Back to the review", hint: "keep these answers" },
      { value: "cancel", label: "Cancel", hint: "leave the project untouched" },
    ],
  });

  if (step === canceled || step === "cancel") {
    return canceled;
  }

  return step === "back" ? answers : askAgain(step, answers, discovery, prompter);
}
