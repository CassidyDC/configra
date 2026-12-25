/**
 * The PHP and Laravel presets: what they set up by default, what they read from composer.json, and how a
 * directory of a nested layout gets them.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runJson, tempProject } from "../helpers.js";

const json = (value: unknown) => `${JSON.stringify(value, null, 4)}\n`;

/** A Laravel application's own files that Configra reads or leaves alone. */
const application = {
  artisan: "#!/usr/bin/env php\n<?php\n",
  "composer.json": json({
    require: { php: "^8.3", "laravel/framework": "^13.17" },
    "require-dev": { "laravel/pint": "^1.27" },
  }),
  "package.json": json({ private: true, type: "module", scripts: { build: "vite build" } }),
  "vite.config.js": "import { defineConfig } from 'vite';\n\nexport default defineConfig({});\n",
};

const hasPhp = spawnSync("php", ["-v"]).status === 0;

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Runs Configra and expects it to succeed.
 */
async function succeed(root: string, ...argv: string[]) {
  const { code, document } = await runJson(argv, root);

  expect(code, JSON.stringify([document.diagnostics, document.conflicts])).toBe(0);

  return document;
}

/**
 * Returns the saved selections.
 */
function saved(root: string): Record<string, unknown> {
  return JSON.parse(read(root, ".configra/config.json")) as Record<string, unknown>;
}

