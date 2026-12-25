/**
 * CSpell, which checks the spelling in documentation and source files. Configra owns the file scope, and the
 * project's `cspell.json` loads it and the project's own vocabulary.
 */

import type { ResolvedSettings, ToolId } from "../../contracts.js";
import { shellExtensions } from "./linters.js";
import {
  emptyContribution,
  exclusionGlobs,
  indentUnit,
  managedHeader,
  npmDependency,
  scopeGlobs,
  wholeProjectPresets,
} from "./shared.js";
import type { ToolDefinition } from "./types.js";

const managed = ".configra/cspell.json";
const entryFile = "cspell.json";

/** The project's shared vocabulary. */
const wordsFile = "project-words.txt";

/** The words in the generated files that CSpell's own dictionaries don't have. */
const generatedWords = [
  "abspath",
  "cassidydc",
  "configra",
  "hadolint",
  "mypy",
  "phpcs",
  "phpstan",
  "shellcheckrc",
  "sqlfluff",
  "swiftlint",
  "tombi",
];

/** The source files other tools add to the languages' own. */
const toolExtensions: ReadonlyArray<[tools: ToolId[], extensions: string[]]> = [
  [["shellcheck", "shfmt"], shellExtensions],
  [["sqlfluff"], ["sql"]],
  [["psscriptanalyzer"], ["ps1", "psm1", "psd1"]],
];

/** The configuration files CSpell would read besides or instead of `cspell.json`. */
const competingFiles = [
  ".cspell.json",
  ".cspell.jsonc",
  "cspell.jsonc",
  "cspell.yaml",
  "cspell.yml",
  ...["js", "cjs", "mjs", "json", "jsonc", "toml", "yaml", "yml"].map((extension) => `cspell.config.${extension}`),
];

/**
 * Lists the extensions of the files to check: Markdown, and the source files of each language and linter.
 */
function checkedExtensions(settings: ResolvedSettings): string[] {
  return [
    ...new Set([
      "md",
      "mdx",
      ...settings.selections.languages.flatMap((language) => settings.extensions[language] ?? []),
      ...toolExtensions.flatMap(([tools, extensions]) =>
        tools.some((tool) => settings.tools.includes(tool)) ? extensions : [],
      ),
    ]),
  ];
}

/**
 * Renders the Configra-owned scope. Its globs start at the directory above, where the project is.
 */
function renderConfig(settings: ResolvedSettings): string {
  const config = {
    description: managedHeader(entryFile),
    version: "0.2",
    language: "en",
    globRoot: "..",
    files: checkedExtensions(settings).map((extension) => `**/*.${extension}`),
    ignorePaths: exclusionGlobs(settings),
    useGitignore: true,
    words: generatedWords,
  };

  return `${JSON.stringify(config, null, 2)}\n`;
}

/**
 * Renders the project-owned entry file, created once, as Prettier formats it.
 */
function renderEntryFile(settings: ResolvedSettings): string {
  const unit = indentUnit(settings.formatting);

  return [
    "{",
    '"version": "0.2",',
    `"import": ["./${managed}"],`,
    '"dictionaryDefinitions": [',
    "{",
    '"name": "project-words",',
    `"path": "./${wordsFile}",`,
    '"addWords": true',
    "}",
    "],",
    '"dictionaries": ["project-words"]',
    "}",
    "",
  ]
    .map((line, index) => `${unit.repeat([0, 1, 1, 1, 2, 3, 3, 3, 2, 1, 1, 0, 0][index] ?? 0)}${line}`)
    .join("\n");
}

export const cspellTool: ToolDefinition = {
  id: "cspell",
  label: "CSpell",
  description: "Checks the spelling in documentation and source files, with a vocabulary the project shares.",
  languages: [],
  presets: wholeProjectPresets,
  optIn: true,
  checks: (settings) => {
    const extensions = checkedExtensions(settings);

    // Without these, CSpell skips directories such as `.github/`, and fails when it finds no file to check.
    const options = ["lint", "--no-progress", "--dot", "--no-must-find-files"];

    return [
      {
        id: "cspell",
        tool: "cspell",
        script: "lint:spelling",

        // CSpell prints its help and fails when none of the files its configuration names exist.
        command: { executable: "cspell", args: [...options, ...scopeGlobs(settings, extensions)] },
        hook: "pre-commit",
        extensions,
        stagedArgs: options,
        usesStagedFiles: true,
        readsGlobs: true,
        aggregate: "lint",
      },
    ];
  },
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.files.push(
      {
        tool: "cspell",
        path: managed,
        ownership: "file",
        content: renderConfig(settings),
        reason: "CSpell file scope and exclusions",
      },
      {
        tool: "cspell",
        path: entryFile,
        ownership: "entry",
        content: renderEntryFile(settings),
        reason: `Project CSpell entry file that loads ${managed}`,
        reference: managed,
      },
      {
        tool: "cspell",
        path: wordsFile,
        ownership: "entry",
        content: "# The words this project uses that CSpell doesn't know, one to a line.\n",
        reason: "Vocabulary the project shares",
      },
    );

    contribution.fields.push(npmDependency("cspell", "cspell", settings.npmRange("cspell")));
    contribution.competing.push(...competingFiles.map((path) => ({ tool: "cspell" as const, path })), {
      tool: "cspell",
      path: "package.json",
      field: ["cspell"],
    });

    return contribution;
  },
};
