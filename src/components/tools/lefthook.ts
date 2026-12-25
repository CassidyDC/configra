import { posix } from "node:path";
import type { ResolvedCheck, ResolvedSettings } from "../../contracts.js";
import { ignoreGlobs } from "../exclusions.js";
import { commitlintCommand } from "./commitlint.js";
import {
  configraFile,
  emptyContribution,
  exclusionGlobs,
  npmDependency,
  quoteHookArg,
  scopeGlobs,
  scriptAsset,
} from "./shared.js";
import type { PackageChecks, ToolDefinition } from "./types.js";

/** The project-owned hook settings file, which the managed `lefthook.yml` extends. */
export const projectFile = "lefthook-project.yml";

/**
 * The generated commit-message check.
 */
const commitMessageScript = configraFile("scripts/commit-msg");

/**
 * The generated helper that passes the staged files as exact paths to a tool that reads its arguments as globs.
 */
const stagedFilesScript = configraFile("scripts/staged-files");

const competingFiles = [
  "lefthook.yaml",
  "lefthook.json",
  "lefthook.jsonc",
  "lefthook.toml",
  ".lefthook.yml",
  ".lefthook.yaml",
  ".lefthook.json",
  ".lefthook.jsonc",
  ".lefthook.toml",
  ".config/lefthook.yml",
  ".config/lefthook.yaml",
];

/**
 * Returns the exclusions a hook lists once for all of its commands: the project's, without the ones that
 * cover a nested package's directory. Those stay on the project's own commands, because the hook's list
 * would also keep the package's commands from its files.
 */
function hookExclusions(settings: ResolvedSettings, packages: readonly PackageChecks[]): string[] {
  const directories = packages.map((item) => item.path);

  const covers = (entry: string) => {
    if (!entry.endsWith("/")) {
      return false;
    }

    // A path such as `/packages/` covers what's under it, and a name such as `build/` matches at any depth.
    return entry.startsWith("/")
      ? directories.some((directory) => `${directory}/`.startsWith(entry.slice(1)))
      : directories.some((directory) => directory.split("/").includes(entry.slice(0, -1)));
  };

  return ignoreGlobs(settings.exclusions.filter((entry) => !covers(entry)));
}

/**
 * Returns the exclusions one command adds to its hook's list. A glob that matches at any depth also
 * matches inside a nested package, so its command repeats only what the hook doesn't list.
 */
function commandExclusions(settings: ResolvedSettings, shared: readonly string[], directory?: string): string[] {
  return exclusionGlobs(settings).flatMap((glob) => {
    if (directory === undefined) {
      return shared.includes(glob) ? [] : [glob];
    }

    return glob.startsWith("**/") && shared.includes(glob) ? [] : [`${directory}/${glob}`];
  });
}

/**
 * Returns whether a hook command runs only for the staged files its globs match. A pre-commit command that
 * checks the whole project, such as one Cargo runs, is skipped when none of its files are staged.
 */
function followsStagedFiles(check: ResolvedCheck): boolean {
  return check.usesStagedFiles || check.hook === "pre-commit";
}

/**
 * Returns what runs a check's command. The repository's root holds the only copy of the staged files helper, which a
 * nested package's command reaches from the package's directory.
 */
function commandLauncher(check: ResolvedCheck, directory?: string): string[] {
  if (check.readsGlobs) {
    return ["node", posix.join(posix.relative(directory ?? "", ""), stagedFilesScript)];
  }

  return check.direct ? [] : ["npx", "--no", "--"];
}

/**
 * Renders one hook command. `npx --no` runs the project's installed binary without downloading anything,
 * and checks npm doesn't provide run as written. `--` ends the options before the staged files, so a file
 * named like an option, such as `--fix.js`, is checked as a file.
 *
 * A nested package's command names its directory as `root`. Lefthook then runs the command there with the
 * staged files inside it, and skips the command when there are none. It matches globs against paths from
 * the repository root, so the package's globs get its directory in front.
 *
 * The hook lists the shared exclusions once, and Lefthook adds a command's own `exclude` to them.
 */
