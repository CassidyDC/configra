/**
 * Exclusions: the directories and files every generated check skips. One place validates the entries a
 * user saves and translates them, with the nested repositories, into each tool's ignore syntax.
 *
 * Entries are kept in `.gitignore` syntax. A directory name such as `build/` matches at any depth, a
 * directory path such as `/docs/api/` is anchored to the project root, and a file-name glob such as
 * `*.min.js` matches file names at any depth.
 */

/** Directories and files every generated check skips unless the selections remove them. */
export const defaultExclusions = [
  "node_modules/",
  "vendor/",
  "build/",
  "dist/",
  ".configra/",
  ".cache/",
  "*.min.js",
  "*.min.css",
];

/** The directories Python's environments and caches add, which the Python tools add to the defaults. */
export const pythonExclusions = [".venv/", "venv/", "__pycache__/"];

/** The directory Cargo builds into, which the Rust tools add to the defaults. */
export const rustExclusions = ["target/"];

/**
 * What Xcode and Swift packages build into, and the files Xcode writes and formats itself, which the Swift tools
 * add to the defaults. A saved exclusion can't hold a directory glob such as `*.xcodeproj/`.
 */
export const swiftExclusions = [
  ".build/",
  "DerivedData/",
  "*.xcodeproj/",
  "*.xcworkspace/",
  "*.xcassets/",
  "*.xcstrings",
  "*.entitlements",
  "Info.plist",
];

/** Characters a path segment may hold. A file-name glob may also hold `*`. */
const segmentCharacters = /^[\p{L}\p{N} ._-]+$/u;

/**
 * Explains why a saved exclusion isn't one of the three supported forms, or returns undefined when it is.
 */
export function exclusionProblem(entry: string): string | undefined {
  const forms =
    "Use a directory name such as `build/`, a directory path such as `docs/api/`, or a file-name glob such as `*.min.js`.";

  if (entry.trim() === "") {
    return `An exclusion can't be empty. ${forms}`;
  }

  if (/[\r\n]/.test(entry)) {
    return `An exclusion can't contain a line break. ${forms}`;
  }

  if (entry.startsWith("/")) {
    return `Write ${JSON.stringify(entry)} without the leading "/": directory paths are already relative to the project root.`;
  }

  if (entry.startsWith("!")) {
    return `Exclusions can't be negated with "!". Remove the default it would undo with \`exclusions.remove\` instead.`;
  }

  if (entry.includes("**")) {
    return `"**" isn't supported. ${forms}`;
  }

  if (entry.endsWith("/")) {
    const segments = entry.slice(0, -1).split("/");
    const valid = segments.every(
      (segment) => segment !== "." && segment !== ".." && segmentCharacters.test(segment) && segment.trim() !== "",
    );

    return valid
      ? undefined
      : `${JSON.stringify(entry)} isn't a directory path made of letters, digits, spaces, ".", "_", and "-". ${forms}`;
  }

  if (entry.includes("/")) {
    return `A file-name glob can't contain "/". ${forms}`;
  }

  const name = entry.replaceAll("*", "x");

  return segmentCharacters.test(name) && name.trim() === name
    ? undefined
    : `${JSON.stringify(entry)} may hold only letters, digits, spaces, ".", "_", "-", and "*". ${forms}`;
}

/**
 * Turns a valid saved exclusion into its stored form, anchoring a directory path to the project root.
 */
export function userExclusion(entry: string): string {
  return entry.endsWith("/") && entry.slice(0, -1).includes("/") ? `/${entry}` : entry;
}

/**
 * Turns a nested repository's path into an exclusion anchored to the project root.
 */
export function repositoryExclusion(path: string): string {
  return `/${path}/`;
}

/**
 * Translates exclusions to the globs ESLint, markdownlint, Stylelint, and Lefthook match against
 * project-relative paths, such as `**\/build/**` and `docs/api/**`.
 */
export function ignoreGlobs(entries: readonly string[]): string[] {
  return entries.map((entry) => {
    if (entry.startsWith("/")) {
      return `${entry.slice(1)}**`;
    }

    return entry.endsWith("/") ? `**/${entry}**` : `**/${entry}`;
  });
}

/**
 * Translates the excluded directories to the patterns a `tsconfig.json` excludes, such as `**\/build` and
 * `docs/api`. File-name globs are left out, because the type check reads only TypeScript files.
 */
export function tsconfigExcludes(entries: readonly string[]): string[] {
  return entries
    .filter((entry) => entry.endsWith("/"))
    .map((entry) => (entry.startsWith("/") ? entry.slice(1, -1) : `**/${entry.slice(0, -1)}`));
}

/**
 * Translates exclusions to one regular expression mypy matches against project-relative paths. A file-name
 * glob for another language's files is left out.
 */
export function pathPattern(entries: readonly string[]): string {
  const escape = (text: string) => text.replaceAll(/[.+?^${}()|[\]\\]/g, "\\$&");
  const glob = (text: string) => escape(text).replaceAll("*", "[^/]*");
  const names = entries.filter((entry) => /^[^/].*\/$/.test(entry)).map((entry) => glob(entry.slice(0, -1)));
  const paths = entries.filter((entry) => entry.startsWith("/")).map((entry) => `^${escape(entry.slice(1))}`);
  const files = entries
    .filter((entry) => !entry.endsWith("/") && !/\.(?!pyi?$)[\p{L}\p{N}]+$/u.test(entry))
    .map((entry) => `(^|/)${glob(entry)}$`);

  return [...(names.length > 0 ? [`(^|/)(${names.join("|")})/`] : []), ...paths, ...files].join("|");
}

/**
 * Translates exclusions to the `*` patterns PHP_CodeSniffer and PHPStan match against absolute paths.
 * Those tools can't anchor a pattern to the project root, so a directory path matches at any depth. Every
 * pattern holds a `*`, so PHPStan reads it as a pattern instead of a path that must exist.
 */
export function phpPatterns(entries: readonly string[]): string[] {
  return entries.map((entry) => (entry.endsWith("/") ? `*/${entry.replace(/^\//, "")}*` : `*/${entry}`));
}
