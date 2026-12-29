/**
 * Focused edits to JSON files with comments, such as VS Code's `settings.json`. An edit changes one key or
 * one array item and leaves every comment, the key order, and the layout of the rest as they are.
 */

import { parseTree, type Node, type ParseError } from "jsonc-parser";
import type { FormatSettings, JsonObject, JsonValue } from "../contracts.js";
import { byteOrderMark } from "../platform/json.js";
import { indentUnit } from "../components/tools/shared.js";

/** The formatting new content follows, so it passes the project's own Prettier check. */
export type JsoncStyle = Pick<FormatSettings, "indentStyle" | "indentSize" | "lineWidth">;

type Cut = [start: number, end: number];

/**
 * Splits off a leading byte-order mark, which the parser counts as content.
 */
function splitMark(text: string): [mark: string, body: string] {
  return text.startsWith(byteOrderMark) ? [byteOrderMark, text.slice(byteOrderMark.length)] : ["", text];
}

/**
 * Parses a document to a tree, or returns undefined when it has a syntax error or isn't an object.
 */
function parseObject(body: string): Node | undefined {
  const errors: ParseError[] = [];
  const root = parseTree(body, errors, { allowTrailingComma: true, disallowComments: false });

  return errors.length === 0 && root?.type === "object" ? root : undefined;
}

/**
 * Converts a tree to the value it holds. A repeated key takes its last value, as VS Code reads it.
 */
function valueOf(node: Node): JsonValue {
  if (node.type === "array") {
    return (node.children ?? []).map(valueOf);
  }

  if (node.type === "object") {
    return Object.fromEntries(
      (node.children ?? []).map((property) => {
        const [key, value] = property.children as [Node, Node];

        return [key.value as string, valueOf(value)];
      }),
    );
  }

  return node.value as JsonValue;
}

/**
 * Returns whether a document holds nothing yet, which VS Code reads as an empty object.
 */
function isBlank(text: string): boolean {
  return splitMark(text)[1].trim() === "";
}

/**
 * Parses a JSON document with comments and trailing commas, returning undefined unless it's an object. A
 * blank document is an empty object.
 */
export function parseJsonc(text: string): JsonObject | undefined {
  if (isBlank(text)) {
    return {};
  }

  const root = parseObject(splitMark(text)[1]);

  return root && (valueOf(root) as JsonObject);
}

/**
 * Returns the property of an object with the given key, the last one when the key is repeated.
 */
function propertyOf(object: Node, key: string): Node | undefined {
  return object.children?.findLast((property) => property.children?.[0]?.value === key);
}

/**
 * Returns the value node at a key path.
 */
function nodeAt(root: Node, path: readonly string[]): Node | undefined {
  let current: Node | undefined = root;

  for (const key of path) {
    current = current?.type === "object" ? propertyOf(current, key)?.children?.[1] : undefined;
  }

  return current;
}

const endOf = (node: Node) => node.offset + node.length;

/**
 * Skips white space and comments from an offset. `sameLine` stops at the end of the line.
 */
function skipTrivia(body: string, from: number, sameLine = false): number {
  let offset = from;

  for (;;) {
    const trivia = (sameLine ? /^(?:[ \t]+|\/\/[^\r\n]*|\/\*[^]*?\*\/)/ : /^(?:\s+|\/\/[^\r\n]*|\/\*[^]*?\*\/)/).exec(
      body.slice(offset),
    );

    if (trivia === null) {
      return offset;
    }

    offset += trivia[0].length;
  }
}

/**
 * Returns the offset of the comma that follows a node, or undefined when there's none.
 */
function commaAfter(body: string, node: Node): number | undefined {
  const offset = skipTrivia(body, endOf(node));

  return body[offset] === "," ? offset : undefined;
}

const lineStart = (body: string, offset: number) => body.lastIndexOf("\n", offset - 1) + 1;

/**
 * Returns the offset where a line ends, before its line break.
 */
function lineEnd(body: string, offset: number): number {
  const end = /\r?\n|$/.exec(body.slice(offset)) as RegExpExecArray;

  return offset + end.index;
}

