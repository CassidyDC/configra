import { parseArgs } from "node:util";
import type { CommandName, ConflictAction, Diagnostic } from "../contracts.js";
import { acceptsOption, commands, options } from "./options.js";

/**
 * Parsed command-line arguments before selection validation. List values are `[]` when passed empty.
 */
export interface ParsedArgs {
  command: CommandName | undefined;
  help: boolean;
  version: boolean;
  json: boolean;
  cwd?: string;
  config?: string;
  project?: string;
  packages?: string[];
  layout?: string;
  languages?: string[];
  ui?: string[];
  standards?: string[];
  tools?: string[];
  addTools?: string[];
  removeTools?: string[];
  commitMessages?: string;
  agentCommits?: string;
  pythonInstaller?: string;
  pythonEnvironment?: string;
  xcodeScheme?: string;
  sqlDialect?: string;
  interactive: boolean;
  yes: boolean;
  onConflict?: string;

  /** Decisions for individual conflicts from `--decision`, by conflict ID. */
  decisions?: Record<string, ConflictAction>;
  dryRun: boolean;
  exitCode: boolean;
  install: boolean;
  installHooks: boolean;

  /** False when the wizard plans its starting point or its answers, instead of what the flags alone select. */
  toolsPassed?: boolean;

  /** True when any flag selects what to generate, which skips the automatic wizard. */
  hasSelectionFlags: boolean;
}

export type ParseResult =
  { ok: true; args: ParsedArgs } | { ok: false; args: Partial<ParsedArgs>; diagnostics: Diagnostic[] };

const selectionFlags = [
  "project",
  "package",
  "layout",
  "languages",
  "ui",
  "standard",
  "tools",
  "add-tools",
  "remove-tools",
  "commit-messages",
  "agent-commits",
  "python-installer",
  "python-environment",
  "xcode-scheme",
  "sql-dialect",
];

/**
 * Splits a comma-separated list. An empty value is an explicit empty list.
 */
function splitList(value: string | undefined): string[] | undefined {
  if (value === undefined) {
    return undefined;
  }

  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
}

/**
 * Parses the `--decision <id>=<action>` values. The value splits at its last `=`, because a conflict ID
 * can hold one.
 */
function parseDecisions(values: readonly string[], diagnostics: Diagnostic[]): Record<string, ConflictAction> {
  const decisions: Record<string, ConflictAction> = {};

  for (const value of values) {
    const split = value.lastIndexOf("=");
    const id = split === -1 ? "" : value.slice(0, split);
    const action = value.slice(split + 1);

    if (id === "" || (action !== "retain" && action !== "replace")) {
      diagnostics.push({
        code: "ARG_INVALID_VALUE",
        severity: "error",
        message: `--decision expects <id>=<action> with the action retain or replace, such as .editorconfig=replace, not "${value}".`,
      });
    } else if (id in decisions) {
      diagnostics.push({
        code: "ARG_INVALID_VALUE",
        severity: "error",
        message: `--decision was passed more than once for ${id}.`,
      });
    } else {
      decisions[id] = action;
    }
  }

  return decisions;
}

/**
 * Converts a `parseArgs` error into a stable diagnostic.
 */
function parseError(error: unknown): Diagnostic {
  const err = error as { code?: string; message?: string };
  const message = err.message ?? String(error);

  const code =
    err.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION"
      ? "ARG_UNKNOWN_OPTION"
      : err.code === "ERR_PARSE_ARGS_INVALID_OPTION_VALUE"
        ? "ARG_INVALID_OPTION_VALUE"
        : err.code === "ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL"
          ? "ARG_UNEXPECTED_ARGUMENT"
          : "ARG_INVALID";

  return { code, severity: "error", message: message.replace(/\. To specify a positional argument.*$/s, ".") };
}

/**
 * Parses the arguments against the option table and checks command availability, conflicts, and requirements.
 */
