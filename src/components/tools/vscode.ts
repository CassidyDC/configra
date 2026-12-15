/**
 * VS Code's shared project settings: which extension formats each language, what the built-in linters leave
 * to the selected tools, and the extensions those tools need. The files stay the project's, and Configra
 * owns only the keys and the recommendations it adds.
 */

import type { JsonValue, LanguageId, ResolvedSettings, SettingContribution, ToolId, UiId } from "../../contracts.js";
import { emptyContribution } from "./shared.js";
import type { ToolDefinition } from "./types.js";

const settingsFile = ".vscode/settings.json";
const extensionsFile = ".vscode/extensions.json";

const prettierExtension = "esbenp.prettier-vscode";
const ruffExtension = "charliermarsh.ruff";
const phpcsExtension = "ValeryanM.vscode-phpsab";
const goExtension = "golang.go";
const rustExtension = "rust-lang.rust-analyzer";
const swiftExtension = "swiftlang.swift-vscode";
const tombiExtension = "tombi-toml.tombi";
const shfmtExtension = "mkhl.shfmt";
const pintExtension = "open-southeners.laravel-pint";

/** The extension each tool's editor support comes from. */
const extensions: Partial<Record<ToolId, string>> = {
  editorconfig: "EditorConfig.EditorConfig",
  prettier: prettierExtension,
  markdownlint: "DavidAnson.vscode-markdownlint",
  eslint: "dbaeumer.vscode-eslint",
  stylelint: "stylelint.vscode-stylelint",
  "stylelint-scss": "stylelint.vscode-stylelint",
  phpcs: phpcsExtension,
  pint: pintExtension,
  phpstan: "SanderRonde.phpstan-vscode",
  ruff: ruffExtension,
  mypy: "ms-python.mypy-type-checker",
  "django-check": "ms-python.python",
  gofmt: goExtension,
  "go-vet": goExtension,
  rustfmt: rustExtension,
  clippy: rustExtension,
  "swift-format": swiftExtension,
  swiftlint: "vknabel.vscode-swiftlint",
  shellcheck: "timonwong.shellcheck",
  shfmt: shfmtExtension,
  sqlfluff: "sqlfluff.vscode-sqlfluff",
  hadolint: "exiasr.hadolint",
  psscriptanalyzer: "ms-vscode.powershell",
  tombi: tombiExtension,
  cspell: "streetsidesoftware.code-spell-checker",
  actionlint: "GitHub.vscode-github-actions",
  "github-actions": "GitHub.vscode-github-actions",
};

/** Tools whose extension looks for the program only at the workspace root, where a nested package has none. */
const rootExtensions: readonly ToolId[] = ["phpcs", "pint", "phpstan"];

/** VS Code's names for the files Prettier formats in every project. */
const commonLanguages = ["json", "jsonc", "markdown", "yaml"];

/** VS Code's names for the files Prettier formats in each language. The others have formatters of their own. */
const editorLanguages: Partial<Record<LanguageId, string>> = {
  javascript: "javascript",
  typescript: "typescript",
  css: "css",
  scss: "scss",
};

/** VS Code's names for the files a UI framework adds to a script language, or on its own. */
function uiLanguages(ui: UiId, languages: readonly LanguageId[]): string[] {
  return ui === "vue"
    ? ["vue"]
    : languages.flatMap((language) =>
        language === "javascript" || language === "typescript" ? [`${language}react`] : [],
      );
}

/**
 * The project's own setup and each nested package's, which one VS Code window covers.
 */
type Setups = readonly ResolvedSettings[];

const uses = (setups: Setups, tool: ToolId) => setups.some((settings) => settings.tools.includes(tool));

/**
 * Returns the settings for the selected tools, by key path.
 */
