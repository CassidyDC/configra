// Managed by Configra.
//
// Finds the files that the other helpers here pass to a program that can't skip excluded files itself. Uses only
// Node.js built-ins, so it runs without Configra.

import { lstatSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

/** Command-line length to stay under. Windows limits a command line to 32,767 characters. */
const maxCommandLength = process.platform === "win32" ? 30_000 : 100_000;

/**
 * Returns whether a project-relative path matches an exclusion: a directory path anchored to the root,
 * such as `/docs/api/`, a directory name such as `build/` or `*.xcodeproj/`, or a file-name glob such as
 * `*.min.js`.
 */
export function isExcluded(path, entries) {
  const segments = path.split("/");
  const pattern = (glob) => new RegExp(`^${glob.replaceAll(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", "[^/]*")}$`);

  return entries.some((entry) => {
    if (entry.startsWith("/")) {
      return `${path}/`.startsWith(entry.slice(1));
    }

    if (entry.endsWith("/")) {
      const directory = pattern(entry.slice(0, -1));

      return segments.slice(0, -1).some((segment) => directory.test(segment));
    }

    return pattern(entry).test(segments.at(-1) ?? "");
  });
}

/**
 * Lists the files under the given files and directories whose project-relative path passes `covers`, skipping
 * the excluded ones. A staged file that no longer exists is left out, and so is a symbolic link, which can lead
 * out of the project.
 */
export function collectFiles(paths, entries, covers, root = process.cwd()) {
  const files = [];

  const visit = (absolute) => {
    const path = relative(root, absolute).split(sep).join("/") || ".";
    const stats = path === "." ? statSync(absolute) : lstatSync(absolute, { throwIfNoEntry: false });

    if (stats === undefined || stats.isSymbolicLink()) {
      return;
    }

    if (path !== "." && isExcluded(stats.isDirectory() ? `${path}/x` : path, entries)) {
      return;
    }

    if (stats.isDirectory()) {
      for (const name of readdirSync(absolute).sort()) {
        visit(join(absolute, name));
      }
    } else if (covers(path)) {
      files.push(path);
    }
  };

  for (const path of paths) {
    visit(join(root, path));
  }

  return [...new Set(files)];
}

/**
 * Splits files into batches whose command lines stay under the limit. A file whose name starts with "-" gets
 * a "./" prefix, so no program reads it as an option.
 */
export function batches(files, baseLength, limit = maxCommandLength) {
  const result = [];
  let length = Infinity;

  for (const file of files) {
    // Quotes and a space, plus the "./" a name starting with "-" gets.
    const cost = file.length + 5;

    if (length + cost > limit) {
      result.push([]);
      length = baseLength;
    }

    result.at(-1).push(file.startsWith("-") ? `./${file}` : file);
    length += cost;
  }

  return result;
}

/**
 * Returns whether a Node.js version meets the generated checks' minimum, 24.15. Older releases may lack
 * `import.meta.main`, which would leave this script silently unrun.
 */
export function nodeSupported(version) {
  const [major = 0, minor = 0] = version.split(".").map(Number);

  return major > 24 || (major === 24 && minor >= 15);
}

/**
 * Reads a helper's arguments: the paths to check after an optional `--`, which the pre-commit hook puts before
 * the staged files, or the whole project.
 */
export function pathArguments(args) {
  const paths = args[0] === "--" ? args.slice(1) : args;

  return paths.length > 0 ? paths : ["."];
}
