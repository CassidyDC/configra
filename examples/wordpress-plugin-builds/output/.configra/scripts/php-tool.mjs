#!/usr/bin/env node
// Managed by Configra.
//
// Runs a Composer-installed PHP tool the same way on every platform. Used by package scripts and Git hooks:
//   node .configra/scripts/php-tool.mjs <phpcs|phpcbf|phpstan|pint> [args...]
// Composer's bin proxies are PHP scripts, so this runs them with `php` instead of a shell. Uses only
// Node.js built-ins, so it runs without Configra.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Reads Composer's `config` section from composer.json.
 */
function composerConfig(root) {
  try {
    return JSON.parse(readFileSync(join(root, "composer.json"), "utf8").replace(/^\uFEFF/, "")).config ?? {};
  } catch {
    // Composer's defaults apply without a readable composer.json.
    return {};
  }
}

/**
 * Returns Composer's bin directory, honoring `config.bin-dir` and `config.vendor-dir`.
 */
export function binDirectory(root = process.cwd()) {
  const config = composerConfig(root);

  return config["bin-dir"] ?? join(config["vendor-dir"] ?? "vendor", "bin");
}

/**
 * Returns the installed PHP_CodeSniffer major version from Composer's records, or undefined when they
 * don't list it.
 */
export function phpcsMajor(root = process.cwd()) {
  try {
    const vendor = composerConfig(root)["vendor-dir"] ?? "vendor";
    const installed = JSON.parse(readFileSync(join(root, vendor, "composer", "installed.json"), "utf8"));
    const entry = (installed.packages ?? []).find((item) => item.name === "squizlabs/php_codesniffer");
    const major = Number.parseInt(String(entry?.version ?? "").replace(/^v/, ""), 10);

    return Number.isNaN(major) ? undefined : major;
  } catch {
    return undefined;
  }
}

/**
 * Maps a tool's exit code to the check's result. PHP_CodeSniffer 3's phpcbf exits with 1 after fixing
 * every fixable problem. From 4.0, its exit codes are combined flags, and only 0 means nothing is left to
 * fix, so a run that leaves problems fails like ESLint's and Stylelint's fixes. PHPStan exits with 1 when
 * the configured paths contain no PHP files.
 */
export function exitCode(tool, status, output, major = 3) {
  if (tool === "phpcbf" && status === 1 && major < 4) {
    return 0;
  }

  if (tool === "phpstan" && status === 1 && output.includes("No files found to analyse")) {
    return 0;
  }

  return status ?? 1;
}

/**
 * Returns the tool's arguments. Everything after `--` is a file, and a file whose name starts with "-" gets
 * a "./" prefix, because the PHP tools would read it as an option.
 */
export function toolArgs(args) {
  const separator = args.indexOf("--");

  if (separator === -1) {
    return args;
  }

  return [
    ...args.slice(0, separator),
    ...args.slice(separator + 1).map((file) => (file.startsWith("-") ? `./${file}` : file)),
  ];
}

/**
 * Runs the tool and returns the exit code.
 */
export function runTool(tool, args) {
  const binary = join(binDirectory(), tool);

  if (!existsSync(binary)) {
    process.stderr.write(`${tool} isn't installed. Run \`composer install\` to install the PHP tools.\n`);

    return 1;
  }

  // PHPStan's output is captured so an empty set of files can be recognized; the others stream.
  const capture = tool === "phpstan";

  const result = spawnSync("php", [binary, ...toolArgs(args)], {
    encoding: "utf8",
    stdio: capture ? ["inherit", "pipe", "pipe"] : "inherit",
  });

  if (result.error) {
    process.stderr.write(`PHP couldn't start: ${result.error.message}\n`);

    return 1;
  }

  const output = capture ? `${result.stdout}${result.stderr}` : "";

  if (capture) {
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr);
  }

  return exitCode(tool, result.status, output, tool === "phpcbf" ? (phpcsMajor() ?? 3) : undefined);
}

/**
 * Returns whether a Node.js version meets the generated checks' minimum, 24.15. Older releases may lack
 * `import.meta.main`, which would leave this script silently unrun.
 */
export function nodeSupported(version) {
  const [major = 0, minor = 0] = version.split(".").map(Number);

  return major > 24 || (major === 24 && minor >= 15);
}

if (!nodeSupported(process.versions.node)) {
  process.stderr.write(`This check needs Node.js 24.15 or later, but ${process.version} is running.\n`);
  process.exit(1);
}

if (import.meta.main) {
  const [tool, ...args] = process.argv.slice(2);

  process.exitCode = tool ? runTool(tool, args) : 1;
}
