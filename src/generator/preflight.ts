/**
 * Checks that the requested install and hook activation can run, before Configra writes anything.
 */

import { join, resolve } from "node:path";
import { projects } from "../components/registry.js";
import { pythonPackageTools } from "../components/tools/python/shared.js";
import { composerInstallerPlugin, configPath, environmentNames, highestVersion, minimums } from "../constants.js";
import type { Diagnostic, DiagnosticCode, Prerequisite, PythonInstaller, ToolId } from "../contracts.js";
import { error, type Wording } from "../diagnostics.js";
import { findGitRoot } from "../platform/git.js";
import { enclosingWorkspaceRoot, installedBinary } from "../platform/package-managers/npm.js";
import { findEnvironment } from "../platform/package-managers/python.js";
import type { ProcessRunner } from "../platform/process.js";
import { diskReader } from "../platform/project.js";
import { checkPrerequisites } from "./discover.js";
import { generatedHooks } from "./activate-hooks.js";
import type { Plan } from "./plan/index.js";
import { parseJson } from "../platform/json.js";

/**
 * The later phases a run asks for.
 */
export interface PhaseRequest {
  install: boolean;
  installHooks: boolean;
}

/**
 * Returns the JavaScript package managers other than npm that the project uses.
 */
export function unsupportedPackageManagers(packageManagers: readonly string[]): string[] {
  return packageManagers.filter((manager) => manager !== "npm");
}

/**
 * Lists the tools a plan sets up, in the project and in its nested packages.
 */
export function plannedTools(plan: Plan): ToolId[] {
  return [...new Set([...plan.tools, ...plan.packages.flatMap((item) => item.plan.tools)])];
}

/**
 * Returns the lowest PHP version that every planned setup's tools run on.
 */
export function plannedMinimumPhp(plan: Plan): string {
  return highestVersion([
    minimums.php,
    ...[plan, ...plan.packages.map((item) => item.plan)].flatMap(
      ({ selections }) => projects[selections.project].minimumPhp ?? [],
    ),
  ]);
}

/**
 * Reports a missing or unsupported prerequisite for a requested phase.
 */
function prerequisiteError(prerequisite: Prerequisite | undefined, phase: string): Diagnostic | undefined {
  if (!prerequisite || prerequisite.status === "ok") {
    return undefined;
  }

  return {
    code: prerequisite.status === "missing" ? "PREREQUISITE_MISSING" : "PREREQUISITE_UNSUPPORTED",
    severity: "error",
    message:
      prerequisite.status === "missing"
        ? `${phase} needs ${prerequisite.name} ${prerequisite.required}, which wasn't found.`
        : `${phase} needs ${prerequisite.name} ${prerequisite.required}, but ${prerequisite.found ?? "an older version"} is installed.`,
  };
}

/**
 * Checks that the requested phases can run before Configra writes anything.
 */
