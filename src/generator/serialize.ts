/**
 * Writes the saved selections and the ownership state as the text Configra stores in `.configra/`.
 */

import type { SavedConfig } from "../schemas/config.js";
import type { OwnershipState } from "../schemas/state.js";
import { serializeJson, sortKeys } from "./edits.js";

/**
 * Renders the saved selections, keeping the indentation and line endings of the file they replace.
 */
export function serializeConfig(config: SavedConfig, original?: string): string {
  return serializeJson(config, original);
}

/**
 * Renders ownership state with sorted keys, so the same ownership always writes the same text.
 */
export function serializeState(state: OwnershipState): string {
  return serializeJson(sortKeys(state) ?? {});
}
