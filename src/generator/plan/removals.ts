/**
 * Plans the removal of what Configra owned that the selections no longer need.
 */

import { projectFile as lefthookProjectFile } from "../../components/tools/lefthook.js";
import { tsconfigFile } from "../../components/tools/tsc.js";
import { configPath, statePath } from "../../constants.js";
import { textHash } from "../../platform/filesystem.js";
import { absorb, addConflict, resultOf, startPlanning, type PlanContext } from "./context.js";
import { emptyDependencies, mergeDependencies } from "./dependencies.js";
import { planLines } from "./lines.js";
import { planManifest, type ManifestPlan } from "./manifest.js";
import { planSettings } from "./settings.js";

/**
 * Returns whether a path lies in a directory that had its own tooling, which isn't installed from here.
 */
function isPackagePath(context: PlanContext, path: string): boolean {
  return Object.keys(context.input.state?.packages ?? {}).some((directory) => path.startsWith(`${directory}/`));
}

/** Why the plan removes something Configra owned. */
const noLongerNeeded = "No longer needed by the selected tools";

/**
 * Plans removal of the files, lines, and fields Configra owned that the selections no longer need, with
 * the dependency declarations removed with them.
 */
export function planRemovals(base: PlanContext, desiredPaths: ReadonlySet<string>): ManifestPlan {
  const context = startPlanning(base);
  const dependencies = emptyDependencies();

  for (const [path, entry] of Object.entries(context.previous)) {
    if (desiredPaths.has(path) || path === configPath || path === statePath) {
      continue;
    }

    if (entry.kind === "entry") {
      // The project already deleted the file, so there's nothing left to mention.
      if (!context.input.snapshot.exists(path)) {
        continue;
      }

      context.diagnostics.push({
        code: "ENTRY_ORPHANED",
        severity: "warning",
        path,
        message:
          path === lefthookProjectFile
            ? `${path} belongs to the project, so Configra leaves it. lefthook.yml, which extends it, is being removed, so its hook settings no longer apply. Delete it if you don't need it.`
            : path.split("/").at(-1) === tsconfigFile
              ? `${path} belongs to the project, so Configra leaves it. The type check that reads it is being removed. Delete it if nothing else needs it.`
              : `${path} belongs to the project, so Configra leaves it. It loads a Configra file that's being removed, so delete it or remove the import.`,
      });

      continue;
    }

    if (entry.kind === "file") {
      const current = context.input.snapshot.read(path);

      if (current === undefined) {
        continue;
      }

      if (textHash(current) !== entry.hash) {
        const decision = addConflict(context, {
          id: path,
          path,
          kind: "edited-owned",
          message: `${path} is no longer needed but has been edited since Configra wrote it.`,
        });

        // A retained file leaves Configra's ownership here, so there's no decision to save for later runs.
        delete context.selections.decisions[path];

        if (decision !== "replace") {
          continue;
        }
      }

      context.changes.push({
        path,
        action: "delete",
        ownership: "file",
        reason: noLongerNeeded,
        details: [],
      });
      context.writes.push({ path, content: null });
    }

    if (entry.kind === "lines") {
      absorb(context, planLines(context, path, [], noLongerNeeded));
    }

    if (entry.kind === "settings") {
      const settings = planSettings(context, path, [], noLongerNeeded);

      absorb(context, settings);

      if (!isPackagePath(context, path)) {
        mergeDependencies(dependencies, settings.dependencies);
      }
    }

    if (entry.kind === "fields") {
      const manifest = planManifest(context, path, []);

      absorb(context, manifest);

      // A manifest in a directory that had its own tooling isn't installed from the project root.
      if (!path.includes("/")) {
        mergeDependencies(dependencies, manifest.dependencies);
      }
    }
  }

  return { ...resultOf(context), dependencies };
}
