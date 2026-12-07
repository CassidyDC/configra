/**
 * The saved-selections schema for `.configra/config.json`, published as `config.v1.json`.
 */

import { Type, type Static } from "typebox";
import { configPath } from "../constants.js";
import { commitMessageModes, languageIds, presetIds, standardIds, toolIds, uiIds } from "../ids.js";
import { literals } from "./shared.js";

const standard = literals(standardIds);

export const configSchema = Type.Object(
  {
    $schema: Type.Optional(Type.String({ description: "The JSON Schema for this file. Configra writes it." })),
    version: Type.Literal(1, { description: "The config schema version." }),
    project: literals(presetIds, "The project preset."),
    packages: Type.Optional(
      Type.Array(Type.String(), {
        description:
          "A WordPress site's selected plugin and theme directories, or single-file must-use plugins, relative to the project root.",
      }),
    ),
    languages: Type.Optional(
      Type.Array(literals(languageIds), { description: "Selected languages. Replaces the preset's list." }),
    ),
    ui: Type.Optional(
      Type.Array(literals(uiIds), { description: "Selected UI frameworks. Replaces the preset's list." }),
    ),
    standards: Type.Optional(
      Type.Object(
        {
          javascript: Type.Optional(standard),
          typescript: Type.Optional(standard),
          css: Type.Optional(standard),
          php: Type.Optional(standard),
        },
        {
          additionalProperties: false,
          description: "Coding standard per language. Merges with the preset's standard by language.",
        },
      ),
    ),
    tools: Type.Optional(
      Type.Array(literals(toolIds), {
        description:
          "Selected tools. Replaces the default list: editorconfig, gitignore, gitattributes, prettier, markdownlint, and lefthook, plus the tools for the selected languages. A tool with nothing to check, such as a PHP tool before a WordPress site selects a plugin or theme, stays here but isn't set up.",
      }),
    ),
    commitMessages: Type.Optional(
      literals(
        commitMessageModes,
        "How the commit-msg hook checks subjects. Defaults to plain, or to off without the lefthook tool.",
      ),
    ),
    exclusions: Type.Optional(
      Type.Object(
        {
          add: Type.Optional(
            Type.Array(Type.String(), {
              description:
                "Extra exclusions: a directory name such as `generated/`, which matches at any depth, a directory path such as `docs/api/`, which is relative to the project root, or a file-name glob such as `*.min.js`.",
            }),
          ),
          remove: Type.Optional(
            Type.Array(Type.String(), { description: "Default exclusions to drop, such as `dist/`." }),
          ),
        },
        { additionalProperties: false, description: "Changes to the directories and files every check skips." },
      ),
    ),
    repositories: Type.Optional(
      Type.Array(Type.String(), {
        description:
          "Nested Git repositories inside the project, relative to its root. Configra adds each one discovery finds, and every check skips them. Add one discovery missed by hand, and remove one by deleting it here.",
      }),
    ),
    formatting: Type.Optional(
      Type.Object(
        {
          indentStyle: Type.Optional(literals(["space", "tab"])),
          indentSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 16 })),
          lineWidth: Type.Optional(Type.Integer({ minimum: 20, maximum: 400 })),
          endOfLine: Type.Optional(literals(["lf", "crlf"])),
          quoteStyle: Type.Optional(literals(["double", "single"])),
          semicolons: Type.Optional(Type.Boolean()),
          trailingCommas: Type.Optional(literals(["all", "es5", "none"])),
          bracketSpacing: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false, description: "Formatting settings shared by EditorConfig and Prettier." },
      ),
    ),
    php: Type.Optional(
      Type.Object(
        {
          targetVersion: Type.Optional(
            Type.String({ pattern: "^\\d+\\.\\d+$", description: "The lowest PHP version the code supports." }),
          ),
          phpstanLevel: Type.Optional(Type.Integer({ minimum: 0, maximum: 10 })),
          scanDirectories: Type.Optional(
            Type.Object(
              { remove: Type.Optional(Type.Array(Type.String())) },
              {
                additionalProperties: false,
                description:
                  "Directories PHPStan neither analyses nor scans for symbols, such as `wp-content/plugins/large-plugin`.",
              },
            ),
          ),
        },
        { additionalProperties: false },
      ),
    ),
    wordpress: Type.Optional(
      Type.Object(
        {
          minimumVersion: Type.Optional(Type.String({ pattern: "^\\d+\\.\\d+(\\.\\d+)?$" })),
          packages: Type.Optional(
            Type.Record(
              Type.String(),
              Type.Object(
                { textDomain: Type.Optional(Type.String()), prefix: Type.Optional(Type.String()) },
                { additionalProperties: false },
              ),
              {
                description:
                  "The text domain and prefix of each selected plugin or theme, keyed by its path. The plugin or theme at the project root has the key `.`.",
              },
            ),
          ),
        },
        { additionalProperties: false },
      ),
    ),
    decisions: Type.Optional(
      Type.Record(Type.String(), Type.Literal("retain"), {
        description: "Conflicts settled by keeping the existing content, keyed by conflict ID.",
      }),
    ),
  },
  {
    additionalProperties: false,
    title: "Configra selections",
    description: `Saved Configra selections in ${configPath}.`,
  },
);

export type SavedConfig = Static<typeof configSchema>;
