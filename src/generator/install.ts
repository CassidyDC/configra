/**
 * Installs the declared dependencies after the files are applied.
 */

import { join, resolve } from "node:path";
import { registeredStandards } from "../components/tools/php/shared.js";
import { composerInstallerPlugin } from "../constants.js";
import type { PlannedCommand } from "../contracts.js";
import { projectComposerDirectories } from "../platform/package-managers/composer.js";
import type { ProcessRunner, StreamTarget } from "../platform/process.js";
import type { Plan } from "./plan/index.js";

/**
 * The outcome of one phase.
 */
export interface PhaseOutcome {
  ok: boolean;
  message: string;
}

/**
 * Runs one phase's command and describes the outcome.
 */
export function runPhase(
  runner: ProcessRunner,
  command: { executable: string; args: string[] },
  root: string,
  target: StreamTarget,
): PhaseOutcome {
  const rendered = [command.executable, ...command.args].join(" ");
  const result = runner.stream(command.executable, command.args, root, target);

  if (result.error) {
    return { ok: false, message: `\`${rendered}\` couldn't start: ${result.error.message}` };
  }

  if (result.status !== 0) {
    return { ok: false, message: `\`${rendered}\` exited with code ${String(result.status)}.` };
  }

  return { ok: true, message: `Ran \`${rendered}\`.` };
}

/**
 * Runs one planned install command from its working directory, which is the project root or the nested
 * package the given plan belongs to. After a Composer install of a standard the installer plugin registers,
 * such as the WordPress one, it checks that PHP_CodeSniffer lists the standard, because a denied or missing
 * plugin leaves it unregistered without an error.
 */
export function installWith(
  runner: ProcessRunner,
  root: string,
  command: PlannedCommand,
  target: StreamTarget,
  plan: Plan,
): PhaseOutcome {
  const directory = resolve(root, command.cwd);

  // A virtual environment's interpreter is named by its path from the working directory.
  const executable = command.executable.includes("/") ? resolve(directory, command.executable) : command.executable;
  const outcome = runPhase(runner, { ...command, executable }, directory, target);
  const standards = registeredStandards(plan.tools, plan.selections.standards.php);

  if (!outcome.ok || command.manager !== "composer" || standards.length === 0) {
    return outcome;
  }

  const installed = runner.run(
    "php",
    [join(...projectComposerDirectories(directory).bin.split("/"), "phpcs"), "-i"],
    directory,
  );

  const missing = standards.filter((standard) => installed.status !== 0 || !installed.stdout.includes(standard));

  if (missing.length > 0) {
    return {
      ok: false,
      message: `Composer finished, but PHP_CodeSniffer doesn't list the ${missing.join(" and ")} standard${missing.length > 1 ? "s" : ""}. Check that composer.json allows ${composerInstallerPlugin} under config.allow-plugins.`,
    };
  }

  return outcome;
}
