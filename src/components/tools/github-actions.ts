/**
 * The GitHub Actions workflow that runs the project's checks on pull requests. It installs what the
 * lockfiles record and runs the same scripts a developer runs.
 */

import { posix } from "node:path";
import { highestVersion, minimums, uvSync } from "../../constants.js";
import type { ResolvedSettings, ToolId } from "../../contracts.js";
import { actionPins } from "../dependency-ranges.js";
import { projects } from "../projects/index.js";
import { composerTools } from "./php/shared.js";
import { packagesMinimumPython, pythonTools } from "./python/shared.js";
import { emptyContribution, quoteArg } from "./shared.js";
import { swiftTools } from "./swift.js";
import type { PackageChecks, ToolDefinition, ToolPrerequisite } from "./types.js";

/** Where GitHub reads workflows from, which is only the repository's root. */
export const workflowDirectory = ".github/workflows";

/** The workflow Configra owns. */
export const workflowFile = `${workflowDirectory}/quality.yml`;

/** The builds Configra can set up. */
const buildScripts = ["build", "vite:build"];

/** The system libraries a Tauri app compiles against on Ubuntu. */
const tauriLibraries = ["libwebkit2gtk-4.1-dev", "libayatana-appindicator3-dev", "librsvg2-dev", "libxdo-dev"];

