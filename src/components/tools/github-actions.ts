/**
 * The GitHub Actions workflow that runs the project's checks on pull requests. It installs what the
 * lockfiles record and runs the same scripts a developer runs.
 */

import { highestVersion, minimums } from "../../constants.js";
import type { ResolvedSettings } from "../../contracts.js";
import { actionPins } from "../dependency-ranges.js";
import { projects } from "../projects/index.js";
import { composerTools } from "./php/shared.js";
import { emptyContribution } from "./shared.js";
import type { PackageChecks, ToolDefinition, ToolPrerequisite } from "./types.js";

/** Where GitHub reads workflows from, which is only the repository's root. */
export const workflowDirectory = ".github/workflows";

/** The workflow Configra owns. */
export const workflowFile = `${workflowDirectory}/quality.yml`;

/** The builds Configra can set up. */
const buildScripts = ["build", "vite:build"];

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
 * one's code parses, and never one their tools don't run on.
 */
function phpVersion(setups: readonly ResolvedSettings[]): string | undefined {
  const checked = setups.filter(
    ({ tools }) => tools.includes("php-lint") || tools.some((tool) => composerTools.includes(tool)),
  );

  return checked.length === 0
    ? undefined
    : highestVersion([
        minimums.php.replace(/\.0$/, ""),
        ...checked.map((settings) => settings.phpTargetVersion),
        ...checked.flatMap((settings) => projects[settings.selections.project].minimumPhp ?? []),
      ]);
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
  const node = highestVersion([minimums.node, ...setups.map((item) => item.nodeVersion)]);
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
    ...packages.flatMap((item) =>
      buildScripts
        .filter((name) => item.plan.scripts.some((script) => script.name === name))
        .flatMap((name) => run(`npm run ${name}`, item.path)),
    ),
    "",
  ].join("\n");
}

export const githubActionsTool: ToolDefinition = {
  id: "github-actions",
  label: "GitHub Actions",
  description: `Runs the project's checks on pull requests, in ${workflowFile}.`,
  languages: [],
  rootOnly: true,
  optIn: true,
  checks: () => [],
  render: (settings, _checks, { packages, programs, scripts: available }) => {
    const contribution = emptyContribution();
    // The project's own check scripts run each nested package's. A build is here only when Configra set it up.
    const scripts = ["lint", "format:check", ...buildScripts].filter((script) => available.includes(script));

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
