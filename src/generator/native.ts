/**
 * What a directory says about its Go and Rust code: its module and crate, and the Tauri or Wails app around
 * them. Everything comes from committed files, and nothing runs `go`, `cargo`, or a framework's own command.
 */

import { posix } from "node:path";
import { tauriDirectory } from "../constants.js";
import type { JsonValue, NativeSettings, PresetId, WailsSettings } from "../contracts.js";
import { normalizeProjectPath, unsupportedPathCharacter, type Snapshot } from "../platform/filesystem.js";
import { readJson } from "../platform/json.js";
import { getAt } from "./edits.js";

/** The files Tauri reads an app's configuration from. */
const tauriConfigs = ["tauri.conf.json", "tauri.conf.json5", "Tauri.toml"].map((name) => `${tauriDirectory}/${name}`);

/**
 * Returns a path from a framework's configuration, relative to the project, or undefined for one that isn't
 * a directory inside it or that the generated ignore rules can't hold.
 */
function insidePath(base: string, value: unknown): string | undefined {
  const path = typeof value === "string" ? normalizeProjectPath(posix.join(base, value)) : undefined;

  return path === undefined || path === "." || unsupportedPathCharacter(path) !== undefined ? undefined : path;
}

/**
 * Returns the directory a Tauri app's frontend is built into. An app with no build command serves its source
 * files from that directory, so its checks still cover them.
 */
function tauriOutput(snapshot: Snapshot): string | undefined {
  const build = readJson(snapshot, `${tauriDirectory}/tauri.conf.json`)?.build as JsonValue | undefined;
  const command = getAt(build, ["beforeBuildCommand"]);
  const output = getAt(build, ["frontendDist"]);

  return command === undefined || command === "" || (typeof output === "string" && output.includes("://"))
    ? undefined
    : insidePath(tauriDirectory, output);
}

/**
 * Returns the Wails app at the directory's root: its major version, from `go.mod`, and its frontend directory,
 * which only version 2 can move.
 */
function wailsApp(snapshot: Snapshot): WailsSettings | undefined {
  const required = /^\s*(?:require\s+)?github\.com\/wailsapp\/wails\/v(\d+)\s/m.exec(
    snapshot.read("go.mod") ?? "",
  )?.[1];
  const config = readJson(snapshot, "wails.json");

  if (required === undefined && config === undefined) {
    return undefined;
  }

  return {
    version: Number(required ?? 2) >= 3 ? 3 : 2,
    frontend: insidePath(".", config?.["frontend:dir"]) ?? "frontend",
  };
}

/**
 * Returns the directory Wails writes its JavaScript bindings to.
 */
function wailsBindings(snapshot: Snapshot, { version, frontend }: WailsSettings): string {
  return version === 3
    ? `${frontend}/bindings`
    : posix.join(insidePath(".", readJson(snapshot, "wails.json")?.wailsjsdir) ?? frontend, "wailsjs");
}

/**
 * Resolves the directory's Go and Rust setup.
 */
export function nativeSettings(project: PresetId, snapshot: Snapshot): NativeSettings {
  const module = snapshot.read("go.mod");
  const version = /^go\s+(\d+\.\d+(?:\.\d+)?)/m.exec(module ?? "")?.[1];
  const wails = project === "wails" ? wailsApp(snapshot) : undefined;
  const output = project === "tauri" ? tauriOutput(snapshot) : undefined;

  // A Cargo workspace at the root covers a Tauri app's crate too.
  const cargo = [".", tauriDirectory].find((directory) => snapshot.exists(posix.join(directory, "Cargo.toml")));

  return {
    ...(module === undefined ? {} : { go: version === undefined ? {} : { version } }),
    ...(cargo === undefined ? {} : { cargo: { directory: cargo } }),
    ...(wails === undefined ? {} : { wails }),
    generated: [...(output === undefined ? [] : [output]), ...(wails ? [wailsBindings(snapshot, wails)] : [])],
  };
}

/**
 * Returns the Tauri or Wails preset for a directory that holds such an app, whatever else its manifests name.
 */
export function detectAppPreset(snapshot: Snapshot): PresetId | undefined {
  if (tauriConfigs.some((path) => snapshot.exists(path))) {
    return "tauri";
  }

  return wailsApp(snapshot) === undefined ? undefined : "wails";
}

/**
 * Returns the frontend directory of the Wails app at the directory's root, when it has npm packages of its
 * own, so it can be set up as a nested package.
 */
export function wailsFrontend(snapshot: Snapshot): string | undefined {
  const frontend = wailsApp(snapshot)?.frontend;

  return frontend !== undefined && snapshot.exists(`${frontend}/package.json`) ? frontend : undefined;
}
