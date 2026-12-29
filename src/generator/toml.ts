/**
 * Focused edits to TOML files, such as `pyproject.toml`. An edit changes one key or one array item and
 * leaves every comment, the table order, and the layout of the rest as they are. Each edit is checked by
 * parsing its result, and one that would change anything else isn't made.
 */

import { parse, TomlDate, type TomlValue } from "smol-toml";
import type { JsonObject, JsonValue } from "../contracts.js";
import { byteOrderMark } from "../platform/json.js";
import { deleteAt, getAt, jsonEqual, setAt } from "./edits.js";

/**
 * Converts a parsed value to JSON, so dates and big integers compare as text.
 */
function toJson(value: TomlValue): JsonValue {
  if (value instanceof TomlDate) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map(toJson);
  }

  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toJson(item)]));
  }

  return typeof value === "bigint" || (typeof value === "number" && !Number.isFinite(value)) ? String(value) : value;
}

/**
 * Splits off a leading byte-order mark.
 */
function splitMark(text: string): [mark: string, body: string] {
  return text.startsWith(byteOrderMark) ? [byteOrderMark, text.slice(byteOrderMark.length)] : ["", text];
}

/**
 * Parses a TOML document, returning undefined when it's invalid. A blank document is an empty object.
 */
export function parseToml(text: string): JsonObject | undefined {
  try {
    return toJson(parse(splitMark(text)[1], { integersAsBigInt: "asNeeded" })) as JsonObject;
  } catch {
    return undefined;
  }
}

/**
 * A `[table]` header, with the line it's on.
 */
interface Header {
  kind: "table";
  path: string[];
  isArray: boolean;
  start: number;

  /** The offset where the header's line ends, before its line break. */
  end: number;
}

/**
 * A `key = value` pair.
 */
interface Pair {
  kind: "pair";

  /** The full path, with the table the pair is in. */
  path: string[];

  /** How many segments of the path come from the table header. */
  depth: number;

  /** Set when the pair is in an array of tables, whose elements an edit can't address. */
  inArray: boolean;
  start: number;
  value: number;
  valueEnd: number;

  /** The offset where the pair's last line ends, before its line break. */
  end: number;
}

type Statement = Header | Pair;

/** The end of the line an offset is on, before its line break. */
function lineEnd(body: string, offset: number): number {
  const end = /\r?\n|$/.exec(body.slice(offset)) as RegExpExecArray;

  return offset + end.index;
}

/** The offset after the line break that ends the line an offset is on. */
function nextLine(body: string, offset: number): number {
  const end = body.indexOf("\n", offset);

  return end === -1 ? body.length : end + 1;
}

const lineStart = (body: string, offset: number) => body.lastIndexOf("\n", offset - 1) + 1;

const lineBreakOf = (body: string) => (body.includes("\r\n") ? "\r\n" : "\n");

/**
 * Returns the offset after a string that starts at the given one.
 */
function stringEnd(body: string, start: number): number {
  const quote = body[start] as string;

  if (body.startsWith(quote.repeat(3), start)) {
    let offset = start + 3;

    while (!body.startsWith(quote.repeat(3), offset)) {
      offset += quote === '"' && body[offset] === "\\" ? 2 : 1;
    }

    offset += 3;

    // A multi-line string can end with one or two quotes of its own before the closing ones.
    while (body[offset] === quote) {
      offset += 1;
    }

    return offset;
  }

  let offset = start + 1;

  while (body[offset] !== quote) {
    offset += quote === '"' && body[offset] === "\\" ? 2 : 1;
  }

  return offset + 1;
}

/**
 * Skips white space, line breaks, and comments.
 */
