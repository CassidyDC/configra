/**
 * The supported IDs, each list declared once. The unions derive from these lists, and the registries,
 * schemas, argument parser, and help output read them.
 */

/** Project presets. */
export const presetIds = [
  "node",
  "web-frontend",
  "nextjs",
  "php",
  "laravel",
  "python",
  "django",
  "go",
  "rust",
  "tauri",
  "wails",
  "macos-app",
  "wordpress-site",
  "wordpress-plugin",
  "wordpress-theme",
] as const;

export type PresetId = (typeof presetIds)[number];

/** Repository layouts: one set of tooling at the root, or tooling of its own in each selected package. */
export const layoutIds = ["single", "nested"] as const;

export type LayoutId = (typeof layoutIds)[number];

/** Languages. */
export const languageIds = ["javascript", "typescript", "css", "scss", "php", "python", "go", "rust", "swift"] as const;

export type LanguageId = (typeof languageIds)[number];

/** UI frameworks. */
export const uiIds = ["react", "vue"] as const;

export type UiId = (typeof uiIds)[number];

/** Coding standards. */
export const standardIds = ["community", "wordpress"] as const;

export type StandardId = (typeof standardIds)[number];

/** Tools in the order they appear in previews, scripts, and hooks. */
export const toolIds = [
  "editorconfig",
  "gitignore",
  "gitattributes",
  "prettier",
  "markdownlint",
  "eslint",
  "tsc",
  "stylelint",
  "stylelint-scss",
  "php-lint",
  "phpcs",
  "php-compatibility",
  "pint",
  "phpstan",
  "ruff",
  "mypy",
  "django-check",
  "gofmt",
  "go-vet",
  "rustfmt",
  "clippy",
  "swift-format",
  "swiftlint",
  "xcodebuild",
  "shellcheck",
  "shfmt",
  "sqlfluff",
  "hadolint",
  "psscriptanalyzer",
  "tombi",
  "cspell",
  "wp-scripts",
  "wp-build",
  "webpack",
  "vite",
  "actionlint",
  "lefthook",
  "commitlint",
  "vscode",
  "github-actions",
  "agents-md",
] as const;

export type ToolId = (typeof toolIds)[number];

/** What installs the Python tools. */
export const pythonInstallers = ["uv", "pip"] as const;

export type PythonInstaller = (typeof pythonInstallers)[number];

/** The SQL dialects SQLFluff reads, with the most common ones first. */
export const sqlDialects = [
  "mysql",
  "postgres",
  "sqlite",
  "mariadb",
  "tsql",
  "oracle",
  "ansi",
  "athena",
  "bigquery",
  "clickhouse",
  "databricks",
  "db2",
  "doris",
  "duckdb",
  "exasol",
  "flink",
  "greenplum",
  "hive",
  "impala",
  "materialize",
  "redshift",
  "snowflake",
  "soql",
  "sparksql",
  "starrocks",
  "teradata",
  "trino",
  "vertica",
] as const;

export type SqlDialect = (typeof sqlDialects)[number];

/** How the commit-msg hook checks subjects. */
export const commitMessageModes = ["plain", "conventional", "off"] as const;

export type CommitMessageMode = (typeof commitMessageModes)[number];

/** When the generated `AGENTS.md` tells an agent to commit. */
export const agentCommitModes = ["on-request", "when-verified"] as const;

export type AgentCommitMode = (typeof agentCommitModes)[number];
