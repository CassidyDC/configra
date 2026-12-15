/**
 * Vite, which serves and builds a web frontend. In a WordPress plugin or theme, it builds frontend assets of
 * their own, next to the WordPress builder when there is one, and WordPress enqueues them from its manifest.
 */

import semver from "semver";
import type { ResolvedSettings } from "../../contracts.js";
import { projects } from "../projects/index.js";
import { configraFile, emptyContribution, managedHeader, npmDependency, styleJs } from "./shared.js";
import type { ToolDefinition } from "./types.js";

const managed = configraFile("vite");

/** The directory `vite build` writes to, which every check skips by default. */
export const viteOutput = "dist/";

/** The first WordPress version with script modules, which a Vite build and `@wordpress/build` produce. */
export const scriptModulesVersion = "6.5";

/** The project-owned PHP file that enqueues the assets Vite builds for WordPress. */
export const viteAssetsFile = "vite-assets.php";

const configFiles = ["js", "mjs", "ts", "cjs", "mts", "cts"].map((extension) => `vite.config.${extension}`);

/**
 * Returns whether the lowest WordPress version the code supports has script modules. An unknown version
 * doesn't count as one.
 */
export function supportsScriptModules(settings: ResolvedSettings): boolean {
  const minimum = semver.coerce(settings.selections.wordpress.minimumVersion);

  return minimum !== null && semver.gte(minimum, `${scriptModulesVersion}.0`);
}

/**
 * Returns whether the project is a WordPress plugin or theme, which loads the built assets through PHP
 * instead of an `index.html`.
 */
function inWordPress(settings: ResolvedSettings): boolean {
  return projects[settings.selections.project].rootPackage !== undefined;
}

/**
 * Returns the entry point the starter configuration names for WordPress.
 */
function entryPoint(settings: ResolvedSettings): string {
  const { languages, ui } = settings.selections;

  return `frontend/main.${languages.includes("typescript") ? "ts" : "js"}${ui.includes("react") ? "x" : ""}`;
}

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
    ...(inWordPress(settings)
      ? [
          "  // The assets load from the plugin's or theme's own URL, so the paths in them stay relative.",
          '  base: "./",',
          "  // A plugin's public/ directory often holds PHP, so Vite doesn't copy it.",
          "  publicDir: false,",
          `  // ${viteAssetsFile} reads the manifest to enqueue the built files.`,
          "  build: { manifest: true },",
        ]
      : []),
    `  plugins: [${used.map(([name]) => `${name}()`).join(", ")}],`,
    "};",
    "",
  ].join("\n");
}

/**
 * Renders the project-owned entry file, created once.
 */
function renderEntryFile(settings: ResolvedSettings): string {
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
    ...(inWordPress(settings)
      ? [
          "  build: {",
          `    // The files ${viteAssetsFile} enqueues. Use an object or an array for more than one.`,
          `    rolldownOptions: { input: "${entryPoint(settings)}" },`,
          "  },",
        ]
      : ["  // build: { sourcemap: true },"]),
    "});",
    "",
  ].join("\n");
}

/**
 * Renders the project-owned PHP file that enqueues the built assets, created once.
 */
