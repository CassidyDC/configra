/**
 * The saved-selections schema for `.configra/config.json`, published as `config.v1.json`.
 */

import { Type, type Static, type TOptional, type TUnsafe } from "typebox";
import { languages } from "../components/languages/index.js";
import { configPath } from "../constants.js";
import {
  agentCommitModes,
  commitMessageModes,
  languageIds,
  layoutIds,
  presetIds,
  pythonInstallers,
  sqlDialects,
  toolIds,
  uiIds,
  type LanguageId,
  type StandardId,
} from "../ids.js";
import { literals } from "./shared.js";

/** A coding standard for each language, from the ones the language has. */
const standardsProperties = Object.fromEntries(
  languageIds.map((id) => [
    id,
    Type.Optional(Type.Unsafe<StandardId>(literals(Object.keys(languages[id].standards) as StandardId[]))),
  ]),
) as Record<LanguageId, TOptional<TUnsafe<StandardId>>>;

/** The formatting settings EditorConfig and Prettier share. */
const formattingProperties = {
  indentStyle: Type.Optional(literals(["space", "tab"])),
  indentSize: Type.Optional(Type.Integer({ minimum: 1, maximum: 16 })),
  lineWidth: Type.Optional(Type.Integer({ minimum: 20, maximum: 400 })),
  endOfLine: Type.Optional(literals(["lf", "crlf"])),
  quoteStyle: Type.Optional(literals(["double", "single"])),
  semicolons: Type.Optional(Type.Boolean()),
  trailingCommas: Type.Optional(literals(["all", "es5", "none"])),
  bracketSpacing: Type.Optional(Type.Boolean()),
};

const phpTargetVersion = Type.String({
  pattern: "^\\d+\\.\\d+$",
  description: "The lowest PHP version the code supports.",
});

const pythonSchema = Type.Object(
  {
    installer: Type.Optional(
      literals(
        pythonInstallers,
        "What installs the Python tools. Configra fills it in when the project's files settle it, and declares no packages without it.",
      ),
    ),
    environment: Type.Optional(
      Type.String({
        description:
          "The virtual environment pip installs into, relative to the project root. Without it, the checks use .venv or venv, or the activated one.",
      }),
    ),
  },
  { additionalProperties: false },
);

const xcodeSchema = Type.Object(
  { scheme: Type.Optional(Type.String({ description: "The shared Xcode scheme the xcodebuild tool builds." })) },
  { additionalProperties: false },
);

const sqlSchema = Type.Object(
  { dialect: Type.Optional(literals(sqlDialects, "The dialect the sqlfluff tool reads.")) },
  { additionalProperties: false },
);

const phpstanLevel = Type.Integer({ minimum: 0, maximum: 10 });
const wordpressMinimumVersion = Type.String({ pattern: "^\\d+\\.\\d+(\\.\\d+)?$" });

/** The settings one package of a nested layout sets for itself. */
const overridesSchema = Type.Object(
  {
    project: Type.Optional(
      literals(presetIds, "The package's preset. Configra fills it in from what the directory holds."),
    ),
    languages: Type.Optional(Type.Array(literals(languageIds), { description: "Replaces the inherited languages." })),
    ui: Type.Optional(Type.Array(literals(uiIds), { description: "Replaces the inherited UI frameworks." })),
    standards: Type.Optional(
      Type.Object(standardsProperties, {
        additionalProperties: false,
        description: "Merges with the inherited standards by language.",
      }),
    ),
    tools: Type.Optional(Type.Array(literals(toolIds), { description: "Replaces the inherited tools." })),
    formatting: Type.Optional(
      Type.Object(formattingProperties, {
        additionalProperties: false,
        description: "Merges with the inherited formatting settings.",
      }),
    ),
    php: Type.Optional(
      Type.Object(
        { targetVersion: Type.Optional(phpTargetVersion), phpstanLevel: Type.Optional(phpstanLevel) },
        { additionalProperties: false },
      ),
    ),
    python: Type.Optional(pythonSchema),
    xcode: Type.Optional(xcodeSchema),
    sql: Type.Optional(sqlSchema),
    wordpress: Type.Optional(
      Type.Object({ minimumVersion: Type.Optional(wordpressMinimumVersion) }, { additionalProperties: false }),
    ),
  },
  { additionalProperties: false },
);

export const configSchema = Type.Object(
  {
    $schema: Type.Optional(Type.String({ description: "The JSON Schema for this file. Configra writes it." })),
    version: Type.Literal(1, { description: "The config schema version." }),
    project: literals(presetIds, "The project preset."),
    layout: Type.Optional(
      literals(
        layoutIds,
        "How the selected packages are checked: by the root's tooling in the single layout, the default, or each by tooling of its own in the nested layout.",
      ),
    ),
    packages: Type.Optional(
      Type.Array(Type.String(), {
        description:
          "The selected packages, relative to the project root: a WordPress site's plugin and theme directories or single-file must-use plugins, and in the nested layout the directories that get tooling of their own. An npm workspace that the root package.json registers is listed by its registered name instead of its path.",
      }),
    ),
    overrides: Type.Optional(
      Type.Record(Type.String(), overridesSchema, {
        description:
          "Each package's own settings in the nested layout, keyed by its entry in `packages`. A package inherits everything it leaves out from the nearest selected package that contains it, or from the project. The single layout keeps the entries without applying them.",
      }),
    ),
    languages: Type.Optional(
      Type.Array(literals(languageIds), { description: "Selected languages. Replaces the preset's list." }),
    ),
    ui: Type.Optional(
      Type.Array(literals(uiIds), { description: "Selected UI frameworks. Replaces the preset's list." }),
    ),
    standards: Type.Optional(
      Type.Object(standardsProperties, {
        additionalProperties: false,
        description: "Coding standard per language. Merges with the preset's standard by language.",
      }),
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
    agentCommits: Type.Optional(
      literals(
        agentCommitModes,
        "When the generated AGENTS.md tells an agent to commit: on-request, the default, or when-verified, after the checks pass.",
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
      Type.Object(formattingProperties, {
        additionalProperties: false,
        description: "Formatting settings shared by EditorConfig and Prettier.",
      }),
    ),
    php: Type.Optional(
      Type.Object(
        {
          targetVersion: Type.Optional(phpTargetVersion),
          phpstanLevel: Type.Optional(phpstanLevel),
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
    python: Type.Optional(pythonSchema),
    xcode: Type.Optional(xcodeSchema),
    sql: Type.Optional(sqlSchema),
    wordpress: Type.Optional(
      Type.Object(
        {
          minimumVersion: Type.Optional(wordpressMinimumVersion),
          packages: Type.Optional(
            Type.Record(
              Type.String(),
              Type.Object(
                { textDomain: Type.Optional(Type.String()), prefix: Type.Optional(Type.String()) },
                { additionalProperties: false },
              ),
              {
                description:
                  "The text domain and prefix of each selected plugin or theme, keyed by its entry in `packages`. The plugin or theme at the project root has the key `.`.",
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
