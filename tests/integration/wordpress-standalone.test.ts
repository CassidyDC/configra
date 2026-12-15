import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fullSite, pluginFile } from "../fixtures/wordpress.js";
import { accept, runJson, runTerminal, tempProject, writeFiles } from "../helpers.js";

const plugin = {
  "shop.php": pluginFile("Shop", " * Requires PHP: 8.1\n * Requires at least: 6.5\n * Text Domain: shop-text\n"),
  "includes/helpers.php": "<?php\n",
  "assets/shop.js": "export default 1;\n",
  "assets/shop.css": "a {\n\tcolor: red;\n}\n",
};

const theme = {
  "style.css": "/*\nTheme Name: Brand\nRequires PHP: 8.2\nRequires at least: 6.6\nText Domain: brand-text\n*/\n",
  "functions.php": "<?php\n",
};

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Reads the saved selections.
 */
function config(root: string): Record<string, unknown> {
  return JSON.parse(read(root, ".configra/config.json")) as Record<string, unknown>;
}

describe("a single WordPress plugin or theme", () => {
  it("checks a plugin at its root with the targets from its header", async () => {
    const root = tempProject(plugin, "my-shop");
    const { code, document } = await runJson(["init", "--project", "wordpress-plugin"], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(config(root)).toMatchObject({
      project: "wordpress-plugin",
      languages: ["javascript", "css", "php"],
      standards: { javascript: "wordpress", css: "wordpress", php: "wordpress" },
      php: { targetVersion: "8.1" },
      wordpress: { minimumVersion: "6.5", packages: { ".": { textDomain: "shop-text", prefix: "my_shop" } } },
    });
    expect(config(root)).not.toHaveProperty("packages");

    const phpcs = read(root, ".configra/phpcs.xml");
    const phpstan = read(root, ".configra/phpstan.neon");

    expect(phpcs).toContain("<file>..</file>");
    expect(phpcs).toContain('<config name="minimum_wp_version" value="6.5"/>');
    expect(phpcs).toContain('<element value="shop-text"/>');
    expect(phpcs).toContain('<element value="my_shop"/>');
    expect(phpstan).toContain("phpVersion: 80100");
    expect(phpstan).toMatch(/paths:\n\t\t- \.\.\n/);

    // PHPStan reads the WordPress stubs alone, because the repository doesn't hold the site's other packages.
    expect(phpstan).toContain("includes:\n\t- ../vendor/szepeviktor/phpstan-wordpress/extension.neon\n\nparameters:");
    expect(document.changes.map((change) => change.path)).not.toContain(".configra/phpstan-scan.php");

    const scripts = (JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> }).scripts;

    expect(scripts["lint:js"]).toContain("eslint");
    expect(scripts["lint:css"]).toContain('"**/*.css"');
    expect(read(root, ".configra/eslint.mjs")).toContain("@wordpress/eslint-plugin");
  });

  it("checks a theme at its root with the targets from style.css", async () => {
    const root = tempProject(theme, "brand");
    const { code, document } = await runJson(["init", "--project", "wordpress-theme"], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(config(root)).toMatchObject({
      project: "wordpress-theme",
      php: { targetVersion: "8.2" },
      wordpress: { minimumVersion: "6.6", packages: { ".": { textDomain: "brand-text", prefix: "brand" } } },
    });
    expect(read(root, ".configra/phpstan.neon")).toContain("phpVersion: 80200");
  });

  it("keeps saved names and targets in a differently named checkout", async () => {
    const root = tempProject(plugin, "my-shop");

    expect((await runJson(["init", "--project", "wordpress-plugin"], root)).code).toBe(0);

    const renamed = tempProject({}, "renamed");

    for (const path of [".configra/config.json", "shop.php"]) {
      writeFiles(renamed, { [path]: read(root, path) });
    }

    const { code, document } = await runJson(["update"], renamed);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(read(renamed, ".configra/phpcs.xml")).toBe(read(root, ".configra/phpcs.xml"));
  });

  it("falls back to the directory name and the lowest supported PHP without headers", async () => {
    const root = tempProject({ "plain.php": pluginFile("Plain") }, "2fa-login");
    const { code } = await runJson(["init", "--project", "wordpress-plugin"], root);

    expect(code).toBe(0);
    expect(config(root)).toMatchObject({
      php: { targetVersion: "7.4" },
      wordpress: { packages: { ".": { textDomain: "2fa-login", prefix: "p_2fa_login" } } },
    });
    expect(config(root).wordpress).not.toHaveProperty("minimumVersion");
  });

  it("rejects selected packages, which only a site uses", async () => {
    const root = tempProject(plugin);
    const { code, document } = await runJson(["init", "--project", "wordpress-plugin", "--package", "includes"], root);

    expect(code).toBe(1);
    expect(document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("SELECTION_PACKAGES_UNSUPPORTED");
  });

  it.each([
    ["plugin", "wp-content/plugins/shop", { php: { targetVersion: "8.1" }, wordpress: { minimumVersion: "6.5" } }],
    ["theme", "wp-content/themes/brand", { php: { targetVersion: "7.4" } }],
  ])("sets up a %s that is its own repository inside a site checkout", async (kind, path, expected) => {
    const site = tempProject(fullSite());
    const root = join(site, path);

    spawnSync("git", ["init", "-q"], { cwd: site });
    spawnSync("git", ["init", "-q"], { cwd: root });

    // The site rejects the directory as a package, and it sets itself up without reading the site.
    const rejected = await runJson(["init", "--project", "wordpress-site", "--package", path, "--dry-run"], site);

    expect(rejected.document.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
      "SELECTION_PACKAGE_OUTSIDE_PROJECT",
    );

    const { code, document } = await runJson(["init", "--project", `wordpress-${kind}`], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(config(root)).toMatchObject(expected);
    expect(read(root, ".configra/phpstan.neon")).not.toContain("phpstan-scan.php");
    expect(read(root, ".configra/phpcs.xml")).not.toContain("wp-content");
  });

  it("skips a nested repository inside a plugin", async () => {
    const root = tempProject({ ...plugin, "libraries/vendored/index.php": "<?php\n" });

    spawnSync("git", ["init", "-q"], { cwd: join(root, "libraries/vendored") });

    const { code } = await runJson(["init", "--project", "wordpress-plugin"], root);

    expect(code).toBe(0);
    expect(config(root)).toMatchObject({ repositories: ["libraries/vendored"] });
  });
});

describe("suggesting the plugin and theme presets", () => {
  it.each([
    ["plugin", plugin],
    ["theme", theme],
  ])("stops a flag run in a %s directory and names its preset", async (kind, files) => {
    const root = tempProject(files);
    const { code, document } = await runJson(["init"], root);

    expect(code).toBe(1);
    expect(document.diagnostics).toEqual([
      expect.objectContaining({
        code: "INIT_WORDPRESS_DETECTED",
        message: expect.stringContaining(`--project wordpress-${kind}`) as string,
      }),
    ]);
    expect(document.discovery?.wordpress.kind).toBe(kind);
  });

  it("doesn't take a site or a drop-in for a plugin", async () => {
    const site = tempProject({ ...fullSite(), "index.php": "<?php\n" });
    const content = tempProject({
      "plugins/shop/shop.php": pluginFile("Shop"),
      "object-cache.php": pluginFile("Cache"),
    });

    expect((await runJson(["init", "--dry-run"], site)).document.discovery?.wordpress.kind).toBe("site");
    expect((await runJson(["init", "--dry-run"], content)).document.discovery?.wordpress.kind).toBe("wp-content");
  });

  it("starts the wizard on the detected preset and asks for the root's names", async () => {
    const root = tempProject(plugin, "my-shop");
    const { code, asked, notes } = await runTerminal(["init"], root, [
      accept,
      "customize",
      accept,
      accept,
      accept,
      accept,
      accept,
      accept,
      accept,
      false,
      "shop",
      "Acme\\Shop",
      "save",
    ]);

    expect(code, notes.join("\n")).toBe(0);
    expect(asked.slice(-5)).toEqual([
      "How should the commit-msg hook check commit subjects?",
      "Use these text domains and prefixes for the WordPress checks?",
      "Text domain for this plugin",
      "Prefix for global functions, classes, and hooks in this plugin",
      "What should Configra do?",
    ]);
    expect(notes.join("\n")).toContain("this plugin\n  text domain: shop-text\n  prefix: my_shop");
    expect(config(root)).toMatchObject({
      project: "wordpress-plugin",
      wordpress: { packages: { ".": { textDomain: "shop", prefix: "Acme\\Shop" } } },
    });
  });
});