export function preflight(
  root: string,
  plan: Plan,
  request: PhaseRequest,
  packageManagers: readonly string[],
  prerequisites: readonly Prerequisite[],
  runner: ProcessRunner,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const find = (name: Prerequisite["name"]) => prerequisites.find((prerequisite) => prerequisite.name === name);

  if (request.install) {
    const others = unsupportedPackageManagers(packageManagers);
    const workspaceRoot = enclosingWorkspaceRoot(root);

    if (others.length > 0) {
      const problem = `This project uses ${others.join(" and ")}, and Configra installs only with npm.`;

      diagnostics.push(
        error("INSTALL_PACKAGE_MANAGER_UNSUPPORTED", {
          flags: `${problem} Run without --install and install the declared dependencies with ${others[0]}.`,
          wizard: `${problem} Choose Generate files, then install the declared dependencies with ${others[0]}.`,
        }),
      );
    }

    if (workspaceRoot !== undefined) {
      const problem = `npm would install in the workspace root at ${workspaceRoot}, outside this project.`;

      diagnostics.push({
        code: "INSTALL_OUTSIDE_SCOPE",
        severity: "error",
        path: ".",
        message: `${problem} Run Configra with --cwd pointing at the workspace root, or run without --install.`,
        wizard: `${problem} Choose Generate files, or run Configra in the workspace root.`,
      });
    }

    const npm = prerequisiteError(find("npm"), "Installing dependencies");
    const node = prerequisiteError(find("node"), "Installing dependencies");

    diagnostics.push(...[node, npm].filter((diagnostic) => diagnostic !== undefined));

    const usesComposer = [plan, ...plan.packages.map((item) => item.plan)].some(
      (owner) => owner.managedPackages.composer.length > 0 || (owner.state.pendingComposer ?? []).length > 0,
    );

    if (usesComposer) {
      const php = prerequisiteError(find("php"), "Installing the PHP tools");
      const composer = prerequisiteError(find("composer"), "Installing the PHP tools");

      diagnostics.push(...[php, composer].filter((diagnostic) => diagnostic !== undefined));

      if (plan.diagnostics.some((diagnostic) => diagnostic.code === "PLAN_COMPOSER_PLUGIN_DENIED")) {
        const problem = `composer.json denies ${composerInstallerPlugin}, so the installed coding standards wouldn't register with PHP_CodeSniffer. Allow the plugin under config.allow-plugins`;

        diagnostics.push({
          code: "INSTALL_COMPOSER_PLUGIN_DENIED",
          severity: "error",
          path: "composer.json",
          message: `${problem}, or run without --install.`,
          wizard: `${problem}, or choose Generate files.`,
        });
      }
    }
  }

  if (request.install) {
    diagnostics.push(...pythonPreflight(root, plan, find));
  }

  if (request.installHooks) {
    diagnostics.push(...hookPreflight(root, plan, request.install, runner, find("git")));
  }

  return diagnostics;
}

/**
 * Checks that the Python tools can be installed in the project and its nested packages: a chosen installer,
 * the program itself, and for pip a virtual environment.
 */
function pythonPreflight(root: string, plan: Plan, find: (name: string) => Prerequisite | undefined): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const owners = [{ path: ".", plan }, ...plan.packages].filter(({ plan: owner }) =>
    owner.tools.some((tool) => pythonPackageTools.includes(tool)),
  );
  const uses = (installer: PythonInstaller) => owners.some((owner) => owner.plan.python.installer === installer);

  for (const { path, plan: owner } of owners) {
    const { installer, environment } = owner.python;
    const where = path === "." ? "This project" : path;

    if (installer === undefined) {
      const problem = `${where} doesn't say whether uv or pip installs its Python packages.`;

      diagnostics.push({
        code: "INSTALL_PYTHON_INSTALLER_UNSELECTED",
        severity: "error",
        path,
        message: `${problem} ${path === "." ? "Pass --python-installer uv or --python-installer pip" : `Set overrides["${path}"].python.installer in ${configPath} to uv or pip`}, or run without --install.`,
        wizard: `${problem} ${path === "." ? 'Choose one under "Python installer"' : `Set overrides["${path}"].python.installer in ${configPath} to uv or pip`}, or choose Generate files.`,
      });
    } else if (installer === "pip" && findEnvironment(join(root, path), environment) === undefined) {
      const problem =
        environment === undefined
          ? `${where} has no virtual environment in ${environmentNames.join(" or ")}, and none is activated.`
          : `${environment} isn't a virtual environment.`;

      diagnostics.push({
        code: "INSTALL_PYTHON_ENVIRONMENT_MISSING",
        severity: "error",
        path,
        message: `${problem} pip installs only into an existing one. Create it with \`python3 -m venv ${environment ?? ".venv"}\`, name another with --python-environment, or run without --install.`,
        wizard: `${problem} Create it with \`python3 -m venv ${environment ?? ".venv"}\`, name another under "Python installer", or choose Generate files.`,
      });
    }
  }

  const missing = [
    ...(uses("uv") ? [find("uv")] : []),
    ...(uses("pip") && diagnostics.length === 0 ? [find("python"), find("pip")] : []),
  ];

  diagnostics.push(
    ...missing.flatMap((prerequisite) => prerequisiteError(prerequisite, "Installing the Python tools") ?? []),
  );

  return diagnostics;
}