const indentAt = (body: string, offset: number) => /^[ \t]*/.exec(body.slice(lineStart(body, offset)))?.[0] ?? "";

const lineBreakOf = (body: string) => (body.includes("\r\n") ? "\r\n" : "\n");

/**
 * Returns how many columns text takes, with a tab as wide as the indent size, as Prettier counts it.
 */
function columns(text: string, style: JsoncStyle): number {
  return text.replaceAll("\t", " ".repeat(style.indentSize)).length;
}

/**
 * Renders a value as Prettier formats it: an object with each key on its own line, and an array on one line
 * when it fits after the text before it, or with each item on its own line.
 */
function renderValue(value: JsonValue, before: string, indent: string, style: JsoncStyle, eol: string): string {
  const inner = `${indent}${indentUnit(style as FormatSettings)}`;
  const block = (open: string, lines: string[], close: string) =>
    [open, lines.map((line) => `${inner}${line}`).join(`,${eol}`), `${indent}${close}`].join(eol);

  if (Array.isArray(value)) {
    const inline = `[${value.map((item) => JSON.stringify(item)).join(", ")}]`;
    const simple = value.every((item) => item === null || typeof item !== "object");

    // One column is left for the comma that can follow.
    return simple && columns(before + inline, style) < style.lineWidth
      ? inline
      : block(
          "[",
          value.map((item) => renderValue(item, inner, inner, style, eol)),
          "]",
        );
  }

  if (value !== null && typeof value === "object") {
    const lines = Object.entries(value).map(([key, item]) => {
      const name = `${JSON.stringify(key)}: `;

      return `${name}${renderValue(item, inner + name, inner, style, eol)}`;
    });

    return lines.length === 0 ? "{}" : block("{", lines, "}");
  }

  return JSON.stringify(value);
}

/**
 * Returns whether the text between an object's or array's children holds a comment.
 */
function hasComment(body: string, container: Node): boolean {
  let offset = container.offset + 1;

  for (const child of [...(container.children ?? []), undefined]) {
    const end = child?.offset ?? endOf(container) - 1;

    if (/[^\s,]/.test(body.slice(offset, end))) {
      return true;
    }

    offset = child ? endOf(child) : end;
  }

  return false;
}

/**
 * Adds a child after the last one in an object or array, rendered by the given function from the text
 * before it on its line and its indentation.
 */
function appendChild(
  body: string,
  container: Node,
  style: JsoncStyle,
  render: (before: string, indent: string) => string,
): string {
  const eol = lineBreakOf(body);
  const outer = indentAt(body, container.offset);
  const inner = `${outer}${indentUnit(style as FormatSettings)}`;
  const close = endOf(container) - 1;
  const last = container.children?.at(-1);

  if (last === undefined) {
    const content = body.slice(container.offset + 1, close).trimEnd();

    return `${body.slice(0, container.offset + 1)}${content}${eol}${inner}${render(inner, inner)}${eol}${outer}${body.slice(close)}`;
  }

  const comma = commaAfter(body, last);
  const end = endOf(last);

  if (!body.slice(container.offset, last.offset).includes("\n")) {
    const start = comma === undefined ? end : comma + 1;
    const child = render("", outer);

    return `${body.slice(0, start)}${comma === undefined ? ", " : " "}${child}${comma === undefined ? "" : ","}${body.slice(start)}`;
  }

  // A comment after the last child on its line belongs to it, so the new child goes on the line after it.
  const start = Math.min(skipTrivia(body, comma === undefined ? end : comma + 1, true), close);
  const indent =
    body.slice(lineStart(body, last.offset), last.offset).trim() === "" ? indentAt(body, last.offset) : inner;
  const separated = comma === undefined ? `${body.slice(0, end)},${body.slice(end, start)}` : body.slice(0, start);

  return `${separated.trimEnd()}${eol}${indent}${render(indent, indent)}${comma === undefined ? "" : ","}${body.slice(start)}`;
}

/**
 * Puts each child of a one-line object or array on its own line when the line is too long, as Prettier does.
 */
