/**
 * Reads JSON files the way npm and Composer do, accepting the byte-order mark some Windows editors write.
 */

import type { Snapshot } from "./filesystem.js";

/** The byte-order mark that can start a UTF-8 file. */
export const byteOrderMark = "﻿";

/**
 * Parses JSON text, skipping a leading byte-order mark. Throws as `JSON.parse` does.
 */
export function parseJson(text: string): unknown {
  return JSON.parse(text.startsWith(byteOrderMark) ? text.slice(byteOrderMark.length) : text);
}

/**
 * Parses a JSON file from the snapshot, or returns undefined when it's missing or invalid.
 */
export function readJson(snapshot: Snapshot, path: string): Record<string, unknown> | undefined {
  const text = snapshot.read(path);

  if (text === undefined) {
    return undefined;
  }

  try {
    const value = parseJson(text);

    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}
