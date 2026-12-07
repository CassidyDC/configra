import type { ProjectDefinition } from "./types.js";

export const wordpressPluginProject: ProjectDefinition = {
  id: "wordpress-plugin",
  label: "WordPress plugin",
  description: "A single WordPress plugin with its tooling at the plugin's root.",
  languages: ["javascript", "css", "php"],
  ui: [],
  standard: "wordpress",
  globals: "browser",
  usesPackages: false,
  rootPackage: "plugin",
};
