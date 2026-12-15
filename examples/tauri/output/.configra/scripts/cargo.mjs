#!/usr/bin/env node
// Managed by Configra.
//
// Runs Cargo in a directory of the project the same way in every shell. Used by package scripts and Git hooks:
//   node .configra/scripts/cargo.mjs <directory> <command> [args...]
// Cargo and rustup read `.cargo/config.toml` and `rust-toolchain.toml` from the directory they run in. Uses only
// Node.js built-ins, so it runs without Configra.

import { spawnSync } from "node:child_process";

/**
 * Runs Cargo and returns its exit code.
 */
export function cargo([directory, ...args], run = spawnSync) {
  const result = run("cargo", args, { cwd: directory, stdio: "inherit" });

  if (result.error) {
    process.stderr.write(
      result.error.code === "ENOENT"
        ? `Cargo isn't installed or isn't on PATH, or ${directory} doesn't exist. Install Rust from https://rust-lang.org/tools/install.\n`
        : `Cargo didn't run: ${result.error.message}\n`,
    );
  }

  return result.status ?? 1;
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
  process.exitCode = cargo(process.argv.slice(2));
}
