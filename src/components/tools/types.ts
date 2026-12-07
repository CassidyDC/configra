import type { Contribution, LanguageId, ResolvedCheck, ResolvedSettings, ToolId } from "../../contracts.js";

/**
 * A tool Configra can configure, with its renderer.
 */
export interface ToolDefinition {
  id: ToolId;
  label: string;
  description: string;

  /** The tool needs at least one of these languages. Universal tools leave this empty. */
  languages: LanguageId[];

  /**
   * Says why the tool has nothing to check in these settings, such as PHP checks in a WordPress site with
   * no selected plugin or theme. A tool with nothing to check stays selected but isn't set up.
   */
  idle?: (settings: ResolvedSettings) => string | undefined;

  /** Read-only checks the tool contributes to scripts and hooks. */
  checks: (settings: ResolvedSettings) => ResolvedCheck[];

  /** Files, lines, and manifest fields the tool contributes, given every resolved check. */
  render: (settings: ResolvedSettings, checks: ResolvedCheck[]) => Contribution;
}
