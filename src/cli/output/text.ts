/**
 * The text preview and outcome, rendered from the same document `--json` prints.
 */

import type { Diagnostic } from "../../contracts.js";
import { fromPointer } from "../../generator/edits.js";
import type { OutputDocument } from "../../schemas/output.js";

/**
 * Text styling that turns itself off when output isn't a terminal or `NO_COLOR` is set.
 */
export interface Style {
  bold: (text: string) => string;
  dim: (text: string) => string;
  green: (text: string) => string;
  yellow: (text: string) => string;
  red: (text: string) => string;
}

/**
 * Creates the text style for the current output.
 */
export function createStyle(enabled: boolean): Style {
  const wrap = (open: number, close: number) => (text: string) =>
    enabled ? `\u001B[${open}m${text}\u001B[${close}m` : text;

  return { bold: wrap(1, 22), dim: wrap(2, 22), green: wrap(32, 39), yellow: wrap(33, 39), red: wrap(31, 39) };
}

/**
 * Formats a JSON value for a change detail line.
 */
function formatValue(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * Where a preview's hints point: to flags, to the terminal prompts that follow a flag run, or to the
 * setup wizard's choices.
 */
export type HintMode = "flags" | "prompts" | "wizard";

/**
 * Renders the text preview of a document.
 */
export function renderText(document: OutputDocument, style: Style, target: string, hints: HintMode = "flags"): string {
  const lines: string[] = [];
  const heading = (text: string) => lines.push("", style.bold(text));
  const title = `Configra ${document.command ?? ""}${document.dryRun ? " (dry run)" : ""}`.trim();

  lines.push(`${style.bold(title)} in ${target}`);

  if (document.selections) {
    const s = document.selections;

    heading("Selections");
    lines.push(`  project          ${s.project}`);

    if (s.packages) {
      // In the nested layout, each package shows the preset it's set up with.
      const described = s.packages.map((path) => {
        const preset = s.layout === "nested" ? s.overrides?.[path]?.project : undefined;

        return preset ? `${path} (${preset})` : path;
      });

      lines.push(`  packages         ${described.length > 0 ? described.join(", ") : "(none: root files only)"}`);
    }

    if (s.layout === "nested") {
      lines.push("  layout           nested (each package directory carries its own setup)");
    }

    lines.push(`  languages        ${s.languages?.join(", ") || "(none)"}`);
    lines.push(`  ui               ${s.ui?.join(", ") || "(none)"}`);
    lines.push(
      `  standards        ${
        Object.entries(s.standards ?? {})
          .map(([language, standard]) => `${language}=${standard}`)
          .join(", ") || "(none)"
      }`,
    );
    lines.push(`  tools            ${s.tools?.join(", ") || "(none)"}`);
    lines.push(`  commit messages  ${s.commitMessages ?? "plain"}`);

    if (s.agentCommits !== undefined) {
      lines.push(`  agent commits    ${s.agentCommits}`);
    }
  }

  if (document.changes.length > 0 || document.selections) {
    heading("Changes");

    if (document.changes.length === 0) {
      lines.push("  No changes. Everything is up to date.");
    }

    const width = Math.max(...document.changes.map((change) => change.path.length), 0) + 2;

    for (const change of document.changes) {
      const color = change.action === "create" ? style.green : change.action === "delete" ? style.red : style.yellow;

      lines.push(`  ${color(change.action.padEnd(6))}  ${change.path.padEnd(width)}${style.dim(change.reason)}`);

      for (const detail of change.details) {
        const sign = detail.kind.startsWith("add") || detail.kind === "set-field" ? "+" : "-";
        const isField = detail.kind.endsWith("field") || detail.kind.endsWith("item");
        const target = isField ? fromPointer(detail.target).join(".") : detail.target;
        const item = detail.kind === "remove-item" ? detail.previous : detail.value;
        const value = item !== undefined ? ` ${formatValue(item)}` : "";
        const previous =
          detail.previous !== undefined && detail.kind === "set-field"
            ? style.dim(` (was ${formatValue(detail.previous)})`)
            : "";

        lines.push(`            ${sign} ${target}${detail.kind.endsWith("line") ? "" : value}${previous}`);
      }
    }
  }

  if (document.conflicts.length > 0) {
    heading("Conflicts");

    for (const conflict of document.conflicts) {
      const decision = conflict.decision ? style.dim(` -> ${conflict.decision}`) : style.yellow(" (needs a decision)");

      lines.push(`  ${conflict.id}${decision}`);
      lines.push(`    ${conflict.message}`);
    }

    if (document.conflicts.some((conflict) => !conflict.decision)) {
      const hint =
        hints !== "flags"
          ? "Configra asks how to settle each conflict next."
          : "Settle conflicts with --on-conflict retain|replace, or answer the prompts in a terminal.";

      lines.push(`  ${style.dim(hint)}`);
    }
  }

  for (const { path, content } of document.proposals) {
    heading(`Proposed for ${path}`);
    lines.push(`  The project's own ${path} stays as it is. Copy what you want from this into it.`, "");
    lines.push(
      ...content
        .trimEnd()
        .split("\n")
        .map((line) => `  ${line}`.trimEnd()),
    );
  }

  if (document.scripts.length > 0) {
    const width = Math.max(...document.scripts.map((script) => script.name.length)) + 2;
    const owners = [...new Set(document.scripts.map((script) => script.package))];

    // The root's scripts come first, then each nested package's own.
    for (const owner of owners) {
      heading(owner === undefined ? "Scripts (run from the project root)" : `Scripts (run from ${owner})`);

      for (const script of document.scripts.filter((candidate) => candidate.package === owner)) {
        lines.push(
          `  ${script.name.padEnd(width)}${script.command}${script.writes ? style.dim("  (writes files)") : ""}`,
        );
      }
    }
  }

  if (document.hooks.length > 0) {
    heading("Git hooks");

    const width = Math.max(15, ...document.hooks.map((hook) => hook.name.length + 1));

    for (const hook of document.hooks) {
      lines.push(`  ${hook.hook.padEnd(11)} ${hook.name.padEnd(width)}${style.dim(hook.run)}`);
    }
  }

  if (document.prerequisites.length > 0) {
    heading("Prerequisites");

    const width = Math.max(...document.prerequisites.map((prerequisite) => prerequisite.name.length)) + 2;

    for (const { name, status, found, required, neededFor } of document.prerequisites) {
      const state = status === "ok" ? style.green("ok") : style.yellow(status);
      const version = found === null ? `needs ${required}` : `${found} (needs ${required})`;

      lines.push(`  ${name.padEnd(width)}${state}  ${version}${style.dim(`  for ${neededFor.join(", ")}`)}`);
    }
  }

  if (document.commands.length > 0) {
    heading("Commands");

    for (const command of document.commands) {
      const install = command.phase === "install";

      const pending =
        hints === "wizard"
          ? install
            ? "runs with Generate and install"
            : "asked before applying"
          : `pass ${install ? "--install" : "--install-hooks"} to run`;
      const note = command.approved ? "" : style.dim(`  (${pending})`);

      lines.push(`  ${[command.executable, ...command.args].join(" ")}  ${style.dim(`in ${command.cwd}`)}${note}`);
    }
  }

  lines.push(...resultLines(document, style));

  if (document.discovery) {
    const { discovery } = document;

    heading("Discovery");
    lines.push(`  suggested preset    ${discovery.project}`);
    lines.push(`  detected languages  ${discovery.languages.join(", ") || "(none)"}`);
    lines.push(`  detected UI         ${discovery.ui.join(", ") || "(none)"}`);

    if (discovery.wordpress.kind !== "none") {
      lines.push(`  WordPress           ${discovery.wordpress.kind}`);
    }

    // Only a site has plugin and theme directories to select.
    if (!["none", "plugin", "theme"].includes(discovery.wordpress.kind)) {
      lines.push(`  candidates          ${discovery.wordpress.candidates.join(", ") || "(none)"}`);
    }

    if (discovery.packages.length > 0) {
      lines.push(`  nested candidates   ${discovery.packages.join(", ")}`);
    }

    if (discovery.workspaces.length > 0) {
      const workspaces = discovery.workspaces.map((workspace) => `${workspace.name} (${workspace.path})`);

      lines.push(`  npm workspaces      ${workspaces.join(", ")}`);
    }

    if (discovery.packageManagers.length > 0) {
      lines.push(`  package managers    ${discovery.packageManagers.join(", ")}`);
    }
  }

  lines.push(...diagnosticLines(document.diagnostics, style));

  return `${lines.join("\n")}\n`;
}

/**
 * Renders the outcome of each phase, with a blank line and heading before it.
 */
function resultLines(document: OutputDocument, style: Style): string[] {
  if (!document.phases || document.phases.length === 0) {
    return [];
  }

  return [
    "",
    style.bold("Result"),
    ...document.phases.map((phase) => {
      const color = phase.status === "done" ? style.green : phase.status === "failed" ? style.red : style.dim;

      const where = phase.cwd ? style.dim(`  in ${phase.cwd}`) : "";

      return `  ${phase.phase.padEnd(15)}${color(phase.status)}${where}${phase.message ? `  ${phase.message}` : ""}`;
    }),
  ];
}

/**
 * Renders diagnostics, with a blank line and heading before them.
 */
export function diagnosticLines(diagnostics: readonly Diagnostic[], style: Style): string[] {
  if (diagnostics.length === 0) {
    return [];
  }

  return [
    "",
    style.bold("Diagnostics"),
    ...diagnostics.map((diagnostic) => {
      const color =
        diagnostic.severity === "error" ? style.red : diagnostic.severity === "warning" ? style.yellow : style.dim;

      return `  ${color(diagnostic.severity)} ${diagnostic.code}: ${diagnostic.message}`;
    }),
  ];
}

/**
 * Renders what an approved run did: each phase's outcome and the diagnostics, without the preview the
 * user already approved.
 */
export function renderOutcome(document: OutputDocument, style: Style): string {
  return `${[...resultLines(document, style), ...diagnosticLines(document.diagnostics, style)].join("\n").trimStart()}\n`;
}
