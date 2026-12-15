/**
 * The formats of the shared files Configra adds keys and items to: JSON with comments, TOML, and pip
 * requirements. Each one parses a document to an object and makes one focused edit at a time.
 */

import type { FormatSettings, JsonObject, JsonValue } from "../contracts.js";
import { byteOrderMark } from "../platform/json.js";
import { requirementLines } from "../platform/package-managers/python.js";
import { addJsoncItem, parseJsonc, removeJsoncItem, removeJsoncKey, setJsoncKey } from "./jsonc.js";
import { addTomlItem, parseToml, removeTomlItem, removeTomlKey, setTomlKey } from "./toml.js";

/**
 * One format. An edit returns undefined when the document's layout doesn't allow it.
 */
export interface DocumentFormat {
  /** What a file of the format holds, for messages. */
  description: string;
  parse: (text: string) => JsonObject | undefined;
  setKey: (text: string, key: readonly string[], value: JsonValue, style: FormatSettings) => string | undefined;
  addItem: (text: string, key: readonly string[], item: string, style: FormatSettings) => string | undefined;
  removeKey: (text: string, key: readonly string[]) => string | undefined;
  removeItem: (text: string, key: readonly string[], item: string, style: FormatSettings) => string | undefined;

  /** Whether the document holds nothing, so a removal deletes the file. */
  isEmpty: (text: string) => boolean;
}

/** The key a requirements file's lines are listed under, because the format has no keys of its own. */
export const requirementsKey = ["requirements"];

const jsonc: DocumentFormat = {
  description: "a valid JSON object with comments",
  parse: parseJsonc,
  setKey: setJsoncKey,
  addItem: addJsoncItem,
  removeKey: removeJsoncKey,
  removeItem: removeJsoncItem,
  isEmpty: (text) => /^\{\s*\}$/.test(text.replace(byteOrderMark, "").trim()),
};

const toml: DocumentFormat = {
  description: "a valid TOML file",
  parse: parseToml,
  setKey: setTomlKey,
  addItem: addTomlItem,
  removeKey: removeTomlKey,
  removeItem: removeTomlItem,
  isEmpty: (text) => text.replace(byteOrderMark, "").trim() === "",
};

const requirements: DocumentFormat = {
  description: "a requirements file",
  parse: (text) => ({ [requirementsKey[0] as string]: requirementLines(text.replace(byteOrderMark, "")) }),
  setKey: () => undefined,
  addItem: (text, _key, item) => {
    const eol = text.includes("\r\n") ? "\r\n" : "\n";

    return `${text}${text === "" || text.endsWith("\n") ? "" : eol}${item}${eol}`;
  },
  removeKey: () => undefined,
  removeItem: (text, _key, item) => {
    const lines = text.split("\n");
    const index = lines.findIndex((line) => requirementLines(line)[0] === item);

    return index === -1 ? undefined : lines.filter((_line, position) => position !== index).join("\n");
  },
  isEmpty: (text) => text.replace(byteOrderMark, "").trim() === "",
};

/**
 * Returns the format of a shared settings file by its name.
 */
export function documentFormat(path: string): DocumentFormat {
  return path.endsWith(".toml") ? toml : /\.(?:txt|in)$/.test(path) ? requirements : jsonc;
}