describe("the PHP preset", () => {
  it("checks PHP with the community standard against the version composer.json requires", async () => {
    const root = tempProject({ "composer.json": json({ name: "acme/billing", require: { php: ">=8.2" } }) });
    const document = await succeed(root, "init", "--project", "php");

    expect(saved(root)).toMatchObject({
      languages: ["php"],
      standards: { php: "community" },
      php: { targetVersion: "8.2" },
    });
    expect(document.selections?.tools).toEqual(expect.arrayContaining(["php-lint", "phpcs", "phpstan", "lefthook"]));
    expect(read(root, ".configra/phpcs.xml")).toContain('<rule ref="PSR12"/>');
    expect(read(root, ".configra/phpstan.neon")).toContain("phpVersion: 80200");
    expect(read(root, ".editorconfig")).toContain("indent_size = 4");
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("is suggested for a directory with only a composer.json", async () => {
    const stopped = await runJson(["init"], tempProject({ "composer.json": json({ name: "acme/billing" }) }));

    expect(stopped.code).toBe(1);
    expect(stopped.document.discovery?.project).toBe("php");
    expect(stopped.document.diagnostics).toEqual([
      expect.objectContaining({
        code: "INIT_PRESET_DETECTED",
        message: expect.stringContaining("--project php") as string,
      }),
    ]);

    const both = tempProject({ "composer.json": json({ name: "acme/app" }), "package.json": json({ name: "app" }) });

    expect((await succeed(both, "init", "--dry-run")).discovery?.project).toBe("node");
  });

  it("indents PHP with four spaces in a project that uses two", async () => {
    const root = tempProject();

    await succeed(root, "init", "--languages", "javascript,php");
    expect(read(root, ".editorconfig")).toContain("\n[*.php]\nindent_size = 4\nindent_style = space\n");
  });
});

describe("the Laravel preset", () => {
  it("formats PHP with Pint and leaves the application's own setup alone", async () => {
    const root = tempProject(application);
    const document = await succeed(root, "init", "--project", "laravel");
    const manifest = JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> };

    expect(document.selections?.tools).toContain("pint");
    expect(document.selections?.tools).not.toContain("phpcs");
    expect(document.selections?.tools).not.toContain("phpstan");
    expect(saved(root)).toMatchObject({ php: { targetVersion: "8.3" } });
    expect(manifest.scripts).toMatchObject({
      build: "vite build",
      "format:check":
        "prettier --check --no-error-on-unmatched-pattern . && node .configra/scripts/php-tool.mjs pint --test",
      format: "prettier --write --no-error-on-unmatched-pattern . && node .configra/scripts/php-tool.mjs pint",
    });
    expect(read(root, "lefthook.yml")).toContain("node .configra/scripts/php-tool.mjs pint --test -- {staged_files}");
    expect(JSON.parse(read(root, "pint.json"))).toEqual({ extend: ".configra/pint.json" });
    expect(JSON.parse(read(root, ".configra/pint.json"))).toMatchObject({
      preset: "laravel",
      exclude: expect.arrayContaining(["vendor", "node_modules"]) as string[],
      notPath: expect.arrayContaining(["/^storage\\/framework\\//", "/^bootstrap\\/cache\\//"]) as string[],
    });

    // YAML keeps the two spaces Laravel's own .editorconfig gives it.
    expect(read(root, ".editorconfig")).toContain("[*.{yml,yaml}]\nindent_size = 2\n");
    expect(read(root, ".configra/prettier.mjs")).toContain('files: ["*.yml", "*.yaml"], options: { tabWidth: 2');
    expect(read(root, "vite.config.js")).toBe(application["vite.config.js"]);
    expect(read(root, "composer.json")).toBe(application["composer.json"]);
    expect(read(root, ".gitignore")).toContain("\n/vendor/\n");
    expect(document.prerequisites).toContainEqual(expect.objectContaining({ name: "php", required: ">=8.3" }));
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it.skipIf(!hasPhp)("leaves an extension that phpstan/extension-installer loads to it", async () => {
    const root = tempProject(application);

    await succeed(root, "init", "--project", "laravel", "--add-tools", "phpstan");

    const includes = (setup: string) => {
      const code = `${setup} echo json_encode(require '.configra/phpstan-extensions.php');`;
      const result = spawnSync("php", ["-r", code], { cwd: root, encoding: "utf8" });

      return (JSON.parse(result.stdout) as { includes: string[] }).includes;
    };
    const installer = (names: string) =>
      `eval('namespace PHPStan\\ExtensionInstaller; final class GeneratedConfig { const EXTENSIONS = [${names}]; }');`;
    const larastan = [expect.stringMatching(/\/\.\.\/vendor\/larastan\/larastan\/extension\.neon$/)];

    expect(includes("")).toEqual(larastan);
    expect(includes(installer('"larastan/larastan" => []'))).toEqual([]);

    // The project can tell the installer to ignore an extension.
    expect(includes(installer('"phpstan/phpstan-strict-rules" => []'))).toEqual(larastan);
  });

  it("loads Larastan with PHPStan, and runs the workflow on a PHP its tools support", async () => {
    const root = tempProject(application);

    await succeed(root, "init", "--project", "laravel", "--add-tools", "phpstan,github-actions,vscode");

    expect(read(root, ".configra/phpstan.neon")).toContain("- phpstan-extensions.php");
    expect(read(root, ".configra/phpstan-extensions.php")).toContain("'/../vendor/larastan/larastan/extension.neon'");
    expect(JSON.parse(read(root, "composer.json"))).toMatchObject({
      "require-dev": { "larastan/larastan": expect.any(String) as string },
    });
    expect(read(root, ".github/workflows/quality.yml")).toContain('php-version: "8.3"');
    expect(read(root, ".vscode/settings.json")).toContain("open-southeners.laravel-pint");
  });

  it("is suggested for an application, and keeps Pint out of other presets", async () => {
    const stopped = await runJson(["init"], tempProject(application));

    expect(stopped.document.diagnostics[0]?.message).toContain("--project laravel");

    const pint = await runJson(["init", "--project", "php", "--add-tools", "pint"], tempProject());

    expect(pint.code).toBe(1);
    expect(pint.document.diagnostics).toContainEqual(
      expect.objectContaining({ code: "SELECTION_TOOL_PRESET_UNSUPPORTED" }),
    );
  });
});

describe("PHP packages in the nested layout", () => {
  it("get the preset their manifests name, and their own PHP target", async () => {
    const root = tempProject({
      "package.json": json({ name: "app", private: true, type: "module" }),
      "packages/billing/composer.json": json({ name: "acme/billing", require: { php: "^8.1" } }),
      "packages/web/package.json": json({ name: "web", private: true }),
      ...Object.fromEntries(Object.entries(application).map(([path, text]) => [`apps/shop/${path}`, text])),
    });

    const packages = ["packages/billing", "packages/web", "apps/shop"].flatMap((path) => ["--package", path]);

    await succeed(root, "init", "--project", "node", "--layout", "nested", ...packages);

    expect(saved(root)).toMatchObject({
      overrides: {
        "packages/billing": { project: "php" },
        "packages/web": { project: "node" },
        "apps/shop": { project: "laravel" },
      },
    });
    expect(read(root, "packages/billing/.configra/phpstan.neon")).toContain("phpVersion: 80100");
    expect(existsSync(join(root, "apps/shop/pint.json"))).toBe(true);
    expect(existsSync(join(root, "packages/billing/pint.json"))).toBe(false);
    expect((JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> }).scripts.format).toContain(
      "npm --prefix apps/shop run format",
    );
  });
});
