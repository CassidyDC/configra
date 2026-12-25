/**
 * Helpers the schema modules share.
 */

import { Type } from "typebox";
import type { JsonValue } from "../contracts.js";

/**
 * An enumeration of string values.
 */
export function literals<const T extends string[]>(values: readonly [...T], description?: string) {
  return Type.Enum([...values] as [...T], description ? { description } : {});
}

/**
 * Any JSON value. It publishes as an unconstrained schema and types as `JsonValue`.
 */
export function jsonValue() {
  return Type.Unsafe<JsonValue>(Type.Unknown());
}
