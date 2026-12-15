/**
 * Vite, which serves and builds a web frontend.
 */

import type { ResolvedSettings } from "../../contracts.js";
import { configraFile, emptyContribution, managedHeader, npmDependency, styleJs } from "./shared.js";
import type { ToolDefinition } from "./types.js";

const managed = configraFile("vite");

/** The directory `vite build` writes to, which every check skips by default. */
export const viteOutput = "dist/";

const configFiles = ["js", "mjs", "ts", "cjs", "mts", "cts"].map((extension) => `vite.config.${extension}`);

/**
 * Returns the Vite plugin of each selected UI framework, with the name its import gets.
 */
function plugins(settings: ResolvedSettings): Array<[name: string, source: string]> {
  return settings.selections.ui.map((id) => [id, `@vitejs/plugin-${id}`]);
}

/**
 * Renders `.configra/vite.mjs`.
 */
function renderConfigraFile(settings: ResolvedSettings, entryFile: string): string {
  const used = plugins(settings);

  return [
    `// ${managedHeader(entryFile)}`,
    "",
    ...used.map(([name, source]) => `import ${name} from ${JSON.stringify(source)};`),
    ...(used.length > 0 ? [""] : []),
    '/** @type {import("vite").UserConfig} */',
    "export default {",
    `  plugins: [${used.map(([name]) => `${name}()`).join(", ")}],`,
    "};",
    "",
  ].join("\n");
}

/**
 * Renders the project-owned entry file, created once.
 */
function renderEntryFile(): string {
  return [
    "/**",
    " * Vite configuration.",
    " *",
    ` * Configra manages ${managed}, which loads the plugins of the selected UI frameworks. Add your`,
    " * own settings below; Vite merges them into Configra's.",
    " *",
    " * @see https://vite.dev/config/",
    " */",
    "",
    'import { mergeConfig } from "vite";',
    `import configra from "./${managed}";`,
    "",
    "export default mergeConfig(configra, {",
    "  // build: { sourcemap: true },",
    "});",
    "",
  ].join("\n");
}

export const viteTool: ToolDefinition = {
  id: "vite",
  label: "Vite",
  description: "Serves and builds the frontend with the dev, build, and preview scripts.",
  languages: ["javascript", "typescript"],
  presets: ["web-frontend"],
  optIn: true,
  checks: () => [],
  scripts: () => [
    { name: "dev", command: "vite", writes: false },
    { name: "build", command: "vite build", writes: true },
    { name: "preview", command: "vite preview", writes: false },
  ],
  render: (settings) => {
    const contribution = emptyContribution();
    const entryFile = `vite.config${settings.entryExtension}`;

    contribution.files.push(
      {
        tool: "vite",
        path: managed,
        ownership: "file",
        content: renderConfigraFile(settings, entryFile),
        reason: "Vite plugins for the selected UI frameworks",
      },
      {
        tool: "vite",
        path: entryFile,
        ownership: "entry",
        content: styleJs(renderEntryFile(), settings.formatting),
        reason: `Project Vite entry file that loads ${managed}`,
        reference: `./${managed}`,
      },
    );

    contribution.fields.push(
      ...[
        "vite",
        ...plugins(settings).map(([, source]) => source),
        // Vite compiles SCSS with the project's own Sass.
        ...(settings.selections.languages.includes("scss") ? ["sass-embedded"] : []),
      ].map((name) => npmDependency("vite", name, settings.npmRange(name, "community"))),
    );

    contribution.competing.push(
      ...configFiles.filter((path) => path !== entryFile).map((path) => ({ tool: "vite" as const, path })),
    );

    return contribution;
  },
};
