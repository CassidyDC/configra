/**
 * The root `AGENTS.md`, a short guide to the project's layout, commands, and commit policy for coding
 * agents and the people who work with them. It comes from the same settings as the scripts and hooks.
 */

import { configPath, configraDirectory, packageName } from "../../constants.js";
import type { FileContribution, ResolvedSettings } from "../../contracts.js";
import { languages } from "../languages/index.js";
import { projects } from "../projects/index.js";
import { composerTools } from "./php/shared.js";
import { installCommandText, pythonTools } from "./python/shared.js";
import { emptyContribution } from "./shared.js";
import type { PackageChecks, ProjectContext, ToolDefinition } from "./types.js";

export const agentsFile = "AGENTS.md";

/** What each generated script does, in the order the guide lists them. */
const scriptPurposes: ReadonlyArray<[script: string, purpose: string]> = [
  ["lint", "run every lint check without changing files."],
  ["lint:fix", "apply the fixes the linters can make."],
  ["format:check", "check the formatting without changing files."],
  ["format", "format the files."],
  ["dev", "start the development server."],
  ["start", "rebuild the project whenever a file changes."],
  ["build", "build the project."],
  ["preview", "serve the last build."],
  ["vite:watch", "rebuild the Vite assets whenever a file changes."],
  ["vite:build", "build the Vite assets."],
  ["test", "run the tests."],
];

/**
 * Wraps text at 80 characters, the width markdownlint checks when Prettier isn't selected. The lines after
 * the first start with `indent`.
 */
