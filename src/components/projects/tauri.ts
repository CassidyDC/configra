import { tauriDirectory } from "../../constants.js";
import { rustExclusions } from "../exclusions.js";
import type { ProjectDefinition } from "./types.js";

export const tauriProject: ProjectDefinition = {
  id: "tauri",
  label: "Tauri",
  description: `A Tauri app with its web frontend at the root and its Rust code in ${tauriDirectory}/.`,
  languages: ["javascript", "css", "rust"],
  ui: [],
  standard: "community",
  globals: "browser",
  usesPackages: false,

  // Tauri writes its schemas and its mobile projects to gen/.
  exclusions: [...rustExclusions, `${tauriDirectory}/gen/`],
};
