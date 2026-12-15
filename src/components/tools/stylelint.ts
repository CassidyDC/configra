/**
 * Stylelint, set up once for the `stylelint` tool, which lints CSS, and the opt-in `stylelint-scss` tool,
 * which lints SCSS.
 */

import type { Contribution, ResolvedCheck, ResolvedSettings, StandardId } from "../../contracts.js";
import {
  emptyContribution,
  exclusionGlobs,
  idleWithoutDirectories,
  jsArray,
  configraFile,
  managedHeader,
  npmDependency,
  scopeGlobs,
  styleJs,
} from "./shared.js";
import type { ToolDefinition } from "./types.js";

const competingFiles = [
  "stylelint.config.js",
  "stylelint.config.mjs",
  "stylelint.config.cjs",
  "stylelint.config.ts",
  "stylelint.config.mts",
  "stylelint.config.cts",
  ".stylelintrc",
  ".stylelintrc.js",
  ".stylelintrc.mjs",
  ".stylelintrc.cjs",
  ".stylelintrc.json",
  ".stylelintrc.yaml",
  ".stylelintrc.yml",
];

/** The two tools that share the Stylelint setup, with the language each one lints. */
const styleTools = { stylelint: "css", "stylelint-scss": "scss" } as const;

type StyleTool = keyof typeof styleTools;

/**
 * The CSS standard, which SCSS shares because both use one Stylelint installation.
 */
function styleStandard(settings: ResolvedSettings): StandardId {
  const { standards } = settings.selections;

  return standards.css ?? standards.scss ?? "community";
}

/**
 * Returns whether the setup lints a tool's language, which it does when the tool has something to check.
 */
function lints(settings: ResolvedSettings, tool: StyleTool): boolean {
  return settings.tools.includes(tool);
}

/**
 * Renders the Configra-owned config. The entry file spreads it, so `ignoreFiles` keeps applying. The SCSS
 * preset applies only to `.scss` files, so plain CSS keeps the CSS preset's syntax and rules.
 */
function renderConfig(settings: ResolvedSettings, entryFile: string): string {
  const wordpress = styleStandard(settings) === "wordpress";
  const preset = wordpress ? "@wordpress/stylelint-config" : "stylelint-config-standard";
  const scssPreset = wordpress ? "@wordpress/stylelint-config/scss" : "stylelint-config-standard-scss";

  return [
    `// ${managedHeader(entryFile)}`,
    "",
    '/** @type {import("stylelint").Config} */',
    "export default {",
    ...(lints(settings, "stylelint") ? [`  extends: [${JSON.stringify(preset)}],`] : []),
    `  ignoreFiles: ${jsArray(exclusionGlobs(settings))},`,
    ...(lints(settings, "stylelint-scss")
      ? [
          "  overrides: [",
          "    {",
          '      files: ["**/*.scss"],',
          `      extends: [${JSON.stringify(scssPreset)}],`,
          "    },",
          "  ],",
        ]
      : []),
    "  rules: {},",
    "};",
    "",
  ].join("\n");
}

/**
 * Renders the project-owned entry file, created once.
 */
function renderEntryFile(managed: string): string {
  return [
    "/**",
    " * Stylelint configuration.",
    " *",
    ` * Configra manages ${managed}. Add your own rules inside \`rules\` after the spread; they`,
    " * override Configra's. Spreading the file, instead of extending it, keeps its `ignoreFiles` in effect.",
    " *",
    " * @see https://stylelint.io/user-guide/configure",
    " */",
    "",
    `import configra from "./${managed}";`,
    "",
    '/** @type {import("stylelint").Config} */',
    "export default {",
    "  ...configra,",
    "  rules: {",
    "    ...configra.rules,",
    '    // "selector-class-pattern": null,',
    "  },",
    "};",
    "",
  ].join("\n");
}

/**
 * Returns one tool's check: the full check over its language's files, and the staged check.
 */
function styleCheck(settings: ResolvedSettings, tool: StyleTool): ResolvedCheck {
  const language = styleTools[tool];
  const extensions = settings.extensions[language] ?? [];

  // Stylelint expands the globs itself.
  const globs = scopeGlobs(settings, extensions);

  // Skip what the project's .gitignore matches, as Prettier, markdownlint, and ESLint do, and keep reading
  // .stylelintignore, which an explicit ignore path would otherwise replace. Missing files are skipped.
  const ignore = ["--ignore-path", ".gitignore", "--ignore-path", ".stylelintignore"];

  return {
    id: tool,
    tool,
    script: `lint:${language}`,
    command: { executable: "stylelint", args: ["--allow-empty-input", ...ignore, ...globs] },
    fixCommand: { executable: "stylelint", args: ["--allow-empty-input", ...ignore, "--fix", ...globs] },
    hook: "pre-commit",
    extensions,
    stagedArgs: ["--allow-empty-input", ...ignore],
    usesStagedFiles: true,
    aggregate: "lint",
  };
}

/**
 * Returns what one tool contributes. Both tools need the same config files, so the first one in the setup
 * contributes them, and each declares the packages its own preset needs.
 */
function renderStyleTool(settings: ResolvedSettings, tool: StyleTool): Contribution {
  const contribution = emptyContribution();
  const managed = configraFile("stylelint");
  const entryFile = `stylelint.config${settings.entryExtension}`;
  const standard = styleStandard(settings);
  const first = (Object.keys(styleTools) as StyleTool[]).find((id) => lints(settings, id));

  if (tool === first) {
    contribution.files.push(
      {
        tool,
        path: managed,
        ownership: "file",
        content: styleJs(renderConfig(settings, entryFile), settings.formatting),
        reason: `Stylelint rules for the ${standard} standard`,
      },
      {
        tool,
        path: entryFile,
        ownership: "entry",
        content: styleJs(renderEntryFile(managed), settings.formatting),
        reason: `Project Stylelint entry file that loads ${managed}`,
        reference: `./${managed}`,
      },
    );

    contribution.competing.push(
      ...competingFiles.filter((path) => path !== entryFile).map((path) => ({ tool, path })),
      { tool, path: "package.json", field: ["stylelint"] },
    );
  }

  // The WordPress config holds both presets and needs `stylelint-scss` as a peer for either.
  const dependencies =
    standard === "wordpress"
      ? ["stylelint", "@wordpress/stylelint-config", "stylelint-scss"]
      : ["stylelint", tool === "stylelint" ? "stylelint-config-standard" : "stylelint-config-standard-scss"];

  contribution.fields.push(...dependencies.map((name) => npmDependency(tool, name, settings.npmRange(name, standard))));

  return contribution;
}

export const stylelintTool: ToolDefinition = {
  id: "stylelint",
  label: "Stylelint",
  description: "Lints CSS.",
  languages: ["css"],
  idle: (settings) => idleWithoutDirectories(settings, settings.extensions.css ?? []),
  checks: (settings) => [styleCheck(settings, "stylelint")],
  render: (settings) => renderStyleTool(settings, "stylelint"),
};

export const stylelintScssTool: ToolDefinition = {
  id: "stylelint-scss",
  label: "Stylelint for SCSS",
  description: "Lints SCSS with Stylelint and the standard's SCSS rules.",
  languages: ["scss"],
  optIn: true,
  idle: (settings) => idleWithoutDirectories(settings, settings.extensions.scss ?? []),
  checks: (settings) => [styleCheck(settings, "stylelint-scss")],
  render: (settings) => renderStyleTool(settings, "stylelint-scss"),
};
