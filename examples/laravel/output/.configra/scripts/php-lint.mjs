#!/usr/bin/env node
// Managed by Configra. Change the checked paths and exclusions in .configra/config.json.
//
// Checks PHP syntax with the native linter. Used by the `lint:php-syntax` script and the `pre-commit` hook:
//   node .configra/scripts/php-lint.mjs [paths...]
// Without paths, it checks the selected paths below. Uses only Node.js built-ins, so it runs without Configra.

import { spawnSync } from "node:child_process";
import { lstatSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

// configra:settings
const settings = { paths: ["."], excluded: ["node_modules/","vendor/","build/","dist/",".configra/",".cache/","*.min.js","*.min.css","/storage/app/","/storage/framework/","/storage/logs/","/bootstrap/cache/","_ide_helper*.php"] };
// configra:end

/** Command-line length to stay under. Windows limits a command line to 32,767 characters. */
export const MAX_COMMAND_LENGTH = process.platform === "win32" ? 30_000 : 100_000;

/** PHP 8.3 is the first release whose `php -l` checks every file it's given. */
export const MULTI_FILE_VERSION_ID = 80_300;

/**
 * Returns whether a project-relative path matches an exclusion: a directory path anchored to the root,
 * such as `/docs/api/`, a directory name such as `build/`, or a file-name glob such as `*.min.php`.
 */
export function isExcluded(path, excluded) {
  const segments = path.split("/");

  return excluded.some((entry) => {
    if (entry.startsWith("/")) {
      return `${path}/`.startsWith(entry.slice(1));
    }

    if (entry.endsWith("/")) {
      return segments.slice(0, -1).includes(entry.slice(0, -1));
    }

    const pattern = new RegExp(`^${entry.replaceAll(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", "[^/]*")}$`);

    return pattern.test(segments.at(-1) ?? "");
  });
}

/**
 * Lists the PHP files under the given files and directories, skipping excluded paths and symbolic links, which
 * can lead out of the project.
 */
export function collectFiles(paths, excluded, root = process.cwd()) {
  const files = [];

  const visit = (absolute) => {
    const path = relative(root, absolute).split(sep).join("/") || ".";
    let stats;

    try {
      stats = path === "." ? statSync(absolute) : lstatSync(absolute);
    } catch {
      return;
    }

    if (stats.isSymbolicLink()) {
      return;
    }

    if (path !== "." && isExcluded(stats.isDirectory() ? `${path}/x` : path, excluded)) {
      return;
    }

    if (stats.isDirectory()) {
      for (const name of readdirSync(absolute).sort()) {
        visit(join(absolute, name));
      }
    } else if (path.endsWith(".php")) {
      files.push(path);
    }
  };

  for (const path of paths) {
    visit(join(root, path));
  }

  return [...new Set(files)];
}

/**
 * Splits files into batches whose command lines stay under the limit.
 */
export function batches(files, baseLength, limit = MAX_COMMAND_LENGTH) {
  const result = [];
  let current = [];
  let length = baseLength;

  for (const file of files) {
    // Quotes and a space, plus the "./" a name starting with "-" gets.
    const cost = file.length + (file.startsWith("-") ? 5 : 3);

    if (current.length > 0 && length + cost > limit) {
      result.push(current);
      current = [];
      length = baseLength;
    }

    current.push(file);
    length += cost;
  }

  if (current.length > 0) {
    result.push(current);
  }

  return result;
}

/**
 * Returns the PHP version ID that runs the checks, such as 80300, or undefined when PHP is missing.
 */
function phpVersionId() {
  const result = spawnSync("php", ["-r", "echo PHP_VERSION_ID;"], { encoding: "utf8" });

  return result.status === 0 ? Number(result.stdout.trim()) : undefined;
}

/**
 * Lints the files and returns the exit code.
 */
export function lint(files) {
  if (files.length === 0) {
    return 0;
  }

  const versionId = phpVersionId();

  if (versionId === undefined) {
    process.stderr.write("PHP isn't installed or isn't on PATH, so PHP syntax can't be checked.\n");

    return 1;
  }

  // Display errors on stderr and don't also log them there, so each parse error prints once.
  const base = ["-d", "display_errors=stderr", "-d", "log_errors=0", "-l"];
  const groups = versionId >= MULTI_FILE_VERSION_ID ? batches(files, base.join(" ").length + 4) : files.map((f) => [f]);
  let failed = false;

  for (const group of groups) {
    // A file whose name starts with "-" gets a "./" prefix, so PHP doesn't read it as an option.
    const operands = group.map((file) => (file.startsWith("-") ? `./${file}` : file));
    const result = spawnSync("php", [...base, ...operands], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
    const output = result.stdout
      .split(/\r?\n/)
      .filter((line) => line.trim() !== "" && !line.startsWith("No syntax errors detected"));

    if (output.length > 0) {
      process.stdout.write(`${output.join("\n")}\n`);
    }

    if (result.status !== 0) {
      failed = true;
    }
  }

  return failed ? 1 : 0;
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
  // The pre-commit hook passes the staged files after `--`.
  const args = process.argv.slice(2).filter((arg, index) => !(index === 0 && arg === "--"));

  process.exitCode = lint(collectFiles(args.length > 0 ? args : settings.paths, settings.excluded));
}
