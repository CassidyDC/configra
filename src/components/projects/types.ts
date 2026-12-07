import type { LanguageId, PresetId, StandardId, UiId } from "../../contracts.js";

/**
 * A project preset and the defaults it provides.
 */
export interface ProjectDefinition {
  id: PresetId;
  label: string;
  description: string;
  languages: LanguageId[];
  ui: UiId[];
  standard: StandardId;

  /** The global variables community JavaScript rules assume. */
  globals: "node" | "browser";

  /** Whether the preset checks selected plugin and theme directories. */
  usesPackages: boolean;

  /**
   * The WordPress package the project root holds. Its header sets the PHP and WordPress targets, and its
   * text domain and prefix are saved under the path `.`.
   */
  rootPackage?: "plugin" | "theme";
}
