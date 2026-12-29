/**
 * The dependency declarations in `package.json` and `composer.json` that the selected tools manage, and the
 * changes to every package manager's.
 */

import semver from "semver";
import type { Contribution, JsonValue, ManifestFieldContribution } from "../../contracts.js";
import type { DependencyChanges } from "../../schemas/output.js";

/** The manifest keys that hold dependency declarations. */
const dependencyKeys = new Set(["dependencies", "devDependencies", "require", "require-dev"]);

/**
 * Returns the package a field path declares, or undefined when the path isn't a dependency declaration.
 */
export function dependencyName(path: readonly string[]): string | undefined {
  return path.length === 2 && dependencyKeys.has(path[0] as string) ? path[1] : undefined;
}

/**
 * Returns the package manager that reads a manifest.
 */
export function managerOf(manifestPath: string): keyof DependencyChanges | undefined {
  return manifestPath === "package.json" ? "npm" : manifestPath === "composer.json" ? "composer" : undefined;
}

/**
 * Returns dependency changes with nothing added or removed.
 */
export function emptyDependencies(): DependencyChanges {
  return { npm: { add: {}, remove: [] }, composer: { add: {}, remove: [] }, python: { add: {}, remove: [] } };
}

/**
 * Records a field the plan sets, or removes when `value` is undefined, if it declares a dependency.
 */
export function record(
  changes: DependencyChanges,
  manager: keyof DependencyChanges | undefined,
  path: readonly string[],
  value?: JsonValue,
): void {
  const name = dependencyName(path);

  if (manager === undefined || name === undefined) {
    return;
  }

  if (value === undefined) {
    changes[manager].remove.push(name);
  } else {
    changes[manager].add[name] = value as string;
  }
}

/**
 * Adds one planner's dependency changes to the running total.
 */
export function mergeDependencies(total: DependencyChanges, changes: DependencyChanges): void {
  for (const manager of ["npm", "composer", "python"] as const) {
    Object.assign(total[manager].add, changes[manager].add);
    total[manager].remove.push(...changes[manager].remove);
  }
}

/**
 * Sorts the removed package names, so the output doesn't depend on the order files were planned in.
 */
export function sortDependencies(changes: DependencyChanges): DependencyChanges {
  changes.npm.remove.sort();
  changes.composer.remove.sort();
  changes.python.remove.sort();

  return changes;
}

/**
 * Lists the dependencies the selected tools declare in one manifest.
 */
export function managedNames(
  contributions: readonly Contribution[],
  manifest: ManifestFieldContribution["manifest"],
): string[] {
  const names = contributions
    .flatMap((contribution) => contribution.fields)
    .filter((field) => field.manifest === manifest && field.kind === "dependency")
    .map((field) => field.path[1] as string);

  return [...new Set(names)].sort();
}

/**
 * Returns whether every version an existing range allows is newer than the desired range, such as `^7.0.2`
 * against `~6.0.3`.
 */
export function newerRange(existing: JsonValue | undefined, desired: string): boolean {
  const minimum =
    typeof existing === "string" && semver.validRange(existing) !== null ? semver.minVersion(existing) : null;

  return minimum !== null && semver.gtr(minimum, desired);
}

/**
 * Returns whether an existing dependency range is a verified subset of the shipped range.
 */
export function compatibleRange(existing: JsonValue | undefined, desired: string): boolean {
  if (typeof existing !== "string" || semver.validRange(existing) === null) {
    return false;
  }

  try {
    return semver.subset(existing, desired);
  } catch {
    return false;
  }
}
