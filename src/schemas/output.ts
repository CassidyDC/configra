/**
 * The schemas of the JSON documents Configra prints: the run document, published as `output.v1.json`, and
 * the version document, published as `version.v1.json`. The contract types derive from them.
 */

import { Type, type Static } from "typebox";
import type { Diagnostic } from "../diagnostics.js";
import { languageIds, presetIds, uiIds } from "../ids.js";
import { configSchema } from "./config.js";
import { jsonValue, literals } from "./shared.js";

// The published `code` stays a plain string, so a new code isn't a schema change. Configra's own type
// narrows it to the catalog.
const diagnosticSchema = Type.Unsafe<Diagnostic>(
  Type.Object(
    {
      code: Type.String({ description: "A stable diagnostic code, such as SELECTION_UNKNOWN_ID." }),
      severity: literals(["error", "warning", "info"]),
      message: Type.String(),
      path: Type.Optional(Type.String({ description: "A project-relative path, when the diagnostic concerns one." })),
    },
    { additionalProperties: false },
  ),
);

const changeDetailSchema = Type.Object(
  {
    kind: literals(["add-line", "remove-line", "set-field", "remove-field", "add-item", "remove-item"]),
    target: Type.String({
      description: "The line, or a JSON Pointer to the field or to the array that holds the item.",
    }),
    value: Type.Optional(jsonValue()),
    previous: Type.Optional(jsonValue()),
  },
  { additionalProperties: false },
);

/** A line or field change inside a shared file. */
export type ChangeDetail = Static<typeof changeDetailSchema>;

const changeSchema = Type.Object(
  {
    path: Type.String(),
    action: literals(["create", "update", "delete"]),
    ownership: literals(["file", "entry", "lines", "fields", "settings", "selections", "state"]),
    reason: Type.String(),
    details: Type.Array(changeDetailSchema),
  },
  { additionalProperties: false },
);

/** One planned change to a file, as shown in previews and the JSON plan. */
export type PlannedChange = Static<typeof changeSchema>;

const conflictActionSchema = literals(["retain", "replace"]);

export type ConflictAction = Static<typeof conflictActionSchema>;

const conflictSchema = Type.Object(
  {
    id: Type.String({ description: "A stable conflict ID: a path, or a path and JSON Pointer or line after #." }),
    path: Type.String(),
    kind: literals(["unowned-content", "edited-owned", "deleted-owned", "competing-config"]),
    message: Type.String(),
    options: Type.Array(conflictActionSchema),
    decision: Type.Optional(conflictActionSchema),
  },
  { additionalProperties: false },
);

/** Existing content that Configra can't change without a decision. */
export type Conflict = Static<typeof conflictSchema>;

const proposalSchema = Type.Object(
  { path: Type.String(), content: Type.String(), reason: Type.String() },
  { additionalProperties: false },
);

/** Content Configra would write to a file the project already has, for the project to adopt by hand. */
export type Proposal = Static<typeof proposalSchema>;

const commandSchema = Type.Object(
  {
    phase: literals(["install", "activate-hooks"]),
    manager: Type.Optional(literals(["npm", "composer", "uv", "pip"])),
    executable: Type.String(),
    args: Type.Array(Type.String()),
    cwd: Type.String({ description: "The working directory, relative to the project root." }),
    approved: Type.Boolean(),
  },
  { additionalProperties: false },
);

/** A command Configra runs in a later phase, with its working directory relative to the project root. */
export type PlannedCommand = Static<typeof commandSchema>;

const prerequisiteSchema = Type.Object(
  {
    name: Type.String({ description: "The program, such as `node`, `composer`, or `actionlint`." }),
    required: Type.String({ description: "The lowest version, such as `>=24.15.0`, or `any version`." }),
    found: Type.Union([Type.String(), Type.Null()]),
    status: literals(["ok", "missing", "unsupported"]),
    neededFor: Type.Array(Type.String()),
  },
  { additionalProperties: false },
);

/** A tool or runtime the generated checks or requested phases need. */
export type Prerequisite = Static<typeof prerequisiteSchema>;

const discoverySchema = Type.Object(
  {
    project: literals(presetIds, "The preset that fits what the target holds."),
    wordpress: Type.Object({
      kind: literals(["site", "wp-content", "ambiguous", "plugin", "theme", "none"], "What the target looks like."),
      candidates: Type.Array(Type.String()),
      links: Type.Array(Type.String(), {
        description: "Plugins and themes that are symbolic links, which Configra doesn't check.",
      }),
    }),
    packages: Type.Array(Type.String(), {
      description:
        "Directories below the root that hold a manifest of their own, which the nested layout can set up as packages: package.json, composer.json, pyproject.toml, setup.py, manage.py, go.mod, Cargo.toml, or an Xcode project.",
    }),
    workspaces: Type.Array(Type.Object({ name: Type.String(), path: Type.String() }, { additionalProperties: false }), {
      description:
        "The npm workspaces the root package.json registers, each with the name that selects it and its directory.",
    }),
    repositories: Type.Array(Type.String()),
    languages: Type.Array(literals(languageIds)),
    ui: Type.Array(literals(uiIds)),
    packageManagers: Type.Array(Type.String()),
  },
  { additionalProperties: false },
);

