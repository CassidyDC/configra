import { pythonExclusions } from "../exclusions.js";
import type { ProjectDefinition } from "./types.js";

/** Python's own conventions, which Ruff formats to: four spaces, and lines of 88 characters. */
export const pythonFormatting = { indentSize: 4, lineWidth: 88 } as const;

export const pythonProject: ProjectDefinition = {
  id: "python",
  label: "Python",
  description: "A Python application or package with its tooling at the root.",
  languages: ["python"],
  ui: [],
  standard: "community",
  globals: "node",
  usesPackages: false,
  formatting: pythonFormatting,
  exclusions: pythonExclusions,
};
