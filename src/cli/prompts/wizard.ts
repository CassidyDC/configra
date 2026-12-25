/**
 * The setup wizard: a step loop that collects selections, previews the plan, and returns an approved run.
 * Its answers become the same fields the selection flags fill, so prompts, flags, and saved selections
 * share one normalization and planning path.
 */

import { resolve } from "node:path";
import { configPath } from "../../constants.js";
import type { CommandName, ConflictAction, PresetId } from "../../contracts.js";
import { projects } from "../../components/registry.js";
import { pythonTools } from "../../components/tools/python/shared.js";
import { discover, suggestedPackages, wordpressCandidates } from "../../generator/discover.js";
import { hookPreflight } from "../../generator/preflight.js";
import { suggestInstaller } from "../../generator/python.js";
import { ownSqlDialect } from "../../generator/linters.js";
import { sharedSchemes } from "../../generator/xcode.js";
import { readPackageHeaders } from "../../generator/headers.js";
import { isPackageFile, suggestPrefix, suggestTextDomain } from "../../generator/wordpress.js";
import { planWorkflow, type PlannedWorkflow, type WorkflowEnvironment } from "../../generator/workflow.js";
import { presetIds } from "../../ids.js";
import { Snapshot } from "../../platform/filesystem.js";
import { developmentRequirements, findEnvironment } from "../../platform/package-managers/python.js";
import type { ParsedArgs } from "../args.js";
import { buildDocument } from "../output/document.js";
import { renderText, type Style } from "../output/text.js";
import { workflowRequest } from "../request.js";
import { approve, settleConflicts, unresolvedConflicts } from "./approval.js";
import { askAfterErrors } from "./plan-errors.js";
import { canceled, type Prompter } from "./prompter.js";
import { startingPlan } from "./start.js";
import { asksStep, isSettled, presetDefaults, reviseAnswer, steps, type Answers, type Discovery } from "./steps.js";

/**
 * What the wizard writes: just the config, the config and the tooling files, or both plus an install.
 */
export type WizardOutcome = "save" | "generate" | "install";

export type WizardResult =
  | { kind: "canceled" }
  | { kind: "stopped" }
  | { kind: "failed"; planned: PlannedWorkflow }
  | { kind: "approved"; planned: PlannedWorkflow; args: ParsedArgs; outcome: WizardOutcome };

export interface WizardContext {
  prompter: Prompter;
  command: CommandName;
  args: ParsedArgs;
  environment: WorkflowEnvironment;

  /** Writes preview text to stdout. */
  print: (text: string) => void;
  style: Style;
}

/**
 * Reads the starting answers from a plan of the saved selections and flags, when one succeeded.
 */
function plannedAnswers(planned: PlannedWorkflow): Answers | undefined {
  const selections = buildDocument(planned).selections;

  if (!selections?.project) {
    return undefined;
  }

  return {
    project: selections.project,
    packages: selections.packages ?? [],
    layout: selections.layout ?? "single",
    languages: selections.languages ?? [],
    ui: selections.ui ?? [],
    standards: selections.standards ?? {},
    tools: selections.tools ?? [],
    commitMessages: selections.commitMessages ?? "plain",
    agentCommits: selections.agentCommits ?? "on-request",
    python: selections.python ?? {},
    xcode: selections.xcode ?? {},
    sql: selections.sql ?? {},
    wordpress: selections.wordpress?.packages ?? {},
  };
}

/**
 * Returns the parsed arguments that select exactly the wizard's answers.
 */
