import type { ProjectDefinition } from "./types.js";

export const webFrontendProject: ProjectDefinition = {
  id: "web-frontend",
  label: "Web frontend",
  description: "A site or single-page app that runs in the browser, with Vite as an optional build.",
  languages: ["javascript", "css"],
  ui: [],
  standard: "community",
  globals: "browser",
  usesPackages: false,
};
