/**
 * The explicit list of supported presets, languages, UI frameworks, standards, and tools. The argument
 * parser, validator, and help output all read these definitions.
 */

import { type LanguageId, type PresetId, type StandardId, type ToolId } from "../ids.js";
import { defaultExclusions } from "./exclusions.js";
import { defaultStandard, languages } from "./languages/index.js";
import { projects } from "./projects/index.js";
import { agentsMdTool } from "./tools/agents-md.js";
import { actionlintTool } from "./tools/actionlint.js";
import { commitlintTool } from "./tools/commitlint.js";
import { cspellTool } from "./tools/cspell.js";
import { editorconfigTool } from "./tools/editorconfig.js";
import { eslintTool } from "./tools/eslint.js";
import { gitattributesTool } from "./tools/gitattributes.js";
import { githubActionsTool } from "./tools/github-actions.js";
import { gitignoreTool } from "./tools/gitignore.js";
import { gofmtTool, goVetTool } from "./tools/go.js";
import { lefthookTool } from "./tools/lefthook.js";
import { hadolintTool, psscriptanalyzerTool, shellcheckTool, shfmtTool, sqlfluffTool } from "./tools/linters.js";
import { markdownlintTool } from "./tools/markdownlint.js";
import { phpCompatibilityTool } from "./tools/php/compatibility.js";
import { phpLintTool } from "./tools/php/lint.js";
import { phpcsTool } from "./tools/php/phpcs.js";
import { pintTool } from "./tools/php/pint.js";
import { phpstanTool } from "./tools/php/phpstan.js";
import { prettierTool } from "./tools/prettier.js";
import { djangoCheckTool } from "./tools/python/django.js";
import { mypyTool } from "./tools/python/mypy.js";
import { ruffTool } from "./tools/python/ruff.js";
import { clippyTool, rustfmtTool } from "./tools/rust.js";
import { stylelintScssTool, stylelintTool } from "./tools/stylelint.js";
import { swiftFormatTool, swiftlintTool, xcodebuildTool } from "./tools/swift.js";
import { tombiTool } from "./tools/tombi.js";
import { tscTool } from "./tools/tsc.js";
import type { ToolDefinition } from "./tools/types.js";
import { viteTool } from "./tools/vite.js";
import { vscodeTool } from "./tools/vscode.js";
import { webpackTool, wpScriptsTool } from "./tools/webpack.js";
import { wpBuildTool } from "./tools/wp-build.js";
import { uis } from "./ui/index.js";

export { defaultStandard, languages, projects, uis };

/** Tools in the order of `toolIds`. */
export const tools = {
  editorconfig: editorconfigTool,
  gitignore: gitignoreTool,
  gitattributes: gitattributesTool,
  prettier: prettierTool,
  markdownlint: markdownlintTool,
  eslint: eslintTool,
  tsc: tscTool,
  stylelint: stylelintTool,
  "stylelint-scss": stylelintScssTool,
  "php-lint": phpLintTool,
  phpcs: phpcsTool,
  "php-compatibility": phpCompatibilityTool,
  pint: pintTool,
  phpstan: phpstanTool,
  ruff: ruffTool,
  mypy: mypyTool,
  "django-check": djangoCheckTool,
  gofmt: gofmtTool,
  "go-vet": goVetTool,
  rustfmt: rustfmtTool,
  clippy: clippyTool,
  "swift-format": swiftFormatTool,
  swiftlint: swiftlintTool,
  xcodebuild: xcodebuildTool,
  shellcheck: shellcheckTool,
  shfmt: shfmtTool,
  sqlfluff: sqlfluffTool,
  hadolint: hadolintTool,
  psscriptanalyzer: psscriptanalyzerTool,
  tombi: tombiTool,
  cspell: cspellTool,
  "wp-scripts": wpScriptsTool,
  "wp-build": wpBuildTool,
  webpack: webpackTool,
  vite: viteTool,
  actionlint: actionlintTool,
  lefthook: lefthookTool,
  commitlint: commitlintTool,
  vscode: vscodeTool,
  "github-actions": githubActionsTool,
  "agents-md": agentsMdTool,
} satisfies Record<ToolId, ToolDefinition>;

/**
 * Returns the exclusions a project starts with: the ones every project has, then its preset's and its
 * tools'.
 */
export function presetExclusions(project: PresetId, selected: readonly ToolId[]): string[] {
  return [
    ...defaultExclusions,
    ...(projects[project].exclusions ?? []),
    ...selected.flatMap((id) => (tools[id] as ToolDefinition).exclusions ?? []),
  ];
}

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
 * The supported standard combinations. JavaScript and TypeScript share one ESLint installation, and CSS and
 * SCSS one Stylelint installation, so each pair must use the same standard. The pairs and PHP choose
 * independently. React works with either JavaScript standard, and Vue with the community one. Add a row
 * only with a clean consumer fixture.
 */
export const supportedStandardCombinations: ReadonlyArray<Partial<Record<LanguageId, StandardId>>> = [
  { javascript: "community", typescript: "community" },
  { javascript: "wordpress", typescript: "wordpress" },
  { css: "community", scss: "community" },
  { css: "wordpress", scss: "wordpress" },
  { php: "community" },
  { php: "wordpress" },
  { python: "community" },
  { go: "community" },
  { rust: "community" },
  { swift: "community" },
];

/** Languages that must share one standard, with the installation they share. */
export const sharedStandardGroups: Array<{ languages: LanguageId[]; installation: string }> = [
  { languages: ["javascript", "typescript"], installation: "ESLint" },
  { languages: ["css", "scss"], installation: "Stylelint" },
];
