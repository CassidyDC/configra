/**
 * The npm workspaces a project registers in its root `package.json`. A workspace is selected by the name
 * npm registers it under, and npm installs its packages from the project root, which holds the lockfile.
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
