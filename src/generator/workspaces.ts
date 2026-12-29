/**
 * The npm workspaces a project registers in its root `package.json`. A workspace with a name of its own is
 * selected by that name, and npm installs its packages from the project root, which holds the lockfile.
 */

import type { Diagnostic } from "../contracts.js";
import { normalizeProjectPath } from "../platform/filesystem.js";
import { isWorkspaceMember, workspaceName, workspacePatterns } from "../platform/package-managers/npm.js";

/**
 * One registered workspace.
 */
export interface Workspace {
  /** The name npm registers it under. */
  name: string;

  /** Its directory, relative to the project root. */
  path: string;
}

/** A scoped package name, which can't be a project path because of its `@`. */
export const scopedName = /^@[a-z0-9~-][a-z0-9._~-]*\/[a-z0-9~-][a-z0-9._~-]*$/;

/**
 * Returns whether a workspace's name is only its folder's, as it is without a name in its `package.json`. Its path
 * then selects it as well as the name does.
 */
export function isFolderName({ name, path }: Workspace): boolean {
  return name === workspaceName(undefined, path);
}

/**
 * Lists the workspaces a root manifest registers: each of the given directories, and each directory one of
 * its `workspaces` patterns names outright, that matches the patterns and holds a manifest. `readManifest`
 * returns a directory's parsed `package.json`, or undefined when it has none.
 */
export function matchWorkspaces(
  rootManifest: unknown,
  directories: readonly string[],
  readManifest: (path: string) => unknown,
): Workspace[] {
  const patterns = workspacePatterns(rootManifest);

  if (patterns.length === 0) {
    return [];
  }

  // A pattern without wildcards names one directory, wherever it is.
  const named = patterns
    .filter((pattern) => !/[*?[\]{}!]/.test(pattern))
    .map((pattern) => normalizeProjectPath(pattern))
    .filter((path): path is string => path !== undefined && path !== ".");

  return [...new Set([...directories, ...named])]
    .filter((path) => isWorkspaceMember(path, patterns))
    .sort()
    .flatMap((path) => {
      const manifest = readManifest(path);

      return manifest === undefined ? [] : [{ name: workspaceName(manifest, path), path }];
    });
}

/**
 * What tells a workspace's name from a directory's path among the entries of `packages`.
 */
export interface EntryContext {
  /** The workspaces the root `package.json` registers. */
  workspaces: readonly Workspace[];

  /** The directory each saved entry stood for in the last finished run, which its state records. */
  earlier: ReadonlyMap<string, string>;

  /** Returns whether the project has something at a path that a selection can name. */
  isPath: (path: string) => boolean;
}

/**
 * Finds the directory each saved entry stood for in the last finished run, from the directories its state records.
 */
export function earlierDirectories(
  saved: readonly string[],
  recorded: ReadonlySet<string>,
  workspaces: readonly Workspace[],
): Map<string, string> {
  return new Map(
    saved.flatMap((entry): Array<[string, string]> => {
      const directory = recorded.has(entry)
        ? entry
        : workspaces.find(({ name, path }) => name === entry && recorded.has(path))?.path;

      return directory === undefined ? [] : [[entry, directory]];
    }),
  );
}

/**
 * Returns the workspace that an entry of `packages` names, or `directory` when it's the path of one. A saved entry
 * keeps meaning what an earlier run set up. Otherwise, a workspace's own name that's also a path in the project is
 * `unclear`, unless the workspace is selected by its path as well. `path` is the entry as the filesystem spells it.
 */
export function readEntry(
  entry: string,
  path: string,
  selected: ReadonlySet<string>,
  { workspaces, earlier, isPath }: EntryContext,
): Workspace | "directory" | "unclear" {
  const named = workspaces.find((workspace) => workspace.name === entry && workspace.path !== path);

  if (named === undefined) {
    return "directory";
  }

  const before = earlier.get(entry);

  if (scopedName.test(entry) || (before !== path && !isPath(path))) {
    return named;
  }

  if (before === path || isFolderName(named) || selected.has(named.path)) {
    return "directory";
  }

  return before === named.path ? named : "unclear";
}

/**
 * Returns the settings saved for each package under the name or path that the selection now uses for it, so a
 * package keeps them when its selection changes from the path to the name or back.
 */
export function keyedBySelection<T>(
  record: Record<string, T>,
  saved: readonly string[],
  selected: readonly string[],
  context: EntryContext,
): Record<string, T> {
  /** Returns the directory an entry means among others, or the workspace's when that's unclear. */
  const directoryOf = (entry: string, entries: readonly string[]) => {
    const meaning = readEntry(entry, entry, new Set(entries), context);

    return meaning === "unclear"
      ? context.workspaces.find(({ name }) => name === entry)?.path
      : meaning === "directory"
        ? (normalizeProjectPath(entry) ?? entry)
        : meaning.path;
  };
  const keys = new Map(selected.map((entry) => [directoryOf(entry, selected), entry]));

  return Object.fromEntries(
    Object.entries(record).flatMap(([key, value]) => {
      const current = selected.includes(key) && !saved.includes(key) ? key : (keys.get(directoryOf(key, saved)) ?? key);

      // Settings already saved under the selected key win.
      return current !== key && Object.hasOwn(record, current) ? [] : [[current, value]];
    }),
  );
}

/**
 * Reports each name that more than one workspace registers, which npm refuses to install.
 */
export function duplicateWorkspaces(workspaces: readonly Workspace[]): Diagnostic[] {
  const paths = new Map<string, string[]>();

  for (const workspace of workspaces) {
    paths.set(workspace.name, [...(paths.get(workspace.name) ?? []), workspace.path]);
  }

  return [...paths]
    .filter(([, directories]) => directories.length > 1)
    .map(([name, directories]) => ({
      code: "SELECTION_WORKSPACE_DUPLICATE" as const,
      severity: "error" as const,
      path: directories[0] as string,
      message: `The npm workspaces at ${directories.join(" and ")} are both named ${JSON.stringify(name)}, so npm can't install the project and Configra can't tell them apart. Give each one its own name in its package.json.`,
    }));
}
