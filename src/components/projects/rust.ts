import { rustExclusions } from "../exclusions.js";
import type { ProjectDefinition } from "./types.js";

export const rustProject: ProjectDefinition = {
  id: "rust",
  label: "Rust",
  description: "A Rust crate or Cargo workspace with its tooling at the root.",
  languages: ["rust"],
  ui: [],
  standard: "community",
  globals: "node",
  usesPackages: false,
  exclusions: rustExclusions,
};
