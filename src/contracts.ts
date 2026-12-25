/**
 * Internal request, tool contribution, and plan types shared across the CLI, generator, and components.
 */

import type { Diagnostic, DiagnosticCode, Severity } from "./diagnostics.js";
import type {
  AgentCommitMode,
  CommitMessageMode,
  LanguageId,
  LayoutId,
  PresetId,
  PythonInstaller,
  SqlDialect,
  StandardId,
  ToolId,
  UiId,
} from "./ids.js";
import type {
  ChangeDetail,
  Conflict,
  ConflictAction,
  DiscoveryReport,
  PlannedChange,
  Proposal,
  PlannedCommand,
  Prerequisite,
} from "./schemas/output.js";

export type {
  ChangeDetail,
  AgentCommitMode,
  CommitMessageMode,
  Conflict,
  ConflictAction,
  Diagnostic,
  DiagnosticCode,
  DiscoveryReport,
  LanguageId,
  LayoutId,
  PlannedChange,
  Proposal,
  PlannedCommand,
  Prerequisite,
  PresetId,
  PythonInstaller,
  Severity,
  SqlDialect,
  StandardId,
  ToolId,
  UiId,
};

export type CommandName = "init" | "update";

export type ModuleType = "module" | "commonjs";

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

/**
 * Formatting settings shared by EditorConfig and Prettier.
 */
export interface FormatSettings {
  indentStyle: "space" | "tab";
  indentSize: number;
  lineWidth: number;
  endOfLine: "lf" | "crlf";
  quoteStyle: "double" | "single";
  semicolons: boolean;
  trailingCommas: "all" | "es5" | "none";
  bracketSpacing: boolean;
}

/**
 * Per-package WordPress settings recorded in saved selections.
 */
export interface WordPressPackageSettings {
  textDomain?: string;
  prefix?: string;
}

/**
 * How a project installs its Python tools: with uv, or with the pip of a virtual environment inside the
 * project.
 */
export interface PythonSelections {
  installer?: PythonInstaller;
  environment?: string;
}

/**
 * The Xcode scheme the build check builds.
 */
export interface XcodeSelections {
  scheme?: string;
}

/**
 * The dialect SQLFluff reads the project's SQL files in.
 */
export interface SqlSelections {
  dialect?: SqlDialect;
}

/**
 * The settings one package of a nested layout sets for itself. Everything it leaves out comes from the
 * nearest selected package that contains it, or from the project.
 */
export interface PackageOverrides {
  project?: PresetId;
  languages?: LanguageId[];
  ui?: UiId[];
  standards?: Partial<Record<LanguageId, StandardId>>;
  tools?: ToolId[];
  formatting?: Partial<FormatSettings>;
  php?: { targetVersion?: string; phpstanLevel?: number };
  python?: PythonSelections;
  xcode?: XcodeSelections;
  sql?: SqlSelections;
  wordpress?: { minimumVersion?: string };
}

/**
 * The fully normalized selections that drive a plan. Saved configs, flags, and preset defaults all
 * resolve to this shape.
 */
export interface Selections {
  project: PresetId;

  /** Whether the root's tooling checks the selected packages, or each one gets tooling of its own. */
  layout: LayoutId;
  packages: string[];

  /** Each package's own settings in the nested layout, by its path. */
  overrides: Record<string, PackageOverrides>;

  /**
   * The selected packages that are npm workspaces of the project, by path, with what each one is saved as: its
   * registered name, or its path when the name is only its folder's. Everywhere else a package goes by its path.
   */
  workspaces: Record<string, string>;
  languages: LanguageId[];
  ui: UiId[];
  standards: Partial<Record<LanguageId, StandardId>>;
  tools: ToolId[];
  commitMessages: CommitMessageMode;

  /** When the generated `AGENTS.md` tells an agent to commit. */
  agentCommits: AgentCommitMode;
  exclusions: { add: string[]; remove: string[] };

  /** Nested Git repositories inside the project, which every check skips. */
  repositories: string[];
  formatting: Partial<FormatSettings>;
  php: { targetVersion?: string; phpstanLevel?: number; scanDirectories: { remove: string[] } };
  python: PythonSelections;
  xcode: XcodeSelections;
  sql: SqlSelections;
  wordpress: { minimumVersion?: string; packages: Record<string, WordPressPackageSettings> };
  decisions: Record<string, "retain">;
}

/**
 * A file Configra generates. `file` content is Configra-owned and rewritten; `entry` content is created
 * once and then belongs to the project.
 */
export interface FileContribution {
  tool: ToolId;
  path: string;
  ownership: "file" | "entry";
  content: string;
  reason: string;
  executable?: boolean;

  /** For entry files, the import or include text that must stay in the file. */
  reference?: string;

  /**
   * For a file that never replaces one Configra doesn't own, whatever the flags and decisions say: the
   * content the run proposes for the existing file instead of raising a conflict.
   */
  proposal?: string;
}

/**
 * Lines Configra adds to a shared line-based file such as `.gitignore`.
 */
