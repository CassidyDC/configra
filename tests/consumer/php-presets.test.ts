/**
 * Clean consumer installs for the PHP and Laravel presets: a standalone Composer package, and Laravel's own
 * application skeleton with Pint and Larastan. These tests install from the npm registry and Packagist, so
 * they need network access, PHP, and Composer. Run them with `npm run test:consumer`.
 */

import spawn from "cross-spawn";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../../src/cli/main.js";
import type { OutputDocument } from "../../src/cli/output/document.js";
import { systemRunner } from "../../src/platform/process.js";
import { tempProject, writeFiles } from "../helpers.js";

const phpVersion = spawn.sync("php", ["-r", "echo PHP_VERSION_ID;"], { encoding: "utf8" });
const hasPhp = phpVersion.status === 0 && spawn.sync("composer", ["--version"]).status === 0;

// CI sets CONFIGRA_EXPECT_PROGRAMS so a missing program fails instead of skipping the tests.
const skipPhp = !hasPhp && process.env.CONFIGRA_EXPECT_PROGRAMS !== "1";

// Laravel 13 needs PHP 8.3, which is newer than the lowest version Configra supports.
const skipLaravel = skipPhp || (hasPhp && Number(phpVersion.stdout) < 80300);

/**
 * Runs a command in the project without a shell and returns its status and output.
 */
function exec(root: string, command: string, ...args: string[]): { status: number | null; output: string } {
  const result = spawn.sync(command, args, { cwd: root, encoding: "utf8" });

  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/**
 * Runs a command and expects it to pass.
 */
function pass(root: string, command: string, ...args: string[]): void {
  const result = exec(root, command, ...args);

  expect(result.status, `${[command, ...args].join(" ")}: ${result.output}`).toBe(0);
}

/**
 * Runs Configra in-process with real executables and expects it to succeed.
 */
async function configra(root: string, ...argv: string[]): Promise<OutputDocument> {
  let stdout = "";

  await run([...argv, "--json"], {
    stdout: (text) => (stdout += text),
    stderr: () => undefined,
    cwd: root,
    stdinIsTTY: false,
    stdoutIsTTY: false,
    env: {},
    runner: systemRunner,
  });

  const document = JSON.parse(stdout) as OutputDocument;

  expect(document.exitCode, JSON.stringify([document.diagnostics, document.conflicts, document.phases])).toBe(0);

  return document;
}

/**
 * Writes each file in turn and expects its script to fail with the given text in the output.
 */
function expectFailures(root: string, failures: Array<[script: string, path: string, content: string, text: string]>) {
  for (const [script, path, content, text] of failures) {
    writeFiles(root, { [path]: content });

    const result = exec(root, "npm", "run", script);

    expect(result.status, `${script} with ${path}: ${result.output}`).not.toBe(0);
    expect(result.output, `${script} with ${path}`).toContain(text);
    rmSync(join(root, path));
  }
}

describe.skipIf(skipPhp)("PHP preset consumer install", () => {
  it("checks a standalone package with the community standard", async () => {
    const root = tempProject({
      "composer.json": `${JSON.stringify({ name: "acme/billing", require: { php: ">=7.4" } }, null, 4)}\n`,
      "src/Invoice.php":
        "<?php\n\ndeclare(strict_types=1);\n\nnamespace Acme\\Billing;\n\nfinal class Invoice\n{\n    public function total(int $amount): int\n    {\n        return $amount * 2;\n    }\n}\n",
    });

    await configra(root, "init", "--project", "php", "--install");
    pass(root, "npm", "run", "lint");
    pass(root, "npm", "run", "format:check");

    expectFailures(root, [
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
    const parent = tempProject();

    pass(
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
    pass(root, "npm", "run", "format");
    expect(readFileSync(join(root, viteConfig), "utf8")).toBe(vite);

    // The skeleton's placeholder test asserts that true is true, which is PHPStan's only finding in it.
    const analysis = exec(root, "npm", "run", "lint:phpstan");

    expect(analysis.status, analysis.output).not.toBe(0);
    expect(analysis.output).toContain("Found 1 error");
    expect(analysis.output).toContain("ExampleTest.php");
    rmSync(join(root, "tests/Unit/ExampleTest.php"));

    for (const script of ["lint:php-syntax", "lint:phpstan", "format:check"]) {
      pass(root, "npm", "run", script);
    }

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
      pass(root, "npm", "run", "format");
      expect(readFileSync(join(root, path), "utf8")).toBe(fixed);
      pass(root, "npm", "run", "format:check");
      rmSync(join(root, path));
    }

    // Larastan knows the model's attributes, so it reports one that doesn't exist.
    expectFailures(root, [
      [
        "lint:phpstan",
        "app/Reader.php",
        "<?php\n\nnamespace App;\n\nuse App\\Models\\User;\n\nclass Reader\n{\n    public function read(User $user): mixed\n    {\n        return $user->missing_attribute;\n    }\n}\n",
        "missing_attribute",
      ],
      ["lint:php-syntax", "app/Broken.php", "<?php\n\nfunction {\n", "Broken.php"],
    ]);

    await configra(root, "update", "--dry-run", "--exit-code");
  });
});
