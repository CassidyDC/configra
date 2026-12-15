/**
 * What a directory's Xcode project says: whether it builds a macOS app, and the schemes it shares.
 */

import { join } from "node:path";
import type { Selections, XcodeSettings } from "../contracts.js";
import type { Snapshot } from "../platform/filesystem.js";

/** Characters a scheme's name may hold, because it goes into an npm script as it is. */
const schemeCharacters = /^[\p{L}\p{N}_(][\p{L}\p{N} ._()+-]*$/u;

/**
 * Returns whether a scheme's name can go into the generated scripts.
 */
export function isSchemeName(name: string): boolean {
  return schemeCharacters.test(name) && name.trim() === name;
}

/**
 * Lists the directories directly inside the snapshot's root with one of the given extensions.
 */
function bundles(snapshot: Snapshot, ...extensions: string[]): string[] {
  return snapshot.reader
    .list(snapshot.root)
    .filter((entry) => entry.directory && extensions.some((extension) => entry.name.endsWith(extension)))
    .map((entry) => entry.name)
    .sort();
}

/**
 * Returns whether an Xcode project at the snapshot's root builds for macOS.
 */
export function isMacApp(snapshot: Snapshot): boolean {
  return bundles(snapshot, ".xcodeproj").some((name) =>
    /\bSDKROOT = macosx;|\bMACOSX_DEPLOYMENT_TARGET = |\bSUPPORTED_PLATFORMS = "?[^;]*\bmacosx\b/.test(
      snapshot.read(`${name}/project.pbxproj`) ?? "",
    ),
  );
}

/**
 * Lists the schemes that the project and workspace at the snapshot's root share, which are the ones every
 * checkout has.
 */
export function sharedSchemes(snapshot: Snapshot): string[] {
  const names = bundles(snapshot, ".xcodeproj", ".xcworkspace").flatMap((name) =>
    snapshot.reader
      .list(join(snapshot.root, name, "xcshareddata/xcschemes"))
      .flatMap((entry) => /^(.+)\.xcscheme$/.exec(entry.name)?.[1] ?? []),
  );

  return [...new Set(names)].sort();
}

/**
 * Resolves the directory's Xcode setup.
 */
export function xcodeSettings(selections: Selections, snapshot: Snapshot): XcodeSettings {
  const { scheme } = selections.xcode;

  return { ...(scheme === undefined ? {} : { scheme }), shared: sharedSchemes(snapshot) };
}

/**
 * Selects the only scheme the project shares for a build that names none.
 */
export function withXcodeScheme(selections: Selections, snapshot: Snapshot): Selections {
  if (selections.xcode.scheme !== undefined || !selections.tools.includes("xcodebuild")) {
    return selections;
  }

  const [scheme, ...others] = sharedSchemes(snapshot);

  return scheme === undefined || others.length > 0 || !isSchemeName(scheme)
    ? selections
    : { ...selections, xcode: { scheme } };
}
