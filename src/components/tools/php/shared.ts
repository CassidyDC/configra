/**
 * What the PHP tools share: the standard, paths relative to `.configra/`, and the helper that runs the
 * Composer-installed tools the same way on every platform.
 */

import type { ResolvedSettings, StandardId } from "../../../contracts.js";
import { configraFile, emptyContribution, scriptAsset } from "../shared.js";

/**
 * The generated helper that runs Composer-installed tools.
 */
export const phpToolScript = configraFile("scripts/php-tool");

/**
 * The PHP coding standard.
 */
export function phpStandard(settings: ResolvedSettings): StandardId {
  return settings.selections.standards.php ?? "wordpress";
}

/**
 * Converts a project path to one relative to `.configra/`, where the managed PHP configs live.
 */
export function fromConfigra(path: string): string {
  return path === "." ? ".." : `../${path}`;
}

/**
 * The generated helper that runs a Composer-installed tool.
 */
export function phpToolFile(): ReturnType<typeof emptyContribution>["files"][number] {
  return {
    tool: "phpcs",
    path: phpToolScript,
    ownership: "file",
    content: scriptAsset(new URL("./assets/php-tool.mjs", import.meta.url), phpToolScript),
    reason: "Runs Composer-installed PHP tools the same way on every platform",
    executable: true,
  };
}
