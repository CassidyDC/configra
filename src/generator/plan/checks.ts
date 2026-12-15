/**
 * Reports the problems the selections and the project's state have before any file is planned.
 */

import semver from "semver";
import type { Diagnostic } from "../../contracts.js";
import { phpstanMinimumVersion, phpstanTargetVersion } from "../../components/tools/php/phpstan.js";
import { composerTools } from "../../components/tools/php/shared.js";
import { packageName, statePath } from "../../constants.js";
import { composerDirectories } from "../../platform/package-managers/composer.js";
import type { PlanInput } from "./context.js";
import { parseJson } from "../../platform/json.js";

/**
 * Returns the diagnostics for a state file a newer release wrote, a PHP target older than PHPStan
 * supports, and Composer directories outside the project.
 */
export function planChecks(input: PlanInput): Diagnostic[] {
  const { settings, snapshot } = input;
  const diagnostics: Diagnostic[] = [];
  const stateVersion = input.state?.configraVersion;

  // A newer release may have written state or files this one can't read correctly, so it stops. The
  // project's plan reports it once for every nested package.
  if (
    !input.nested &&
    stateVersion !== undefined &&
    semver.valid(stateVersion) !== null &&
    semver.valid(input.configraVersion) !== null &&
    semver.gt(stateVersion, input.configraVersion)
  ) {
    diagnostics.push({
      code: "STATE_VERSION_NEWER",
      severity: "error",
      path: statePath,
      message: `Configra ${stateVersion} last wrote this project, which is newer than this release (${input.configraVersion}). Run Configra ${stateVersion} or later, such as with \`npx ${packageName}@${stateVersion}\`.`,
    });
  }

  if (
    settings.tools.includes("phpstan") &&
    phpstanTargetVersion(settings.phpTargetVersion) !== settings.phpTargetVersion
  ) {
    diagnostics.push({
      code: "PLAN_PHPSTAN_VERSION_RAISED",
      severity: "warning",
      path: ".configra/phpstan.neon",
      message: `The checked code targets PHP ${settings.phpTargetVersion}, but PHPStan analyses for PHP ${phpstanMinimumVersion} and later, so PHPStan targets ${phpstanMinimumVersion}. Code that only older PHP versions accept may not be reported.`,
    });
  }

  const composerManifest = snapshot.read("composer.json");

  if (!settings.tools.some((id) => composerTools.includes(id)) || composerManifest === undefined) {
    return diagnostics;
  }

  let manifest: unknown;

  try {
    manifest = parseJson(composerManifest);
  } catch {
    manifest = undefined;
  }

  for (const key of composerDirectories(manifest).unsupported) {
    diagnostics.push({
      code: "PLAN_COMPOSER_DIRECTORY_UNSUPPORTED",
      severity: "error",
      path: "composer.json",
      message: `composer.json sets config.${key} to a directory outside the project, which Configra's PHP setup can't reach. Use a directory inside the project, or remove the PHP tools.`,
    });
  }

  return diagnostics;
}
