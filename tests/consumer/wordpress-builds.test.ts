/**
 * Clean consumer installs for the WordPress builds: `@wordpress/scripts` beside Vite in one plugin,
 * `@wordpress/build`, and standalone Webpack. These tests install from the npm registry and Packagist, so
 * they need network access, PHP, and Composer. Run them with `npm run test:consumer`.
 */

import spawn from "cross-spawn";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tempProject, writeFiles } from "../helpers.js";
import { configra, exec, expectPass, expectScriptsPass } from "./commands.js";

const hasPhpTools = ["php", "composer"].every((command) => spawn.sync(command, ["--version"]).status === 0);

const tabbed = (value: unknown) => `${JSON.stringify(value, null, "\t")}\n`;

const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");

/**
 * Returns the paths of every file under a built directory, without content hashes in their names.
 */
function built(root: string, directory: string): string[] {
  return readdirSync(join(root, directory), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(join(root, directory).length + 1))
    .map((path) => path.replaceAll("\\", "/").replace(/-[\w-]{8}\.(js|css)$/, ".$1"))
    .sort();
}

/**
 * Returns a plugin's main file, which loads the given files.
 */
const pluginFile = (name: string, ...loads: string[]) =>
  [
    "<?php",
    "/**",
    ` * Plugin Name: ${name}`,
    " * Requires at least: 6.5",
    " * Requires PHP: 7.4",
    ` * Text Domain: ${name.toLowerCase()}`,
    " *",
    ` * @package ${name}`,
    " */",
    "",
    "defined( 'ABSPATH' ) || exit;",
    "",
    ...loads,
    "",
  ].join("\n");

/** A WordPress plugin with a block that has an editor script and a view module, and a Vite frontend. */
const plugin = {
  // WordPress loads its own copy of the package, and its ESLint rules still ask for the declaration.
  "package.json": tabbed({ name: "acme", private: true, devDependencies: { "@wordpress/blocks": "^17.0.0" } }),
  "acme.php": pluginFile(
    "Acme",
    "require_once __DIR__ . '/vite-assets.php';",
    "",
    "add_action(",
    "\t'init',",
    "\tstatic function (): void {",
    "\t\tregister_block_type( __DIR__ . '/build/card' );",
    "\t}",
    ");",
  ),
  "src/card/block.json": tabbed({
    apiVersion: 3,
    name: "acme/card",
    title: "Card",
    category: "widgets",
    editorScript: "file:./index.js",
    viewScriptModule: "file:./view.js",
    style: "file:./style-index.css",
    render: "file:./render.php",
  }),
  "src/card/index.js":
    "import { registerBlockType } from '@wordpress/blocks';\nimport metadata from './block.json';\nimport './style.css';\n\nregisterBlockType(metadata.name, { edit: () => 'Card' });\n",
  "src/card/style.css": ".wp-block-acme-card {\n\tcolor: #123456;\n}\n",
  "src/card/view.js": "document.body.dataset.acmeCard = 'ready';\n",
  "src/card/render.php":
    "<?php\n/**\n * Renders the card block.\n *\n * @package Acme\n */\n\n?>\n<p <?php echo wp_kses_data( get_block_wrapper_attributes() ); ?>>Card</p>\n",
  "src/admin.js": "document.body.dataset.acmeAdmin = 'ready';\n",
  "src/store.js": "document.body.dataset.acmeStore = 'ready';\n",
  // Boilerplate plugins keep PHP in public/, which Vite would copy into its output by default.
  "public/index.php": "<?php\n/**\n * Silence is golden.\n *\n * @package Acme\n */\n\ndefined( 'ABSPATH' ) || exit;\n",
  "frontend/main.js":
    "import './main.css';\nimport { greet } from './shared';\n\ngreet('main');\nimport('./lazy').then(({ load }) => load());\n",
  "frontend/search.js": "import { greet } from './shared';\n\ngreet('search');\n",
  "frontend/shared.js":
    "import './shared.css';\n\nexport function greet(name) {\n\tdocument.body.dataset.acmeFrontend = `frontend ${name}`;\n}\n",
  "frontend/lazy.js": "export function load() {\n\tdocument.body.dataset.acmeLazy = 'ready';\n}\n",
  "frontend/main.css": ".acme-main {\n\tcolor: #234567;\n}\n",
  "frontend/shared.css": ".acme-shared {\n\tcolor: #345678;\n}\n",
};

