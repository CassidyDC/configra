/**
 * `@wordpress/build`, which builds a plugin whose code lives in packages of its own. It's a 0.x release, so
 * `@wordpress/scripts` is the default builder.
 */

import { configPath } from "../../constants.js";
import { emptyContribution, npmDependency } from "./shared.js";
import type { ToolDefinition } from "./types.js";
import { scriptModulesVersion, supportsScriptModules } from "./vite.js";

export const wpBuildTool: ToolDefinition = {
  id: "wp-build",
  label: "WordPress Build",
  description: `Builds the packages in packages/ with @wordpress/build, for WordPress ${scriptModulesVersion} and later.`,
  languages: ["javascript", "typescript"],
  presets: ["wordpress-plugin"],
  conflicts: ["wp-scripts"],
  optIn: true,
  exclusions: ["build-module/", "build-style/"],
  idle: (settings) => {
    if (!settings.hasWordPressPackages) {
      return "it needs wpPlugin.name in package.json and at least one package in packages/ with a package.json of its own";
    }

    return supportsScriptModules(settings)
      ? undefined
      : `the PHP it generates needs WordPress ${scriptModulesVersion}, so the plugin's "Requires at least" header, or wordpress.minimumVersion in ${configPath} when that's set, must name that version or a later one`;
  },
  idleRemedy: `Meet those requirements first, which the README's "WordPress builds" section lists`,
  checks: () => [],
  scripts: () => [
    { name: "start", command: "wp-build --watch", writes: true },
    { name: "build", command: "wp-build", writes: true },
  ],
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.fields.push(
      npmDependency("wp-build", "@wordpress/build", settings.npmRange("@wordpress/build", "wordpress")),
    );

    return contribution;
  },
};