function renderHookCommand(
  settings: ResolvedSettings,
  check: ResolvedCheck,
  shared: readonly string[],
  directory?: string,
): string[] {
  const args = check.usesStagedFiles ? [...(check.stagedArgs ?? []), "--", "{staged_files}"] : check.command.args;
  const run = [...commandLauncher(check, directory), check.command.executable, ...args].map((arg) =>
    arg === "{staged_files}" ? arg : quoteHookArg(arg),
  );
  const within = (glob: string) => JSON.stringify(directory === undefined ? glob : `${directory}/${glob}`);
  const lines = [`    ${directory === undefined ? check.id : JSON.stringify(hookCommandName(check, directory))}:`];
  const globs = check.globs ?? scopeGlobs(settings, check.extensions);

  if (directory !== undefined) {
    lines.push(`      root: ${JSON.stringify(`${directory}/`)}`);
  }

  if (followsStagedFiles(check) && globs.length > 0) {
    lines.push("      glob:", ...globs.map((glob) => `        - ${within(glob)}`));
  }

  const excluded = followsStagedFiles(check) ? commandExclusions(settings, shared, directory) : [];

  if (excluded.length > 0) {
    lines.push("      exclude:", ...excluded.map((glob) => `        - ${JSON.stringify(glob)}`));
  }

  lines.push(`      run: ${run.join(" ")}`);

  return lines;
}

/**
 * Names a nested package's hook command after its directory and its check, such as `packages/app:eslint`.
 */
function hookCommandName(check: ResolvedCheck, directory: string): string {
  return `${directory}:${check.id}`;
}

/**
 * Lists the checks one hook runs: the project's own, then each nested package's in path order.
 */
function hookChecks(
  hook: "pre-commit" | "pre-push",
  settings: ResolvedSettings,
  checks: readonly ResolvedCheck[],
  packages: readonly PackageChecks[],
): Array<{ settings: ResolvedSettings; check: ResolvedCheck; directory?: string }> {
  return [
    ...checks.filter((check) => check.hook === hook).map((check) => ({ settings, check })),
    ...packages.flatMap((item) =>
      item.plan.checks
        .filter((check) => check.hook === hook)
        .map((check) => ({ settings: item.settings, check, directory: item.path })),
    ),
  ];
}

/**
 * Summarizes the generated hooks for previews and the JSON plan.
 */
export function hookSummary(
  settings: ResolvedSettings,
  checks: ResolvedCheck[],
  packages: readonly PackageChecks[] = [],
): Array<{ hook: string; name: string; run: string }> {
  const hooks = (["pre-commit", "pre-push"] as const).flatMap((hook) =>
    hookChecks(hook, settings, checks, packages).map((item) => ({
      hook: hook as string,
      name: item.directory === undefined ? item.check.id : hookCommandName(item.check, item.directory),
      run: (renderHookCommand(item.settings, item.check, [], item.directory).at(-1) as string).replace(/^\s*run: /, ""),
    })),
  );

  if (settings.tools.includes("lefthook") && settings.selections.commitMessages !== "off") {
    hooks.push({ hook: "commit-msg", name: "commit-message", run: commitMessageRun(settings) });
  }

  return settings.tools.includes("lefthook") ? hooks : [];
}

/**
 * Returns the command the `commit-msg` hook runs: commitlint when it's selected, or the generated script. Lefthook
 * puts the message file's path in place of `{1}` as it is, so the quotes keep a path with a space together.
 */
function commitMessageRun(settings: ResolvedSettings): string {
  const command = settings.tools.includes("commitlint")
    ? ["npx", "--no", "--", commitlintCommand.executable, ...commitlintCommand.args]
    : ["node", commitMessageScript, "--mode", settings.selections.commitMessages, "{1}"];

  return command.map(quoteHookArg).join(" ");
}

