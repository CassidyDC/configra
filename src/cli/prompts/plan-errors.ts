/**
 * Maps the errors that stop a wizard plan to the answer or action that fixes them, in the wizard's wording.
 */

import type { DiagnosticCode } from "../../contracts.js";
import { projects, tools } from "../../components/registry.js";
import type { PlannedWorkflow } from "../../generator/workflow.js";
import { canceled, type Canceled, type Prompter } from "./prompter.js";
import { answerSteps, askAgain, steps, type Answers, type Discovery, type StepId } from "./steps.js";

/**
 * Wizard wording for selection errors, which name the answers that fix them.
 */
const errorMessages: Partial<Record<DiagnosticCode, (answers: Answers) => string>> = {
  SELECTION_PACKAGES_UNSUPPORTED: (answers) =>
    `The ${projects[answers.project].label} preset doesn't check selected directories. Choose the WordPress site preset or clear "${steps.packages.label}".`,
  SELECTION_PHP_NEEDS_PACKAGE: (answers) => {
    const phpTools = answers.tools.filter((id) => id === "php-lint" || id === "phpcs" || id === "phpstan");

    return `${phpTools.map((id) => tools[id].label).join(", ")} check only selected plugin and theme directories. Select one under "${steps.packages.label}", or remove the PHP tools under "${steps.tools.label}".`;
  },
};

/**
 * Returns why a plan can't run, in the wizard's wording.
 */
function planErrors(planned: PlannedWorkflow, answers: Answers): string[] {
  return planned.report.diagnostics
    .filter((diagnostic) => diagnostic.severity === "error")
    .map((diagnostic) => errorMessages[diagnostic.code]?.(answers) ?? diagnostic.wizard ?? diagnostic.message);
}

/**
 * Returns whether changing an answer can fix an error.
 */
function fixableByAnswer(code: string): boolean {
  return code.startsWith("SELECTION_") || code === "PLAN_RETAINED_CONFIG_INCOMPATIBLE";
}

/**
 * Returns whether choosing an action without an install can fix an error.
 */
function fixableByAction(code: string): boolean {
  return code.startsWith("INSTALL_") || code.startsWith("PREREQUISITE_");
}

/**
 * Says why a plan can't run and asks how to fix it: change an answer, choose another action, or
 * exit to fix the problem outside Configra. Exits when nothing in the wizard can fix it.
 */
export async function askAfterErrors(
  planned: PlannedWorkflow,
  answers: Answers,
  discovery: Discovery,
  prompter: Prompter,
  rerun: string,
): Promise<Answers | "review" | "exit" | Canceled> {
  const codes = planned.report.diagnostics
    .filter((diagnostic) => diagnostic.severity === "error")
    .map((diagnostic) => diagnostic.code);

  const reasons = ["Configra can't continue:", ...planErrors(planned, answers).map((reason) => `- ${reason}`)];
  const exit = `exit, fix the problem, then run \`${rerun}\` again`;

  if (!codes.every((code) => fixableByAnswer(code) || fixableByAction(code))) {
    prompter.warn([...reasons, `${exit[0]?.toUpperCase()}${exit.slice(1)}.`].join("\n"));

    return "exit";
  }

  const byAnswer = codes.some(fixableByAnswer);
  const byAction = codes.some(fixableByAction);
  const fixes = [byAnswer ? "change an answer" : "", byAction ? "choose a different action" : ""].filter(Boolean);
  const fix = fixes.join(" or ");

  const choice = await prompter.select<StepId | "review" | "exit">({
    message: [...reasons, `${fix[0]?.toUpperCase()}${fix.slice(1)} to fix this, or ${exit}.`].join("\n"),
    choices: [
      ...(byAnswer ? answerSteps(answers).map((id) => ({ value: id, label: `Change: ${steps[id].label}` })) : []),
      ...(byAction ? [{ value: "review" as const, label: "Choose a different action" }] : []),
      { value: "exit", label: "Exit", hint: `fix the problem, then run \`${rerun}\` again` },
    ],
  });

  if (choice === canceled || choice === "review" || choice === "exit") {
    return choice;
  }

  return askAgain(choice, answers, discovery, prompter);
}
