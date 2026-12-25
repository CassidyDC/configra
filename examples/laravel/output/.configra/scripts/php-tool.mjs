#!/usr/bin/env node
// Managed by Configra.
//
// Runs a Composer-installed PHP tool the same way on every platform. Used by package scripts and Git hooks:
//   node .configra/scripts/php-tool.mjs <phpcs|phpcbf|phpstan|pint> [args...]
// Composer's bin proxies are PHP scripts, so this runs them with `php` instead of a shell. Uses only
// Node.js built-ins and the module beside it, so it runs without Configra.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { collectFiles } from "./files.mjs";

// configra:settings
const settings = { paths: ["."], excluded: ["node_modules/","vendor/","build/","dist/",".configra/",".cache/","*.min.js","*.min.css","/storage/app/","/storage/framework/","/storage/logs/","/bootstrap/cache/","_ide_helper*.php"] };
// configra:end

/** What each tool reports when it finds no files to check, which it counts as a failure. */
const emptyRuns = {
  phpcs: "No files were checked",
  phpcbf: "No files were checked",
  phpstan: "No files found to analyse",
};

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
 * fix, so a run that leaves problems fails like ESLint's and Stylelint's fixes.
 */
export function exitCode(tool, status, major = 3) {
  if (tool === "phpcbf" && status === 1 && major < 4) {
    return 0;
  }

  return status ?? 1;
}

/**
 * Returns whether a tool checks a file that it finds in one of its paths. Both tools skip dot files, and PHPStan
 * also skips the dot directories below the path.
 */
function finds(tool, path, file) {
  const below = path === "." ? file : file.slice(path.length + 1);

  return tool === "phpstan" ? !/(?:^|\/)\./.test(below) : !/(?:^|\/)\.[^/]*$/.test(file);
}

/**
 * Returns whether a run that found no files to check is fine: the project has no PHP files the tool would check,
 * or its own settings exclude every file the hook passed. Anything else means the settings skip files by mistake.
 */
export function isEmptyRun(tool, args, output, { paths, excluded } = settings, root = process.cwd()) {
  const message = emptyRuns[tool];

  if (message === undefined || !output.includes(message)) {
    return false;
  }

  return (
    args.includes("--") ||
    paths.every((path) => {
      const covers = (file) => file.endsWith(".php") && finds(tool, path, file);

      return collectFiles([path], excluded, covers, root).length === 0;
    })
  );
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

  // Errors are captured, so a run without files can be recognized. PHPStan reports that one on stdout.
  const result = spawnSync("php", [binary, ...toolArgs(args)], {
    encoding: "utf8",
    maxBuffer: Infinity,
    stdio: ["inherit", tool === "phpstan" ? "pipe" : "inherit", "pipe"],
  });

  if (result.error) {
    process.stderr.write(`PHP couldn't start: ${result.error.message}\n`);

    return 1;
  }

  const output = [result.stdout ?? "", result.stderr ?? ""];

  process.stdout.write(output[0]);
  process.stderr.write(output[1]);

  if (result.status !== 0 && isEmptyRun(tool, args, output.join(""))) {
    process.stderr.write(`${tool} has no PHP files to check, so the check passes.\n`);

    return 0;
  }

  return exitCode(tool, result.status, tool === "phpcbf" ? (phpcsMajor() ?? 3) : undefined);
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
