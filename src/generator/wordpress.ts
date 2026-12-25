/**
 * The saved-selection defaults derived from the project's files: the target PHP version, and from WordPress
 * plugin and theme headers the minimum WordPress version and each selected directory's text domain and
 * prefix.
 */

import { basename } from "node:path";
import semver from "semver";
import { projects } from "../components/registry.js";
import { configPath } from "../constants.js";
import type { Diagnostic, Selections, WordPressPackageSettings } from "../contracts.js";
import type { Snapshot } from "../platform/filesystem.js";
import { readJson } from "../platform/json.js";
import { readPackageHeaders, rootPackagePath } from "./headers.js";

/** The lowest PHP version WordPress core and the shipped PHP tools support. */
export const defaultPhpTargetVersion = "7.4";

/**
 * Returns whether a path is a selected single file, such as a must-use plugin, which stays under the
 * project's own tooling in every layout.
 */
export function isPackageFile(path: string): boolean {
  return path.endsWith(".php");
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
 * Returns the lowest version a requirement such as `8.1`, `>=8.0`, or `^7.4|^8.0` allows, as `major.minor`, or
 * undefined when it sets no lower limit.
 */
function majorMinor(value: string): string | undefined {
  // Composer separates alternatives with one or two bars and joins conditions with commas, and its `>7.4`
  // allows 7.4.1. An excluded version and a stability flag don't change the lowest version.
  const constraint = value
    .replaceAll(/(?:!=|<>)\s*[^\s,|]+/g, "")
    .replaceAll(/@[a-z]+/gi, "")
    .replaceAll(/>(?!=)/g, ">=")
    .replaceAll(/\|+/g, "||")
    .replaceAll(",", " ")
    .trim();
  const version = semver.validRange(constraint) === null ? semver.coerce(constraint) : semver.minVersion(constraint);

  return version && version.major > 0 ? `${version.major}.${version.minor}` : undefined;
}

/**
 * Returns the PHP and WordPress versions a plugin's or theme's header requires, as `major.minor`.
 */
export function declaredVersions(snapshot: Snapshot, path: string): { php?: string; wordpress?: string } {
  const headers = readPackageHeaders(snapshot, path);
  const php = headers.requiresPhp ? majorMinor(headers.requiresPhp) : undefined;
  const wordpress = headers.requiresWordPress ? majorMinor(headers.requiresWordPress) : undefined;

  return { ...(php ? { php } : {}), ...(wordpress ? { wordpress } : {}) };
}

/**
 * Returns the lowest PHP version the project's composer.json requires, as `major.minor`.
 */
export function composerPhpVersion(snapshot: Snapshot): string | undefined {
  const required = readJson(snapshot, "composer.json")?.require as Record<string, unknown> | undefined;

  return typeof required?.php === "string" ? majorMinor(required.php) : undefined;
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
 * Fills the WordPress and PHP settings the saved selections leave unset, from composer.json or from the
 * headers of a site's selected directories or of the plugin or theme at the root, and keeps only those
 * paths' settings. Saved values win, so a differently named checkout reproduces them.
 */
export function withDetectedDefaults(
  selections: Selections,
  snapshot: Snapshot,
): { selections: Selections; diagnostics: Diagnostic[] } {
  const project = projects[selections.project];

  const composerVersion = composerPhpVersion(snapshot);

  // Outside WordPress, the PHP target comes from composer.json alone.
  if (!project.usesPackages && !project.rootPackage) {
    const detected = composerVersion ?? project.minimumPhp;

    return selections.languages.includes("php") && selections.php.targetVersion === undefined && detected !== undefined
      ? { selections: { ...selections, php: { ...selections.php, targetVersion: detected } }, diagnostics: [] }
      : { selections, diagnostics: [] };
  }

  const diagnostics: Diagnostic[] = [];
  const paths = wordpressPackagePaths(selections);
  const headers = new Map(paths.map((path) => [path, readPackageHeaders(snapshot, path)]));
  const php = { ...selections.php };
  const wordpress = { ...selections.wordpress, packages: {} as Record<string, WordPressPackageSettings> };

  const nested = selections.layout === "nested";

  const declared = (key: "requiresPhp" | "requiresWordPress", among = paths) =>
    among
      .map((path) => headers.get(path)?.[key])
      .map((value) => (value ? majorMinor(value) : undefined))
      .filter((version): version is string => version !== undefined);

  // In the nested layout each directory is checked against its own versions, so only the single files
  // the root checks can disagree.
  const differing = (key: "requiresPhp" | "requiresWordPress") => [
    ...new Set(declared(key, nested ? paths.filter(isPackageFile) : paths)),
  ];

  const nestedHint = nested ? "" : " Use --layout nested to check each directory against its own version.";

  if (selections.languages.includes("php") && php.targetVersion === undefined) {
    const versions = declared("requiresPhp");

    php.targetVersion = lowest(versions) ?? composerVersion ?? defaultPhpTargetVersion;

    if (differing("requiresPhp").length > 1) {
      diagnostics.push({
        code: "SELECTION_PHP_VERSIONS_DIFFER",
        severity: "warning",
        message: `The selected ${nested ? "files" : "directories"} require different PHP versions (${differing("requiresPhp").join(", ")}). Configra checks against the lowest, ${php.targetVersion}. Change php.targetVersion in ${configPath} to override it.${nestedHint}`,
      });
    }
  }

  if (wordpress.minimumVersion === undefined) {
    const versions = declared("requiresWordPress");
    const minimum = lowest(versions);

    if (minimum !== undefined) {
      wordpress.minimumVersion = minimum;
    }

    if (differing("requiresWordPress").length > 1) {
      diagnostics.push({
        code: "SELECTION_WORDPRESS_VERSIONS_DIFFER",
        severity: "warning",
        message: `The selected ${nested ? "files" : "directories"} require different WordPress versions (${differing("requiresWordPress").join(", ")}). Configra checks against the lowest, ${minimum}.${nestedHint}`,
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
