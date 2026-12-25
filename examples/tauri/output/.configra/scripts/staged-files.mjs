#!/usr/bin/env node
// Managed by Configra.
//
// Runs an npm tool that reads its arguments as globs on exactly the files it's given, so it doesn't skip a path such
// as `app/(shop)/[id]/notes.md`. Used by the `pre-commit` hook:
//   node .configra/scripts/staged-files.mjs <cspell|markdownlint-cli2|tombi> [options...] -- <files...>
// Uses only Node.js built-ins, so it runs without Configra.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** How each tool takes the path of a file instead of a glob. */
const literal = {
  cspell: (file) => `--file=${file}`,
  "markdownlint-cli2": (file) => `:${file}`,

  // Tombi reads only a path with one of these four characters as a glob, and has no form for an exact path.
  tombi: (file) => (/[*?[\]]/.test(file) ? file.replaceAll(/^-|[\\!*?[\]{}]/g, "\\$&") : file.replace(/^-/, "./-")),
};

/**
 * Leaves out the files that the project's `.gitignore` files match, which `git add --force` can still stage.
 * Without Git or a repository, it returns every file.
 */
export function withoutIgnored(files, cwd = process.cwd()) {
  const { stdout } = spawnSync("git", ["-c", "core.excludesFile=", "check-ignore", "--no-index", "-z", "--stdin"], {
    cwd,
    encoding: "utf8",
    input: files.join("\0"),

    // In a linked worktree, Git gives a hook this variable, and then takes the current directory for the top one.
    env: { ...process.env, GIT_DIR: undefined },
  });
  const ignored = new Set((stdout ?? "").split("\0"));

  return files.filter((file) => !ignored.has(file));
}

/**
 * Returns the tool's arguments: its options, and each file after `--` as a path.
 */
export function literalArguments(tool, args) {
  const separator = args.indexOf("--");

  return separator === -1
    ? args
    : [...args.slice(0, separator), ...args.slice(separator + 1).map((file) => literal[tool](file))];
}

/**
 * Finds the script an installed package runs as its command, in the directory or the nearest one above it, where
 * npm installs a workspace's packages.
 */
export function findCommand(tool, start = process.cwd()) {
  for (let directory = start; ; directory = dirname(directory)) {
    const location = join(directory, "node_modules", tool);

    try {
      const { bin } = JSON.parse(readFileSync(join(location, "package.json"), "utf8"));

      return join(location, typeof bin === "string" ? bin : bin[tool]);
    } catch {
      if (dirname(directory) === directory) {
        return undefined;
      }
    }
  }
}

/**
 * Runs the tool on the files and returns the exit code.
 */
export function runTool(tool, args) {
  if (!Object.hasOwn(literal, tool)) {
    process.stderr.write(`This helper runs ${Object.keys(literal).join(", ")}, not ${tool}.\n`);

    return 1;
  }

  const command = findCommand(tool);

  if (command === undefined) {
    process.stderr.write(`${tool} isn't installed. Run \`npm install\` to install it.\n`);

    return 1;
  }

  const separator = args.indexOf("--");
  let covered = args;

  // markdownlint-cli2 applies its `gitignore` option to globs, but not to an exact path.
  if (tool === "markdownlint-cli2" && separator !== -1) {
    const files = withoutIgnored(args.slice(separator + 1));

    if (files.length === 0) {
      return 0;
    }

    covered = [...args.slice(0, separator + 1), ...files];
  }

  const result = spawnSync(process.execPath, [command, ...literalArguments(tool, covered)], { stdio: "inherit" });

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
  const [tool = "", ...args] = process.argv.slice(2);

  process.exitCode = runTool(tool, args);
}
