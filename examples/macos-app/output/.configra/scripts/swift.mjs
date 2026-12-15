#!/usr/bin/env node
// Managed by Configra. Change the exclusions in .configra/config.json.
//
// Runs Apple's swift-format or SwiftLint on the project's Swift files. Used by package scripts and the
// `pre-commit` hook:
//   node .configra/scripts/swift.mjs swift-format|swiftlint [--fix] [paths...]
// Without paths, it covers every Swift file in the project. Uses only Node.js built-ins, so it runs without Configra.

import { spawnSync } from "node:child_process";
import { batches, collectFiles, nodeSupported, pathArguments } from "./files.mjs";

/** The directories and files the checks skip. */
export const excluded = ["node_modules/", "vendor/", "build/", "dist/", ".configra/", ".cache/", "*.min.js", "*.min.css", ".build/", "DerivedData/", "*.xcodeproj/", "*.xcworkspace/", "*.xcassets/", "*.xcstrings", "*.entitlements", "Info.plist"];

/** The commands that check and fix files with each program, and what to do when it's missing or crashes. */
const programs = {
  "swift-format": {
    check: ["xcrun", "swift-format", "lint", "--strict", "--parallel"],
    fix: ["xcrun", "swift-format", "format", "--in-place", "--parallel"],
    missing: "swift-format needs macOS with Xcode 16 or later, or its Command Line Tools.",
  },
  swiftlint: {
    check: ["swiftlint", "lint", "--strict", "--quiet", "--force-exclude"],
    fix: ["swiftlint", "lint", "--fix", "--quiet", "--force-exclude"],
    missing: "SwiftLint isn't installed or isn't on PATH. Install it with `brew install swiftlint`.",
    crashed: "SwiftLint crashed. It needs Xcode itself, not only its Command Line Tools.",
  },
};

/**
 * Runs the program on the files and returns the exit code.
 */
export function runSwift(program, files, fix, run = spawnSync) {
  const { check, fix: fixer, missing, crashed } = programs[program];
  const [executable, ...args] = fix ? fixer : check;
  let status = 0;

  for (const batch of batches(files, [executable, ...args, ""].join(" ").length)) {
    const result = run(executable, [...args, ...batch], { stdio: "inherit" });

    if (result.error) {
      process.stderr.write(
        result.error.code === "ENOENT" ? `${missing}\n` : `${program} didn't run: ${result.error.message}\n`,
      );

      return 1;
    }

    if (result.signal && crashed) {
      process.stderr.write(`${crashed}\n`);

      return 1;
    }

    status ||= result.status ?? 1;
  }

  return status;
}

if (!nodeSupported(process.versions.node)) {
  process.stderr.write(`This check needs Node.js 24.15 or later, but ${process.version} is running.\n`);
  process.exit(1);
}

if (import.meta.main) {
  const [program, ...rest] = process.argv.slice(2);
  const fix = rest[0] === "--fix";
  const paths = pathArguments(fix ? rest.slice(1) : rest);

  process.exitCode = runSwift(
    program,
    collectFiles(paths, excluded, (path) => path.endsWith(".swift")),
    fix,
  );
}
