/**
 * Reads JSON files the way npm and Composer do, accepting the byte-order mark some Windows editors write.
 */

/** The byte-order mark that can start a UTF-8 file. */
export const byteOrderMark = "﻿";

/**
 * Parses JSON text, skipping a leading byte-order mark. Throws as `JSON.parse` does.
 */
export function parseJson(text: string): unknown {
  return JSON.parse(text.startsWith(byteOrderMark) ? text.slice(byteOrderMark.length) : text);
}
