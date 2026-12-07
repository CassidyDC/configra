/**
 * The native `php -l` syntax check, run in batches by a generated helper.
 */

import type { ResolvedCheck, ResolvedSettings } from "../../../contracts.js";
import { configraFile, emptyContribution, scriptAsset } from "../shared.js";
import type { ToolDefinition } from "../types.js";
import { idleWithoutPackages } from "./shared.js";

/**
 * The generated batched `php -l` helper.
 */
const phpLintScript = configraFile("scripts/php-lint");

/**
 * Renders the batched `php -l` helper with the selected paths and exclusions.
 */
function renderPhpLintScript(settings: ResolvedSettings): string {
  const template = scriptAsset(new URL("./assets/php-lint.mjs", import.meta.url), phpLintScript);
  const values = `const settings = { paths: ${JSON.stringify(settings.phpPaths)}, excluded: ${JSON.stringify(settings.exclusions)} };`;

  return template.replace(/(\/\/ configra:settings\n)[^\n]*\n/, `$1${values}\n`);
}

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
      content: renderPhpLintScript(settings),
      reason: "Batched PHP syntax check for the selected paths",
      executable: true,
    });

    return contribution;
  },
};
