import type {
  Contribution,
  FileContribution,
  LanguageId,
  PresetId,
  ResolvedCheck,
  ResolvedSettings,
  ToolId,
} from "../../contracts.js";
import type { ScriptSummary } from "../../schemas/output.js";

/**
 * A nested package's checks, which the project's Git hooks route staged files to.
 */
export interface PackageChecks {
  /** The package's directory, relative to the project root. */
  path: string;
  settings: ResolvedSettings;
  plan: { checks: ResolvedCheck[]; scripts: ScriptSummary[]; managedPackages: { npm: string[]; python: string[] } };

  /** Set for an npm workspace of the project, whose npm packages the project's install covers. */
  workspace?: boolean;
}

/**
 * A program a tool's generated checks call that Configra never installs, such as `actionlint`.
 */
export interface ToolPrerequisite {
  /** The program's name, such as `actionlint` or `rustfmt`. */
  name: string;

  /** The executable that runs it, when its name isn't one, such as `cargo` for `rustfmt`. */
  executable?: string;

  /** The arguments that print its version. */
  args: string[];

  /** The lowest version a generated command depends on, when there is one. */
  minimum?: string;
  neededFor: string;

  /**
   * The commands that install it in the generated GitHub Actions workflow, on Ubuntu. A program that another
   * step of the workflow sets up leaves this out.
   */
  workflowInstall?: string[];
}

/**
 * What the whole plan holds, for the tools that describe or run the other tools' checks.
 */
export interface ProjectContext {
  /** The nested packages, which only the project's own plan has. */
  packages: readonly PackageChecks[];

  /** The programs any of the checks need that Configra never installs, each once. */
  programs: readonly ToolPrerequisite[];

  /** The names of the scripts the plan adds to this directory's `package.json`. */
  scripts: readonly string[];

  /** The files the tools before this one contribute. */
  files: readonly FileContribution[];

  /** The project's own configuration files that the tools before this one add a setting to, such as `ruff.toml`. */
  settingFiles: readonly string[];
}

/**
 * A tool Configra can configure, with its renderer.
 */
export interface ToolDefinition {
  id: ToolId;
  label: string;
  description: string;

  /** The tool needs at least one of these languages. Universal tools leave this empty. */
  languages: LanguageId[];

  /** The only presets the tool works with. A tool that works with every preset leaves this out. */
  presets?: PresetId[];

  /** The tools it can't be selected with, because they write the same files or scripts. */
  conflicts?: ToolId[];

  /** The directories the tool writes besides the default exclusions, which every check then skips. */
  exclusions?: string[];

  /** Only the project root sets the tool up, because it works on the whole repository, such as Git hooks. */
  rootOnly?: boolean;

  /** The tool is set up only when it's selected by name, so the default tool list leaves it out. */
  optIn?: boolean;

  /** Programs the developer installs, which every run reports and the generated checks fail without. */
  prerequisites?: ToolPrerequisite[];

  /**
   * Says why the tool has nothing to check in these settings, such as PHP checks in a WordPress site with
   * no selected plugin or theme, or why the project doesn't meet a build's requirements. Such a tool with nothing to check stays selected but isn't set up.
   */
  idle?: (settings: ResolvedSettings) => string | undefined;

  /** What gives an idle tool something to check, for the tools a selected package doesn't help. */
  idleRemedy?: string;

  /** Read-only checks the tool contributes to scripts and hooks. */
  checks: (settings: ResolvedSettings) => ResolvedCheck[];

  /** Scripts the tool adds to `package.json` besides its checks, such as a build. */
  scripts?: (settings: ResolvedSettings) => ScriptSummary[];

  /** Files, lines, and manifest fields the tool contributes, given every resolved check and the whole plan. */
  render: (settings: ResolvedSettings, checks: ResolvedCheck[], context: ProjectContext) => Contribution;
}
