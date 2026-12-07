import type { ProjectDefinition } from "./types.js";

export const wordpressThemeProject: ProjectDefinition = {
  id: "wordpress-theme",
  label: "WordPress theme",
  description: "A single WordPress theme with its tooling at the theme's root.",
  languages: ["javascript", "css", "php"],
  ui: [],
  standard: "wordpress",
  globals: "browser",
  usesPackages: false,
  rootPackage: "theme",
};
