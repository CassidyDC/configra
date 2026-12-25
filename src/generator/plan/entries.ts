/**
 * Plans the entry files: the files a tool loads, such as `prettier.config.mjs`, which import Configra's
 * settings and stay the project's to edit.
 */

import type { FileContribution } from "../../contracts.js";
import { tools } from "../../components/registry.js";
import {
  addConflict,
  matchLineEndings,
  resultOf,
  startPlanning,
  unwritable,
  type PlanContext,
  type PlanResult,
} from "./context.js";

/** A string on one line, which can hold text that looks like a comment. */
const string = /"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'/;

/** A regular expression, which starts where a value can. */
const regularExpression = /(?<=(?:^|[=(,:;[!&|?{}])[ \t]*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\r\n])*\]|[^/\\[\r\n])+\//;

/** The comments of each kind of entry file, in the first group, and the text to skip while looking for them. */
const comments = {
  xml: /(<!--[\s\S]*?-->)/g,
  hash: new RegExp(`${string.source}|((?<=^|\\s)#.*)`, "gm"),
  slash: new RegExp(
    `${string.source}|\`(?:\\\\[\\s\\S]|[^\`\\\\])*\`|${regularExpression.source}|(/\\*[\\s\\S]*?\\*/|//.*)`,
    "gm",
  ),
};

/**
 * Returns whether an entry file loads Configra's file, and doesn't only name it in a comment.
 */
export function loadsReference(path: string, content: string, reference: string): boolean {
  const syntax = /\.xml(?:\.dist)?$/.test(path)
    ? comments.xml
    : // A file without an extension, such as `.stylelintrc`, holds YAML or JSON.
      /\.(?:neon|ya?ml|toml)(?:\.dist)?$|(?:^|\/)\.[^./]+$/.test(path)
      ? comments.hash
      : comments.slash;

  return content
    .replaceAll(syntax, (text: string, comment: string | undefined) => (comment === undefined ? text : ""))
    .includes(reference);
}

/**
 * Plans one entry file. A tool whose existing entry file the plan adopted under another name gets none.
 */
export function planEntry(base: PlanContext, file: FileContribution, adoptedEntries: ReadonlySet<string>): PlanResult {
  const context = startPlanning(base);
  const { snapshot } = context.input;
  const entry = snapshot.entry(file.path);
  const previous = context.previous[file.path];
  const mode = file.executable ? 0o755 : undefined;

  if (unwritable(context, file.path)) {
    return resultOf(context);
  }

  const current = entry.content;

  if (adoptedEntries.has(file.tool)) {
    return resultOf(context);
  }

  if (current === undefined) {
    context.changes.push({ path: file.path, action: "create", ownership: "entry", reason: file.reason, details: [] });
    context.writes.push({ path: file.path, content: file.content, ...(mode ? { mode } : {}) });
    context.files[file.path] = { kind: "entry" };

    return resultOf(context);
  }

  // An entry file that loads nothing, such as lefthook-project.yml, which lefthook.yml extends, is the
  // project's whatever it holds, so an existing one is adopted.
  const loads = file.reference === undefined || loadsReference(file.path, current, file.reference);

  if (previous?.kind === "entry" || loads) {
    context.files[file.path] = { kind: "entry" };

    if (file.reference !== undefined && !loads) {
      context.diagnostics.push({
        code: "ENTRY_MISSING_REFERENCE",
        severity: "warning",
        path: file.path,
        message: `${file.path} no longer loads ${file.reference.replace(/^\.\//, "")}, so Configra's ${tools[file.tool].label} settings don't apply. Import it again to use them.`,
      });
    }

    return resultOf(context);
  }

  const decision = addConflict(context, {
    id: file.path,
    path: file.path,
    kind: "unowned-content",
    message: `${file.path} already exists and doesn't load ${file.reference?.replace(/^\.\//, "") ?? "Configra's file"}.`,
  });

  if (decision === "replace") {
    context.changes.push({
      path: file.path,
      action: "update",
      ownership: "entry",
      reason: `${file.reason} (replacing existing content)`,
      details: [],
    });
    context.writes.push({
      path: file.path,
      content: matchLineEndings(file.content, current),
      ...(entry.mode ? { mode: entry.mode } : {}),
    });
    context.files[file.path] = { kind: "entry" };
  } else if (decision === "retain" && file.reference !== undefined) {
    context.diagnostics.push({
      code: "ENTRY_MISSING_REFERENCE",
      severity: "warning",
      path: file.path,
      message: /\.[cm]?js$/.test(file.path)
        ? `${file.path} doesn't import ${file.reference.replace(/^\.\//, "")}. Add \`import configra from "${file.reference}";\` and include it to use Configra's settings.`
        : `${file.path} doesn't load ${file.reference.replace(/^\.\//, "")}. Load it there to use Configra's settings.`,
    });
  }

  return resultOf(context);
}
