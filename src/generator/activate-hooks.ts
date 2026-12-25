/**
 * Activates the Git hooks after the files are applied, and advises on hooks a removed `lefthook.yml`
 * leaves installed.
 */

import { join, resolve } from "node:path";
import type { Diagnostic } from "../contracts.js";
import type { ProcessRunner, StreamTarget } from "../platform/process.js";
import { diskReader } from "../platform/project.js";
import { runPhase, type PhaseOutcome } from "./install.js";
import type { Plan } from "./plan/index.js";

export const activateHooksCommand = { executable: "npx", args: ["--no", "--", "lefthook", "install"] };

/**
 * Lists the hook names the generated `lefthook.yml` installs.
 */
export function generatedHooks(plan: Plan): string[] {
  const hooks = new Set<string>();

  for (const check of [...plan.checks, ...plan.packages.flatMap((item) => item.plan.checks)]) {
    if (check.hook) {
      hooks.add(check.hook);
    }
  }

  if (plan.selections.commitMessages !== "off") {
    hooks.add("commit-msg");
  }

  return [...hooks].sort();
}

/**
 * Suggests removing the installed hooks when the plan deletes `lefthook.yml`. The installed hooks keep
 * working without it, since Lefthook's hook script passes when the config or binary is missing, but they
 * print a notice on every commit.
 */
export function hookCleanupAdvice(root: string, plan: Plan, runner: ProcessRunner): Diagnostic | undefined {
  if (!plan.changes.some((change) => change.path === "lefthook.yml" && change.action === "delete")) {
    return undefined;
  }

  const hooksDirectory = runner.run("git", ["rev-parse", "--git-path", "hooks"], root).stdout.trim();

  if (hooksDirectory === "") {
    return undefined;
  }

  const installed = ["pre-commit", "pre-push", "commit-msg"].some(
    (hook) => diskReader.readFile(join(resolve(root, hooksDirectory), hook))?.includes("lefthook") ?? false,
  );

  if (!installed) {
    return undefined;
  }

  return {
    code: "HOOKS_CLEANUP",
    severity: "warning",
    path: "lefthook.yml",
    message:
      "Lefthook's hooks are installed in this repository. Run `npx lefthook uninstall` before applying this change to remove them, or leave them, since they pass without lefthook.yml.",
  };
}

/**
 * Activates the Git hooks with the project's installed Lefthook.
 */
export function activateHooks(runner: ProcessRunner, root: string, target: StreamTarget): PhaseOutcome {
  return runPhase(runner, activateHooksCommand, root, target);
}
