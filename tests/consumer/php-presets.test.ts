/**
 * Clean consumer installs for the PHP and Laravel presets: a standalone Composer package, and Laravel's own
 * application skeleton with Pint and Larastan. These tests install from the npm registry and Packagist, so
 * they need network access, PHP, and Composer. Run them with `npm run test:consumer`.
 */

import spawn from "cross-spawn";
import { readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tempProject, writeFiles } from "../helpers.js";
import { configra, exec, expectFailures, expectPass, expectScriptsPass } from "./commands.js";

const phpVersion = spawn.sync("php", ["-r", "echo PHP_VERSION_ID;"], { encoding: "utf8" });
const hasPhp = phpVersion.status === 0 && spawn.sync("composer", ["--version"]).status === 0;

// CI sets CONFIGRA_EXPECT_PROGRAMS so a missing program fails instead of skipping the tests.
const skipPhp = !hasPhp && process.env.CONFIGRA_EXPECT_PROGRAMS !== "1";

// Laravel 13 needs PHP 8.3, which is newer than the lowest version Configra supports.
const skipLaravel = skipPhp || (hasPhp && Number(phpVersion.stdout) < 80300);

describe.skipIf(skipPhp)("PHP preset consumer install", () => {
  it("checks a standalone package with the community standard, in a checkout below an excluded name", async () => {
    const root = tempProject(
      {
        "composer.json": `${JSON.stringify({ name: "acme/billing", require: { php: ">=7.4" } }, null, 4)}\n`,
        "../selections.json": JSON.stringify({
          version: 1,
          project: "php",
          tools: ["editorconfig", "gitignore", "prettier", "php-lint", "phpcs", "phpstan"],
          exclusions: { add: ["docs/api/"] },
        }),
      },
      "build/vendor/billing",
    );

    await configra(root, "init", "--config", "../selections.json", "--install");

    // A new package has no PHP files yet, which PHP_CodeSniffer 4 and PHPStan both count as a failure.
    expectScriptsPass(root);

    const style = "<?php\n\nnamespace Acme\\Billing;\n\nclass style {}\n";

    writeFiles(root, {
      "src/Invoice.php":
        "<?php\n\ndeclare(strict_types=1);\n\nnamespace Acme\\Billing;\n\nfinal class Invoice\n{\n    public function total(int $amount): int\n    {\n        return $amount * 2;\n    }\n}\n",
      "build/Generated.php": style,
      "src/dist/Generated.php": style,
      "docs/api/Generated.php": style,
    });
    expectScriptsPass(root);

    expectFailures(root, [
      ["lint:phpcs", "src/docs/api/style.php", style, "style.php"],
      ["lint:php-syntax", "src/Broken.php", "<?php\n\nfunction {\n", "Broken.php"],
      ["lint:phpcs", "src/Style.php", "<?php\n\nnamespace Acme\\Billing;\n\nclass style {}\n", "Style.php"],
      [
        "lint:phpstan",
        "src/Typed.php",
        "<?php\n\nnamespace Acme\\Billing;\n\nfunction typed(): int\n{\n    return 'one';\n}\n",
        "should return int",
      ],
    ]);

    await configra(root, "update", "--dry-run", "--exit-code");
  });
});

describe.skipIf(skipLaravel)("Laravel preset consumer install", () => {
  it("checks Laravel's own skeleton with Pint and Larastan, and leaves its Vite config alone", async () => {
    // Larastan compares PHPStan's paths with the ones Laravel resolves, so a short Windows name such as RUNNER~1
    // in the temporary directory would put every configuration file outside `config/`.
    const parent = realpathSync.native(tempProject());

    expectPass(
      parent,
      "composer",
      ...["create-project", "laravel/laravel:^13.0", "app", "--no-install", "--no-scripts", "--no-interaction"],
    );

    const root = join(parent, "app");
    const viteConfig = readdirSync(root).find((name) => name.startsWith("vite.config.")) as string;
    const vite = readFileSync(join(root, viteConfig), "utf8");

    await configra(
      root,
      ...["init", "--project", "laravel", "--add-tools", "phpstan", "--on-conflict", "replace", "--install"],
    );

    // Formatting belongs to the application's own files, which Configra leaves as they are.
    expectPass(root, "npm", "run", "format");
    expect(readFileSync(join(root, viteConfig), "utf8")).toBe(vite);

    // The skeleton's placeholder test asserts that true is true, which is PHPStan's only finding in it.
    const analysis = exec(root, "npm", "run", "lint:phpstan");

    expect(analysis.status, analysis.output).not.toBe(0);
    expect(analysis.output).toContain("Found 1 error");
    expect(analysis.output).toContain("ExampleTest.php");
    rmSync(join(root, "tests/Unit/ExampleTest.php"));

    expectScriptsPass(root, ["lint:php-syntax", "lint:phpstan", "format:check"]);

    // Each formatter finds and fixes a problem the other one doesn't read.
    for (const [path, broken, fixed] of [
      ["resources/js/badge.js", 'export const badge   = "new"\n', "export const badge = 'new';\n"],
      [
        "app/Support.php",
        "<?php\n\nnamespace App;\n\nclass Support\n{\n    public array $names = array( 'a' );\n}\n",
        "<?php\n\nnamespace App;\n\nclass Support\n{\n    public array $names = ['a'];\n}\n",
      ],
    ] as const) {
      writeFileSync(join(root, path), broken);

      const result = exec(root, "npm", "run", "format:check");

      expect(result.status, `format:check with ${path}: ${result.output}`).not.toBe(0);
      expect(result.output).toContain(path.split("/").at(-1));
      expectPass(root, "npm", "run", "format");
      expect(readFileSync(join(root, path), "utf8")).toBe(fixed);
      expectPass(root, "npm", "run", "format:check");
      rmSync(join(root, path));
    }

    // phpstan/extension-installer loads Larastan too, and PHPStan fails when it's loaded twice.
    expectPass(root, "composer", "config", "allow-plugins.phpstan/extension-installer", "true");
    expectPass(
      root,
      "composer",
      ...["require", "--dev", "phpstan/extension-installer", "--no-scripts", "--no-interaction", "--no-progress"],
    );
    expectPass(root, "npm", "run", "lint:phpstan");

    // Larastan knows the model's attributes, so it reports one that doesn't exist.
    expectFailures(root, [
      [
        "lint:phpstan",
        "app/Reader.php",
        "<?php\n\nnamespace App;\n\nuse App\\Models\\User;\n\nclass Reader\n{\n    public function read(User $user): mixed\n    {\n        return $user->missing_attribute;\n    }\n}\n",
        "missing_attribute",
      ],
      ["lint:php-syntax", "app/Broken.php", "<?php\n\nfunction {\n", "Broken.php"],

      // Pint accepts only LF, which is why .gitattributes keeps it with the CRLF setting.
      ["format:check", "app/Crlf.php", "<?php\r\n\r\nnamespace App;\r\n\r\nclass Crlf {}\r\n", "line_ending"],
    ]);

    await configra(root, "update", "--dry-run", "--exit-code");
  });
});