/** Stands in for WordPress, and prints what the plugin's Vite file enqueues. */
const enqueueProbe = `<?php
define( 'ABSPATH', __DIR__ );
function add_action( $hook, $callback ) { $GLOBALS['hooks'][ $hook ][] = $callback; }
function register_block_type( $path ) {}
function plugins_url( $path, $file ) { return 'https://example.test/' . $path; }
function sanitize_title( $title ) { return preg_replace( '/[^a-z0-9]+/', '-', strtolower( $title ) ); }
function wp_json_file_decode( $file, $options ) { return json_decode( file_get_contents( $file ), $options['associative'] ); }
function wp_enqueue_script_module( $id, $src ) { echo 'module ', $src, "\\n"; }
function wp_enqueue_style( $id, $src ) { echo 'style ', $src, "\\n"; }
require $argv[1];
foreach ( $GLOBALS['hooks']['wp_enqueue_scripts'] as $callback ) { $callback(); }
`;

describe.concurrent("WordPress build consumer installs", () => {
  it.skipIf(!hasPhpTools)("builds a plugin with @wordpress/scripts and Vite side by side", async () => {
    const root = tempProject(plugin);
    const flags = ["--project", "wordpress-plugin", "--add-tools", "wp-scripts,vite"];

    await configra(root, "init", ...flags, "--install");

    // The package is CommonJS, so the entry files are .mjs. The project names its own entry points.
    const vite = read(root, "vite.config.mjs");

    writeFiles(root, {
      "vite.config.mjs": vite.replace("'frontend/main.js'", "['frontend/main.js', 'frontend/search.js']"),
    });
    expectScriptsPass(root);

    const blocks = [
      "card/block.json",
      "card/index.asset.php",
      "card/index.js",
      "card/render.php",
      "card/style-index-rtl.css",
      "card/style-index.css",
    ];

    for (const order of [
      ["build", "vite:build"],
      ["vite:build", "build"],
    ]) {
      rmSync(join(root, "build"), { recursive: true, force: true });
      rmSync(join(root, "dist"), { recursive: true, force: true });
      expectScriptsPass(root, order);
      expect(built(root, "build"), order.join()).toEqual(blocks);
      expect(read(root, "build/card/index.asset.php")).toContain("'wp-blocks'");
      expect(built(root, "dist")).toEqual(
        expect.arrayContaining([".vite/manifest.json", "assets/main.css", "assets/main.js", "assets/search.js"]),
      );
      expect(built(root, "dist").filter((path) => path.endsWith(".php"))).toEqual([]);
    }

    // The starter PHP file enqueues each entry point and the styles of what it imports, once each.
    writeFiles(root, { ".cache/probe.php": enqueueProbe });

    const enqueued = exec(root, "php", ".cache/probe.php", join(root, "acme.php"));
    const lines = enqueued.output.trim().split("\n");

    expect(enqueued.status, enqueued.output).toBe(0);
    expect(lines.filter((line) => /^module https:\/\/example\.test\/dist\/assets\/\S+\.js$/.test(line))).toHaveLength(
      2,
    );
    expect(lines.filter((line) => /^style https:\/\/example\.test\/dist\/assets\/\S+\.css$/.test(line))).toHaveLength(
      2,
    );
    expect(lines).toHaveLength(4);

    // Each override reaches its own config, and WordPress's entry points stay.
    const webpack = read(root, "webpack.config.mjs");

    writeFiles(root, {
      "webpack.config.mjs": webpack
        .replace('// entry: { admin: "./src/admin.js" },', "entry: { admin: './src/admin.js' },")
        .replace("modules: {},", "modules: { entry: './src/store.js' },"),
    });
    expectScriptsPass(root, ["format:check", "lint:js", "build"]);
    expect(built(root, "build")).toEqual(["admin.asset.php", "admin.js", ...blocks]);

    expectPass(root, "npm", "run", "build", "--", "--experimental-modules");

    const modules = built(root, "build");

    expect(modules).toEqual(expect.arrayContaining(["admin.js", "card/index.js", "card/view.js", "main.js"]));
    expect(read(root, "build/card/view.asset.php")).toContain("'module'");
    expect(read(root, "build/main.js")).toContain("acmeStore");
    expect(read(root, "build/admin.asset.php")).not.toContain("'module'");

    // An update keeps the builder, and the built files stay out of every check.
    expect((await configra(root, "update", "--dry-run", "--exit-code")).selections?.tools).toContain("wp-scripts");
    expectScriptsPass(root);
  });

  it("builds a plugin's packages with @wordpress/build", async () => {
    const root = tempProject({
      "package.json": tabbed({
        name: "acme",
        version: "1.0.0",
        private: true,
        workspaces: ["packages/*"],
        wpPlugin: { name: "acme", scriptGlobal: "acme", packageNamespace: "acme" },
      }),
      "acme.php": pluginFile("Acme", "require_once __DIR__ . '/build/build.php';"),
      "packages/hello/package.json": tabbed({
        name: "@acme/hello",
        version: "1.0.0",
        private: true,
        main: "build/index.cjs",
        module: "build-module/index.mjs",
        wpScript: true,
        dependencies: { "@wordpress/i18n": "^7.0.0" },
      }),
      "packages/hello/src/index.js":
        "import { __ } from '@wordpress/i18n';\n\nexport const greeting = () => __('Hello', 'acme');\n",
    });

    const flags = ["--project", "wordpress-plugin", "--languages", "javascript,css", "--add-tools", "wp-build"];

    await configra(root, "init", ...flags, "--install");
    expectScriptsPass(root, ["lint", "format:check", "build"]);
    expect(existsSync(join(root, "build/build.php"))).toBe(true);
    expect(read(root, "build/scripts/hello/index.min.asset.php")).toContain("'wp-i18n'");
    expectScriptsPass(root);
    expect((await configra(root, "update", "--dry-run", "--exit-code")).selections?.tools).toContain("wp-build");
  });

  it("builds a React frontend in TypeScript with Webpack alone", async () => {
    const root = tempProject({
      "package.json": `${JSON.stringify(
        {
          name: "consumer",
          private: true,
          type: "module",
          dependencies: { react: "^19.0.0", "react-dom": "^19.0.0" },
          devDependencies: { "@types/react": "^19.0.0", "@types/react-dom": "^19.0.0" },
        },
        null,
        2,
      )}\n`,
      "src/index.tsx":
        'import { createRoot } from "react-dom/client";\nimport { Greeting } from "./Greeting";\nimport "./style.scss";\n\nconst container = document.getElementById("app");\n\nif (container) {\n  createRoot(container).render(<Greeting name="Webpack consumer" />);\n}\n',
      "src/Greeting.tsx":
        "interface GreetingProps {\n  name: string;\n}\n\nexport function Greeting({ name }: GreetingProps) {\n  return <h1>{name}</h1>;\n}\n",
      "src/style.scss": "$accent: #123456;\n\nh1 {\n  color: $accent;\n}\n",
    });

    const flags = ["--project", "web-frontend", "--languages", "typescript,css,scss", "--ui", "react"];

    await configra(root, "init", ...flags, "--add-tools", "webpack,stylelint-scss", "--install");
    expectScriptsPass(root, ["lint", "format:check", "build"]);
    expect(built(root, "dist")).toEqual(expect.arrayContaining(["main.css", "main.js"]));
    expect(read(root, "dist/main.js")).toContain("Webpack consumer");
    expect(read(root, "dist/main.css")).toContain("#123456");
    expectScriptsPass(root);
    await configra(root, "update", "--dry-run", "--exit-code");
  });

  it("builds a Vue frontend in a theme with Webpack alone", async () => {
    const root = tempProject({
      "package.json": `${JSON.stringify({ name: "brand", private: true, dependencies: { vue: "^3.5.0" } }, null, 2)}\n`,
      "style.css": "/*\nTheme Name: Brand\n*/\n\nbody {\n  color: #234567;\n}\n",
      "src/index.js":
        'import { createApp } from "vue";\nimport App from "./App.vue";\n\ncreateApp(App).mount("#app");\n',
      "src/App.vue":
        '<script setup>\nimport CountUp from "./CountUp.vue";\n\nconst title = "Vue consumer";\n</script>\n\n<template>\n  <h1>{{ title }}</h1>\n  <CountUp :start="1" />\n</template>\n\n<style scoped>\nh1 {\n  color: #123456;\n}\n</style>\n',
      "src/CountUp.vue":
        '<script setup lang="ts">\nimport { ref } from "vue";\n\nconst props = defineProps<{ start: number }>();\nconst count = ref<number>(props.start);\n</script>\n\n<template>\n  <button class="count" @click="count += 1">{{ count }}</button>\n</template>\n',
      "src/admin.js": 'document.body.dataset.admin = "ready";\n',
    });

    const flags = ["--project", "wordpress-theme", "--languages", "javascript,typescript,css", "--ui", "vue"];

    const standards = ["javascript", "typescript", "css"].flatMap((id) => ["--standard", `${id}=community`]);

    await configra(root, ...["init", ...flags, ...standards], ...["--add-tools", "webpack", "--install"]);
    expectScriptsPass(root, ["lint", "format:check", "build"]);
    expect(read(root, "dist/main.js")).toContain("Vue consumer");
    expect(read(root, "dist/main.js")).toContain('class:"count"');
    expect(read(root, "dist/main.css")).toContain("#123456");

    // A setting in the project's own entry file reaches Webpack.
    const entry = read(root, "webpack.config.mjs");

    writeFiles(root, {
      "webpack.config.mjs": entry.replace(
        '  // entry: { admin: "./src/admin.js" },',
        '  entry: { site: "./src/index.js", admin: "./src/admin.js" },',
      ),
    });
    expectScriptsPass(root, ["format:check", "build"]);
    expect(built(root, "dist")).toEqual(expect.arrayContaining(["admin.js", "site.css", "site.js"]));
    expect(built(root, "dist")).not.toContain("main.js");
  });
});
