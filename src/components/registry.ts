/**
 * The explicit list of supported presets, languages, UI frameworks, standards, and tools. The argument
 * parser, validator, and help output all read these definitions.
 */

import { type LanguageId, type PresetId, type StandardId, type ToolId } from "../ids.js";
import { languages } from "./languages/index.js";
import { nodeProject } from "./projects/node.js";
import type { ProjectDefinition } from "./projects/types.js";
import { wordpressPluginProject } from "./projects/wordpress-plugin.js";
import { wordpressSiteProject } from "./projects/wordpress-site.js";
import { wordpressThemeProject } from "./projects/wordpress-theme.js";
import { editorconfigTool } from "./tools/editorconfig.js";
import { eslintTool } from "./tools/eslint.js";
import { gitattributesTool } from "./tools/gitattributes.js";
import { gitignoreTool } from "./tools/gitignore.js";
import { lefthookTool } from "./tools/lefthook.js";
import { markdownlintTool } from "./tools/markdownlint.js";
import { phpLintTool } from "./tools/php/lint.js";
import { phpcsTool } from "./tools/php/phpcs.js";
import { phpstanTool } from "./tools/php/phpstan.js";
import { prettierTool } from "./tools/prettier.js";
import { stylelintTool } from "./tools/stylelint.js";
import type { ToolDefinition } from "./tools/types.js";
import { uis } from "./ui/index.js";

export const projects: Record<PresetId, ProjectDefinition> = {
  node: nodeProject,
  "wordpress-site": wordpressSiteProject,
  "wordpress-plugin": wordpressPluginProject,
  "wordpress-theme": wordpressThemeProject,
};

export { languages, uis };

/** Tools in the order of `toolIds`. */
export const tools = {
  editorconfig: editorconfigTool,
  gitignore: gitignoreTool,
  gitattributes: gitattributesTool,
  prettier: prettierTool,
  markdownlint: markdownlintTool,
  eslint: eslintTool,
  stylelint: stylelintTool,
  "php-lint": phpLintTool,
  phpcs: phpcsTool,
  phpstan: phpstanTool,
  lefthook: lefthookTool,
} satisfies Record<ToolId, ToolDefinition>;

/** Tools every setup gets unless the selection removes them. */
export const universalTools: ToolId[] = [
  "editorconfig",
  "gitignore",
  "gitattributes",
  "prettier",
  "markdownlint",
  "lefthook",
];

/**
 * The supported standard combinations. JavaScript and TypeScript share one ESLint installation, so they
 * must use the same standard. CSS and PHP choose independently, and React works with either JavaScript
 * standard. Add a row only with a clean consumer fixture.
 */
export const supportedStandardCombinations: ReadonlyArray<Partial<Record<LanguageId, StandardId>>> = [
  { javascript: "community", typescript: "community" },
  { javascript: "wordpress", typescript: "wordpress" },
  { css: "community" },
  { css: "wordpress" },
  { php: "community" },
  { php: "wordpress" },
];

/** Languages that must share one standard. */
export const sharedStandardGroups: LanguageId[][] = [["javascript", "typescript"]];
