import type { ResolvedCheck, ResolvedSettings, StandardId } from "../../contracts.js";
import {
  emptyContribution,
  exclusionGlobs,
  idleWithoutDirectories,
  isScoped,
  jsArray,
  configraFile,
  managedHeader,
  npmDependency,
  scopeGlobs,
  styleJs,
} from "./shared.js";
import type { ToolDefinition } from "./types.js";

const competingFiles = [
  "eslint.config.js",
  "eslint.config.mjs",
  "eslint.config.cjs",
  "eslint.config.ts",
  "eslint.config.mts",
  "eslint.config.cts",
  ".eslintrc",
  ".eslintrc.js",
  ".eslintrc.cjs",
  ".eslintrc.json",
  ".eslintrc.yaml",
  ".eslintrc.yml",
];

const cacheArgs = ["--cache", "--cache-location", ".cache/eslint/"];

/**
 * The JavaScript standard, which TypeScript shares because both use one ESLint installation.
 */
function scriptStandard(settings: ResolvedSettings): StandardId {
  const { standards } = settings.selections;

  return standards.javascript ?? standards.typescript ?? "community";
}

/** Node.js imports both renderers need to read the project's `.gitignore`. */
const gitignoreImports = ['import { existsSync } from "node:fs";', 'import { fileURLToPath } from "node:url";'];

/** Locates the project's `.gitignore` from `.configra/`. */
const gitignoreConstant = 'const gitignore = fileURLToPath(new URL("../.gitignore", import.meta.url));';

/**
 * Returns the ignore blocks: Configra's exclusions, then the project's `.gitignore` when it exists, as
 * Prettier and markdownlint already honor it.
 */
function ignoreBlocks(settings: ResolvedSettings): string[] {
  return [
    `  globalIgnores(${jsArray(exclusionGlobs(settings))}, "Configra exclusions"),`,
    '  ...(existsSync(gitignore) ? [includeIgnoreFile(gitignore, "Project .gitignore")] : []),',
  ];
}

/** Locates the project root from `.configra/`, where the type-aware rules find `tsconfig.json`. */
const projectRootConstant = 'const projectRoot = fileURLToPath(new URL("..", import.meta.url));';

/** The extension of Vue single-file components, which both script languages add and one block covers. */
const vueExtension = "vue";

/**
 * Every extension ESLint checks.
 */
function scriptExtensions(settings: ResolvedSettings): string[] {
  return [...new Set([...(settings.extensions.javascript ?? []), ...(settings.extensions.typescript ?? [])])];
}

/**
 * A language's extensions without Vue components, which get a block of their own.
 */
function plainExtensions(extensions: readonly string[] = []): string[] {
  return extensions.filter((extension) => extension !== vueExtension);
}

/**
 * Why a TypeScript newer than the shipped range breaks the ESLint setup. Both standards read TypeScript
 * through typescript-eslint. With the community standard, npm refuses its peer range. The WordPress plugin
 * bundles it, so npm installs it with a warning, and ESLint stops when it loads.
 */
const newerTypeScript =
  "ESLint reads TypeScript through typescript-eslint, which supports TypeScript only up to the tested range. With a newer TypeScript, the npm install fails, or ESLint stops with an error.";

/**
 * Renders the community configuration from `@eslint/js`, `typescript-eslint`, and the React and Vue
 * plugins. With the type check selected and no Vue, TypeScript files get the rules that read type
 * information.
 */
