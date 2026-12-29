import { chmodSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  batches,
  collectFiles,
  isExcluded,
  lint,
  MAX_COMMAND_LENGTH,
} from "../../src/components/tools/php/assets/php-lint.mjs";
import { exitCode, isEmptyRun, phpcsMajor, toolArgs } from "../../src/components/tools/assets/php-tool.mjs";
import { parseHeaders } from "../../src/generator/headers.js";
import { suggestPrefix, suggestTextDomain } from "../../src/generator/wordpress.js";
import { memorySnapshot } from "../fixtures/memory.js";
import { tempProject } from "../helpers.js";

const isWindows = process.platform === "win32";
const originalPath = process.env.PATH;

afterEach(() => {
  process.env.PATH = originalPath;
});

/**
 * Puts a fake `php` first on PATH that reports the given version ID and logs each `-l` call's files.
 */
function fakePhp(versionId: number): string {
  const bin = tempProject();
  const log = join(bin, "calls.log");

  writeFileSync(
    join(bin, "php"),
    [
      "#!/bin/sh",
      `if [ "$1" = "-r" ]; then printf ${versionId}; exit 0; fi`,
      "shift 5",
      `echo "$*" >> ${JSON.stringify(log)}`,
      'for file in "$@"; do echo "No syntax errors detected in $file"; done',
    ].join("\n"),
  );
  chmodSync(join(bin, "php"), 0o755);
  process.env.PATH = `${bin}${delimiter}${originalPath ?? ""}`;

  return log;
}

describe("php-lint helper", () => {
  it("matches exclusions in .gitignore syntax", () => {
    const excluded = ["vendor/", "/dev/archive/", "*.min.php"];

    expect(isExcluded("wp-content/plugins/shop/vendor/autoload.php", excluded)).toBe(true);
    expect(isExcluded("dev/archive/old.php", excluded)).toBe(true);
    expect(isExcluded("src/dev/archive/old.php", excluded)).toBe(false);
    expect(isExcluded("lib/app.min.php", excluded)).toBe(true);
    expect(isExcluded("lib/app.php", excluded)).toBe(false);
  });

  it("collects PHP files from directories and files, skipping exclusions", () => {
    const root = tempProject({
      "plugin/a.php": "",
      "plugin/inc/b.php": "",
      "plugin/vendor/c.php": "",
      "plugin/readme.txt": "",
      "loader.php": "",
    });

    expect(collectFiles(["plugin", "loader.php", "missing"], ["vendor/"], root)).toEqual([
      "plugin/a.php",
      "plugin/inc/b.php",
      "loader.php",
    ]);
  });

  it.skipIf(isWindows)("leaves out symbolic links, which can lead out of the project or around in a circle", () => {
    const outside = tempProject({ "other.php": "<?php\n" }, "outside");
    const root = tempProject({ "plugin/a.php": "<?php\n" });

    symlinkSync(outside, join(root, "plugin/linked"));
    symlinkSync(join(outside, "other.php"), join(root, "other.php"));
    symlinkSync("..", join(root, "plugin/up"));

    expect(collectFiles(["."], [], root)).toEqual(["plugin/a.php"]);
    expect(collectFiles(["other.php", "plugin"], [], root)).toEqual(["plugin/a.php"]);
  });

  it("splits long file lists into batches under the command-line limit", () => {
    const files = Array.from({ length: 5000 }, (_, index) => `wp-content/plugins/shop/includes/file-${index}.php`);
    const groups = batches(files, 40);

    expect(groups.length).toBeGreaterThan(1);
    expect(groups.flat()).toEqual(files);

    for (const group of groups) {
      expect(40 + group.reduce((total, file) => total + file.length + 3, 0)).toBeLessThanOrEqual(MAX_COMMAND_LENGTH);
    }

    expect(batches(["a.php", "b.php", "c.php"], 0, 10)).toEqual([["a.php"], ["b.php"], ["c.php"]]);
  });

  it.skipIf(isWindows)("lints in one batch on PHP 8.3 and one file at a time before it", () => {
    const files = ["a.php", "b.php", "c.php"];
    const batched = fakePhp(80_300);

    expect(lint(files)).toBe(0);
    expect(readFileSync(batched, "utf8").trim().split("\n")).toEqual(["a.php b.php c.php"]);

    const single = fakePhp(80_200);

    expect(lint(files)).toBe(0);
    expect(readFileSync(single, "utf8").trim().split("\n")).toEqual(files);
  });

  it.skipIf(isWindows)("passes a file named like an option as a path", () => {
    const log = fakePhp(80_300);

    expect(lint(["--version.php", "a.php"])).toBe(0);
    expect(readFileSync(log, "utf8").trim()).toBe("./--version.php a.php");
  });
});

