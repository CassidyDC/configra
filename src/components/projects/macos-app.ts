import { swiftExclusions } from "../exclusions.js";
import type { ProjectDefinition } from "./types.js";

export const macosAppProject: ProjectDefinition = {
  id: "macos-app",
  label: "macOS app",
  description: "A native Swift app in an Xcode project, with its tooling at the root.",
  languages: ["swift"],
  ui: [],
  standard: "community",
  globals: "node",
  usesPackages: false,

  // swift-format's own default.
  formatting: { lineWidth: 100 },
  exclusions: swiftExclusions,
};
