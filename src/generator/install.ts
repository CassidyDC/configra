/**
 * Installs the declared dependencies after the files are applied.
 */

import { join, resolve } from "node:path";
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
 * package the given plan belongs to. After a Composer install for the WordPress PHP standard, it checks
 * that PHP_CodeSniffer registered the standard, because a denied or missing installer plugin leaves it
 * unregistered without an error.
 */
export function installWith(
  runner: ProcessRunner,
  root: string,
  command: PlannedCommand,
  target: StreamTarget,
  plan: Plan,
): PhaseOutcome {
  const directory = resolve(root, command.cwd);
  const outcome = runPhase(runner, command, directory, target);
  const needsStandard = plan.tools.includes("phpcs") && plan.selections.standards.php === "wordpress";

  if (!outcome.ok || command.manager !== "composer" || !needsStandard) {
    return outcome;
  }

  const installed = runner.run(
    "php",
    [join(...projectComposerDirectories(directory).bin.split("/"), "phpcs"), "-i"],
    directory,
  );

  if (installed.status !== 0 || !installed.stdout.includes("WordPress")) {
    return {
      ok: false,
      message: `Composer finished, but PHP_CodeSniffer doesn't list the WordPress standard. Check that composer.json allows ${composerInstallerPlugin} under config.allow-plugins.`,
    };
  }

  return outcome;
}
