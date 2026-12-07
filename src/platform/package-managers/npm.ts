import { dirname, join, matchesGlob, relative, sep } from "node:path";
import type { CommandSpec } from "../../contracts.js";
import { diskReader, type ProjectReader } from "../project.js";
import { parseJson } from "../json.js";

/**
 * The install command Configra runs. Lifecycle scripts stay off so Lefthook's postinstall can't activate
 * hooks, and the audit and funding notices stay out of the output.
 */
export const npmInstall: CommandSpec = {
  executable: "npm",
  args: ["install", "--ignore-scripts", "--no-audit", "--no-fund"],
};

/**
 * Returns the workspace patterns a manifest declares, in either the array or the object form.
 */
export function workspacePatterns(manifest: unknown): string[] {
  if (!manifest || typeof manifest !== "object") {
    return [];
  }

  const workspaces = (manifest as { workspaces?: unknown }).workspaces;
  const patterns = Array.isArray(workspaces)
    ? workspaces
    : (workspaces as { packages?: unknown } | undefined)?.packages;

  return Array.isArray(patterns) ? patterns.filter((pattern): pattern is string => typeof pattern === "string") : [];
}

/**
 * Returns whether a path is a workspace member. As npm does, the patterns apply in order: a match adds
 * the path, and a match of a pattern that starts with `!` removes it again.
 */
export function isWorkspaceMember(member: string, patterns: readonly string[]): boolean {
  let included = false;

  for (const pattern of patterns) {
    const bangs = /^!*/.exec(pattern)?.[0].length ?? 0;
    const glob = pattern.slice(bangs).replace(/^\.\//, "").replace(/\/+$/, "");

    if (matchesGlob(member, glob)) {
      included = bangs % 2 === 0;
    }
  }

  return included;
}

/**
 * Returns the name npm registers a workspace under: the name in its manifest, or one made from its folder
 * and a parent folder that starts with `@`, as npm does for a manifest without a name.
 */
export function workspaceName(manifest: unknown, path: string): string {
  const name = (manifest as { name?: unknown } | undefined)?.name;

  if (typeof name === "string" && name !== "") {
    return name;
  }

  const segments = path.split("/");
  const folder = segments.at(-1) ?? path;
  const scope = segments.at(-2);

  return scope?.startsWith("@") ? `${scope}/${folder}` : folder;
}

/**
 * Returns the root of an enclosing npm workspace that lists `root` as a member, where `npm install` would
 * run instead, or undefined when npm installs in `root` itself.
 */
export function enclosingWorkspaceRoot(root: string, reader: ProjectReader = diskReader): string | undefined {
  let current = dirname(root);

  for (;;) {
    const manifest = reader.readFile(join(current, "package.json"));

    if (manifest !== undefined) {
      try {
        const member = relative(current, root).split(sep).join("/");
        const patterns = workspacePatterns(parseJson(manifest));

        if (isWorkspaceMember(member, patterns)) {
          return current;
        }
      } catch {
        // An unreadable manifest declares no workspaces.
      }
    }

    const parent = dirname(current);

    if (parent === current) {
      return undefined;
    }

    current = parent;
  }
}

/**
 * Returns the path of a project's installed binary, such as `node_modules/.bin/lefthook`.
 */
export function installedBinary(root: string, name: string, reader: ProjectReader = diskReader): string | undefined {
  const candidates = process.platform === "win32" ? [`${name}.cmd`, `${name}.exe`, name] : [name];

  for (const candidate of candidates) {
    const path = join(root, "node_modules", ".bin", candidate);

    if (reader.entry(path).kind !== "missing") {
      return path;
    }
  }

  return undefined;
}
