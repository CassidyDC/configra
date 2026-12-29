/**
 * The Webpack builds: `@wordpress/scripts`, the default builder for a WordPress plugin or theme, and a
 * standalone Webpack setup that needs no WordPress builder.
 */

import type { FileContribution, ResolvedSettings, ToolId } from "../../contracts.js";
import { configraFile, emptyContribution, managedHeader, npmDependency, styleJs } from "./shared.js";
import type { ToolDefinition } from "./types.js";

/** Each builder has a managed file of its own, because their entry files import different things. */
const wordpressManaged = configraFile("wp-scripts");
const standaloneManaged = configraFile("webpack");

/** The directory the WordPress builders write to, which every check skips by default. */
export const wordpressOutput = "build/";

/** The directory the standalone Webpack build writes to, which every check skips by default. */
const webpackOutput = "dist/";

const configFiles = ["js", "mjs", "cjs", "ts", "mts", "cts", "babel.js"].map(
  (extension) => `webpack.config.${extension}`,
);

/**
 * Returns the entry file's name, which follows the package's module type.
 */
function entryFile(settings: ResolvedSettings): string {
  return `webpack.config${settings.entryExtension}`;
}

/**
 * Returns the managed file and the entry file that loads it, and the configuration files that would win
 * over them.
 */
function configFilesOf(
  tool: ToolId,
  settings: ResolvedSettings,
  managed: { path: string; content: string; reason: string },
  entry: string,
) {
  const contribution = emptyContribution();
  const path = entryFile(settings);

  contribution.files.push({ tool, ownership: "file", ...managed } satisfies FileContribution, {
    tool,
    path,
    ownership: "entry",
    content: styleJs(entry, settings.formatting),
    reason: `Project Webpack entry file that loads ${managed.path}`,
    reference: `./${managed.path}`,
  });

  contribution.competing.push(...configFiles.filter((name) => name !== path).map((name) => ({ tool, path: name })));

  return contribution;
}

/**
 * Renders `.configra/wp-scripts.mjs`, which adds the project's settings to the configs WordPress exports.
 */
function renderWordPressFile(entry: string): string {
  return [
    `// ${managedHeader(entry)}`,
    "",
    'import wordpress from "@wordpress/scripts/config/webpack.config.js";',
    'import { merge } from "webpack-merge";',
    "",
    "/**",
    " * Returns an entry setting's entry points by name, whichever form the setting takes.",
    " */",
    "async function entryPoints(entry) {",
    '  const value = typeof entry === "function" ? await entry() : entry;',
    "",
    '  return typeof value === "string" || Array.isArray(value) ? { main: value } : value;',
    "}",
    "",
    "/**",
    " * Adds Webpack settings to the configs of @wordpress/scripts. It exports one config, for scripts, and with",
    " * --experimental-modules a second one, for script modules. Entry points are added to the ones WordPress",
    " * finds in `src/`.",
    " */",
    "export function extendWordPress({ scripts = {}, modules = {} } = {}) {",
    "  const extend = (config) => {",
    "    const { entry, ...settings } = config.output?.module === true ? modules : scripts;",
    "    const merged = merge(config, settings);",
    "",
    "    return entry === undefined",
    "      ? merged",
    "      : {",
    "          ...merged,",
    "          entry: async () => ({ ...(await entryPoints(config.entry)), ...(await entryPoints(entry)) }),",
    "        };",
    "  };",
    "",
    "  return Array.isArray(wordpress) ? wordpress.map(extend) : extend(wordpress);",
    "}",
    "",
  ].join("\n");
}

/**
 * Renders the project-owned entry file for `@wordpress/scripts`, created once.
 */
function renderWordPressEntry(): string {
  return [
    "/**",
    " * Webpack configuration for the WordPress build.",
    " *",
    ` * Configra manages ${wordpressManaged}, which starts from WordPress's own configuration and`,
    " * keeps its block entry points, dependency extraction, and asset files. Add your own settings",
    " * below.",
    " *",
    " * @see https://webpack.js.org/configuration/",
    " */",
    "",
    `import { extendWordPress } from "./${wordpressManaged}";`,
    "",
    "export default extendWordPress({",
    "  // Settings for the scripts, which every build has.",
    "  scripts: {",
    '    // entry: { admin: "./src/admin.js" },',
    "  },",
    "  // Settings for the script modules, which a build with --experimental-modules has.",
    "  modules: {},",
    "});",
    "",
  ].join("\n");
}

export const wpScriptsTool: ToolDefinition = {
  id: "wp-scripts",
  label: "WordPress Scripts",
  description: "Builds blocks and scripts with @wordpress/scripts, the default WordPress builder.",
  languages: ["javascript", "typescript"],
  presets: ["wordpress-plugin", "wordpress-theme"],
  optIn: true,
  checks: () => [],
  scripts: (settings) => [
    { name: "start", command: `wp-scripts start --config ${entryFile(settings)}`, writes: true },
    { name: "build", command: `wp-scripts build --config ${entryFile(settings)}`, writes: true },
  ],
  render: (settings) => {
    const contribution = configFilesOf(
      "wp-scripts",
      settings,
      {
        path: wordpressManaged,
        content: renderWordPressFile(entryFile(settings)),
        reason: "Helper that extends the Webpack configuration of @wordpress/scripts",
      },
      renderWordPressEntry(),
    );

    contribution.fields.push(
      npmDependency("wp-scripts", "@wordpress/scripts", settings.npmRange("@wordpress/scripts", "wordpress")),
      npmDependency("wp-scripts", "webpack-merge", settings.npmRange("webpack-merge", "community")),
    );

    return contribution;
  },
};

