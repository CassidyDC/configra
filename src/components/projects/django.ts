import { pythonExclusions } from "../exclusions.js";
import { pythonFormatting } from "./python.js";
import type { ProjectDefinition } from "./types.js";

export const djangoProject: ProjectDefinition = {
  id: "django",
  label: "Django",
  description: "A Django project, with Django's own system checks.",
  languages: ["python"],
  ui: [],
  standard: "community",
  globals: "browser",
  usesPackages: false,
  formatting: pythonFormatting,
  exclusions: pythonExclusions,
};