function skipTrivia(body: string, from: number): number {
  return from + (/^(?:\s+|#[^\n]*)*/.exec(body.slice(from))?.[0].length ?? 0);
}

/**
 * Returns the offset after the value that starts at the given one.
 */
function valueEnd(body: string, start: number): number {
  const first = body[start] as string;

  if (first === '"' || first === "'") {
    return stringEnd(body, start);
  }

  if (first !== "[" && first !== "{") {
    const end = /[,\]}#\r\n]|$/.exec(body.slice(start)) as RegExpExecArray;

    return start + body.slice(start, start + end.index).trimEnd().length;
  }

  let depth = 0;
  let offset = start;

  do {
    const character = body[offset] as string;

    if (character === '"' || character === "'") {
      offset = stringEnd(body, offset);

      continue;
    }

    if (character === "#") {
      offset = lineEnd(body, offset);

      continue;
    }

    depth += character === "[" || character === "{" ? 1 : character === "]" || character === "}" ? -1 : 0;
    offset += 1;
  } while (depth > 0);

  return offset;
}

/**
 * Reads a dotted key, returning its segments and the offset after it.
 */
function readKey(body: string, start: number): { path: string[]; end: number } {
  const path: string[] = [];
  let offset = start;

  for (;;) {
    offset += /^[ \t]*/.exec(body.slice(offset))?.[0].length ?? 0;

    const quoted = body[offset] === '"' || body[offset] === "'";
    const end = quoted
      ? stringEnd(body, offset)
      : offset + (/^[A-Za-z0-9_-]+/.exec(body.slice(offset))?.[0].length ?? 0);
    const text = body.slice(offset, end);

    path.push(quoted ? (Object.keys(parse(`${text} = 1`))[0] as string) : text);
    offset = end + (/^[ \t]*/.exec(body.slice(end))?.[0].length ?? 0);

    if (body[offset] !== ".") {
      return { path, end: offset };
    }

    offset += 1;
  }
}

/**
 * Lists the headers and pairs of a document that the caller has already parsed successfully.
 */
function statements(body: string): Statement[] {
  const found: Statement[] = [];
  const arrays: string[][] = [];
  let table: string[] = [];
  let inArray = false;
  let offset = skipTrivia(body, 0);

  while (offset < body.length) {
    const start = offset;

    if (body[offset] === "[") {
      const isArray = body.startsWith("[[", offset);
      const { path } = readKey(body, offset + (isArray ? 2 : 1));

      if (isArray) {
        arrays.push(path);
      }

      table = path;
      inArray = arrays.some((array) => array.every((segment, index) => path[index] === segment));
      offset = lineEnd(body, offset);
      found.push({ kind: "table", path, isArray: inArray, start, end: offset });
    } else {
      const key = readKey(body, offset);
      const value = key.end + 1 + (/^[ \t]*/.exec(body.slice(key.end + 1))?.[0].length ?? 0);
      const end = valueEnd(body, value);

      offset = lineEnd(body, end);
      found.push({
        kind: "pair",
        path: [...table, ...key.path],
        depth: table.length,
        inArray,
        start,
        value,
        valueEnd: end,
        end: offset,
      });
    }

    offset = skipTrivia(body, offset);
  }

  return found;
}

const samePath = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((segment, index) => b[index] === segment);

const startsWith = (path: readonly string[], prefix: readonly string[]) =>
  path.length >= prefix.length && prefix.every((segment, index) => path[index] === segment);

const renderKey = (path: readonly string[]) =>
  path.map((segment) => (/^[A-Za-z0-9_-]+$/.test(segment) ? segment : JSON.stringify(segment))).join(".");

/**
 * Renders a value, with each item of a list on its own line, as `uv` writes them.
 */
function renderValue(value: JsonValue, eol: string): string {
  if (Array.isArray(value)) {
    return value.length === 0 ? "[]" : ["[", ...value.map((item) => `    ${renderValue(item, eol)},`), "]"].join(eol);
  }

  return JSON.stringify(value);
}

/**
 * Puts a line into the body at an offset, ending the line before it when the file doesn't end with one.
 */
function insertLine(body: string, offset: number, line: string, eol: string): string {
  const before = body.slice(0, offset);

  return `${before}${before === "" || before.endsWith("\n") ? "" : eol}${line}${eol}${body.slice(offset)}`;
}

/**
 * Returns the body with a key added in the table around it: after the table's last key, after the last
 * dotted key that shares the table, or in a table of its own.
 */
function addKey(body: string, path: readonly string[], value: JsonValue): string {
  const eol = lineBreakOf(body);
  const found = statements(body);
  const parent = path.slice(0, -1);
  const name = path.slice(-1);
  const line = (key: readonly string[]) => `${renderKey(key)} = ${renderValue(value, eol)}`;
  const after = (statement: Statement, key: readonly string[]) =>
    insertLine(body, nextLine(body, statement.end), line(key), eol);

  const sibling = found.findLast(
    (item): item is Pair => item.kind === "pair" && !item.inArray && samePath(item.path.slice(0, -1), parent),
  );

  if (sibling !== undefined) {
    return after(sibling, [...sibling.path.slice(sibling.depth, -1), ...name]);
  }

  // The keys before the first table are the document's own.
  if (parent.length === 0) {
    const first = found[0];

    return first === undefined
      ? insertLine(body, body.length, line(name), eol)
      : insertLine(body, commentedStart(body, first.start), `${line(name)}${eol}`, eol);
  }

  const header = found.find((item) => item.kind === "table" && !item.isArray && samePath(item.path, parent));

  if (header !== undefined) {
    return after(header, name);
  }

  const dotted = found.findLast(
    (item): item is Pair =>
      item.kind === "pair" && !item.inArray && startsWith(item.path, parent) && item.depth < parent.length,
  );

  if (dotted !== undefined) {
    return after(dotted, path.slice(dotted.depth));
  }

  const table = `[${renderKey(parent)}]${eol}${line(name)}`;
  const inner = found.find((item) => item.kind === "table" && startsWith(item.path, parent));

  if (inner !== undefined) {
    return insertLine(body, commentedStart(body, inner.start), `${table}${eol}`, eol);
  }

  const content = body.trimEnd();

  return `${content}${content === "" ? "" : `${eol}${eol}`}${table}${eol}`;
}

/**
 * Returns where the comment lines directly above a statement start, or the statement itself.
 */
function commentedStart(body: string, start: number): number {
  let offset = lineStart(body, start);

  while (offset > 0) {
    const previous = lineStart(body, offset - 1);

    if (!/^[ \t]*#/.test(body.slice(previous, offset))) {
      break;
    }

    offset = previous;
  }

  return offset;
}

/**
 * Finds the pair that sets a key path.
 */
function pairAt(body: string, path: readonly string[]): Pair | undefined {
  return statements(body).find(
    (item): item is Pair => item.kind === "pair" && !item.inArray && samePath(item.path, path),
  );
}

/**
 * One item of an array, with the offset of the comma after it.
 */
interface Item {
  start: number;
  end: number;
  comma?: number;
}

/**
 * Lists the items of the array that starts at an offset.
 */
function arrayItems(body: string, start: number): Item[] {
  const items: Item[] = [];
  let offset = skipTrivia(body, start + 1);

  while (body[offset] !== "]") {
    const end = valueEnd(body, offset);
    const next = skipTrivia(body, end);
    const hasComma = body[next] === ",";

    items.push({ start: offset, end, ...(hasComma ? { comma: next } : {}) });
    offset = skipTrivia(body, hasComma ? next + 1 : next);
  }

  return items;
}

/**
 * Makes an edit and returns the result only when it parses to exactly the expected document.
 */
function verified(text: string, expected: JsonObject, change: (body: string) => string): string | undefined {
  const [mark, body] = splitMark(text);
  const edited = change(body);
  const parsed = parseToml(edited);

  return parsed !== undefined && jsonEqual(parsed, expected) ? `${mark}${edited}` : undefined;
}

/**
 * Sets the value at a key path, adding the key and its table when they're missing. Returns undefined when
 * the document's layout doesn't allow the edit, such as a key inside an inline table.
 */
export function setTomlKey(text: string, path: readonly string[], value: JsonValue): string | undefined {
  const document = parseToml(text);

  if (document === undefined) {
    return undefined;
  }

  return verified(text, setAt(document, path, value), (body) => {
    const pair = pairAt(body, path);

    return pair === undefined
      ? addKey(body, path, value)
      : `${body.slice(0, pair.value)}${renderValue(value, lineBreakOf(body))}${body.slice(pair.valueEnd)}`;
  });
}

/**
 * Adds an item at the end of the array at a key path, creating the array when it's missing. Returns
 * undefined when the document's layout doesn't allow the edit.
 */
export function addTomlItem(text: string, path: readonly string[], item: string): string | undefined {
  const document = parseToml(text);
  const current = getAt(document, path);

  if (document === undefined) {
    return undefined;
  }

  if (current === undefined) {
    return setTomlKey(text, path, [item]);
  }

  if (!Array.isArray(current)) {
    return undefined;
  }

  return verified(text, setAt(document, path, [...current, item]), (body) => {
    const pair = pairAt(body, path);

    if (pair === undefined) {
      return body;
    }

    const eol = lineBreakOf(body);
    const items = arrayItems(body, pair.value);
    const last = items.at(-1);
    const close = pair.valueEnd - 1;

    if (last === undefined) {
      const comments = body.slice(pair.value + 1, close);

      return comments.trim() === ""
        ? `${body.slice(0, pair.value)}${renderValue([item], eol)}${body.slice(pair.valueEnd)}`
        : `${body.slice(0, pair.value + 1)}${comments.trimEnd()}${eol}    ${JSON.stringify(item)},${eol}${body.slice(close)}`;
    }

    const separated =
      last.comma === undefined ? `${body.slice(0, last.end)},${body.slice(last.end, close)}` : body.slice(0, close);

    // An array whose last item is on the line that closes it stays on one line.
    if (!body.slice(last.end, close).includes("\n")) {
      return `${separated.trimEnd()} ${JSON.stringify(item)}${body.slice(close)}`;
    }

    const indent = /^[ \t]*/.exec(body.slice(lineStart(body, last.start)))?.[0] ?? "";

    return `${separated.trimEnd()}${eol}${indent}${JSON.stringify(item)},${eol}${body.slice(lineStart(body, close))}`;
  });
}

/**
 * Removes the header of each table a removal left empty, unless it holds a comment or an inner table needs
 * no header of its own.
 */
function dropEmptyTable(body: string, path: readonly string[]): string {
  const found = statements(body);
  const index = found.findIndex((item) => item.kind === "table" && !item.isArray && samePath(item.path, path));
  const header = found[index];

  if (header === undefined || found[index + 1]?.kind === "pair") {
    return body;
  }

  const next = found[index + 1];
  const end = next === undefined ? body.length : commentedStart(body, next.start);

  if (body.slice(header.start, end).includes("#")) {
    return body;
  }

  const before = body.slice(0, lineStart(body, header.start));

  return next === undefined
    ? before.trimEnd() === ""
      ? ""
      : `${before.trimEnd()}${lineBreakOf(body)}`
    : `${before}${body.slice(end)}`;
}

/**
 * Removes a pair with its line, and the table it leaves empty.
 */
function dropPair(body: string, pair: Pair): string {
  const rest = `${body.slice(0, lineStart(body, pair.start))}${body.slice(nextLine(body, pair.end))}`;

  // A key at the top of a document leaves the blank line that set it apart from the first table.
  const tidy = rest.startsWith("\n") || rest.startsWith("\r\n") ? rest.trimStart() : rest;

  return pair.depth > 0 ? dropEmptyTable(tidy, pair.path.slice(0, pair.depth)) : tidy;
}

/**
 * Removes the key at a path, and the table the removal leaves empty. Returns undefined when the document's
 * layout doesn't allow the edit.
 */
export function removeTomlKey(text: string, path: readonly string[]): string | undefined {
  const document = parseToml(text);

  if (document === undefined) {
    return undefined;
  }

  return verifiedRemoval(text, document, path, (body) => {
    const pair = pairAt(body, path);

    return pair === undefined ? body : dropPair(body, pair);
  });
}

/**
 * Makes a removal, and accepts a result that keeps an empty table the project's comments are in.
 */
function verifiedRemoval(
  text: string,
  document: JsonObject,
  path: readonly string[],
  change: (body: string) => string,
): string | undefined {
  const removed = verified(text, deleteAt(document, path), change);

  if (removed !== undefined) {
    return removed;
  }

  const parent = path.slice(0, -1);
  const siblings = getAt(document, parent);

  return parent.length > 0 && siblings !== undefined
    ? verified(text, setAt(document, parent, deleteAt(siblings as JsonObject, path.slice(-1))), change)
    : undefined;
}

/**
 * Removes an item from the array at a key path, and the array when that leaves it empty. Returns undefined
 * when the document's layout doesn't allow the edit.
 */
export function removeTomlItem(text: string, path: readonly string[], item: string): string | undefined {
  const document = parseToml(text);
  const current = getAt(document, path);

  if (document === undefined || !Array.isArray(current)) {
    return undefined;
  }

  const index = current.indexOf(item);
  const rest = current.filter((_value, position) => position !== index);
  const pair = pairAt(splitMark(text)[1], path);

  if (index === -1 || pair === undefined) {
    return undefined;
  }

  if (rest.length === 0 && !splitMark(text)[1].slice(pair.value, pair.valueEnd).includes("#")) {
    return removeTomlKey(text, path);
  }

  return verified(text, setAt(document, path, rest), (body) => {
    const items = arrayItems(body, pair.value);
    const target = items[index] as Item;
    const previous = items[index - 1];
    const stop = target.comma === undefined ? target.end : target.comma + 1;
    const start = lineStart(body, target.start);
    const end = lineEnd(body, stop);

    const alone = body.slice(start, target.start).trim() === "" && /^[ \t]*(?:#[^\n]*)?$/.test(body.slice(stop, end));

    if (alone) {
      return `${body.slice(0, start)}${body.slice(nextLine(body, stop))}`;
    }

    // The last item of a one-line array goes with the comma before it.
    return target.comma === undefined && previous !== undefined
      ? `${body.slice(0, previous.end)}${body.slice(target.end)}`
      : `${body.slice(0, target.start)}${body.slice(stop).replace(/^[ \t]+/, "")}`;
  });
}
