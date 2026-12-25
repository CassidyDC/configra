/**
 * The ownership-state schema for `.configra/state.json`, which Configra alone reads and writes.
 */

import { Type, type Static } from "typebox";
import { statePath } from "../constants.js";
import { jsonValue } from "./shared.js";

const fileEntry = Type.Object({ kind: Type.Literal("file"), hash: Type.String() }, { additionalProperties: false });

const entryFileEntry = Type.Object({ kind: Type.Literal("entry") }, { additionalProperties: false });

const linesEntry = Type.Object(
  { kind: Type.Literal("lines"), lines: Type.Array(Type.String()) },
  { additionalProperties: false },
);

const fieldsEntry = Type.Object(
  { kind: Type.Literal("fields"), fields: Type.Record(Type.String(), jsonValue()) },
  { additionalProperties: false },
);

const settingsEntry = Type.Object(
  {
    kind: Type.Literal("settings"),
    keys: Type.Record(Type.String(), jsonValue()),
    items: Type.Record(Type.String(), Type.Array(Type.String())),
    starter: Type.Optional(
      Type.String({ description: "The comments Configra started the file with, which go with its last setting." }),
    ),
  },
  { additionalProperties: false },
);

/** What Configra owns in one file. */
export const stateEntry = Type.Union([fileEntry, entryFileEntry, linesEntry, fieldsEntry, settingsEntry]);

/** The nested packages that have their own tooling, by directory. */
export const statePackages = Type.Record(
  Type.String(),
  Type.Object({ pendingComposer: Type.Optional(Type.Array(Type.String())) }, { additionalProperties: false }),
  {
    description:
      "The nested packages that have their own tooling, by directory, each with its own pending Composer packages.",
  },
);

export const stateSchema = Type.Object(
  {
    version: Type.Literal(1),
    configraVersion: Type.String(),
    files: Type.Record(Type.String(), stateEntry),
    pendingComposer: Type.Optional(
      Type.Array(Type.String(), {
        description:
          "Composer packages whose composer.json declarations changed since the last successful Composer install, which the next install reconciles in composer.lock.",
      }),
    ),
    packages: Type.Optional(statePackages),
  },
  {
    additionalProperties: false,
    title: "Configra ownership state",
    description: `Configra-owned ownership state in ${statePath}.`,
  },
);

export type OwnershipState = Static<typeof stateSchema>;

export type StateEntry = OwnershipState["files"][string];