function answersToArgs(args: ParsedArgs, answers: Answers): ParsedArgs {
  const selected: ParsedArgs = {
    ...args,
    project: answers.project,
    packages: projects[answers.project].usesPackages || answers.layout === "nested" ? answers.packages : [],

    // A layout that no longer has a directory to nest falls back to the single layout.
    layout: answers.layout === "nested" && answers.packages.some((path) => !isPackageFile(path)) ? "nested" : "single",
    languages: answers.languages,
    ui: answers.ui,
    standards: answers.languages.flatMap((language) => {
      const standard = answers.standards[language];

      return standard ? [`${language}=${standard}`] : [];
    }),
    tools: answers.tools,

    // A tool the wizard keeps that has nothing to check is a warning in the preview, not an error.
    toolsPassed: false,
    commitMessages: answers.commitMessages,
    agentCommits: answers.agentCommits,

    // An empty environment or scheme clears the saved one.
    pythonEnvironment: answers.python.environment ?? "",
    xcodeScheme: answers.xcode.scheme ?? "",
    hasSelectionFlags: true,
    dryRun: false,
    install: false,
    installHooks: false,
  };

  // The answers already hold the tools that --add-tools and --remove-tools changed.
  delete selected.addTools;
  delete selected.removeTools;
  delete selected.pythonInstaller;
  delete selected.sqlDialect;

  if (answers.python.installer !== undefined) {
    selected.pythonInstaller = answers.python.installer;
  }

  if (answers.sql.dialect !== undefined) {
    selected.sqlDialect = answers.sql.dialect;
  }

  return selected;
}

/**
 * Returns why hook activation can't run for these arguments, in the wizard's wording, or undefined when it
 * can.
 */
function hookProblem(context: WizardContext, args: ParsedArgs): string | undefined {
  const probe = planWorkflow(context.command, workflowRequest({ ...args, dryRun: true }), context.environment);

  if (!probe.plan || !probe.snapshot) {
    return undefined;
  }

  const problem = hookPreflight(probe.snapshot.root, probe.plan, args.install, context.environment.runner)[0];

  return problem ? (problem.wizard ?? problem.message) : undefined;
}

/**
 * Runs the setup wizard and returns an approved run, or why it stopped.
 */
