/**
 * What a directory's own files say about its SQL and TOML tools: the dialect its SQLFluff configuration names,
 * and the TOML tools it already sets up.
 */

import type { Selections, SqlDialect, TomlSetup } from "../contracts.js";
import { sqlDialects } from "../ids.js";
import type { Snapshot } from "../platform/filesystem.js";
import { getAt } from "./edits.js";
import { parseToml } from "./toml.js";

/** The files Taplo reads its configuration from. */
const taploFiles = [".taplo.toml", "taplo.toml"];

/**
 * Reads the dialect the directory's own `.sqlfluff` names.
 */
export function ownSqlDialect(snapshot: Snapshot): SqlDialect | undefined {
  const name = /^\s*dialect\s*=\s*(\w+)\s*$/m.exec(snapshot.read(".sqlfluff") ?? "")?.[1];

  return sqlDialects.find((id) => id === name);
}

/**
 * Selects the dialect the project's own `.sqlfluff` names for an SQLFluff that has none selected.
 */
export function withSqlDialect(selections: Selections, snapshot: Snapshot): Selections {
  if (selections.sql.dialect !== undefined || !selections.tools.includes("sqlfluff")) {
    return selections;
  }

  const dialect = ownSqlDialect(snapshot);

  return dialect === undefined ? selections : { ...selections, sql: { dialect } };
}

/**
 * Finds the TOML setup that generating Tombi's would undo or hide.
 */
export function tomlSetup(snapshot: Snapshot): TomlSetup {
  const taplo = taploFiles.find((path) => snapshot.exists(path));
  const pyproject = parseToml(snapshot.read("pyproject.toml") ?? "");

  return {
    ...(taplo === undefined ? {} : { taplo }),
    tombiTable: pyproject !== undefined && getAt(pyproject, ["tool", "tombi"]) !== undefined,
  };
}
