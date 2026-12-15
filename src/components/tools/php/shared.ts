/**
 * What the PHP tools share: the standard, paths relative to `.configra/`, and the helper that runs the
 * Composer-installed tools the same way on every platform.
 */

import type { ResolvedSettings, StandardId, ToolId } from "../../../contracts.js";
import { configraFile, emptyContribution, scriptAsset } from "../shared.js";

/**
 * The generated helper that runs Composer-installed tools.
 */
export const phpToolScript = configraFile("scripts/php-tool");

/** The tools Composer installs. */
export const composerTools: readonly ToolId[] = ["phpcs", "php-compatibility", "pint", "phpstan"];

/**
 * The PHP_CodeSniffer standards the selected tools need Composer's installer plugin to register.
 */
export function registeredStandards(tools: readonly ToolId[], standard: StandardId | undefined): string[] {
  return [
    ...(tools.includes("phpcs") && standard === "wordpress" ? ["WordPress"] : []),
    ...(tools.includes("php-compatibility")
      ? [standard === "community" ? "PHPCompatibility" : "PHPCompatibilityWP"]
      : []),
  ];
}

/**
 * The PHP coding standard.
 */
export function phpStandard(settings: ResolvedSettings): StandardId {
  return settings.selections.standards.php ?? "wordpress";
}

/**
 * Says why a PHP tool has nothing to check: in a WordPress site, it checks only selected plugins and themes.
 */
export function idleWithoutPackages(settings: ResolvedSettings): string | undefined {
  return settings.phpPaths.length === 0
    ? "it checks only selected plugins and themes, and none is selected"
    : undefined;
}

/**
 * Escapes text for an XML attribute or element.
 */
export function xml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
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
