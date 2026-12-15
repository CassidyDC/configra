import type { ProjectDefinition } from "./types.js";

export const phpProject: ProjectDefinition = {
  id: "php",
  label: "PHP",
  description: "A PHP project or Composer package with its tooling at the root.",
  languages: ["php"],
  ui: [],
  standard: "community",
  globals: "node",
  usesPackages: false,

  // PSR-12 indents PHP with four spaces.
  formatting: { indentSize: 4 },
};
