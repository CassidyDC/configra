/**
 * The saved-selection defaults derived from WordPress plugin and theme headers: the target PHP version, the
 * minimum WordPress version, and each selected directory's text domain and prefix.
 */

import { basename } from "node:path";
import semver from "semver";
import { projects } from "../components/registry.js";
import { configPath } from "../constants.js";
import type { Diagnostic, DiscoveryReport, PresetId, Selections, WordPressPackageSettings } from "../contracts.js";
import type { Snapshot } from "../platform/filesystem.js";
import { readJson } from "./discover.js";
import { readPackageHeaders, rootPackagePath } from "./headers.js";

/** The lowest PHP version WordPress core and the shipped PHP tools support. */
export const defaultPhpTargetVersion = "7.4";

/**
 * Returns the preset to suggest for what discovery found at the target.
 */
export function suggestedPreset(kind: DiscoveryReport["wordpress"]["kind"]): PresetId {
  if (kind === "plugin" || kind === "theme") {
    return `wordpress-${kind}`;
  }

  return kind === "none" ? "node" : "wordpress-site";
}

/**
 * Returns the paths whose headers set the WordPress settings: a site's selected packages, or the root of
 * a single plugin or theme.
 */
export function wordpressPackagePaths(selections: Pick<Selections, "project" | "packages">): string[] {
  const project = projects[selections.project];

  return project.usesPackages ? selections.packages : project.rootPackage ? [rootPackagePath] : [];
}

/**
 * Returns the name a plugin or theme goes by: its directory or file name, or the project directory's name
 * for the root.
 */
function packageName(snapshot: Snapshot, path: string): string {
  return path === rootPackagePath ? basename(snapshot.root) : (path.split("/").at(-1) ?? path).replace(/\.php$/, "");
}

/**
 * Normalizes a version such as `8.1`, `7.4.0`, or `>=8.0` to `major.minor`.
 */
function majorMinor(value: string): string | undefined {
  const range = semver.validRange(value.trim()) ?? undefined;
  const version = (range ? semver.minVersion(range) : null) ?? semver.coerce(value);

  return version ? `${version.major}.${version.minor}` : undefined;
}

/**
 * Returns the lowest of the given `major.minor` versions.
 */
function lowest(versions: string[]): string | undefined {
  return [...versions].sort((a, b) => semver.compare(semver.coerce(a) ?? "0.0.0", semver.coerce(b) ?? "0.0.0"))[0];
}

/**
 * Suggests a function prefix from a directory or file name, such as `my_plugin` for `my-plugin`.
 */
export function suggestPrefix(snapshot: Snapshot, path: string): string {
  const prefix = packageName(snapshot, path)
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "_")
    .replaceAll(/^_+|_+$/g, "");

  return /^[a-z]/.test(prefix) ? prefix : `p_${prefix}`;
}

/**
 * Suggests a text domain from a directory or file name, as WordPress does when the header omits it.
 */
export function suggestTextDomain(snapshot: Snapshot, path: string): string {
  return packageName(snapshot, path);
}

/**
 * Fills the WordPress and PHP settings a WordPress project's saved selections leave unset, from the
 * headers of a site's selected directories or of the plugin or theme at the root, and keeps only those
 * paths' settings. Saved values win, so a differently named checkout reproduces them.
 */
export function withWordPressDefaults(
  selections: Selections,
  snapshot: Snapshot,
): { selections: Selections; diagnostics: Diagnostic[] } {
  const project = projects[selections.project];

  if (!project.usesPackages && !project.rootPackage) {
    return { selections, diagnostics: [] };
  }

  const diagnostics: Diagnostic[] = [];
  const paths = wordpressPackagePaths(selections);
  const headers = new Map(paths.map((path) => [path, readPackageHeaders(snapshot, path)]));
  const php = { ...selections.php };
  const wordpress = { ...selections.wordpress, packages: {} as Record<string, WordPressPackageSettings> };

  const declared = (key: "requiresPhp" | "requiresWordPress") =>
    [...headers.values()]
      .map((header) => (header[key] ? majorMinor(header[key]) : undefined))
      .filter((version): version is string => version !== undefined);

  if (selections.languages.includes("php") && php.targetVersion === undefined) {
    const versions = declared("requiresPhp");
    const composer = readJson(snapshot, "composer.json")?.require as Record<string, unknown> | undefined;
    const composerVersion = typeof composer?.php === "string" ? majorMinor(composer.php) : undefined;

    php.targetVersion = lowest(versions) ?? composerVersion ?? defaultPhpTargetVersion;

    if (new Set(versions).size > 1) {
      diagnostics.push({
        code: "SELECTION_PHP_VERSIONS_DIFFER",
        severity: "warning",
        message: `The selected directories require different PHP versions (${[...new Set(versions)].join(", ")}). Configra checks against the lowest, ${php.targetVersion}. Change php.targetVersion in ${configPath} to override it.`,
      });
    }
  }

  if (wordpress.minimumVersion === undefined) {
    const versions = declared("requiresWordPress");
    const minimum = lowest(versions);

    if (minimum !== undefined) {
      wordpress.minimumVersion = minimum;
    }

    if (new Set(versions).size > 1) {
      diagnostics.push({
        code: "SELECTION_WORDPRESS_VERSIONS_DIFFER",
        severity: "warning",
        message: `The selected directories require different WordPress versions (${[...new Set(versions)].join(", ")}). Configra checks against the lowest, ${minimum}.`,
      });
    }
  }

  const usesWordPressStandard = selections.languages.includes("php") && selections.standards.php === "wordpress";

  for (const path of paths) {
    const saved = selections.wordpress.packages[path] ?? {};

    wordpress.packages[path] = usesWordPressStandard
      ? {
          textDomain: saved.textDomain ?? headers.get(path)?.textDomain ?? suggestTextDomain(snapshot, path),
          prefix: saved.prefix ?? suggestPrefix(snapshot, path),
        }
      : saved;

    if (Object.keys(wordpress.packages[path]).length === 0) {
      delete wordpress.packages[path];
    }
  }

  return { selections: { ...selections, php, wordpress }, diagnostics };
}
