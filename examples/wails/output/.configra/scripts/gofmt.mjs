#!/usr/bin/env node
// Managed by Configra. Change the exclusions in .configra/config.json.
//
// Checks or fixes the formatting of Go files with gofmt. Used by package scripts and the `pre-commit` hook:
//   node .configra/scripts/gofmt.mjs [--write] [paths...]
// Without paths, it covers every Go file in the project. Like `go fmt`, it skips `testdata` and the directories
// Go ignores. Uses only Node.js built-ins, so it runs without Configra.

import { spawnSync } from "node:child_process";
import { batches, collectFiles, nodeSupported, pathArguments } from "./files.mjs";

/** The directories and files the checks skip. */
export const excluded = ["node_modules/", "vendor/", "build/", "dist/", ".configra/", ".cache/", "*.min.js", "*.min.css", "/frontend/wailsjs/", "/frontend/"];

/**
 * Returns whether gofmt covers a file: a Go file outside `testdata` and the paths Go ignores.
 */
export function isGoFile(path) {
  return path.endsWith(".go") && !path.split("/").some((name) => /^[._]/.test(name) || name === "testdata");
}

/**
 * Formats the files, or lists the ones that need it, and returns the exit code.
 */
export function gofmt(files, write, run = spawnSync) {
  const unformatted = [];
  let failed = false;

  for (const batch of batches(files, "gofmt -l -w ".length)) {
    const result = run("gofmt", ["-l", ...(write ? ["-w"] : []), ...batch], {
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

if (!nodeSupported(process.versions.node)) {
  process.stderr.write(`This check needs Node.js 24.15 or later, but ${process.version} is running.\n`);
  process.exit(1);
}

if (import.meta.main) {
  const write = process.argv[2] === "--write";
  const paths = pathArguments(process.argv.slice(write ? 3 : 2));

  process.exitCode = gofmt(collectFiles(paths, excluded, isGoFile), write);
}