describe("php-tool helper", () => {
  it("passes the files after -- as paths, even when they look like options", () => {
    expect(toolArgs(["--standard=WordPress", "a.php"])).toEqual(["--standard=WordPress", "a.php"]);
    expect(toolArgs(["-q", "--", "--report=x.php", "b.php"])).toEqual(["-q", "./--report=x.php", "b.php"]);
  });

  it("reads phpcbf exit codes by PHP_CodeSniffer's major version", () => {
    // 3.x: 1 means every fixable problem was fixed.
    expect(exitCode("phpcbf", 0, 3)).toBe(0);
    expect(exitCode("phpcbf", 1, 3)).toBe(0);
    expect(exitCode("phpcbf", 2, 3)).toBe(2);

    // 4.x: combined flags, so anything but 0 means problems remain or a fix failed.
    expect(exitCode("phpcbf", 0, 4)).toBe(0);
    expect(exitCode("phpcbf", 1, 4)).toBe(1);
    expect(exitCode("phpcbf", 2, 4)).toBe(2);
    expect(exitCode("phpcbf", 4, 4)).toBe(4);
  });

  it("reads the installed PHP_CodeSniffer major version from Composer's records", () => {
    const root = tempProject({
      "vendor/composer/installed.json": JSON.stringify({
        packages: [{ name: "squizlabs/php_codesniffer", version: "4.0.4", version_normalized: "4.0.4.0" }],
      }),
      "custom/composer/installed.json": JSON.stringify({
        packages: [{ name: "squizlabs/php_codesniffer", version: "3.13.5" }],
      }),
    });

    expect(phpcsMajor(root)).toBe(4);
    writeFileSync(join(root, "composer.json"), JSON.stringify({ config: { "vendor-dir": "custom" } }));
    expect(phpcsMajor(root)).toBe(3);
    writeFileSync(join(root, "composer.json"), `\uFEFF${JSON.stringify({ config: { "vendor-dir": "custom" } })}`);
    expect(phpcsMajor(root)).toBe(3);
    expect(phpcsMajor(tempProject())).toBeUndefined();
  });

  it("keeps every other exit code, and fails without one", () => {
    expect(exitCode("phpcs", 2)).toBe(2);
    expect(exitCode("phpstan", 1)).toBe(1);
    expect(exitCode("phpstan", null)).toBe(1);
  });

  it("passes a run without files only when there are none to check", () => {
    const settings = { paths: ["."], excluded: ["build/"] };
    const empty = tempProject({ "build/a.php": "<?php\n", "composer.json": "{}" });
    const skipped = tempProject({ "a.php": "<?php\n" });
    const nothing = {
      phpcs: "ERROR: No files were checked.\nAll specified files were excluded or did not match filtering rules.\n",
      phpstan: " [ERROR] No files found to analyse.",
    };

    expect(isEmptyRun("phpstan", ["analyse"], nothing.phpstan, settings, empty)).toBe(true);
    expect(isEmptyRun("phpcs", [], nothing.phpcs, settings, empty)).toBe(true);

    // The settings skip a file that Configra would check, such as in a checkout below an excluded name.
    expect(isEmptyRun("phpstan", ["analyse"], nothing.phpstan, settings, skipped)).toBe(false);
    expect(isEmptyRun("phpcs", [], nothing.phpcs, settings, skipped)).toBe(false);

    // Both tools skip dot files, and PHPStan also skips dot directories below the paths it's given.
    const dotFile = tempProject({ ".php-cs-fixer.dist.php": "<?php\n" });
    const dotDirectory = tempProject({ ".tools/a.php": "<?php\n" });
    const inside = { ...settings, paths: [".tools"] };

    expect(isEmptyRun("phpstan", ["analyse"], nothing.phpstan, settings, dotFile)).toBe(true);
    expect(isEmptyRun("phpcs", [], nothing.phpcs, settings, dotFile)).toBe(true);
    expect(isEmptyRun("phpstan", ["analyse"], nothing.phpstan, settings, dotDirectory)).toBe(true);
    expect(isEmptyRun("phpcs", [], nothing.phpcs, settings, dotDirectory)).toBe(false);
    expect(isEmptyRun("phpstan", ["analyse"], nothing.phpstan, inside, dotDirectory)).toBe(false);

    // The hook passes staged files, which the project's own ruleset may exclude.
    expect(isEmptyRun("phpcs", ["--", "a.php"], nothing.phpcs, settings, skipped)).toBe(true);
    expect(isEmptyRun("phpcs", [], 'ERROR: the "X" coding standard is not installed.', settings, empty)).toBe(false);
    expect(isEmptyRun("pint", [], "", settings, empty)).toBe(false);
  });
});

describe("WordPress headers", () => {
  it("reads plugin and theme headers like get_file_data", () => {
    expect(
      parseHeaders("<?php\n/**\n * Plugin Name: Shop\n * Requires PHP: 8.1\n * Text Domain:  shop \n */\n"),
    ).toEqual({ name: "Shop", requiresPhp: "8.1", textDomain: "shop" });
    expect(parseHeaders("/*\nTheme Name: Brand\nRequires at least: 6.5 */\n")).toEqual({
      name: "Brand",
      requiresWordPress: "6.5",
    });
  });

  it("suggests prefixes that start with a letter", () => {
    const snapshot = memorySnapshot({});

    expect(suggestPrefix(snapshot, "wp-content/plugins/my-shop")).toBe("my_shop");
    expect(suggestPrefix(snapshot, "wp-content/mu-plugins/Loader.php")).toBe("loader");
    expect(suggestPrefix(snapshot, "wp-content/plugins/2fa")).toBe("p_2fa");
  });

  it("names the plugin or theme at the project root after the project directory", () => {
    const snapshot = memorySnapshot({});

    expect(suggestPrefix(snapshot, ".")).toBe("project");
    expect(suggestTextDomain(snapshot, ".")).toBe("project");
  });
});
