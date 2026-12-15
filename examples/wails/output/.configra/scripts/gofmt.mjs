#!/usr/bin/env node
// Managed by Configra. Change the exclusions in .configra/config.json.
//
// Checks or fixes the formatting of Go files with gofmt. Used by package scripts and the `pre-commit` hook:
//   node .configra/scripts/gofmt.mjs [--write] [paths...]
// Without paths, it covers every Go file in the project. Like `go fmt`, it skips `testdata` and the directories
// Go ignores. Uses only Node.js built-ins, so it runs without Configra.

import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** The directories and files the checks skip. */
export const excluded = ["node_modules/", "vendor/", "build/", "dist/", ".configra/", ".cache/", "*.min.js", "*.min.css", "/frontend/wailsjs/", "/frontend/"];

/** Command-line length to stay under. Windows limits a command line to 32,767 characters. */
const maxCommandLength = process.platform === "win32" ? 30_000 : 100_000;

/**
 * Returns whether a project-relative path matches an exclusion: a directory path anchored to the root,
 * such as `/docs/api/`, a directory name such as `build/`, or a file-name glob such as `*_gen.go`.
 */
export function isExcluded(path, entries) {
  const segments = path.split("/");

  return entries.some((entry) => {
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
 * Lists the Go files under the given files and directories, skipping excluded paths and the ones Go ignores.
 */
export function collectFiles(paths, entries, root = process.cwd()) {
  const files = [];

  const visit = (absolute) => {
    const path = relative(root, absolute).split(sep).join("/") || ".";
    const stats = statSync(absolute, { throwIfNoEntry: false });

    if (stats === undefined || (path !== "." && isExcluded(stats.isDirectory() ? `${path}/x` : path, entries))) {
      return;
    }

    if (stats.isDirectory()) {
      for (const name of readdirSync(absolute).sort()) {
        visit(join(absolute, name));
      }
    } else if (path.endsWith(".go") && !path.split("/").some((name) => /^[._]/.test(name) || name === "testdata")) {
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
export function batches(files, limit = maxCommandLength) {
  const result = [];
  let length = Infinity;

  for (const file of files) {
    // Quotes and a space, plus the "./" a name starting with "-" gets.
    const cost = file.length + 5;

    if (length + cost > limit) {
      result.push([]);
      length = "gofmt -l -w ".length;
    }

    result.at(-1).push(file);
    length += cost;
  }

  return result;
}

/**
 * Formats the files, or lists the ones that need it, and returns the exit code.
 */
export function gofmt(files, write, run = spawnSync) {
  const unformatted = [];
  let failed = false;

  for (const batch of batches(files)) {
    // A file whose name starts with "-" gets a "./" prefix, so gofmt doesn't read it as an option.
    const operands = batch.map((file) => (file.startsWith("-") ? `./${file}` : file));
    const result = run("gofmt", ["-l", ...(write ? ["-w"] : []), ...operands], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    });

    if (result.error) {
      process.stderr.write(
        result.error.code === "ENOENT"
          ? "gofmt isn't installed or isn't on PATH. Install Go from https://go.dev/doc/install.\n"
          : `gofmt didn't run: ${result.error.message}\n`,
      );

      return 1;
    }

    // gofmt lists the files it would change without failing, and fails only for a file it can't parse.
    unformatted.push(...result.stdout.split(/\r?\n/).filter(Boolean));
    failed ||= result.status !== 0;
  }

  if (unformatted.length > 0) {
    process.stdout.write(`${write ? "Formatted" : "Not formatted with gofmt"}:\n  ${unformatted.join("\n  ")}\n`);
  }

  return failed || (!write && unformatted.length > 0) ? 1 : 0;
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
  const write = process.argv[2] === "--write";

  // The pre-commit hook passes the staged files after `--`.
  const paths = process.argv.slice(write ? 3 : 2).filter((arg, index) => !(index === 0 && arg === "--"));

  process.exitCode = gofmt(collectFiles(paths.length > 0 ? paths : ["."], excluded), write);
}