/** The system libraries a Wails app compiles against on Ubuntu, by major version. */
const wailsLibraries = {
  2: ["libgtk-3-dev", "libwebkit2gtk-4.1-dev"],
  3: ["libgtk-4-dev", "libwebkitgtk-6.0-dev"],
} as const;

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
  // YAML would end a command that starts with a quoted path at its closing quote.
  const value = command.startsWith('"') ? JSON.stringify(command) : command;

  return directory === undefined
    ? [`      - run: ${value}`]
    : [
        `      - name: ${JSON.stringify(`${command} (${directory})`)}`,
        `        run: ${value}`,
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
 * Lists the setups that use any of the given tools, each with its directory, with the project's own first.
 */
function setupsWith(
  tools: readonly ToolId[],
  root: ResolvedSettings,
  packages: readonly PackageChecks[],
): Array<{ path?: string; settings: ResolvedSettings }> {
  return [{ settings: root }, ...packages.map(({ path, settings }) => ({ path, settings }))].filter(({ settings }) =>
    settings.tools.some((tool) => tools.includes(tool)),
  );
}

/**
 * Renders the steps that set up Go and Rust, and what the code of a Tauri or Wails app needs before it
 * compiles, because go vet and Clippy compile it: the system libraries its window uses, and for Wails the
 * frontend build that the Go code embeds.
 */
function nativeSteps(root: ResolvedSettings, packages: readonly PackageChecks[], isMac: boolean): string[] {
  const go = setupsWith(["gofmt", "go-vet"], root, packages);
  const rust = setupsWith(["rustfmt", "clippy"], root, packages);
  const vetted = setupsWith(["go-vet"], root, packages);
  const linted = setupsWith(["clippy"], root, packages);
  const apps = vetted.flatMap(({ path = ".", settings: { native } }) =>
    native.wails ? [{ path, ...native.wails }] : [],
  );

  // One Go runs every module's checks, so it follows the module that names the newest one.
  const module = go
    .flatMap(({ path = ".", settings: { native } }) =>
      native.go?.version === undefined ? [] : [{ file: posix.join(path, "go.mod"), version: native.go.version }],
    )
    .reduce<{ file: string; version: string } | undefined>(
      (newest, item) =>
        newest === undefined || highestVersion([newest.version, item.version]) !== newest.version ? item : newest,
      undefined,
    );

  // Only Linux needs them. On macOS, a system framework draws the window.
  const libraries = isMac
    ? []
    : [
        ...(linted.some(({ settings }) => settings.selections.project === "tauri") ? tauriLibraries : []),
        ...apps.flatMap(({ version }) => wailsLibraries[version]),
      ];

  const outputs = apps.map(({ path, frontend }) => quoteArg(posix.join(path, frontend, "dist")));

  return [
    ...(go.length > 0
      ? [
          uses("actions/setup-go"),
          "        with:",
          module === undefined
            ? "          go-version: stable"
            : `          go-version-file: ${JSON.stringify(module.file)}`,
          ...(vetted.length > 0
            ? [
                "          cache-dependency-path: |",
                ...vetted.map(({ path = "." }) => `            ${posix.join(path, "go.mod")}`),
              ]
            : ["          cache: false"]),
        ]
      : []),
    ...rust.flatMap(({ path = ".", settings: { native, tools } }) => {
      const directory = posix.join(path, native.cargo?.directory ?? ".");
      const components = ["rustfmt", "clippy"].filter((id) => tools.includes(id as ToolId));

      // The directory's own rust-toolchain.toml decides which toolchain gets them.
      return run(`rustup component add ${components.join(" ")}`, directory === "." ? undefined : directory);
    }),
    ...(libraries.length > 0
      ? [
          "      - name: Install the app's system libraries",
          "        run: |",
          "          sudo apt-get update",
          `          sudo apt-get install --yes ${[...new Set(libraries)].join(" ")}`,
        ]
      : []),
    ...(outputs.length > 0
      ? [
          "      - name: Stand in for the frontend build that the Go code embeds",
          "        run: |",
          ...outputs.map((output) => `          mkdir -p ${output} && touch ${output}/index.html`),
        ]
      : []),
  ];
}

/**
 * Renders the steps that set up Python and install each setup's packages, with the project's own setup first.
 * uv picks the Python version itself, from the same files a developer's uv reads.
 */
function pythonSteps(root: ResolvedSettings, packages: readonly PackageChecks[]): string[] {
  const setups = setupsWith(pythonTools, root, packages);

  const uv = setups.filter(({ settings }) => settings.python.installer === "uv");
  const pip = setups.filter(({ settings }) => settings.python.installer === "pip");
  const version = highestVersion([
    minimums.python.replace(/\.0$/, ""),
    ...pip.flatMap(({ settings }) => [settings.python.version, packagesMinimumPython(settings) ?? []].flat()),
  ]);

  const created = new Set<string>();

  return [
    ...(uv.length > 0 ? [uses("astral-sh/setup-uv")] : []),
    ...(pip.length > 0
      ? [uses("actions/setup-python"), "        with:", `          python-version: ${JSON.stringify(version)}`]
      : []),
    ...uv.flatMap(({ path }) => run(`uv ${[...uvSync.args, "--locked"].join(" ")}`, path)),
    ...pip.flatMap(({ path = ".", settings: { python } }) => {
      // A package without an environment of its own uses the project's, as the checks do.
      const shared = python.environment === undefined && created.has(".venv");
      const environment = python.environment ?? (shared ? posix.relative(path, ".venv") : ".venv");
      const location = posix.join(path, environment);
      const create = !created.has(location);
      const directory = path === "." ? undefined : path;
      const files = [
        ...(python.installsProject ? ["-e", "."] : []),
        ...python.requirements.flatMap((file) => ["-r", file]),
      ];

      created.add(location);

      return [
        ...(create ? run(`python -m venv ${quoteArg(environment)}`, directory) : []),
        ...run([`${environment}/bin/python`, "-m", "pip", "install", ...files].map(quoteArg).join(" "), directory),
      ];
    }),
  ];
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

  // The Swift tools come with Xcode, and the other checks run on macOS too.
  const isMac = setupsWith(swiftTools, settings, packages).length > 0;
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
    `    runs-on: ${isMac ? "macos-latest" : "ubuntu-latest"}`,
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
    ...pythonSteps(settings, packages),
    ...nativeSteps(settings, packages, isMac),
    ...programs.flatMap(({ name, workflowInstall = [] }) =>
      workflowInstall.length === 0
        ? []
        : [
            `      - name: Install ${name}`,
            "        run: |",
            ...workflowInstall.map((line) => `          ${line}`),
          ],
    ),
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
