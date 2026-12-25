/**
 * Paths, package names, and minimum versions shared across the CLI, generator, and components.
 */

import semver from "semver";

/** The npm package name. */
export const packageName = "@cassidydc/configra";

/** The directory that holds Configra's own files in a project. */
export const configraDirectory = ".configra";

/** The saved selections, the file a project edits. */
export const configPath = `${configraDirectory}/config.json`;

/** The ownership state for Configra's files, lines, and fields. */
export const statePath = `${configraDirectory}/state.json`;

/** Where run files live in a project outside a Git repository. */
export const runDirectory = `${configraDirectory}/tmp`;

/** The lowest versions the generated checks and their installs support. */
export const minimums = {
  node: "24.15.0",
  npm: "11.0.0",
  php: "7.4.0",
  composer: "2.7.0",
  python: "3.11.0",
  uv: "0.8.0",
  git: "2.0.0",
} as const;

/**
 * Returns the highest of the given versions, such as `8.3` or `24.15.0`, as it's written.
 */
export function highestVersion(versions: readonly [string, ...string[]]): string {
  const order = (version: string) => semver.coerce(version) ?? "0.0.0";

  return versions.reduce((highest, version) => (semver.gt(order(version), order(highest)) ? version : highest));
}

/** The `engines.node` range a new `package.json` declares. */
export const nodeEngineRange = ">=24.15";

/** The virtual environment directories the Python checks and installs look for. */
export const environmentNames = [".venv", "venv"];

/**
 * The command that installs a `uv` project's packages. It leaves the packages it doesn't know and the
 * project itself alone, so it never runs the project's own build.
 */
export const uvSync = { executable: "uv", args: ["sync", "--inexact", "--no-install-project"] };

/** The directory that holds a Tauri app's Rust code and configuration. */
export const tauriDirectory = "src-tauri";

/** The Composer plugin that registers PHP_CodeSniffer standards, which needs explicit permission to run. */
export const composerInstallerPlugin = "dealerdirect/phpcodesniffer-composer-installer";

/**
 * Returns the URL of a published schema for a Configra release.
 */
export function schemaUrlFor(file: string, version: string): string {
  return `https://unpkg.com/${packageName}@${version}/dist/schemas/${file}`;
}
