/**
 * The GitHub Actions workflow that runs the project's checks on pull requests. It installs what the
 * lockfiles record and runs the same scripts a developer runs.
 */

import semver from "semver";
import { minimums } from "../../constants.js";
import type { ResolvedCheck, ResolvedSettings } from "../../contracts.js";
import { actionPins } from "../dependency-ranges.js";
import { composerTools } from "./php/shared.js";
import { emptyContribution } from "./shared.js";
import type { PackageChecks, ToolDefinition, ToolPrerequisite } from "./types.js";

/** Where GitHub reads workflows from, which is only the repository's root. */
export const workflowDirectory = ".github/workflows";

/** The workflow Configra owns. */
export const workflowFile = `${workflowDirectory}/quality.yml`;

/**
 * Renders a pinned action, with its version in a comment.
 */
function uses(action: keyof typeof actionPins): string {
  const { commit, version } = actionPins[action];

  return `      - uses: ${action}@${commit} # ${version}`;
}

/**
 * Renders a step that runs one command, in a nested package's directory when one is given.
 */
function run(command: string, directory?: string): string[] {
  return directory === undefined
    ? [`      - run: ${command}`]
    : [
        `      - name: ${JSON.stringify(`${command} (${directory})`)}`,
        `        run: ${command}`,
        `        working-directory: ${JSON.stringify(directory)}`,
      ];
}

/**
 * Returns the PHP version the checks run on: the highest PHP target of the setups that check PHP, so each
 * one's code parses, and never one the PHP tools don't run on.
 */
function phpVersion(setups: readonly ResolvedSettings[]): string | undefined {
  const order = (version: string) => semver.coerce(version) ?? minimums.php;

  const targets = setups
    .filter(({ tools }) => tools.includes("php-lint") || tools.some((tool) => composerTools.includes(tool)))
    .map((settings) => settings.phpTargetVersion);

  if (targets.length === 0) {
    return undefined;
  }

  return [minimums.php.replace(/\.0$/, ""), ...targets].reduce((highest, version) =>
    semver.gt(order(version), order(highest)) ? version : highest,
  );
}

/**
 * Renders the workflow.
 */
function renderWorkflow(
  settings: ResolvedSettings,
  scripts: readonly string[],
  packages: readonly PackageChecks[],
  programs: readonly ToolPrerequisite[],
): string {
  const setups = [settings, ...packages.map((item) => item.settings)];
  const node = setups
    .map((item) => item.nodeVersion)
    .reduce((highest, version) => (semver.gt(version, highest) ? version : highest));
  const php = phpVersion(setups);
  const usesComposer = (item: ResolvedSettings) => item.tools.some((tool) => composerTools.includes(tool));

  // npm installs a workspace's packages from the project root, which holds the lockfile.
  const npmPackages = packages.filter((item) => item.workspace !== true && item.plan.managedPackages.npm.length > 0);
  const npmInstall = "npm ci --ignore-scripts";
  const composerInstall = "composer install --no-scripts --no-interaction --no-progress";

  return [
    "# Managed by Configra. Put your own jobs in another workflow file.",
    "# Runs the project's checks on pull requests.",
    "",
    "name: Quality",
    "",
    "on:",
    "  pull_request:",
    "",
    "permissions:",
    "  contents: read",
    "",
    "concurrency:",
    "  group: quality-${{ github.ref }}",
    "  cancel-in-progress: true",
    "",
    "jobs:",
    "  quality:",
    "    name: Quality checks",
    "    runs-on: ubuntu-latest",
    "    steps:",
    uses("actions/checkout"),
    "        with:",
    "          persist-credentials: false",
    uses("actions/setup-node"),
    "        with:",
    `          node-version: ${JSON.stringify(node)}`,
    "          cache: npm",
    ...(npmPackages.length > 0
      ? [
          "          cache-dependency-path: |",
          ...["", ...npmPackages.map((item) => `${item.path}/`)].map((path) => `            ${path}package-lock.json`),
        ]
      : []),
    ...(php !== undefined
      ? [
          uses("shivammathur/setup-php"),
          "        with:",
          `          php-version: ${JSON.stringify(php)}`,
          "          tools: composer:v2",
          "          coverage: none",
        ]
      : []),
    ...run(npmInstall),
    ...(usesComposer(settings) ? run(composerInstall) : []),
    ...packages.flatMap((item) => [
      ...(npmPackages.includes(item) ? run(npmInstall, item.path) : []),
      ...(usesComposer(item.settings) ? run(composerInstall, item.path) : []),
    ]),
    ...programs.flatMap(({ name, workflowInstall }) => [
      `      - name: Install ${name}`,
      "        run: |",
      ...workflowInstall.map((line) => `          ${line}`),
    ]),
    ...scripts.flatMap((script) => run(`npm run ${script}`)),
    "",
  ].join("\n");
}

/**
 * Returns the aggregate scripts the project has. The project's own scripts run each nested package's.
 */
function checkScripts(checks: readonly ResolvedCheck[], packages: readonly PackageChecks[]): string[] {
  const all = [...checks, ...packages.flatMap((item) => item.plan.checks)];

  return [
    ...(all.some((check) => check.aggregate === "lint") ? ["lint"] : []),
    ...(all.some((check) => check.aggregate === "format") ? ["format:check"] : []),
  ];
}

export const githubActionsTool: ToolDefinition = {
  id: "github-actions",
  label: "GitHub Actions",
  description: `Runs the project's checks on pull requests, in ${workflowFile}.`,
  languages: [],
  rootOnly: true,
  optIn: true,
  checks: () => [],
  render: (settings, checks, packages = [], programs = []) => {
    const contribution = emptyContribution();
    const scripts = checkScripts(checks, packages);

    if (scripts.length === 0) {
      contribution.diagnostics.push({
        code: "PLAN_WORKFLOW_EMPTY",
        severity: "warning",
        path: workflowFile,
        message: `No selected tool has a check to run, so Configra doesn't generate ${workflowFile}. Select one, such as prettier.`,
      });

      return contribution;
    }

    contribution.files.push({
      tool: "github-actions",
      path: workflowFile,
      ownership: "file",
      content: renderWorkflow(settings, scripts, packages, programs),
      reason: "GitHub Actions workflow that runs the checks on pull requests",
    });

    return contribution;
  },
};