export interface LinesContribution {
  tool: ToolId;
  path: ".gitignore" | ".gitattributes" | ".prettierignore";
  lines: string[];
  reason: string;

  /**
   * Recognizes an existing project line that contradicts these lines and describes the conflict. Each
   * such line needs a decision, and Configra adds these lines only once every one of them is replaced.
   */
  contradicts?: (line: string) => string | undefined;

  /**
   * Where new lines go in the file. In `.gitattributes` the last matching line wins, so Configra's go at the
   * start, where the project's own lines override them. Defaults to the end.
   */
  position?: "start" | "end";

  /**
   * Returns whether a new line overrides another line in the file, so it goes after that one instead of at the
   * start.
   */
  follows?: (line: string, other: string) => boolean;

  /** A note reported when the plan adds these lines. */
  notice?: Diagnostic;
}

/**
 * A field Configra sets in a shared manifest, addressed by its key path.
 */
export interface ManifestFieldContribution {
  tool: ToolId | "configra";
  manifest: "package.json" | "composer.json";
  path: string[];
  value: JsonValue;
  reason: string;

  /**
   * A `setting` fills an unset field without owning it. A `permission`, such as a Composer plugin
   * allowlist entry, is owned like a dependency but never overrides an existing denial.
   */
  kind: "dependency" | "script" | "setting" | "permission";

  /** Why a project range newer than `value` breaks the setup, added to the conflict it raises. */
  newerNote?: string;
}

/**
 * A key Configra sets in a shared file, such as `.vscode/settings.json` or `pyproject.toml`, or one item it
 * adds to an array there.
 */
export type SettingContribution = {
  tool: ToolId;
  path: string;

  /** The key path, such as `["[css]", "editor.defaultFormatter"]`. */
  key: string[];

  /** The comments a new file starts with. Without it, the file holds only the settings. */
  starter?: string;
} & (
  | {
      value: JsonValue;
      item?: undefined;

      /** Set the value only when the file has none, and leave it to the project from then on. */
      fill?: true;
    }
  | {
      /** The item added to the array at `key`. */
      item: string;

      /** An array that keeps the item out when it lists it, such as `["unwantedRecommendations"]`. */
      unlessIn?: string[];
    }
);

/**
 * A configuration location that would shadow or compete with the configuration Configra generates.
 */
export interface CompetingConfig {
  tool: ToolId;
  path: string;

  /** A manifest field such as `["prettier"]` in `package.json`. */
  field?: string[];
}

/**
 * A command expressed as an executable and arguments, independent of any shell.
 */
export interface CommandSpec {
  executable: string;
  args: string[];
}

/**
 * One resolved check, shared by package scripts, Git hooks, and previews.
 */
export interface ResolvedCheck {
  id: string;
  tool: ToolId;

  /** The package script that runs the full read-only check, such as `lint:js`. */
  script: string;
  command: CommandSpec;
  fixCommand?: CommandSpec;

  /** The Git hook that runs the check, if any. */
  hook?: "pre-commit" | "pre-push";

  /** Extensions the staged check covers, such as `["js", "mjs"]`. */
  extensions: string[];

  /** Staged-file globs that replace the ones built from `extensions`. */
  globs?: string[];

  /** Arguments placed before the staged file list in the hook command. */
  stagedArgs?: string[];

  /** The tool reads its arguments as globs, so the hook runs it through the helper that passes exact paths. */
  readsGlobs?: boolean;

  /**
   * Whether the hook passes staged files. PHPStan runs on the configured paths instead, and rustfmt on the whole
   * crate, when a Rust file is staged.
   */
  usesStagedFiles: boolean;

  /** Runs the command as written instead of through `npx`, for executables npm doesn't provide. */
  direct?: boolean;
  aggregate: "lint" | "format";
}

/**
 * Everything one tool contributes to a plan.
 */
export interface Contribution {
  files: FileContribution[];
  lines: LinesContribution[];
  fields: ManifestFieldContribution[];
  settings: SettingContribution[];
  competing: CompetingConfig[];
  diagnostics: Diagnostic[];
}

/**
 * What a directory says about its Python setup.
 */
export interface PythonSettings {
  /** What installs the tools. Without one, Configra configures them and declares nothing. */
  installer?: PythonInstaller;

  /** The selected virtual environment, for pip, relative to the directory. */
  environment?: string;

  /** The development requirements file pip reads, which the project has or Configra creates. */
  requirementsFile: string;

  /** Every requirements file a development setup installs, with the project's own packages first. */
  requirements: string[];

  /** Whether the project's own packages are only in `pyproject.toml`, so pip needs the project to install them. */
  installsProject: boolean;

  /** The packages a development setup already installs from the project's own declarations. */
  declared: string[];

  /** The packages the project declares in a group or extra that a development setup leaves out. */
  declaredElsewhere: string[];

  /** Whether `pyproject.toml` describes a project, which uv needs. */
  hasProjectTable: boolean;

  /** The name a new project table gets. */
  projectName: string;

  /** The lowest Python version the project supports, such as `3.12`, or the default when it names none. */
  version: string;
  namesVersion: boolean;