/**
 * Renders `.configra/webpack.mjs`, the loaders for the selected languages and UI frameworks.
 */
function renderStandaloneFile(settings: ResolvedSettings): string {
  const { languages, ui } = settings.selections;
  const vue = ui.includes("vue");
  const options = `target: "es2022"${ui.includes("react") ? ', jsx: "automatic"' : ""}`;

  return [
    `// ${managedHeader(entryFile(settings))}`,
    "",
    'import MiniCssExtractPlugin from "mini-css-extract-plugin";',
    ...(vue ? ['import { VueLoaderPlugin } from "vue-loader";'] : []),
    "",
    '/** @type {import("webpack").Configuration} */',
    "export default {",
    "  output: { clean: true },",
    '  resolve: { extensions: [".tsx", ".ts", ".jsx", "..."] },',
    "  module: {",
    "    rules: [",
    "      {",
    "        test: /\\.[cm]?[jt]sx?$/,",
    `        exclude: ${vue ? "[/node_modules/, /\\.vue\\.(jsx?|ts)$/]" : "/node_modules/"},`,
    '        loader: "esbuild-loader",',
    `        options: { ${options} },`,
    "        // An ES module package can leave the extension out of an import, as a bundler allows.",
    "        resolve: { fullySpecified: false },",
    "      },",
    ...(vue
      ? [
          '      { test: /\\.vue$/, loader: "vue-loader" },',
          "      // vue-loader passes a component's script block on as `.vue.js` or `.vue.ts`, whose language esbuild",
          "      // can't tell from the component's own file name.",
          `      { test: /\\.vue\\.jsx?$/, loader: "esbuild-loader", options: { loader: "jsx", ${options} } },`,
          `      { test: /\\.vue\\.ts$/, loader: "esbuild-loader", options: { loader: "ts", ${options} } },`,
        ]
      : []),
    '      { test: /\\.css$/, use: [MiniCssExtractPlugin.loader, "css-loader"] },',
    ...(languages.includes("scss")
      ? ['      { test: /\\.scss$/, use: [MiniCssExtractPlugin.loader, "css-loader", "sass-loader"] },']
      : []),
    '      { test: /\\.(avif|gif|jpe?g|png|svg|webp|woff2?)$/i, type: "asset" },',
    "    ],",
    "  },",
    `  plugins: [new MiniCssExtractPlugin()${vue ? ", new VueLoaderPlugin()" : ""}],`,
    "};",
    "",
  ].join("\n");
}

/**
 * Renders the project-owned entry file for the standalone build, created once.
 */
function renderStandaloneEntry(): string {
  return [
    "/**",
    " * Webpack configuration.",
    " *",
    ` * Configra manages ${standaloneManaged}, which loads the selected languages and UI`,
    ` * frameworks. Webpack builds src/index into ${webpackOutput} unless you change it below.`,
    " *",
    " * @see https://webpack.js.org/configuration/",
    " */",
    "",
    'import { merge } from "webpack-merge";',
    `import configra from "./${standaloneManaged}";`,
    "",
    "export default merge(configra, {",
    '  // entry: { admin: "./src/admin.js" },',
    "});",
    "",
  ].join("\n");
}

export const webpackTool: ToolDefinition = {
  id: "webpack",
  label: "Webpack",
  description: "Builds src/index into dist/ with Webpack on its own, without a WordPress builder.",
  languages: ["javascript", "typescript"],
  presets: ["web-frontend", "tauri", "wordpress-plugin", "wordpress-theme"],
  conflicts: ["wp-scripts", "wp-build", "vite"],
  optIn: true,
  checks: () => [],
  scripts: () => [
    { name: "start", command: "webpack --mode development --watch", writes: true },
    { name: "build", command: "webpack --mode production", writes: true },
  ],
  render: (settings) => {
    const { languages, ui } = settings.selections;
    const contribution = configFilesOf(
      "webpack",
      settings,
      {
        path: standaloneManaged,
        content: renderStandaloneFile(settings),
        reason: "Webpack loaders for the selected languages and UI frameworks",
      },
      renderStandaloneEntry(),
    );

    contribution.fields.push(
      ...[
        "css-loader",
        "esbuild-loader",
        "mini-css-extract-plugin",
        ...(languages.includes("scss") ? ["sass-embedded", "sass-loader"] : []),
        ...(ui.includes("vue") ? ["vue-loader"] : []),
        "webpack",
        "webpack-cli",
        "webpack-merge",
      ].map((name) => npmDependency("webpack", name, settings.npmRange(name, "community"))),
    );

    return contribution;
  },
};
