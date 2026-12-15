import type { ProjectDefinition } from "./types.js";

export const nextjsProject: ProjectDefinition = {
  id: "nextjs",
  label: "Next.js",
  description: "A Next.js application, linted with Next.js's own ESLint config.",
  languages: ["javascript"],
  ui: ["react"],
  onlyUi: ["react"],
  standard: "community",
  globals: "browser",
  usesPackages: false,

  // Next.js writes both of these, and it ignores the exported site in `out/` through .gitignore.
  exclusions: [".next/", "next-env.d.ts"],
};
