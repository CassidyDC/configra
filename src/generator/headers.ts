/**
 * WordPress plugin and theme headers, read without executing anything.
 */

import type { Snapshot } from "../platform/filesystem.js";

/** The saved path of a plugin or theme that is the project root. */
export const rootPackagePath = ".";

/**
 * Header fields Configra reads from a plugin's main file or a theme's `style.css`.
 */
export interface PackageHeaders {
  requiresPhp?: string;
  requiresWordPress?: string;
  textDomain?: string;
}

const headerFields: Record<keyof PackageHeaders, string> = {
  requiresPhp: "Requires PHP",
  requiresWordPress: "Requires at least",
  textDomain: "Text Domain",
};

/**
 * Reads header fields from the start of a file, the way WordPress's `get_file_data` does.
 */
export function parseHeaders(text: string): PackageHeaders & { name?: string } {
  const head = text.slice(0, 8192).replaceAll("\r", "\n");

  const read = (field: string) => {
    const match = new RegExp(`^[ \\t/*#@]*${field}:(.*)$`, "mi").exec(head);
    const value = match?.[1]?.replace(/\s*(?:\*\/|\?>).*$/, "").trim();

    return value ? value : undefined;
  };

  const headers: PackageHeaders & { name?: string } = {};

  for (const [key, field] of Object.entries(headerFields) as Array<[keyof PackageHeaders, string]>) {
    const value = read(field);

    if (value !== undefined) {
      headers[key] = value;
    }
  }

  const name = read("Plugin Name") ?? read("Theme Name");

  if (name !== undefined) {
    headers.name = name;
  }

  return headers;
}

/**
 * Reads a selected plugin, theme, or single-file must-use plugin's headers without executing anything.
 */
export function readPackageHeaders(snapshot: Snapshot, path: string): PackageHeaders {
  if (path.endsWith(".php")) {
    return parseHeaders(snapshot.read(path) ?? "");
  }

  const within = (name: string) => (path === rootPackagePath ? name : `${path}/${name}`);
  const style = snapshot.read(within("style.css"));

  if (style !== undefined && parseHeaders(style).name !== undefined) {
    return parseHeaders(style);
  }

  for (const entry of snapshot.list(path)) {
    if (entry.directory || entry.symlink || !entry.name.endsWith(".php")) {
      continue;
    }

    const headers = parseHeaders(snapshot.read(within(entry.name)) ?? "");

    if (headers.name !== undefined) {
      return headers;
    }
  }

  return {};
}

/**
 * Detects a single plugin or theme at the project root: a root PHP file with a plugin header, or a
 * `style.css` with a theme header.
 */
export function detectRootPackage(snapshot: Snapshot): "plugin" | "theme" | undefined {
  for (const entry of snapshot.list(rootPackagePath)) {
    if (entry.directory || entry.symlink || !entry.name.endsWith(".php")) {
      continue;
    }

    if (/^[ \t/*#@]*Plugin Name:/im.test((snapshot.read(entry.name) ?? "").slice(0, 8192))) {
      return "plugin";
    }
  }

  return /^[ \t/*#@]*Theme Name:/im.test((snapshot.read("style.css") ?? "").slice(0, 8192)) ? "theme" : undefined;
}
