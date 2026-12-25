/**
 * The native `php -l` syntax check, run in batches by a generated helper.
 */

import type { ResolvedCheck } from "../../../contracts.js";
import { configraFile, emptyContribution, scriptAsset } from "../shared.js";
import type { ToolDefinition } from "../types.js";
import { idleWithoutPackages, withPhpPaths } from "./shared.js";

/**
 * The generated batched `php -l` helper.
 */
const phpLintScript = configraFile("scripts/php-lint");

export const phpLintTool: ToolDefinition = {
  id: "php-lint",
  label: "php -l",
  description: "Checks PHP syntax with the native linter.",
  languages: ["php"],
  idle: idleWithoutPackages,
  checks: (): ResolvedCheck[] => [
    {
      id: "php-lint",
      tool: "php-lint",
      script: "lint:php-syntax",
      command: { executable: "node", args: [phpLintScript] },
      hook: "pre-commit",
      extensions: ["php"],
      stagedArgs: [phpLintScript],
      usesStagedFiles: true,
      direct: true,
      aggregate: "lint",
    },
  ],
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.files.push({
      tool: "php-lint",
      path: phpLintScript,
      ownership: "file",
      content: withPhpPaths(scriptAsset(new URL("./assets/php-lint.mjs", import.meta.url), phpLintScript), settings),
      reason: "Batched PHP syntax check for the selected paths",
      executable: true,
    });

    return contribution;
  },
};
