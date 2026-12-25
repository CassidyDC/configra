#!/usr/bin/env node
// Managed by Configra.
//
// Runs an npm tool that reads its arguments as globs on exactly the files it's given, so it doesn't skip a path such
// as `app/(shop)/[id]/notes.md`. Used by the `pre-commit` hook:
//   node .configra/scripts/staged-files.mjs <cspell|markdownlint-cli2|tombi> [options...] -- <files...>
// Uses only Node.js built-ins, so it runs without Configra.

import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, posix, relative, sep } from "node:path";

/**
 * Escapes a character that has a meaning in markdownlint-cli2's globs. It keeps a backslash only before some of them,
 * and reads one before any other as a Windows path separator.
 */
function markdownlintEscape(character) {
  if (character === "!") {
    return "?";
  }

  return "{}|".includes(character) ? `[${character}]` : `\\${character}`;
}

/** How each tool takes the path of a file instead of a glob. */
const literal = {
  cspell: (file) => `--file=${file}`,

  // markdownlint-cli2 takes an exact path after ":", but then ignores its own `gitignore` option. Lefthook already puts
  // "./" before a file in a command with its own root, and a glob with it twice matches nothing.
  "markdownlint-cli2": (file) =>
    `./${file.replace(/^\.\//, "").replaceAll(/[$()*+?[\]^{}|]|!(?=\()/g, (character) => markdownlintEscape(character))}`,

  // Tombi reads only a path with one of these four characters as a glob, and has no form for an exact path.
  tombi: (file) => (/[*?[\]]/.test(file) ? file.replaceAll(/^-|[\\!*?[\]{}]/g, "\\$&") : file.replace(/^-/, "./-")),
};

/**
 * Returns a file's path as the file system spells it, which a glob has to match. macOS may store accents in another
 * form than Git lists, and a renamed file in its old case.
 */
function storedPath(file, cwd) {
  const folded = (path) => path.normalize().toLowerCase();

  try {
    const stored = relative(realpathSync.native(cwd), realpathSync.native(join(cwd, file))).replaceAll(sep, "/");

    // The real path of a symbolic link is another file's.
    return folded(stored) === folded(posix.normalize(file)) ? stored : file;
  } catch {
    return file;
  }
}

/**
 * Returns the tool's arguments: its options, and each file after `--` as a path.
 */
export function literalArguments(tool, args, cwd = process.cwd()) {
  const separator = args.indexOf("--");

  return separator === -1
    ? args
    : [...args.slice(0, separator), ...args.slice(separator + 1).map((file) => literal[tool](storedPath(file, cwd)))];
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

  const result = spawnSync(process.execPath, [command, ...literalArguments(tool, args)], { stdio: "inherit" });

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