function wrap(text: string, indent = ""): string[] {
  const lines: string[] = [];
  let line = "";

  // A command or path in backticks stays on one line.
  for (const word of text.match(/(?:`[^`]*`|\S)+/g) ?? []) {
    const longer = line === "" ? word : `${line} ${word}`;

    if (longer.length > 80 && line !== "") {
      lines.push(line);
      line = `${indent}${word}`;
    } else {
      line = longer;
    }
  }

  return [...lines, line];
}

/**
 * Renders a list.
 */
function list(items: readonly string[]): string[] {
  return items.flatMap((item) => wrap(`- ${item}`, "  "));
}

/**
 * Joins items as prose, such as `a, b, and c`.
 */
function sentence(items: readonly string[]): string {
  return items.length < 3 ? items.join(" and ") : `${items.slice(0, -1).join(", ")}, and ${String(items.at(-1))}`;
}

const code = (text: string) => `\`${text}\``;

/**
 * Names a setup's preset and languages, such as `the Node.js preset, with JavaScript and CSS`.
 */
function describe({ selections }: ResolvedSettings): string {
  const named = selections.languages.map((id) => languages[id].label);

  return `the ${projects[selections.project].label} preset${named.length > 0 ? `, with ${sentence(named)}` : ""}`;
}

/**
 * Says which module system the package's `.js` files use.
 */
function modules(settings: ResolvedSettings): string[] {
  if (!settings.selections.languages.some((id) => id === "javascript" || id === "typescript")) {
    return [];
  }

  return [
    settings.moduleType === "module"
      ? "`.js` files are ES modules, so use `import` and `export`."
      : "`.js` files are CommonJS for Node.js. Use `.mjs` for a file Node.js loads as an ES module.",
  ];
}

/**
 * Renders the project's layout.
 */
function layout(settings: ResolvedSettings, packages: readonly PackageChecks[]): string[] {
  const { selections } = settings;
  const root = [`The project root uses ${describe(settings)}.`, ...modules(settings)];

  if (packages.length > 0) {
    return [
      ...list(root),
      "",
      ...wrap(
        "Each directory below has its own configuration, scripts, and dependencies. Run its commands in that directory.",
      ),
      "",
      ...list(
        packages.map((item) =>
          [`${code(item.path)}: ${describe(item.settings)}.`, ...modules(item.settings)].join(" "),
        ),
      ),
    ];
  }

  return projects[selections.project].usesPackages && selections.packages.length > 0
    ? [
        ...list(root),
        "",
        ...wrap("The checks cover only these plugins and themes, and the project's root files:"),
        "",
        ...list(selections.packages.map(code)),
      ]
    : list(root);
}

/**
 * Renders the commands that exist in one directory, the project root or a nested package's.
 */
function commands(settings: ResolvedSettings, scripts: readonly string[], installsNpm: boolean): string[] {
  const available = new Set([...scripts, ...settings.projectScripts.npm]);

  return list([
    ...(installsNpm ? [`${code("npm install --ignore-scripts")}: install the npm packages.`] : []),
    ...(settings.tools.some((tool) => composerTools.includes(tool))
      ? [`${code("composer install --no-scripts")}: install the Composer packages.`]
      : []),
    ...(settings.python.installer !== undefined && settings.tools.some((tool) => pythonTools.includes(tool))
      ? [`${code(installCommandText(settings))}: install the Python packages.`]
      : []),
    ...(settings.tools.includes("lefthook") ? [`${code("npx lefthook install")}: activate the Git hooks.`] : []),
    ...scriptPurposes
      .filter(([script]) => available.has(script))
      .map(([script, purpose]) => `${code(`npm run ${script}`)}: ${purpose}`),
    ...scriptPurposes
      .filter(([script]) => settings.projectScripts.composer.includes(script))
      .map(([script, purpose]) => `${code(`composer run ${script}`)}: ${purpose}`),
  ]);
}

/**
 * Renders which files are generated, and where to change them instead.
 */
function generatedFiles(
  files: readonly FileContribution[],
  settingFiles: readonly string[],
  nested: boolean,
): string[] {
  const outside = files
    .filter((file) => file.ownership === "file" && !file.path.startsWith(`${configraDirectory}/`))
    .map((file) => code(file.path));
  const entries = [...files.filter((file) => file.ownership === "entry").map((file) => file.path), ...settingFiles];

  return list([
    `Configra generates ${sentence([...outside, `everything in ${code(`${configraDirectory}/`)} except ${code("config.json")}`])}. Don't edit those files by hand.`,
    `To change them, edit the selections in ${code(configPath)} and run ${code(`npx ${packageName} update`)}.`,
    ...(entries.length > 0
      ? [`Put rules and settings of the project's own in ${sentence([...new Set(entries)].sort().map(code))}.`]
      : []),
    ...(nested ? ["The directories above have generated files and entry files of their own."] : []),
  ]);
}

/**
 * Renders when to commit, what to stage, and how to write the subject.
 */
function commits(settings: ResolvedSettings, scripts: readonly string[]): string[] {
  const { agentCommits, commitMessages } = settings.selections;
  const verify = [
    ...["lint", "format:check", "test"]
      .filter((script) => scripts.includes(script) || settings.projectScripts.npm.includes(script))
      .map((script) => `npm run ${script}`),
    ...(settings.projectScripts.composer.includes("test") ? ["composer run test"] : []),
  ];

  const when =
    agentCommits === "when-verified"
      ? `Commit each completed task${verify.length > 0 ? ` once ${sentence(verify.map(code))} ${verify.length > 1 ? "pass" : "passes"}` : ""}.`
      : "Commit only when you're asked to.";

  const hooks = settings.tools.includes("lefthook");

  const subject =
    !hooks || commitMessages === "off"
      ? []
      : commitMessages === "conventional"
        ? ["Write the subject as a Conventional Commit, such as `docs: add agent guidance`."]
        : [
            "Write the subject as a sentence-case imperative without a prefix, such as `Add the contributor guide`.",
          ];

  return list([
    when,
    "Stage only the files that belong to the task.",
    ...subject,
    ...(hooks ? ["The Git hooks check each commit. Fix what they report instead of skipping them."] : []),
  ]);
}

/** Says who owns the file. A project's own file takes the guide without it. */
const managedNote = [
  "<!-- Managed by Configra. To take this file over, edit it and keep your",
  "     version when Configra asks. -->",
  "",
];

/**
 * Renders the guide.
 */
function renderGuide(
  settings: ResolvedSettings,
  { packages, scripts, files, settingFiles }: ProjectContext,
  note: readonly string[],
): string {
  const nested = packages.flatMap((item) => {
    const names = item.plan.scripts.map((script) => script.name);
    const own = commands(item.settings, names, item.workspace !== true && item.plan.managedPackages.npm.length > 0);

    return own.length > 0 ? ["", ...wrap(`In ${code(item.path)}:`), "", ...own] : [];
  });

  return [
    "# Agent instructions",
    "",
    ...note,
    "## Project layout",
    "",
    ...layout(settings, packages),
    "",
    "## Commands",
    "",
    packages.length > 0
      ? "In the project root, where the check scripts cover every directory:"
      : "Run these from the project root:",
    "",
    ...commands(settings, scripts, true),
    ...nested,
    "",
    "## Generated files",
    "",
    ...generatedFiles(files, settingFiles, packages.length > 0),
    "",
    "## Commits",
    "",
    ...commits(settings, scripts),
    "",
  ].join("\n");
}

export const agentsMdTool: ToolDefinition = {
  id: "agents-md",
  label: "AGENTS.md",
  description: "Describes the project's layout, commands, and commit policy for coding agents.",
  languages: [],
  rootOnly: true,
  optIn: true,
  checks: () => [],
  render: (settings, _checks, context) => {
    const contribution = emptyContribution();

    contribution.files.push({
      tool: "agents-md",
      path: agentsFile,
      ownership: "file",
      content: renderGuide(settings, context, managedNote),
      reason: "Guide to the project's layout, commands, and commit policy",
      proposal: renderGuide(settings, context, []),
    });

    return contribution;
  },
};