function renderCommunity(settings: ResolvedSettings, entryFile: string): string {
  const js = plainExtensions(settings.extensions.javascript);
  const ts = plainExtensions(settings.extensions.typescript);
  const typescript = settings.selections.languages.includes("typescript");
  const react = settings.selections.ui.includes("react");
  const vue = settings.selections.ui.includes("vue");

  // TypeScript alone can't read a component, so with Vue every component a TypeScript file imports would
  // have an unknown type, and the type-aware rules would report each use of it.
  const typed = ts.length > 0 && settings.tools.includes("tsc") && !vue;
  const globals = `globals.${settings.globals}`;
  const imports = [
    ...gitignoreImports,
    'import js from "@eslint/js";',
    'import { defineConfig, globalIgnores, includeIgnoreFile } from "eslint/config";',
  ];
  const blocks = ignoreBlocks(settings);

  imports.push('import globals from "globals";');

  if (typescript) {
    imports.push('import tseslint from "typescript-eslint";');
  }

  if (react) {
    imports.push('import eslintReact from "@eslint-react/eslint-plugin";');
    imports.push('import reactHooks from "eslint-plugin-react-hooks";');
  }

  if (vue) {
    imports.push('import vue from "eslint-plugin-vue";');
  }

  if (js.length > 0) {
    blocks.push(
      [
        "  {",
        '    name: "configra/javascript",',
        `    files: ${jsArray(scopeGlobs(settings, js))},`,
        "    extends: [js.configs.recommended],",
        `    languageOptions: { globals: { ...${globals} } },`,
        "  },",
      ].join("\n"),
    );
  }

  if (ts.length > 0) {
    blocks.push(
      [
        "  {",
        '    name: "configra/typescript",',
        `    files: ${jsArray(scopeGlobs(settings, ts))},`,
        `    extends: [js.configs.recommended, tseslint.configs.${typed ? "recommendedTypeChecked" : "recommended"}],`,
        ...(typed
          ? [
              "    languageOptions: {",
              `      globals: { ...${globals} },`,
              "      parserOptions: { projectService: true, tsconfigRootDir: projectRoot },",
              "    },",
            ]
          : [`    languageOptions: { globals: { ...${globals} } },`]),
        "  },",
      ].join("\n"),
    );
  }

  // A component's script block is JavaScript or TypeScript, so the TypeScript parser reads both. TypeScript
  // reports undefined names itself, and `no-undef` doesn't know the types a component uses.
  if (vue) {
    blocks.push(
      [
        "  {",
        '    name: "configra/vue",',
        `    files: ${jsArray(scopeGlobs(settings, [vueExtension]))},`,
        `    extends: [js.configs.recommended, ${typescript ? "tseslint.configs.recommended, " : ""}vue.configs["flat/essential"]],`,
        ...(typescript
          ? [
              `    languageOptions: { globals: { ...${globals} }, parserOptions: { parser: tseslint.parser } },`,
              '    rules: { "no-undef": "off" },',
            ]
          : [`    languageOptions: { globals: { ...${globals} } },`]),
        "  },",
      ].join("\n"),
    );
  }

  if (react && js.length > 0) {
    blocks.push(renderReactBlock("configra/react-javascript", scopeGlobs(settings, js), "recommended"));
  }

  if (react && ts.length > 0) {
    blocks.push(renderReactBlock("configra/react-typescript", scopeGlobs(settings, ts), "recommended-typescript"));
  }

  return [
    `// ${managedHeader(entryFile)}`,
    "",
    ...imports,
    "",
    gitignoreConstant,
    ...(typed ? [projectRootConstant] : []),
    "",
    "export default defineConfig([",
    ...blocks,
    "]);",
    "",
  ].join("\n");
}

/**
 * Renders one React block. Both plugins ship the rules of hooks, so `@eslint-react` turns off its copies.
 */
function renderReactBlock(name: string, files: string[], preset: string): string {
  return [
    "  {",
    `    name: ${JSON.stringify(name)},`,
    `    files: ${jsArray(files)},`,
    "    extends: [",
    `      eslintReact.configs[${JSON.stringify(preset)}],`,
    '      eslintReact.configs["disable-conflict-eslint-plugin-react-hooks"],',
    "      reactHooks.configs.flat.recommended,",
    "    ],",
    "    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },",
    "  },",
  ].join("\n");
}

/**
 * Renders the WordPress configuration from `@wordpress/eslint-plugin`'s recommended preset.
 */
function renderWordPress(settings: ResolvedSettings, entryFile: string): string {
  const files = jsArray(scopeGlobs(settings, scriptExtensions(settings)));

  const blocks = [
    ...ignoreBlocks(settings),
    [
      "  {",
      '    name: "configra/wordpress",',
      `    files: ${files},`,
      "    extends: [wordpress.configs.recommended],",
      "  },",
    ].join("\n"),
  ];

  if (settings.tools.includes("prettier")) {
    blocks.push(
      [
        "  {",
        "    // Prettier formats through `format` and `format:check`, so ESLint doesn't run it as a rule.",
        '    name: "configra/prettier",',
        `    files: ${files},`,
        '    rules: { "prettier/prettier": "off" },',
        "  },",
      ].join("\n"),
    );
  }

  return [
    `// ${managedHeader(entryFile)}`,
    "",
    ...gitignoreImports,
    'import wordpress from "@wordpress/eslint-plugin";',
    'import { defineConfig, globalIgnores, includeIgnoreFile } from "eslint/config";',
    "",
    gitignoreConstant,
    "",
    "export default defineConfig([",
    ...blocks,
    "]);",
    "",
  ].join("\n");
}

/**
 * Renders the configuration for a Next.js application from `eslint-config-next`, which brings the React,
 * import, and accessibility rules with it.
 */
function renderNext(settings: ResolvedSettings, entryFile: string): string {
  const typescript = settings.selections.languages.includes("typescript");

  return [
    `// ${managedHeader(entryFile)}`,
    "",
    ...gitignoreImports,
    'import { defineConfig, globalIgnores, includeIgnoreFile } from "eslint/config";',
    'import nextVitals from "eslint-config-next/core-web-vitals";',
    ...(typescript ? ['import nextTypescript from "eslint-config-next/typescript";'] : []),
    "",
    gitignoreConstant,
    "",
    "export default defineConfig([",
    ...ignoreBlocks(settings),
    "  nextVitals,",
    ...(typescript ? ["  nextTypescript,"] : []),
    "]);",
    "",
  ].join("\n");
}