function editorSettings(setups: Setups): Array<[key: string[], value: JsonValue]> {
  const [root] = setups as [ResolvedSettings];
  const entries: Array<[string[], JsonValue]> = [];

  if (uses(setups, "prettier")) {
    const formatted = setups.filter((settings) => settings.tools.includes("prettier"));

    const languages = formatted.flatMap(({ selections }) => [
      ...selections.languages.flatMap((language) => editorLanguages[language] ?? []),
      ...selections.ui.flatMap((ui) => uiLanguages(ui, selections.languages)),
    ]);

    for (const language of new Set([...languages.sort(), ...commonLanguages])) {
      entries.push([[`[${language}]`, "editor.defaultFormatter"], prettierExtension]);
      entries.push([[`[${language}]`, "editor.formatOnSave"], true]);
    }
  }

  if (uses(setups, "ruff")) {
    entries.push([["[python]", "editor.defaultFormatter"], ruffExtension]);
    entries.push([["[python]", "editor.formatOnSave"], true]);
  }

  for (const [tool, language, extension] of [
    ["gofmt", "go", goExtension],
    ["rustfmt", "rust", rustExtension],
    ["swift-format", "swift", swiftExtension],
    ["shfmt", "shellscript", shfmtExtension],
    ["tombi", "toml", tombiExtension],
  ] as const) {
    if (uses(setups, tool)) {
      entries.push([[`[${language}]`, "editor.defaultFormatter"], extension]);
      entries.push([[`[${language}]`, "editor.formatOnSave"], true]);
    }
  }

  // rust-analyzer runs `cargo check` on save unless it's told to run Clippy.
  if (uses(setups, "clippy")) {
    entries.push([["rust-analyzer.check.command"], "clippy"]);
  }

  // Pint is a formatter, so it goes first when both are selected.
  if (root.tools.includes("pint") || root.tools.includes("phpcs")) {
    entries.push([
      ["[php]", "editor.defaultFormatter"],
      root.tools.includes("pint") ? pintExtension : phpcsExtension,
    ]);
  }

  // Each nested package has an ESLint config of its own, which ESLint looks up from the package's directory.
  if (setups.slice(1).some((settings) => settings.tools.includes("eslint"))) {
    entries.push([["eslint.workingDirectories"], [{ mode: "auto" }]]);
  }

  const styles = [
    ...(uses(setups, "stylelint") ? ["css"] : []),
    ...(uses(setups, "stylelint-scss") ? ["scss"] : []),
  ];

  // Stylelint reports what VS Code's own CSS checks do, so those would show each problem twice.
  if (styles.length > 0) {
    entries.push([["stylelint.validate"], styles]);
    entries.push(...styles.map((language): [string[], JsonValue] => [[`${language}.validate`], false]));
  }

  // VS Code doesn't know the `.dist` extension.
  for (const [tool, file] of [
    ["phpcs", "phpcs.xml.dist"],
    ["php-compatibility", "php-compatibility.xml.dist"],
  ] as const) {
    if (uses(setups, tool)) {
      entries.push([["files.associations", file], "xml"]);
    }
  }

  if (root.tools.includes("phpstan") && root.composerDirectories.bin !== "vendor/bin") {
    entries.push([["phpstan.binPath"], `${root.composerDirectories.bin}/phpstan`]);
  }

  return entries;
}

/**
 * Returns the extensions to recommend, each once.
 */
function recommendations(setups: Setups): string[] {
  const [root] = setups as [ResolvedSettings];

  const recommended = Object.entries(extensions)
    .filter(([tool]) =>
      rootExtensions.includes(tool as ToolId) ? root.tools.includes(tool as ToolId) : uses(setups, tool as ToolId),
    )
    .map(([, extension]) => extension);

  return [
    ...new Set([
      ...recommended,
      ...(setups.some((settings) => settings.selections.ui.includes("vue")) ? ["Vue.volar"] : []),
    ]),
  ];
}

export const vscodeTool: ToolDefinition = {
  id: "vscode",
  label: "VS Code",
  description: "Shares editor settings and recommends the extensions for the selected tools in .vscode/.",
  languages: [],
  rootOnly: true,
  optIn: true,
  checks: () => [],
  render: (settings, _checks, { packages }) => {
    const contribution = emptyContribution();
    const setups = [settings, ...packages.map((item) => item.settings)];

    contribution.settings.push(
      ...editorSettings(setups).map(([key, value]): SettingContribution => ({
        tool: "vscode",
        path: settingsFile,
        key,
        value,
      })),
      ...recommendations(setups).map((item): SettingContribution => ({
        tool: "vscode",
        path: extensionsFile,
        key: ["recommendations"],
        item,
        unlessIn: ["unwantedRecommendations"],
      })),
    );

    return contribution;
  },
};
