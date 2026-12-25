/**
 * The opt-in WordPress builds: the files, scripts, and packages each builder gets, which ones can't be
 * combined, what `@wordpress/build` needs, and Vite beside a WordPress builder.
 */

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pluginFile } from "../fixtures/wordpress.js";
import { runJson, tempProject } from "../helpers.js";

const json = (value: unknown) => `${JSON.stringify(value, null, "\t")}\n`;

const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");

/** A plugin whose `package.json` sets no module type. */
const plugin = {
  "package.json": json({ name: "acme", private: true }),
  "acme.php": pluginFile("Acme", " * Requires at least: 6.5\n * Text Domain: acme\n"),
};

/** The same plugin with the layout `@wordpress/build` needs. */
const packaged = {
  ...plugin,
  "package.json": json({ name: "acme", private: true, wpPlugin: { name: "acme" } }),
  "packages/hello/package.json": json({ name: "@acme/hello", wpScript: true }),
};

const init = ["init", "--project", "wordpress-plugin"];

/**
 * Runs Configra and expects it to succeed.
 */
async function succeed(root: string, ...argv: string[]) {
  const { code, document } = await runJson(argv, root);

  expect(code, JSON.stringify([document.diagnostics, document.conflicts])).toBe(0);

  return document;
}

/**
 * Runs Configra and returns the codes of its diagnostics.
 */
async function codes(root: string, ...argv: string[]): Promise<string[]> {
  return (await runJson(argv, root)).document.diagnostics.map((diagnostic) => diagnostic.code);
}

/**
 * Returns the project's npm scripts and development dependencies.
 */
function manifest(root: string) {
  return JSON.parse(read(root, "package.json")) as {
    scripts: Record<string, string>;
    devDependencies: Record<string, string>;
  };
}