export function parseCliArgs(argv: readonly string[]): ParseResult {
  const config = Object.fromEntries(
    options.map((option) => [
      option.name,
      { type: option.type, multiple: option.multiple ?? false, ...(option.short ? { short: option.short } : {}) },
    ]),
  );

  let parsed: ReturnType<typeof parseArgs<{ options: typeof config; allowPositionals: true; strict: true }>>;

  try {
    parsed = parseArgs({ args: [...argv], options: config, allowPositionals: true, strict: true });
  } catch (error) {
    const json = argv.includes("--json");

    return { ok: false, args: { json }, diagnostics: [parseError(error)] };
  }

  const values = parsed.values as Record<string, string | boolean | string[] | undefined>;
  const diagnostics: Diagnostic[] = [];
  const [first, ...rest] = parsed.positionals;
  let command: CommandName | undefined;

  if (first !== undefined) {
    const known = commands.find((candidate) => candidate.name === first);

    if (known) {
      command = known.name;
    } else {
      diagnostics.push({
        code: "ARG_UNKNOWN_COMMAND",
        severity: "error",
        message: `Unknown command "${first}". Use ${commands.map((candidate) => candidate.name).join(" or ")}.`,
      });
    }
  }

  if (rest.length > 0) {
    diagnostics.push({
      code: "ARG_UNEXPECTED_ARGUMENT",
      severity: "error",
      message: `Unexpected argument "${rest[0]}".`,
    });
  }

  const given = options.filter((option) => values[option.name] !== undefined && values[option.name] !== false);
  const reportedConflicts = new Set<string>();

  for (const option of given) {
    if (!acceptsOption(option, command)) {
      diagnostics.push({
        code: "ARG_OPTION_NOT_SUPPORTED",
        severity: "error",
        message: command
          ? `--${option.name} isn't supported by ${command}.`
          : `--${option.name} needs a command: init or update.`,
      });
    }

    for (const other of option.conflicts ?? []) {
      const pair = [option.name, other].sort().join(" ");

      if (given.some((candidate) => candidate.name === other) && !reportedConflicts.has(pair)) {
        reportedConflicts.add(pair);
        diagnostics.push({
          code: "ARG_CONFLICT",
          severity: "error",
          message: `--${option.name} can't be combined with --${other}.`,
        });
      }
    }

    for (const required of option.requires ?? []) {
      if (!given.some((candidate) => candidate.name === required)) {
        diagnostics.push({
          code: "ARG_REQUIRES",
          severity: "error",
          message: `--${option.name} requires --${required}.`,
        });
      }
    }

    if (option.values && option.type === "string" && !option.multiple && !option.list) {
      const value = values[option.name] as string;

      if (!option.values.includes(value)) {
        diagnostics.push({
          code: "ARG_INVALID_VALUE",
          severity: "error",
          message: `--${option.name} must be one of ${option.values.join(", ")}, not "${value}".`,
        });
      }
    }
  }

  const str = (name: string) => values[name] as string | undefined;
  const bool = (name: string) => values[name] === true;
  const list = (name: string) => values[name] as string[] | undefined;

  // An empty value clears the saved list, as it does for the comma-separated lists.
  const packages = list("package")?.filter((path) => path.trim() !== "");

  const args: ParsedArgs = {
    command,
    help: bool("help"),
    version: bool("version"),
    json: bool("json"),
    interactive: bool("interactive"),
    yes: bool("yes"),
    dryRun: bool("dry-run"),
    exitCode: bool("exit-code"),
    install: bool("install"),
    installHooks: bool("install-hooks"),
    hasSelectionFlags: given.some((option) => selectionFlags.includes(option.name)),
  };

  const assign = <K extends keyof ParsedArgs>(key: K, value: ParsedArgs[K] | undefined) => {
    if (value !== undefined) {
      args[key] = value;
    }
  };

  assign("cwd", str("cwd"));
  assign("config", str("config"));
  assign("project", str("project"));
  assign("packages", packages);
  assign("layout", str("layout"));
  assign("languages", splitList(str("languages")));
  assign("ui", splitList(str("ui")));
  assign("standards", list("standard"));
  assign("tools", splitList(str("tools")));
  assign("addTools", splitList(str("add-tools")));
  assign("removeTools", splitList(str("remove-tools")));
  assign("commitMessages", str("commit-messages"));
  assign("agentCommits", str("agent-commits"));
  assign("pythonInstaller", str("python-installer"));
  assign("pythonEnvironment", str("python-environment"));
  assign("xcodeScheme", str("xcode-scheme"));
  assign("sqlDialect", str("sql-dialect"));
  assign("onConflict", str("on-conflict"));

  const decisionValues = list("decision");

  if (decisionValues !== undefined) {
    args.decisions = parseDecisions(decisionValues, diagnostics);
  }

  return diagnostics.length > 0 ? { ok: false, args, diagnostics } : { ok: true, args };
}
