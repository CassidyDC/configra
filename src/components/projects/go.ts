import type { ProjectDefinition } from "./types.js";

export const goProject: ProjectDefinition = {
  id: "go",
  label: "Go",
  description: "A Go module with its tooling at the root.",
  languages: ["go"],
  ui: [],
  standard: "community",
  globals: "node",
  usesPackages: false,
};