describe("@wordpress/scripts", () => {
  it.each([
    ["commonjs", undefined, "webpack.config.mjs"],
    ["module", "module", "webpack.config.js"],
  ])("passes the entry file of a %s package to build and start", async (_name, type, entry) => {
    const root = tempProject({ ...plugin, "package.json": json({ name: "acme", private: true, type }) });

    await succeed(root, ...init, "--add-tools", "wp-scripts,github-actions,agents-md");
    expect(manifest(root).scripts).toMatchObject({
      build: `wp-scripts build --config ${entry}`,
      start: `wp-scripts start --config ${entry}`,
    });
    expect(manifest(root).devDependencies).toHaveProperty("@wordpress/scripts");
    expect(read(root, entry)).toContain("import { extendWordPress } from './.configra/wp-scripts.mjs';");
    expect(read(root, ".configra/wp-scripts.mjs")).toContain(
      'import wordpress from "@wordpress/scripts/config/webpack.config.js";',
    );
    expect(read(root, ".gitignore")).toContain("/build/\n");
    expect(read(root, ".github/workflows/quality.yml")).toContain("- run: npm run build\n");
    expect(read(root, "AGENTS.md")).toContain("`npm run start`: rebuild the project whenever a file changes.");
  });

  it("stays selected on update, and gives way only when the project switches", async () => {
    const root = tempProject(packaged);

    await succeed(root, ...init, "--add-tools", "wp-scripts");

    const updated = await succeed(root, "update");

    expect(updated.changes).toEqual([]);
    expect(updated.selections?.tools).toContain("wp-scripts");

    await succeed(root, "update", "--remove-tools", "wp-scripts", "--add-tools", "wp-build");
    expect(manifest(root).scripts).toMatchObject({ build: "wp-build", start: "wp-build --watch" });
    expect(manifest(root).devDependencies).not.toHaveProperty("@wordpress/scripts");
    expect(existsSync(join(root, ".configra/wp-scripts.mjs"))).toBe(false);
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("asks before it replaces an existing Webpack config or build script", async () => {
    const root = tempProject({
      ...plugin,
      "package.json": json({ name: "acme", scripts: { build: "wp-scripts build" } }),
      "webpack.config.js": "module.exports = require( '@wordpress/scripts/config/webpack.config.js' );\n",
    });
    const { code, document } = await runJson([...init, "--add-tools", "wp-scripts"], root);

    expect(code).toBe(2);
    expect(document.conflicts.map((conflict) => conflict.id)).toEqual(
      expect.arrayContaining(["webpack.config.js", "package.json#/scripts/build"]),
    );
  });

  it("sets up each nested plugin and theme of a site on its own", async () => {
    const path = "wp-content/plugins/acme";
    const root = tempProject({
      "wp-config.php": "<?php\n",
      [`${path}/acme.php`]: plugin["acme.php"],
      [`${path}/package.json`]: plugin["package.json"],
    });
    const config = join(root, "..", "selections.json");
    const tools = ["editorconfig", "prettier", "eslint", "wp-scripts", "vite"];

    writeFileSync(
      config,
      json({
        version: 1,
        project: "wordpress-site",
        layout: "nested",
        packages: [path],
        overrides: { [path]: { tools } },
      }),
    );
    await succeed(root, "init", "--config", config, "--add-tools", "github-actions");
    expect(manifest(join(root, path)).scripts).toMatchObject({
      build: "wp-scripts build --config webpack.config.mjs",
      "vite:build": "vite build",
    });
    expect(existsSync(join(root, path, "vite-assets.php"))).toBe(true);

    const workflow = read(root, ".github/workflows/quality.yml");

    for (const script of ["build", "vite:build"]) {
      expect(workflow).toContain(`        run: npm run ${script}\n        working-directory: "${path}"\n`);
    }
  });
});

describe("@wordpress/build", () => {
  it("builds the packages of a plugin that has the layout and WordPress version it needs", async () => {
    const root = tempProject(packaged);

    await succeed(root, ...init, "--add-tools", "wp-build");
    expect(manifest(root).scripts).toMatchObject({ build: "wp-build", start: "wp-build --watch" });
    expect(manifest(root).devDependencies).toHaveProperty("@wordpress/build");
    expect(read(root, ".gitignore")).toContain(
      "/build/\n/packages/*/build/\n/packages/*/build-module/\n/packages/*/build-style/\n",
    );
    expect(read(root, ".prettierignore")).toContain("build-module/\nbuild-style/\n");
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it.each([
    ["no wpPlugin.name", { "package.json": plugin["package.json"] }, "wpPlugin.name"],
    ["no package", { "packages/hello/package.json": "" }, "at least one package"],
    ["an older WordPress", { "acme.php": pluginFile("Acme", " * Requires at least: 6.4\n") }, "WordPress 6.5"],
    ["no named WordPress version", { "acme.php": pluginFile("Acme") }, "Requires at least"],
  ])("is refused with %s", async (_name, files, reason) => {
    const root = tempProject({ ...packaged, ...files });

    if ("packages/hello/package.json" in files) {
      rmSync(join(root, "packages"), { recursive: true });
    }

    const { code, document } = await runJson([...init, "--add-tools", "wp-build"], root);

    expect(code).toBe(1);
    expect(document.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "SELECTION_TOOL_NOTHING_TO_CHECK",
        message: expect.stringContaining(reason) as string,
      }),
    );
  });
});

describe("standalone Webpack", () => {
  it.each([
    [
      "web-frontend",
      ["--languages", "javascript,css"],
      ["css-loader", "esbuild-loader"],
      ["sass-loader", "vue-loader"],
    ],
    ["web-frontend", ["--languages", "javascript,scss", "--ui", "vue"], ["sass-loader", "vue-loader"], []],
    ["wordpress-theme", [], ["webpack", "webpack-cli", "webpack-merge"], ["@wordpress/scripts"]],
  ])("builds %s with %j and no WordPress builder", async (project, flags, added, absent) => {
    const root = tempProject({ "package.json": json({ name: "app", private: true, type: "module" }) });

    await succeed(root, "init", "--project", project, ...flags, "--add-tools", "webpack");

    const { scripts, devDependencies } = manifest(root);

    expect(scripts).toMatchObject({
      build: "webpack --mode production",
      start: "webpack --mode development --watch",
    });
    expect(Object.keys(devDependencies)).toEqual(expect.arrayContaining(added));

    for (const name of absent) {
      expect(devDependencies).not.toHaveProperty(name);
    }

    expect(read(root, "webpack.config.js")).toContain("export default merge(configra, {");
    expect(read(root, ".gitignore")).toContain("/dist/\n");
  });

  it("warns when a switch leaves the other builder's entry file in place", async () => {
    const root = tempProject(plugin);

    await succeed(root, ...init, "--add-tools", "wp-scripts");

    const document = await succeed(root, "update", "--remove-tools", "wp-scripts", "--add-tools", "webpack");

    expect(document.diagnostics).toContainEqual(
      expect.objectContaining({ code: "ENTRY_MISSING_REFERENCE", path: "webpack.config.mjs" }),
    );
  });
});

describe("builds that write the same files or scripts", () => {
  it.each(["wp-scripts,wp-build", "webpack,wp-scripts", "webpack,wp-build", "webpack,vite"])(
    "can't be combined: %s",
    async (tools) => {
      expect(await codes(tempProject(packaged), ...init, "--add-tools", tools)).toContain("SELECTION_TOOLS_CONFLICT");
    },
  );
});

describe("Vite in a WordPress plugin or theme", () => {
  it("gets scripts, an entry point, and an output directory of its own beside a builder", async () => {
    const root = tempProject(plugin);

    await succeed(root, ...init, "--ui", "react", "--add-tools", "wp-scripts,vite,github-actions");
    expect(manifest(root).scripts).toMatchObject({
      build: "wp-scripts build --config webpack.config.mjs",
      "vite:build": "vite build",
      "vite:watch": "vite build --watch",
    });
    expect(manifest(root).scripts).not.toHaveProperty("dev");
    expect(read(root, "vite.config.mjs")).toContain("rolldownOptions: { input: 'frontend/main.jsx' },");
    expect(read(root, ".configra/vite.mjs")).toContain("build: { manifest: true },");
    expect(read(root, ".gitignore")).toContain("/build/\n/dist/\n");
    expect(read(root, ".github/workflows/quality.yml")).toContain(
      "- run: npm run build\n      - run: npm run vite:build\n",
    );
  });

  it.each([
    ["wordpress-plugin", plugin, "plugins_url( 'dist/', __FILE__ )", "the plugin's main file"],
    [
      "wordpress-theme",
      { "style.css": "/*\nTheme Name: Brand\nRequires at least: 6.6\n*/\n" },
      "get_theme_root_uri() . '/' . basename( __DIR__ ) . '/dist/'",
      "functions.php",
    ],
  ])("enqueues the assets of a %s from its own URL", async (project, files, url, loader) => {
    const root = tempProject(files);
    const document = await succeed(root, "init", "--project", project, "--add-tools", "vite");
    const starter = read(root, "vite-assets.php");

    expect(starter).toContain(url);
    expect(starter).toContain(`Load this file from ${loader}:`);
    expect(document.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain("PLAN_VITE_WORDPRESS_VERSION");

    // The file is the project's from then on.
    writeFileSync(join(root, "vite-assets.php"), "<?php\n");
    expect((await succeed(root, "update")).changes).toEqual([]);
  });

  it("follows the community PHP standard, and needs no PHP at all", async () => {
    const root = tempProject(plugin);

    await succeed(root, ...init, "--standard", "php=community", "--add-tools", "vite");
    expect(read(root, "vite-assets.php")).toContain("    static function (): void {\n");
    expect(read(root, "vite-assets.php")).toContain("plugins_url('dist/', __FILE__)");

    const scripts = tempProject(plugin);

    await succeed(scripts, ...init, "--languages", "javascript", "--add-tools", "vite");
    expect(existsSync(join(scripts, "vite-assets.php"))).toBe(false);
  });

  it("warns once when the plugin supports a WordPress version without script modules", async () => {
    const root = tempProject({ ...plugin, "acme.php": pluginFile("Acme", " * Requires at least: 6.2\n") });

    expect(await codes(root, ...init, "--add-tools", "vite")).toContain("PLAN_VITE_WORDPRESS_VERSION");
    expect(await codes(root, "update")).not.toContain("PLAN_VITE_WORDPRESS_VERSION");
  });
});