/**
 * Renders the Configra-owned `lefthook.yml`. It extends the project file, whose settings win.
 */
function renderLefthookFile(
  settings: ResolvedSettings,
  checks: ResolvedCheck[],
  packages: readonly PackageChecks[],
): string {
  const lines = [
    `# Managed by Configra. Put your changes in ${projectFile}, which overrides this file.`,
    "# Put personal overrides in lefthook-local.yml, which overrides both.",
    "# Activate the hooks with `npx lefthook install`. See https://lefthook.dev/configuration/",
    "",
    "glob_matcher: doublestar",
    "",
    "extends:",
    `  - ${projectFile}`,
  ];

  for (const hook of ["pre-commit", "pre-push"] as const) {
    const commands = hookChecks(hook, settings, checks, packages);

    if (commands.length === 0) {
      continue;
    }

    lines.push("", `${hook}:`);

    if (hook === "pre-commit") {
      lines.push("  parallel: true");
    }

    // Only a command that follows the staged files skips any of them.
    const shared = commands.some((item) => followsStagedFiles(item.check)) ? hookExclusions(settings, packages) : [];

    if (shared.length > 0) {
      lines.push("  exclude:", ...shared.map((glob) => `    - ${JSON.stringify(glob)}`));
    }

    lines.push("  commands:");

    for (const { settings: owner, check, directory } of commands) {
      lines.push(...renderHookCommand(owner, check, shared, directory));
    }
  }

  if (settings.selections.commitMessages !== "off") {
    lines.push("", "commit-msg:", "  commands:", "    commit-message:", `      run: ${commitMessageRun(settings)}`);
  }

  return `${lines.join("\n")}\n`;
}

/**
 * Renders the project-owned hook settings file, created once.
 */
function renderProjectFile(): string {
  return [
    "# Project Git hook settings. Configra created this file once and never changes it.",
    "# Settings here override lefthook.yml, which Configra manages. See https://lefthook.dev/configuration/",
    "#",
    "# pre-commit:",
    "#   commands:",
    "#     eslint:",
    "#       skip: true",
    "",
  ].join("\n");
}

export const lefthookTool: ToolDefinition = {
  id: "lefthook",
  label: "Lefthook",
  description: "Git hooks that run read-only checks on staged files and validate commit messages.",
  languages: [],
  rootOnly: true,
  checks: () => [],
  render: (settings, checks, { packages }) => {
    const contribution = emptyContribution();

    contribution.files.push(
      {
        tool: "lefthook",
        path: "lefthook.yml",
        ownership: "file",
        content: renderLefthookFile(settings, checks, packages),
        reason: "Git hooks for the selected checks",
      },
      {
        tool: "lefthook",
        path: projectFile,
        ownership: "entry",
        content: renderProjectFile(),
        reason: "Project hook settings that override lefthook.yml",
      },
    );

    if (hookChecks("pre-commit", settings, checks, packages).some((item) => item.check.readsGlobs)) {
      contribution.files.push({
        tool: "lefthook",
        path: stagedFilesScript,
        ownership: "file",
        content: scriptAsset(new URL("./assets/staged-files.mjs", import.meta.url), stagedFilesScript),
        reason: "Passes staged files as exact paths to the tools that read globs",
        executable: true,
      });
    }

    // commitlint checks the message in place of the generated script.
    if (settings.selections.commitMessages !== "off" && !settings.tools.includes("commitlint")) {
      contribution.files.push({
        tool: "lefthook",
        path: commitMessageScript,
        ownership: "file",
        content: scriptAsset(new URL("./assets/commit-msg.mjs", import.meta.url), commitMessageScript),
        reason: `Commit-message check for ${settings.selections.commitMessages} subjects`,
        executable: true,
      });
    }

    contribution.fields.push(npmDependency("lefthook", "lefthook", settings.npmRange("lefthook")));
    contribution.competing.push(...competingFiles.map((path) => ({ tool: "lefthook" as const, path })));

    return contribution;
  },
};
