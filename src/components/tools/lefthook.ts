import type { ResolvedCheck, ResolvedSettings } from "../../contracts.js";
import {
  configraFile,
  emptyContribution,
  exclusionGlobs,
  npmDependency,
  quoteArg,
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
 * Renders one hook command. `npx --no` runs the project's installed binary without downloading anything,
 * and checks npm doesn't provide run as written. `--` ends the options before the staged files, so a file
 * named like an option, such as `--fix.js`, is checked as a file.
 *
 * A nested package's command names its directory as `root`. Lefthook then runs the command there with the
 * staged files inside it, and skips the command when there are none. It matches globs against paths from
 * the repository root, so the package's globs get its directory in front.
 */
function renderHookCommand(settings: ResolvedSettings, check: ResolvedCheck, directory?: string): string[] {
  const args = check.usesStagedFiles ? [...(check.stagedArgs ?? []), "--", "{staged_files}"] : check.command.args;
  const run = [...(check.direct ? [] : ["npx", "--no", "--"]), check.command.executable, ...args].map((arg) =>
    arg === "{staged_files}" ? arg : quoteArg(arg),
  );
  const within = (glob: string) => JSON.stringify(directory === undefined ? glob : `${directory}/${glob}`);
  const lines = [`    ${directory === undefined ? check.id : JSON.stringify(hookCommandName(check, directory))}:`];
  const globs = check.globs ?? scopeGlobs(settings, check.extensions);

  if (directory !== undefined) {
    lines.push(`      root: ${JSON.stringify(`${directory}/`)}`);
  }

  if (check.usesStagedFiles && globs.length > 0) {
    lines.push("      glob:", ...globs.map((glob) => `        - ${within(glob)}`));
  }

  if (check.usesStagedFiles) {
    lines.push("      exclude:", ...exclusionGlobs(settings).map((glob) => `        - ${within(glob)}`));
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
      run: (renderHookCommand(item.settings, item.check, item.directory).at(-1) as string).replace(/^\s*run: /, ""),
    })),
  );

  if (settings.tools.includes("lefthook") && settings.selections.commitMessages !== "off") {
    hooks.push({
      hook: "commit-msg",
      name: "commit-message",
      run: `node ${commitMessageScript} --mode ${settings.selections.commitMessages} {1}`,
    });
  }

  return settings.tools.includes("lefthook") ? hooks : [];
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

    lines.push("  commands:");

    for (const { settings: owner, check, directory } of commands) {
      lines.push(...renderHookCommand(owner, check, directory));
    }
  }

  const mode = settings.selections.commitMessages;

  if (mode !== "off") {
    lines.push(
      "",
      "commit-msg:",
      "  commands:",
      "    commit-message:",
      `      run: node ${commitMessageScript} --mode ${mode} {1}`,
    );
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
  render: (settings, checks, packages = []) => {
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

    if (settings.selections.commitMessages !== "off") {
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
