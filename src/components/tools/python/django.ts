/**
 * Django's own system checks, run through the project's `manage.py` with the settings it names.
 */

import type { ResolvedCheck } from "../../../contracts.js";
import { pythonExclusions } from "../../exclusions.js";
import { emptyContribution } from "../shared.js";
import type { ToolDefinition } from "../types.js";
import { pythonToolFile, pythonToolScript } from "./shared.js";

export const djangoCheckTool: ToolDefinition = {
  id: "django-check",
  label: "Django system checks",
  description: "Runs `manage.py check` with the project's settings.",
  languages: ["python"],
  exclusions: pythonExclusions,
  presets: ["django"],
  idle: (settings) => (settings.python.manage === undefined ? "the project has no manage.py" : undefined),
  idleRemedy: "Create the project with `django-admin startproject` first",
  checks: (settings): ResolvedCheck[] => [
    {
      id: "django-check",
      tool: "django-check",
      script: "lint:django",
      command: { executable: "node", args: [pythonToolScript, settings.python.manage ?? "manage.py", "check"] },
      hook: "pre-push",
      extensions: settings.extensions.python ?? [],
      usesStagedFiles: false,
      direct: true,
      aggregate: "lint",
    },
  ],
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.files.push(pythonToolFile("django-check", settings));

    return contribution;
  },
};