/** Advisory findings about the project that help choose selections. */
export type DiscoveryReport = Static<typeof discoverySchema>;

const dependencyChangesSchema = Type.Object({
  npm: Type.Object({ add: Type.Record(Type.String(), Type.String()), remove: Type.Array(Type.String()) }),
  composer: Type.Object({ add: Type.Record(Type.String(), Type.String()), remove: Type.Array(Type.String()) }),
  python: Type.Object({ add: Type.Record(Type.String(), Type.String()), remove: Type.Array(Type.String()) }),
});

/** Dependencies a plan adds or removes, by package manager. */
export type DependencyChanges = Static<typeof dependencyChangesSchema>;

const scriptSchema = Type.Object(
  {
    name: Type.String(),
    command: Type.String(),
    writes: Type.Boolean(),
    package: Type.Optional(
      Type.String({
        description: "The nested package whose package.json holds the script, relative to the project root.",
      }),
    ),
  },
  { additionalProperties: false },
);

/** A package script the plan adds. */
export type ScriptSummary = Static<typeof scriptSchema>;

const phaseSchema = Type.Object(
  {
    phase: literals(["apply", "install", "activate-hooks"]),
    manager: Type.Optional(literals(["npm", "composer", "uv", "pip"])),
    status: literals(["done", "skipped", "failed"]),
    message: Type.Optional(Type.String()),
    cwd: Type.Optional(
      Type.String({
        description: "The nested package the phase ran in, relative to the project root, when it isn't the root.",
      }),
    ),
  },
  { additionalProperties: false },
);

/** The outcome of one phase of an applied run. */
export type PhaseRecord = Static<typeof phaseSchema>;

const { $schema: _schemaProperty, ...selectionProperties } = configSchema.properties;

export const outputSchema = Type.Object(
  {
    version: Type.Literal(1, { description: "The output schema version." }),
    configra: Type.String({ description: "The Configra version that produced the document." }),
    command: Type.Union([literals(["init", "update"]), Type.Null()]),
    status: literals(["ok", "changes", "conflicts", "error"]),
    exitCode: Type.Integer(),
    dryRun: Type.Boolean(),
    selections: Type.Optional(Type.Object(selectionProperties, { additionalProperties: false })),
    changes: Type.Array(changeSchema),
    conflicts: Type.Array(conflictSchema),
    proposals: Type.Array(proposalSchema, {
      description:
        "Content for files the project already has that Configra never replaces, such as AGENTS.md, to adopt by hand. Each one is listed while the file differs.",
    }),
    dependencies: dependencyChangesSchema,
    scripts: Type.Array(scriptSchema),
    hooks: Type.Array(
      Type.Object({ hook: Type.String(), name: Type.String(), run: Type.String() }, { additionalProperties: false }),
    ),
    prerequisites: Type.Array(prerequisiteSchema),
    commands: Type.Array(commandSchema),
    phases: Type.Optional(Type.Array(phaseSchema)),
    discovery: Type.Optional(discoverySchema),
    diagnostics: Type.Array(diagnosticSchema),
  },
  {
    additionalProperties: false,
    title: "Configra result",
    description: "The versioned JSON document Configra prints with --json.",
  },
);

/** The versioned JSON document Configra prints with `--json`. */
export type OutputDocument = Static<typeof outputSchema>;

export const versionSchema = Type.Object(
  {
    version: Type.Literal(1, { description: "The version document's schema version." }),
    configra: Type.String({ description: "The installed Configra version." }),
    minimums: Type.Object(
      {
        node: Type.String(),
        npm: Type.String(),
        php: Type.String(),
        composer: Type.String(),
        python: Type.String(),
        uv: Type.String(),
        git: Type.String(),
      },
      {
        additionalProperties: false,
        description:
          "The lowest version of each program the generated checks and their installs support, such as 24.15.0. PHP and Composer are needed only for the PHP tools, Python only for the Python tools, and uv only when it installs them.",
      },
    ),
  },
  {
    additionalProperties: false,
    title: "Configra version",
    description: "The versioned JSON document `configra --version --json` prints.",
  },
);

/** The JSON document `configra --version --json` prints. */
export type VersionDocument = Static<typeof versionSchema>;
