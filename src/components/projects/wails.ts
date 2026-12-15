import type { ProjectDefinition } from "./types.js";

export const wailsProject: ProjectDefinition = {
  id: "wails",
  label: "Wails",
  description: "A Wails app with its Go module at the root and its web frontend in a directory of its own.",
  languages: ["go"],
  ui: [],
  standard: "community",
  globals: "node",
  usesPackages: false,
};