/**
 * Returns whether ESLint uses Next.js's own config, which takes the place of the community rules.
 */
function usesNextConfig(settings: ResolvedSettings): boolean {
  return settings.selections.project === "nextjs" && scriptStandard(settings) === "community";
}

/**
 * Renders the project-owned entry file, created once.
 */
function renderEntryFile(managed: string): string {
  return [
    "/**",
    " * ESLint configuration.",
    " *",
    ` * Configra manages ${managed} and loads it first. Add your own settings after it; later`,
    " * entries override earlier ones.",
    " *",
    " * @see https://eslint.org/docs/latest/use/configure/configuration-files",
    " */",
    "",
    'import { defineConfig } from "eslint/config";',
    `import configra from "./${managed}";`,
    "",
    "export default defineConfig([",
    "  configra,",
    "  // {",
    '  //   rules: { "no-console": "warn" },',
    "  // },",
    "]);",
    "",
  ].join("\n");
}

export const eslintTool: ToolDefinition = {
  id: "eslint",
  label: "ESLint",
  description: "Lints JavaScript and TypeScript, including React and Vue when selected.",
  languages: ["javascript", "typescript"],
  idle: (settings) => idleWithoutDirectories(settings, scriptExtensions(settings)),
  checks: (settings): ResolvedCheck[] => {
    // In a WordPress site, only the selected directories are passed, so ESLint never walks core or other plugins.
    const targets = isScoped(settings) ? scopeGlobs(settings, scriptExtensions(settings)) : ["."];

    return [
      {
        id: "eslint",
        tool: "eslint",
        script: "lint:js",
        command: { executable: "eslint", args: [...cacheArgs, "--no-error-on-unmatched-pattern", ...targets] },
        fixCommand: {
          executable: "eslint",
          args: [...cacheArgs, "--no-error-on-unmatched-pattern", "--fix", ...targets],
        },
        hook: "pre-commit",
        extensions: scriptExtensions(settings),
        stagedArgs: [...cacheArgs, "--no-warn-ignored"],
        usesStagedFiles: true,
        aggregate: "lint",
      },
    ];
  },
  render: (settings) => {
    const contribution = emptyContribution();
    const managed = configraFile("eslint");
    const entryFile = `eslint.config${settings.entryExtension}`;
    const standard = scriptStandard(settings);
    const typescript = (settings.extensions.typescript ?? []).length > 0;
    const react = settings.selections.ui.includes("react");
    const vue = settings.selections.ui.includes("vue");
    const next = usesNextConfig(settings);

    contribution.files.push(
      {
        tool: "eslint",
        path: managed,
        ownership: "file",
        content: next
          ? renderNext(settings, entryFile)
          : standard === "wordpress"
            ? renderWordPress(settings, entryFile)
            : renderCommunity(settings, entryFile),
        reason: next ? "Next.js's own ESLint config" : `ESLint rules for the ${standard} standard`,
      },
      {
        tool: "eslint",
        path: entryFile,
        ownership: "entry",
        content: styleJs(renderEntryFile(managed), settings.formatting),
        reason: `Project ESLint entry file that loads ${managed}`,
        reference: `./${managed}`,
      },
    );

    const dependencies = next
      ? ["eslint", "eslint-config-next", ...(typescript ? ["typescript"] : [])]
      : standard === "wordpress"
        ? ["eslint", "@wordpress/eslint-plugin", ...(typescript ? ["typescript"] : [])]
        : [
            "eslint",
            "@eslint/js",
            "globals",
            ...(typescript ? ["typescript-eslint"] : []),
            ...(react ? ["@eslint-react/eslint-plugin", "eslint-plugin-react-hooks"] : []),
            ...(vue ? ["eslint-plugin-vue", "vue-eslint-parser"] : []),
            // `@eslint-react/eslint-plugin` requires TypeScript as a peer, even for JavaScript.
            ...(typescript || react ? ["typescript"] : []),
          ];

    contribution.fields.push(
      ...dependencies.map((name) => ({
        ...npmDependency("eslint", name, settings.npmRange(name, name === "eslint-config-next" ? "nextjs" : standard)),
        ...(name === "typescript" ? { newerNote: newerTypeScript } : {}),
      })),
    );

    contribution.competing.push(
      ...competingFiles.filter((path) => path !== entryFile).map((path) => ({ tool: "eslint" as const, path })),
      { tool: "eslint", path: "package.json", field: ["eslintConfig"] },
    );

    return contribution;
  },
};