/**
 * Checks that hook activation can run: a Git root, no other hook manager, and an available Lefthook binary.
 * `install` says whether the run also installs the declared dependencies, which would provide Lefthook.
 */
export function hookPreflight(
  root: string,
  plan: Plan,
  install: boolean,
  runner: ProcessRunner,
  git = checkPrerequisites(plannedTools(plan), runner, root).find((prerequisite) => prerequisite.name === "git"),
): Diagnostic[] {
  const fail = (code: DiagnosticCode, message: string | Wording): Diagnostic[] => [error(code, message)];

  if (!plan.tools.includes("lefthook")) {
    return fail("HOOKS_NOT_SELECTED", "--install-hooks needs the lefthook tool. Add lefthook to --tools.");
  }

  const gitError = prerequisiteError(git, "Activating Git hooks");

  if (gitError) {
    return [gitError];
  }

  const gitRoot = findGitRoot(root);

  if (gitRoot === undefined) {
    return fail("HOOKS_NO_REPOSITORY", {
      flags:
        "--install-hooks needs a Git repository. Run `git init`, then activate the hooks with `npx lefthook install`.",
      wizard: "The project isn't a Git repository yet. Run `git init`, then `npx lefthook install`.",
    });
  }

  if (resolve(gitRoot) !== resolve(root)) {
    return fail(
      "HOOKS_NOT_GIT_ROOT",
      `Git hooks belong to the repository at ${gitRoot}. Run Configra there with --cwd to configure and activate hooks.`,
    );
  }

  const hooksPath = runner.run("git", ["config", "--get", "core.hooksPath"], root).stdout.trim();

  if (hooksPath !== "") {
    return fail(
      "HOOKS_PATH_CUSTOM",
      `core.hooksPath is set to ${hooksPath}, so another hook manager may own the hooks. Remove it with \`git config --unset core.hooksPath\` once you've moved its hooks, then activate with \`npx lefthook install\`.`,
    );
  }

  const hooksDirectory = runner.run("git", ["rev-parse", "--git-path", "hooks"], root).stdout.trim();

  const existing = generatedHooks(plan).filter((hook) => {
    const path = join(resolve(root, hooksDirectory || ".git/hooks"), hook);

    const text = diskReader.readFile(path);

    return text !== undefined && !text.includes("lefthook");
  });

  if (existing.length > 0) {
    return fail(
      "HOOKS_EXISTING",
      `The repository already has ${existing.join(", ")} hooks that Lefthook would replace. Move them into lefthook-project.yml or remove them, then activate with \`npx lefthook install\`.`,
    );
  }

  const declared = plan.dependencies.npm.add.lefthook !== undefined || hasLefthookDeclared(root);

  if (installedBinary(root, "lefthook") === undefined && !(install && declared)) {
    return fail("HOOKS_LEFTHOOK_MISSING", {
      flags: "Lefthook isn't installed. Pass --install with --install-hooks, or run `npm install` first.",
      wizard:
        "Lefthook isn't installed. Choose Generate and install, or run `npm install` and then `npx lefthook install`.",
    });
  }

  return [];
}

/**
 * Returns whether the project's manifest already declares Lefthook.
 */
function hasLefthookDeclared(root: string): boolean {
  try {
    const manifest = parseJson(diskReader.readFile(join(root, "package.json")) ?? "") as Record<
      string,
      Record<string, unknown> | undefined
    >;

    return manifest.devDependencies?.lefthook !== undefined || manifest.dependencies?.lefthook !== undefined;
  } catch {
    return false;
  }
}