export async function runWizard(context: WizardContext): Promise<WizardResult> {
  const { prompter, command, environment, style } = context;
  const root = resolve(environment.cwd, context.args.cwd ?? ".");
  const snapshot = new Snapshot(root);

  const decisions: Record<string, ConflictAction> = {};
  const rerun = command === "init" ? "configra init" : "configra update --interactive";
  const plan = (args: ParsedArgs) =>
    planWorkflow(command, workflowRequest(args), { ...environment, decisions, wordpressPackages: answers.wordpress });

  // Plan the saved selections and flags first, so the wizard starts from them and stops on invalid input.
  const {
    planned: first,
    detected,
    changes,
  } = startingPlan(
    (args) => planWorkflow(command, workflowRequest({ ...args, toolsPassed: false, dryRun: true }), environment),
    context.args,
    () => discover(snapshot),
  );

  if (first.report.status === "error" && !detected) {
    return { kind: "failed", planned: first };
  }

  const saved = plannedAnswers(first);
  const found = discover(snapshot);

  // A setup that left the installer open keeps it open until the wizard's question settles it.
  const installer = suggestInstaller(
    snapshot,
    command === "init" || !saved?.tools.some((id) => pythonTools.includes(id)),
  );
  const environmentFound = findEnvironment(root, undefined, snapshot.reader);

  const dialect = ownSqlDialect(snapshot);

  const discovery: Discovery = {
    ...found,
    hasDirectory: (path) => snapshot.isDirectory(path),
    candidatesUnder: (base) => wordpressCandidates(snapshot, base),
    suggestPackages: (project) => suggestedPackages(project, snapshot),
    suggestNames: (entry) => {
      // An npm workspace is selected by its name, and its headers are in its directory.
      const path = found.workspaces.find((workspace) => workspace.name === entry)?.path ?? entry;

      return {
        textDomain: readPackageHeaders(snapshot, path).textDomain ?? suggestTextDomain(snapshot, path),
        prefix: suggestPrefix(snapshot, path),
      };
    },
    python: {
      ...(installer === undefined ? {} : { installer }),
      ...(environmentFound === undefined ? {} : { environment: environmentFound }),
      requirementsFile: developmentRequirements((path) => snapshot.exists(path)),
    },
    schemes: sharedSchemes(snapshot),
    ...(dialect === undefined ? {} : { sqlDialect: dialect }),
  };

  const fallback: PresetId = (context.args.project as PresetId | undefined) ?? discovery.project;
  let answers = saved ?? presetDefaults(presetIds.includes(fallback) ? fallback : "node", discovery);

  prompter.intro(command === "init" ? "Set up Configra" : "Change the Configra setup");

  if (changes.length > 0) {
    prompter.warn(
      ["Configra can't keep part of the saved selections:", ...changes.map((change) => `- ${change}`)].join("\n"),
    );
  }

  for (const step of [
    "project",
    "packages",
    "nested",
    "layout",
    "customize",
    "python",
    "xcode",
    "sql",
    "names",
  ] as const) {
    if (!asksStep(step, answers, discovery) || isSettled(step, answers, discovery)) {
      continue;
    }

    const result = await steps[step].ask(answers, discovery, prompter);

    if (result === canceled) {
      return { kind: "canceled" };
    }

    answers = result;
  }

  for (;;) {
    const args = answersToArgs(context.args, answers);
    let planned = plan(args);

    if (planned.report.status === "error") {
      const fixed = await askAfterErrors(planned, answers, discovery, prompter, rerun);

      if (fixed === canceled) {
        return { kind: "canceled" };
      }

      if (fixed === "exit") {
        return { kind: "stopped" };
      }

      if (fixed !== "review") {
        answers = fixed;
      }

      continue;
    }

    prompter.note(`${JSON.stringify(planned.plan?.config, null, 2)}`, `Proposed ${configPath}`);
    context.print(renderText(buildDocument(planned), style, args.cwd ?? ".", "wizard"));

    const outcome = await prompter.select<WizardOutcome | "change" | "cancel">({
      message: "What should Configra do?",
      choices: [
        { value: "generate", label: "Generate files", hint: "save the config and write the tooling files" },
        { value: "install", label: "Generate and install", hint: "also install the declared dependencies" },
        { value: "save", label: "Save config only", hint: `write just ${configPath}` },
        { value: "change", label: "Change an answer" },
        { value: "cancel", label: "Cancel", hint: "leave the project untouched" },
      ],
      initial: context.args.install ? "install" : "generate",
    });

    if (outcome === canceled || outcome === "cancel") {
      return { kind: "canceled" };
    }

    if (outcome === "change") {
      const revised = await reviseAnswer(answers, discovery, prompter);

      if (revised === canceled) {
        return { kind: "canceled" };
      }

      answers = revised;

      continue;
    }

    if (outcome === "save") {
      return { kind: "approved", planned, args, outcome };
    }

    const runArgs: ParsedArgs = { ...args, install: outcome === "install" };

    if (answers.tools.includes("lefthook")) {
      const problem = hookProblem(context, runArgs);

      if (problem === undefined) {
        const activate = await prompter.confirm({
          message: "Activate the Git hooks now with `npx lefthook install`?",
          initial: context.args.installHooks,
        });

        if (activate === canceled) {
          return { kind: "canceled" };
        }

        runArgs.installHooks = activate;
      } else {
        prompter.warn(`Configra will write the hook configuration without activating it. ${problem}`);
      }
    }

    planned = plan(runArgs);

    if (planned.report.status !== "error" && unresolvedConflicts(planned).length > 0) {
      const settled = await settleConflicts(prompter, planned, () => plan(runArgs), decisions);

      if (settled === canceled) {
        return { kind: "canceled" };
      }

      planned = settled;

      if (planned.report.status !== "error" && unresolvedConflicts(planned).length === 0) {
        context.print(renderText(buildDocument(planned), style, args.cwd ?? ".", "wizard"));

        if (!(await approve(prompter))) {
          return { kind: "canceled" };
        }
      }
    }

    if (planned.report.status === "error") {
      const fixed = await askAfterErrors(planned, answers, discovery, prompter, rerun);

      if (fixed === canceled) {
        return { kind: "canceled" };
      }

      if (fixed === "exit") {
        return { kind: "stopped" };
      }

      if (fixed !== "review") {
        answers = fixed;
      }

      continue;
    }

    return { kind: "approved", planned, args: runArgs, outcome };
  }
}