function breakLongLine(body: string, container: Node, style: JsoncStyle): string {
  const line = body.slice(lineStart(body, container.offset), lineEnd(body, endOf(container)));
  const text = body.slice(container.offset, endOf(container));

  if (text.includes("\n") || columns(line, style) <= style.lineWidth || hasComment(body, container)) {
    return body;
  }

  const eol = lineBreakOf(body);
  const outer = indentAt(body, container.offset);
  const inner = `${outer}${indentUnit(style as FormatSettings)}`;
  const children = (container.children ?? []).map((child) => `${inner}${body.slice(child.offset, endOf(child))}`);

  return [
    body.slice(0, container.offset),
    text[0],
    eol,
    children.join(`,${eol}`),
    eol,
    outer,
    text.at(-1),
    body.slice(endOf(container)),
  ].join("");
}

/**
 * Returns an array's items on one line when they fit there and the array holds no comment, or undefined.
 */
function inlineArray(body: string, array: Node, style: JsoncStyle): string | undefined {
  if (array.type !== "array" || hasComment(body, array)) {
    return undefined;
  }

  const inline = `[${(array.children ?? []).map((child) => body.slice(child.offset, endOf(child))).join(", ")}]`;
  const before = body.slice(lineStart(body, array.offset), array.offset);
  const after = body.slice(endOf(array), lineEnd(body, endOf(array)));

  return !inline.includes("\n") && columns(before + inline + after, style) <= style.lineWidth ? inline : undefined;
}

/**
 * Parses a document that the caller has already parsed successfully.
 */
function parseAgain(body: string): Node {
  const root = parseObject(body);

  if (root === undefined) {
    throw new Error("An edit to a JSON document with comments left it invalid.");
  }

  return root;
}

/**
 * Runs an edit on a document without its byte-order mark, starting a blank document as an empty object.
 */
function edit(text: string, change: (body: string) => string): string {
  const [mark, body] = splitMark(text);

  return `${mark}${change(isBlank(text) ? `{}${lineBreakOf(body)}` : body)}`;
}

/**
 * Sets the value at a key path, adding the key and its parent objects at the end of the object around them.
 * The document and each existing parent must be objects.
 */
export function setJsoncKey(text: string, path: readonly string[], value: JsonValue, style: JsoncStyle): string {
  return edit(text, (body) => {
    const root = parseAgain(body);
    const eol = lineBreakOf(body);
    const current = nodeAt(root, path);

    if (current !== undefined) {
      const before = body.slice(lineStart(body, current.offset), current.offset);
      const rendered = renderValue(value, before, indentAt(body, current.offset), style, eol);

      return `${body.slice(0, current.offset)}${rendered}${body.slice(endOf(current))}`;
    }

    let depth = path.length - 1;

    while (nodeAt(root, path.slice(0, depth)) === undefined) {
      depth -= 1;
    }

    const parent = nodeAt(root, path.slice(0, depth)) as Node;
    const key = `${JSON.stringify(path[depth])}: `;
    const nested = path.slice(depth + 1).reduceRight<JsonValue>((child, name) => ({ [name]: child }), value);

    const added = appendChild(
      body,
      parent,
      style,
      (before, indent) => `${key}${renderValue(nested, before + key, indent, style, eol)}`,
    );

    return breakLongLine(added, nodeAt(parseAgain(added), path.slice(0, depth)) as Node, style);
  });
}

/**
 * Adds an item at the end of the array at a key path, creating the array when it's missing.
 */
export function addJsoncItem(text: string, path: readonly string[], item: string, style: JsoncStyle): string {
  const array = isBlank(text) ? undefined : nodeAt(parseAgain(splitMark(text)[1]), path);

  if (array === undefined || (array.children ?? []).length === 0) {
    return array !== undefined && hasComment(splitMark(text)[1], array)
      ? edit(text, (body) => appendChild(body, array, style, () => JSON.stringify(item)))
      : setJsoncKey(text, path, [item], style);
  }

  return edit(text, (body) => {
    const added = appendChild(body, array, style, () => JSON.stringify(item));

    return breakLongLine(added, nodeAt(parseAgain(added), path) as Node, style);
  });
}