  /** The file that configures Ruff, and the table its settings are in. */
  ruffConfig: { path: string; table: string[] };

  /** The file that configures mypy, when there is one, and whether it names what to check. */
  mypyConfig?: { path: string; namesFiles: boolean };

  /** Django's `manage.py`, and the settings module it names. */
  manage?: string;
  djangoSettings?: string;
}

/**
 * What a directory says about its Go and Rust code, and the app framework around it.
 */
export interface NativeSettings {
  /** The directory's Go module, with the version its `go.mod` names, if it has one. */
  go?: { version?: string };

  /** Where its `Cargo.toml` is: the directory itself, or a Tauri app's `src-tauri`. */
  cargo?: { directory: string };

  /** The Wails app at the directory's root, if it holds one. */
  wails?: WailsSettings;

  /** The directories the framework's own commands write, relative to the directory, which every check skips. */
  generated: string[];
}

/**
 * Where a Wails app keeps its frontend, and which major version of Wails it uses.
 */
export interface WailsSettings {
  version: 2 | 3;
  frontend: string;
}

/**
 * What a directory says about its Xcode project.
 */
export interface XcodeSettings extends XcodeSelections {
  /** The schemes the project shares with every checkout. */
  shared: string[];
}

/**
 * The TOML tools a directory already sets up, which Tombi's own configuration would undo or hide.
 */
export interface TomlSetup {
  /** Taplo's configuration file. */
  taplo?: string;

  /** Whether `pyproject.toml` has a `[tool.tombi]` table, which Tombi ignores next to a `tombi.toml`. */
  tombiTable: boolean;
}

/**
 * Settings resolved once per plan from the selections and the captured project snapshot, then shared by
 * every tool renderer. Renderers never read the filesystem or run processes themselves.
 */
export interface ResolvedSettings {
  selections: Selections;

  /** The selected tools that have something to check, which the plan sets up. */
  tools: ToolId[];

  /** The selected tools that have nothing to check, with the reason, which the plan leaves out. */
  idle: Array<{ tool: ToolId; reason: string }>;
  globals: "node" | "browser";

  /** The `type` the root `package.json` declares after the plan, if any. */
  moduleType: ModuleType | undefined;

  /**
   * The extension for the project's JavaScript entry files: `.js` in ESM packages, `.mjs` otherwise.
   * Configra's own files in `.configra/` are always `.mjs`, so a module type change never renames them.
   */
  entryExtension: ".js" | ".mjs";
  formatting: FormatSettings;
  formattingStandard: StandardId;

  /** File extensions each selected language covers, including UI additions. */
  extensions: Partial<Record<LanguageId, string[]>>;

  /**
   * Excluded directories (with a trailing slash) and file globs, in `.gitignore` syntax, including the
   * saved nested repositories.
   */
  exclusions: string[];

  /** Selected single files, such as a must-use plugin, that checks cover directly. */
  scopeFiles: string[];

  /** The directories of the nested packages directly inside this one, which have tooling of their own. */
  children: string[];

  /** The extensions of the files that a rule for a directory around this package checks out with LF. */
  enclosingLfOnly: string[];

  /** The selected plugin and theme paths PHP tools check, or the whole project outside WordPress. */
  phpPaths: string[];

  /** The lowest PHP version the checked code supports, such as `7.4`. */
  phpTargetVersion: string;

  /** The lowest Node.js version that both the package's `engines.node` and the generated checks accept. */
  nodeVersion: string;

  /** The build and test scripts the package's own `package.json` and `composer.json` have. */
  projectScripts: { npm: string[]; composer: string[] };

  /** Whether the directory has GitHub Actions workflow files. */
  hasWorkflows: boolean;

  /** Whether the directory has the layout `@wordpress/build` needs: `wpPlugin.name`, and packages in `packages/`. */
  hasWordPressPackages: boolean;

  /**
   * The content directories PHPStan scans for symbols when they exist on the machine that runs it, such as
   * `wp-content/plugins`, so the committed config is the same on every checkout.
   */
  scanParents: string[];

  /**
   * Whether the scan parents hold the checked package itself, as they do for a nested plugin or theme of a
   * site, so PHPStan scans each of their other entries instead of the whole directories.
   */
  scanSiblings: boolean;

  /** Directories PHPStan neither analyses nor scans, from `php.scanDirectories.remove`. */
  scanExcluded: string[];

  /** Composer's vendor and bin directories from composer.json, relative to the project root. */
  composerDirectories: { vendor: string; bin: string };

  /** The directory's Python setup. */
  python: PythonSettings;

  /** The directory's Go and Rust setup. */
  native: NativeSettings;

  /** The directory's Xcode setup. */
  xcode: XcodeSettings;

  /** The TOML tools the directory already sets up. */
  tomlSetup: TomlSetup;

  /** Glob prefixes for check scopes: `**\/` for the whole project, a directory path, or `` for root files only. */
  scopePrefixes: string[];

  /** Development dependency ranges for the given standard. */
  npmRange: (name: string, set?: StandardId | "nextjs") => string;
  composerRange: (name: string, set?: StandardId | "laravel") => string;
}
