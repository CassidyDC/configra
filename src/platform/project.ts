/**
 * The one way Configra reads a project: files, directory listings, and ancestor directories. The disk
 * source reads the real filesystem, and the memory source serves a fixed set of files, so planner tests
 * don't need temporary directories.
 */

import { isUtf8 } from "node:buffer";
import { lstatSync, readdirSync, readFileSync, statSync, type Stats } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";

/**
 * What exists at one path, read without following a symbolic link.
 */
export interface SnapshotEntry {
  kind: "file" | "directory" | "symlink" | "missing" | "unreadable";
  content?: string;
  mode?: number;

  /** Whether the file isn't UTF-8 text, so writing its decoded content back would change it. */
  undecodable?: boolean;

  /** Why an unreadable file couldn't be read, such as a permission error. */
  error?: string;
}

/**
 * One entry of a directory listing.
 */
export interface DirectoryEntry {
  name: string;
  directory: boolean;
  symlink: boolean;
}

/**
 * Reads a project and the directories above it. Every path is absolute.
 */
export interface ProjectReader {
  /** What exists at a path, without following a symbolic link. */
  entry(absolute: string): SnapshotEntry;

  /** A directory's entries sorted by name, or an empty list when it can't be read. */
  list(absolute: string): DirectoryEntry[];

  /** A file's text, following symbolic links, or undefined when it can't be read. */
  readFile(absolute: string): string | undefined;

  /** Whether a path is a directory, following symbolic links. */
  isDirectory(absolute: string): boolean;

  /** The nearest directory at or above `start` that holds `name`, or undefined. */
  findUp(start: string, name: string): string | undefined;
}

/**
 * Walks from `start` to the filesystem root and returns the first directory where `found` holds.
 */
function walkUp(start: string, found: (directory: string) => boolean): string | undefined {
  let current = start;

  for (;;) {
    if (found(current)) {
      return current;
    }

    const parent = dirname(current);

    if (parent === current) {
      return undefined;
    }

    current = parent;
  }
}

/**
 * Reads one path from disk without following a symbolic link.
 */
function diskEntry(absolute: string): SnapshotEntry {
  let stats: Stats;

  try {
    stats = lstatSync(absolute);
  } catch {
    return { kind: "missing" };
  }

  if (stats.isSymbolicLink()) {
    return { kind: "symlink" };
  }

  if (stats.isDirectory()) {
    return { kind: "directory" };
  }

  try {
    const bytes = readFileSync(absolute);

    // UTF-16 text without a byte-order mark can pass as UTF-8, but it holds null bytes.
    const undecodable = !isUtf8(bytes) || bytes.includes(0);

    return {
      kind: "file",
      content: bytes.toString("utf8"),
      mode: stats.mode & 0o777,
      ...(undecodable ? { undecodable } : {}),
    };
  } catch (error) {
    return { kind: "unreadable", error: (error as NodeJS.ErrnoException).code ?? (error as Error).message };
  }
}

/** Reads the real filesystem. */
export const diskReader: ProjectReader = {
  entry: diskEntry,
  list: (absolute) => {
    try {
      return readdirSync(absolute, { withFileTypes: true })
        .map((dirent) => ({ name: dirent.name, directory: dirent.isDirectory(), symlink: dirent.isSymbolicLink() }))
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return [];
    }
  },
  readFile: (absolute) => {
    try {
      return readFileSync(absolute, "utf8");
    } catch {
      return undefined;
    }
  },
  isDirectory: (absolute) => {
    try {
      return statSync(absolute).isDirectory();
    } catch {
      return false;
    }
  },
  findUp: (start, name) => {
    return walkUp(start, (directory) => {
      try {
        lstatSync(join(directory, name));

        return true;
      } catch {
        return false;
      }
    });
  },
};

/**
 * Reads what another reader does, except the given files, which it reports as missing. Paths are absolute.
 */
export function withoutFiles(reader: ProjectReader, hidden: ReadonlySet<string>): ProjectReader {
  const entry = (absolute: string): SnapshotEntry =>
    hidden.has(absolute) ? { kind: "missing" } : reader.entry(absolute);

  return {
    entry,
    list: (absolute) => reader.list(absolute).filter(({ name }) => !hidden.has(join(absolute, name))),
    readFile: (absolute) => (hidden.has(absolute) ? undefined : reader.readFile(absolute)),
    isDirectory: (absolute) => reader.isDirectory(absolute),
    findUp: (start, name) => walkUp(start, (directory) => entry(join(directory, name)).kind !== "missing"),
  };
}

/**
 * Serves a fixed set of files from memory. Keys are absolute or relative to `root`, and a key ending in
 * `/` is an empty directory. Every directory above a key exists too.
 */
export function memoryReader(files: Record<string, string>, root = resolve("/project")): ProjectReader {
  const contents = new Map<string, string>();
  const directories = new Set<string>();

  for (const [key, content] of Object.entries(files)) {
    const absolute = resolve(root, key);

    if (key.endsWith("/")) {
      directories.add(absolute);
    } else {
      contents.set(absolute, content);
    }

    for (let parent = dirname(absolute); !directories.has(parent); parent = dirname(parent)) {
      directories.add(parent);

      if (dirname(parent) === parent) {
        break;
      }
    }
  }

  const entry = (absolute: string): SnapshotEntry => {
    const path = resolve(absolute);
    const content = contents.get(path);

    if (content !== undefined) {
      return { kind: "file", content, mode: 0o644 };
    }

    return directories.has(path) ? { kind: "directory" } : { kind: "missing" };
  };

  return {
    entry,
    list: (absolute) => {
      const prefix = `${resolve(absolute)}${sep}`.replace(`${sep}${sep}`, sep);
      const names = new Map<string, boolean>();

      for (const path of [...contents.keys(), ...directories]) {
        if (path.startsWith(prefix) && path.length > prefix.length) {
          const name = path.slice(prefix.length).split(sep)[0] as string;

          names.set(name, (names.get(name) ?? false) || directories.has(join(prefix, name)));
        }
      }

      return [...names]
        .map(([name, directory]) => ({ name, directory, symlink: false }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    readFile: (absolute) => contents.get(resolve(absolute)),
    isDirectory: (absolute) => directories.has(resolve(absolute)),
    findUp: (start, name) => walkUp(resolve(start), (directory) => entry(join(directory, name)).kind !== "missing"),
  };
}
