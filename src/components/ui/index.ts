import type { StandardId, UiId } from "../../contracts.js";

/**
 * A UI framework that adds file scopes and lint settings to its languages.
 */
export interface UiDefinition {
  id: UiId;
  label: string;

  /** The only JavaScript standard the framework's lint rules are set up for, when it needs one. */
  standard?: StandardId;
}

export const uis: Record<UiId, UiDefinition> = {
  react: { id: "react", label: "React" },
  vue: { id: "vue", label: "Vue", standard: "community" },
};