function renderAssetsFile(settings: ResolvedSettings): string {
  const { project, standards, wordpress } = settings.selections;
  const plugin = projects[project].rootPackage === "plugin";
  const name = Object.values(wordpress.packages)[0]?.textDomain;

  const source = [
    "<?php",
    "/**",
    " * Enqueues the frontend assets that Vite builds.",
    " *",
    ` * Load this file from ${plugin ? "the plugin's main file" : "functions.php"}:`,
    ` * require_once __DIR__ . '/${viteAssetsFile}';`,
    ...(name === undefined ? [] : [" *", ` * @package ${name}`]),
    " */",
    "",
    "defined( 'ABSPATH' ) || exit;",
    "",
    "add_action(",
    "\t'wp_enqueue_scripts',",
    "\tstatic function (): void {",
    `\t\t$manifest_file = __DIR__ . '/${viteOutput}.vite/manifest.json';`,
    "",
    "\t\t// The manifest is there once `npm run vite:build` has run.",
    "\t\t$manifest = is_readable( $manifest_file )",
    "\t\t\t? wp_json_file_decode( $manifest_file, array( 'associative' => true ) )",
    "\t\t\t: null;",
    "",
    "\t\tif ( ! is_array( $manifest ) ) {",
    "\t\t\treturn;",
    "\t\t}",
    "",
    plugin
      ? `\t\t$base_url = plugins_url( '${viteOutput}', __FILE__ );`
      : `\t\t$base_url = get_theme_root_uri() . '/' . basename( __DIR__ ) . '/${viteOutput}';`,
    "\t\t$prefix   = basename( __DIR__ ) . '-';",
    "\t\t$pending  = array();",
    "\t\t$styles   = array();",
    "",
    "\t\tforeach ( $manifest as $source => $chunk ) {",
    "\t\t\tif ( empty( $chunk['isEntry'] ) ) {",
    "\t\t\t\tcontinue;",
    "\t\t\t}",
    "",
    "\t\t\tif ( '.css' === substr( $chunk['file'], -4 ) ) {",
    "\t\t\t\t$styles[ $chunk['file'] ] = true;",
    "\t\t\t\tcontinue;",
    "\t\t\t}",
    "",
    "\t\t\t// Each file name holds a hash of its content, so it needs no version.",
    "\t\t\twp_enqueue_script_module( $prefix . sanitize_title( $source ), $base_url . $chunk['file'], array(), null );",
    "\t\t\t$pending[] = $source;",
    "\t\t}",
    "",
    "\t\t// The styles of the files an entry point imports are listed under those files.",
    "\t\t$seen = array();",
    "",
    "\t\twhile ( array() !== $pending ) {",
    "\t\t\t$source = array_pop( $pending );",
    "",
    "\t\t\tif ( isset( $seen[ $source ] ) ) {",
    "\t\t\t\tcontinue;",
    "\t\t\t}",
    "",
    "\t\t\t$seen[ $source ] = true;",
    "\t\t\t$styles         += array_fill_keys( $manifest[ $source ]['css'] ?? array(), true );",
    "\t\t\t$pending         = array_merge( $pending, $manifest[ $source ]['imports'] ?? array() );",
    "\t\t}",
    "",
    "\t\tforeach ( array_keys( $styles ) as $file ) {",
    "\t\t\t// phpcs:ignore WordPress.WP.EnqueuedResourceParameters.MissingVersion -- The file name holds a hash.",
    "\t\t\twp_enqueue_style( $prefix . sanitize_title( $file ), $base_url . $file, array(), null );",
    "\t\t}",
    "\t}",
    ");",
    "",
  ].join("\n");

  if (standards.php === "wordpress") {
    return source;
  }

  // The community standard indents with four spaces and doesn't pad parentheses or align assignments.
  return source
    .replace(/^.*phpcs:ignore.*\n/m, "")
    .replaceAll("\t", "    ")
    .replaceAll(/([([]) (?=\S)/g, "$1")
    .replaceAll(/(?<=\S) ([)\]])/g, "$1")
    .replaceAll(/(\$[\w[\]$]+) {2,}(\+?=)/g, "$1 $2");
}

export const viteTool: ToolDefinition = {
  id: "vite",
  label: "Vite",
  description: "Serves and builds a web frontend, or builds frontend assets for a WordPress plugin or theme.",
  languages: ["javascript", "typescript"],
  presets: ["web-frontend", "tauri", "wordpress-plugin", "wordpress-theme"],
  optIn: true,
  checks: () => [],
  scripts: (settings) =>
    inWordPress(settings)
      ? [
          { name: "vite:watch", command: "vite build --watch", writes: true },
          { name: "vite:build", command: "vite build", writes: true },
        ]
      : [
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
        content: styleJs(renderEntryFile(settings), settings.formatting),
        reason: `Project Vite entry file that loads ${managed}`,
        reference: `./${managed}`,
      },
    );

    // An entry file that loads nothing is the project's whatever it holds, so an existing one stays as it is.
    if (inWordPress(settings) && settings.selections.languages.includes("php")) {
      contribution.files.push({
        tool: "vite",
        path: viteAssetsFile,
        ownership: "entry",
        content: renderAssetsFile(settings),
        reason: "Starter PHP file that enqueues the assets from Vite's manifest",
      });
    }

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
