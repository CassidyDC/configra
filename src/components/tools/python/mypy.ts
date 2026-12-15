/**
 * mypy's static type check, with a starter `mypy.ini` for a project that has no mypy configuration, and
 * the Django plugin for a Django project.
 */

import { posix } from "node:path";
import type { ResolvedCheck, ResolvedSettings } from "../../../contracts.js";
import { pathPattern, pythonExclusions } from "../../exclusions.js";
import { emptyContribution, wholeProjectPresets } from "../shared.js";
import type { ToolDefinition } from "../types.js";
import { declarePackages, pythonToolFile, pythonToolScript } from "./shared.js";

const entryFile = "mypy.ini";

/**
 * Renders the starter `mypy.ini`.
 */
function renderConfig(settings: ResolvedSettings): string {
  const { selections, python, exclusions } = settings;
  const django = selections.project === "django";
  const directory = posix.dirname(python.manage ?? "manage.py");

  return [
    "# mypy configuration. See https://mypy.readthedocs.io/en/stable/config_file.html",
    "",
    "[mypy]",
    "cache_dir = .cache/mypy",
    `exclude = ${pathPattern(exclusions)}`,

    // The plugin imports the settings module, which is beside manage.py.
    ...(django && directory !== "." ? [`mypy_path = $MYPY_CONFIG_FILE_DIR/${directory}`] : []),

    // The plugin stops mypy without its section, even when the environment names the settings instead.
    ...(django
      ? [
          "plugins = mypy_django_plugin.main",
          "",
          "[mypy.plugins.django-stubs]",
          ...(python.djangoSettings === undefined ? [] : [`django_settings_module = ${python.djangoSettings}`]),
        ]
      : []),
    "",
  ].join("\n");
}

export const mypyTool: ToolDefinition = {
  id: "mypy",
  label: "mypy",
  description: "Type-checks Python files, with django-stubs in a Django project.",
  languages: ["python"],
  exclusions: pythonExclusions,
  presets: wholeProjectPresets,
  optIn: true,
  checks: (settings): ResolvedCheck[] => [
    {
      id: "mypy",
      tool: "mypy",
      script: "lint:mypy",

      // A configuration that names its files decides what's checked, and a path here would replace that.
      command: {
        executable: "node",
        args: [pythonToolScript, "mypy", ...(settings.python.mypyConfig?.namesFiles === true ? [] : ["."])],
      },
      hook: "pre-push",
      extensions: settings.extensions.python ?? [],
      usesStagedFiles: false,
      direct: true,
      aggregate: "lint",
    },
  ],
  render: (settings) => {
    const contribution = emptyContribution();
    const existing = settings.python.mypyConfig?.path;

    contribution.files.push(pythonToolFile("mypy", settings));

    // An entry file that loads nothing is the project's whatever it holds, so an existing one stays as it is.
    if (existing === undefined || existing === entryFile) {
      contribution.files.push({
        tool: "mypy",
        path: entryFile,
        ownership: "entry",
        content: renderConfig(settings),
        reason: "Starter mypy configuration",
      });
    }

    contribution.settings.push(...declarePackages(settings, "mypy"));

    return contribution;
  },
};
