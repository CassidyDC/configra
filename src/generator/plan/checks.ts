/**
 * Reports the problems the selections and the project's state have before any file is planned.
 */

import { resolve } from "node:path";
import semver from "semver";
import type { Diagnostic } from "../../contracts.js";
import { phpstanMinimumVersion, phpstanTargetVersion } from "../../components/tools/php/phpstan.js";
import { workflowFile } from "../../components/tools/github-actions.js";
import { composerTools } from "../../components/tools/php/shared.js";
import { packagesMinimumPython, pythonPackages, pythonPackageTools } from "../../components/tools/python/shared.js";
import { scriptModulesVersion, supportsScriptModules, viteAssetsFile } from "../../components/tools/vite.js";
import { configPath, packageName, statePath } from "../../constants.js";
import { composerDirectories } from "../../platform/package-managers/composer.js";
import { findGitRoot } from "../../platform/git.js";
import { detectPackageManagers, unsupportedPackageManagers } from "../discover.js";
import type { PlanInput } from "./context.js";
import { parseJson } from "../../platform/json.js";

/**
 * Returns the diagnostics for a state file a newer release wrote, a workflow GitHub won't read or whose npm install
 * can't work, a PHP target older than PHPStan supports, a WordPress version older than the Vite assets need, and
 * Composer directories outside the project.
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

  const gitRoot = findGitRoot(snapshot.root, snapshot.reader);

  if (settings.tools.includes("github-actions") && gitRoot !== undefined && resolve(gitRoot) !== snapshot.root) {
    diagnostics.push({
      code: "PLAN_WORKFLOW_NOT_GIT_ROOT",
      severity: "warning",
      path: workflowFile,
      message: `GitHub reads workflows only from the root of a repository, which is ${gitRoot}, so it won't run this one. Run Configra there with --cwd, or leave github-actions out of the tool list.`,
    });
  }

  const managers = detectPackageManagers(snapshot);
  const others = unsupportedPackageManagers(managers);

  if (settings.tools.includes("github-actions") && others.length > 0 && !managers.includes("npm")) {
    diagnostics.push({
      code: "PLAN_WORKFLOW_PACKAGE_MANAGER",
      severity: "warning",
      path: workflowFile,
      message: `This project uses ${others.join(" and ")}, and the generated workflow runs \`npm ci\`, which fails without a package-lock.json. Leave github-actions out of the tool list, and run the generated scripts from a workflow of your own.`,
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

  if (settings.python.installer === undefined && settings.tools.some((id) => pythonPackageTools.includes(id))) {
    const names = pythonPackages(settings).map(({ name }) => name);
    const workflow = settings.tools.includes("github-actions")
      ? " Until then, the generated workflow doesn't install them, so its Python checks fail."
      : "";

    if (names.length > 0) {
      diagnostics.push({
        code: "PLAN_PYTHON_INSTALLER_UNSELECTED",
        severity: "warning",
        message: `Configra can't tell how this project installs its Python packages, so it doesn't declare ${names.join(" and ")}. ${
          input.nested
            ? `Set this package's python.installer under overrides in ${configPath} to uv or pip`
            : "Pass --python-installer uv or --python-installer pip"
        } to declare them, or add them to the project's development packages yourself.${workflow}`,
        ...(input.nested
          ? {}
          : {
              wizard: `Configra can't tell how this project installs its Python packages, so it doesn't declare ${names.join(" and ")}. Choose uv or pip under "Python installer", or add them to the project's development packages yourself.${workflow}`,
            }),
      });
    }
  }

  const neededPython = packagesMinimumPython(settings);

  // uv locks packages for every Python version the project supports, so one that's too old has no solution.
  if (
    settings.python.installer === "uv" &&
    settings.python.namesVersion &&
    neededPython !== undefined &&
    Number(settings.python.version.split(".")[1]) < Number(neededPython.split(".")[1])
  ) {
    diagnostics.push({
      code: "PLAN_PYTHON_BELOW_MINIMUM",
      severity: "warning",
      path: "pyproject.toml",
      message: `The project supports Python ${settings.python.version}, and the packages mypy needs run on Python ${neededPython} and later, so uv can't lock them. Raise requires-python in pyproject.toml, or leave mypy out of the tool list.`,
    });
  }

  const minimumWordPress = settings.selections.wordpress.minimumVersion;

  // The starter file is the project's once it's there, so only the run that creates it warns.
  if (
    settings.tools.includes("vite") &&
    minimumWordPress !== undefined &&
    !supportsScriptModules(settings) &&
    settings.selections.languages.includes("php") &&
    snapshot.read(viteAssetsFile) === undefined
  ) {
    diagnostics.push({
      code: "PLAN_VITE_WORDPRESS_VERSION",
      severity: "warning",
      path: viteAssetsFile,
      message: `${viteAssetsFile} enqueues the assets Vite builds as script modules, which need WordPress ${scriptModulesVersion}, and the code supports WordPress ${minimumWordPress}. Raise "Requires at least" and wordpress.minimumVersion in ${configPath}, or load the assets another way in ${viteAssetsFile}.`,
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
