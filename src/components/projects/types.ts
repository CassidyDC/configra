import type { FormatSettings, LanguageId, PresetId, StandardId, ToolId, UiId } from "../../contracts.js";

/**
 * A project preset and the defaults it provides.
 */
export interface ProjectDefinition {
  id: PresetId;
  label: string;
  description: string;
  languages: LanguageId[];
  ui: UiId[];

  /** The only UI frameworks the preset works with. A preset that works with every one leaves this out. */
  onlyUi?: UiId[];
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

  /** Formatting defaults that replace the standard's. */
  formatting?: Partial<FormatSettings>;

  /** Exclusions on top of the ones every preset has, in the form a saved exclusion takes. */
  exclusions?: string[];

  /** Opt-in tools the preset turns on by default, and default tools it leaves out. */
  tools?: { add: ToolId[]; remove: ToolId[] };

  /** The lowest PHP version the preset's tools run on, when it's higher than Configra's own minimum. */
  minimumPhp?: string;
}
