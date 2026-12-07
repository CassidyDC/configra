import { join } from "node:path";
import type { CommandSpec } from "../../contracts.js";
import { normalizeProjectPath } from "../filesystem.js";
import { diskReader, type ProjectReader } from "../project.js";
import { parseJson } from "../json.js";

/**
 * Composer's vendor and bin directories, as project-relative POSIX paths.
 */
export interface ComposerDirectories {
  vendor: string;
  bin: string;

  /** The `config` keys whose value isn't a directory inside the project, which Configra can't use. */
  unsupported: string[];
}

/**
 * Resolves Composer's directories from composer.json's parsed contents, honoring `config.vendor-dir` and
 * `config.bin-dir`. A value outside the project is listed as unsupported, and the default is used.
 */
export function composerDirectories(manifest: unknown): ComposerDirectories {
  const config =
    manifest && typeof manifest === "object" && !Array.isArray(manifest)
      ? ((manifest as { config?: unknown }).config ?? {})
      : {};
  const settings = config && typeof config === "object" ? (config as Record<string, unknown>) : {};
  const unsupported: string[] = [];

  const read = (key: string): string | undefined => {
    const value = settings[key];

    if (value === undefined) {
      return undefined;
    }

    const path = typeof value === "string" ? normalizeProjectPath(value) : undefined;

    if (path === undefined || path === ".") {
      unsupported.push(key);

      return undefined;
    }

    return path;
  };

  const vendor = read("vendor-dir") ?? "vendor";
  const bin = read("bin-dir") ?? `${vendor}/bin`;

  return { vendor, bin, unsupported };
}

/**
 * Reads Composer's directories from the project's composer.json on disk.
 */
export function projectComposerDirectories(root: string, reader: ProjectReader = diskReader): ComposerDirectories {
  try {
    return composerDirectories(parseJson(reader.readFile(join(root, "composer.json")) ?? "null"));
  } catch {
    return composerDirectories(undefined);
  }
}

/** Flags every Configra-driven Composer run uses: no project scripts and no prompts. */
const commonFlags = ["--no-scripts", "--no-interaction", "--no-progress"];

/** Installs the locked versions without resolving anything, for a lockfile that already matches. */
export const composerInstallFromLock: CommandSpec = { executable: "composer", args: ["install", ...commonFlags] };

/**
 * Returns whether Composer records every named package as installed in the project's vendor directory.
 */
export function composerPackagesInstalled(
  root: string,
  names: readonly string[],
  reader: ProjectReader = diskReader,
): boolean {
  const { vendor } = projectComposerDirectories(root, reader);

  const text = reader.readFile(join(root, vendor, "composer", "installed.json"));

  if (text === undefined) {
    return false;
  }

  try {
    const installed = parseJson(text) as {
      packages?: Array<{ name?: unknown }>;
    };
    const found = new Set((installed.packages ?? []).map((entry) => entry.name));

    return names.every((name) => found.has(name));
  } catch {
    return false;
  }
}

/**
 * Returns the Composer command that reconciles the managed packages. With a lockfile, it runs a partial
 * update of only those packages with `--minimal-changes`, so unrelated locked versions stay put and a
 * retry still syncs a lockfile that an earlier failed or generate-only run left behind. Without a
 * lockfile, nothing locked can change, so it resolves everything.
 */
export function composerInstall(
  hasLockfile: boolean,
  packages: readonly string[],
  { plugins = true }: { plugins?: boolean } = {},
): CommandSpec {
  const flags = plugins ? commonFlags : [...commonFlags, "--no-plugins"];

  if (!hasLockfile) {
    return { executable: "composer", args: ["update", ...flags] };
  }

  return {
    executable: "composer",
    args: ["update", ...[...packages].sort(), "--with-dependencies", "--minimal-changes", ...flags],
  };
}