/**
 * Removes ranges of text.
 */
function cutOut(body: string, cuts: Cut[]): string {
  return [...cuts]
    .sort((a, b) => b[0] - a[0])
    .reduce((rest, [start, end]) => rest.slice(0, start) + rest.slice(end), body);
}

/**
 * Removes one child of an object or array with its comma, and its line when nothing else is on it. Comments
 * around the child stay.
 */
function removeChild(body: string, container: Node, child: Node): string {
  const children = container.children ?? [];
  const previous = children[children.indexOf(child) - 1];
  const after = commaAfter(body, child);
  const before = after === undefined && previous !== undefined ? commaAfter(body, previous) : undefined;
  const stop = after === undefined ? endOf(child) : after + 1;
  const start = lineStart(body, child.offset);
  const end = lineEnd(body, stop);

  const alone = [
    body.slice(start, child.offset),
    body.slice(endOf(child), after ?? endOf(child)),
    body.slice(stop, end),
  ].every((part) => part.trim() === "");

  const cuts: Cut[] = before === undefined ? [] : [[before, before + 1]];

  if (alone) {
    cuts.push([start, Math.min(end + (body.startsWith("\r\n", end) ? 2 : 1), body.length)]);

    return cutOut(body, cuts);
  }

  cuts.push([child.offset, endOf(child)]);

  if (after !== undefined) {
    const spaces = /^[ \t]*/.exec(body.slice(after + 1))?.[0].length ?? 0;

    cuts.push([after, after + 1 + spaces]);
  } else if (before !== undefined && body.slice(before + 1, child.offset).trim() === "") {
    cuts.push([before + 1, child.offset]);
  }

  return cutOut(body, cuts);
}

/**
 * Removes the key at a path, and each parent object the removal leaves empty.
 */
export function removeJsoncKey(text: string, path: readonly string[]): string {
  return edit(text, (body) => {
    const container = nodeAt(parseAgain(body), path.slice(0, -1));
    const property = container?.type === "object" ? propertyOf(container, path.at(-1) as string) : undefined;

    if (container === undefined || property === undefined) {
      return body;
    }

    return dropEmpty(removeChild(body, container, property), path.slice(0, -1));
  });
}

/**
 * Removes an item from the array at a key path, and the array when that leaves it empty.
 */
export function removeJsoncItem(text: string, path: readonly string[], item: string, style: JsoncStyle): string {
  return edit(text, (body) => {
    const array = nodeAt(parseAgain(body), path);
    const child = array?.type === "array" ? array.children?.find((node) => node.value === item) : undefined;

    if (array === undefined || child === undefined) {
      return body;
    }

    const wasTooLong = inlineArray(body, array, style) === undefined && !hasComment(body, array);
    const removed = removeChild(body, array, child);
    const rest = nodeAt(parseAgain(removed), path) as Node;
    const inline = wasTooLong && (rest.children ?? []).length > 0 ? inlineArray(removed, rest, style) : undefined;

    // An array that was broken into lines only for its length goes back to one line once it fits.
    return inline === undefined
      ? dropEmpty(removed, path)
      : `${removed.slice(0, rest.offset)}${inline}${removed.slice(endOf(rest))}`;
  });
}

/**
 * Removes the object or array at a key path when it's empty and holds no comment, and then each parent that
 * leaves empty. An empty root stays, as `{}`.
 */
function dropEmpty(body: string, path: readonly string[]): string {
  const root = parseAgain(body);
  const node = nodeAt(root, path) as Node;

  if ((node.children ?? []).length > 0 || hasComment(body, node)) {
    return body;
  }

  if (path.length === 0) {
    return `${body.slice(0, node.offset)}{}${body.slice(endOf(node))}`;
  }

  const parent = nodeAt(root, path.slice(0, -1)) as Node;

  return dropEmpty(removeChild(body, parent, node.parent as Node), path.slice(0, -1));
}
