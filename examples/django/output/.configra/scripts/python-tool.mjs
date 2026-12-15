#!/usr/bin/env node
// Managed by Configra.
//
// Runs a Python tool in the project's virtual environment the same way on every platform. Used by package
// scripts and Git hooks:
//   node .configra/scripts/python-tool.mjs <module|script.py> [args...]
// It runs the environment's own interpreter, so it works without activating the environment, whether uv or
// pip filled it. Uses only Node.js built-ins, so it runs without Configra.

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** The virtual environments to look for in the project, in order. */
export const environments = [".venv", "venv"];

/** How to install the tools, for the message when one is missing. */
export const installHint = "Create it with `python3 -m venv .venv` if it's missing, and run `python -m pip install -r requirements.txt -r requirements-dev.txt` first.";

/**
 * Returns the interpreter of the project's virtual environment, or undefined. A directory without one uses
 * the environment of a directory above it, up to the repository's root, and then the activated one.
 */
export function findPython(
  root = process.cwd(),
  { activated = process.env.VIRTUAL_ENV, platform = process.platform } = {},
) {
  const python = (environment) =>
    join(environment, ...(platform === "win32" ? ["Scripts", "python.exe"] : ["bin", "python"]));

  for (let current = resolve(root); ; current = dirname(current)) {
    const found = environments.map((name) => python(resolve(current, name))).find((path) => existsSync(path));

    if (found !== undefined) {
      return found;
    }

    if (existsSync(join(current, ".git")) || dirname(current) === current) {
      break;
    }
  }

  return activated && existsSync(python(activated)) ? python(activated) : undefined;
}

/**
 * Maps a tool's exit code to the check's result. mypy exits with 2 when the project has no Python files.
 */
export function exitCode(tool, status, output) {
  return tool === "mypy" && status === 2 && output.includes("There are no .py[i] files in directory")
    ? 0
    : (status ?? 1);
}

/**
 * Runs the tool and returns the exit code.
 */
export function runTool(tool, args) {
  const python = findPython();

  if (python === undefined) {
    process.stderr.write(
      `The project has no Python virtual environment in ${environments.join(" or ")}, and none is activated. ${installHint}\n`,
    );

    return 1;
  }

  const isScript = tool.endsWith(".py");

  // mypy's output is captured so a project without Python files can be recognized; the others stream.
  const capture = tool === "mypy";

  const result = spawnSync(python, [...(isScript ? [] : ["-m"]), tool, ...args], {
    encoding: "utf8",
    stdio: capture ? ["inherit", "pipe", "pipe"] : "inherit",
  });

  if (result.error) {
    process.stderr.write(`Python couldn't start: ${result.error.message}\n`);

    return 1;
  }

  const code = exitCode(tool, result.status, capture ? `${result.stdout}${result.stderr}` : "");

  if (capture && (code !== 0 || result.status === 0)) {
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr);
  }

  if (code !== 0 && !isScript) {
    const find = `import importlib.util, sys; sys.exit(importlib.util.find_spec("${tool}") is None)`;

    if (spawnSync(python, ["-c", find]).status === 1) {
      process.stderr.write(`${tool} isn't installed in ${dirname(dirname(python))}. ${installHint}\n`);
    }
  }

  return code;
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
