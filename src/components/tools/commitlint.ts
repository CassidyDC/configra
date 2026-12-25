/**
 * commitlint, which checks Conventional Commits in the `commit-msg` hook in place of the generated script.
 */

import type { CommandSpec } from "../../contracts.js";
import { configraFile, emptyContribution, managedHeader, npmDependency, styleJs } from "./shared.js";
import type { ToolDefinition } from "./types.js";

/** The longest header commitlint accepts, the same limit the generated commit-message script applies. */
export const headerLimit = 72;

/** The command the `commit-msg` hook runs. Lefthook replaces `{1}` with the message file. */
export const commitlintCommand: CommandSpec = { executable: "commitlint", args: ["--edit", "{1}"] };

const competingFiles = [
  ".commitlintrc",
  ".commitlintrc.json",
  ".commitlintrc.yaml",
  ".commitlintrc.yml",
  ".commitlintrc.js",
  ".commitlintrc.cjs",
  ".commitlintrc.mjs",
  ".commitlintrc.ts",
  ".commitlintrc.cts",
  ".commitlintrc.mts",
  "commitlint.config.js",
  "commitlint.config.cjs",
  "commitlint.config.mjs",
  "commitlint.config.ts",
  "commitlint.config.cts",
  "commitlint.config.mts",
];

/**
 * Renders the Configra-owned config. The entry file spreads it, so commitlint resolves `extends` from the
 * project root, where the shared config is installed.
 */
function renderConfig(entryFile: string): string {
  return [
    `// ${managedHeader(entryFile)}`,
    "",
    "export default {",
    '  extends: ["@commitlint/config-conventional"],',
    "  rules: {",
    `    "header-max-length": [2, "always", ${headerLimit}],`,
    "  },",
    "};",
    "",
  ].join("\n");
}

/**
 * Renders the project-owned entry file, created once.
 */
function renderEntryFile(managed: string): string {
  return [
    "/**",
    " * commitlint configuration.",
    " *",
    ` * Configra manages ${managed}. Add your own rules inside \`rules\` after the spread; they`,
    " * override Configra's.",
    " *",
    " * @see https://commitlint.js.org/reference/rules.html",
    " */",
    "",
    `import configra from "./${managed}";`,
    "",
    "export default {",
    "  ...configra,",
    "  rules: {",
    "    ...configra.rules,",
    '    // "scope-enum": [2, "always", ["api", "web"]],',
    "  },",
    "};",
    "",
  ].join("\n");
}

export const commitlintTool: ToolDefinition = {
  id: "commitlint",
  label: "commitlint",
  description: "Checks Conventional Commits in the commit-msg hook in place of the generated script.",
  languages: [],
  rootOnly: true,
  optIn: true,
  checks: () => [],
  render: (settings) => {
    const contribution = emptyContribution();
    const managed = configraFile("commitlint");
    const entryFile = `commitlint.config${settings.entryExtension}`;

    contribution.files.push(
      {
        tool: "commitlint",
        path: managed,
        ownership: "file",
        content: styleJs(renderConfig(entryFile), settings.formatting),
        reason: "commitlint rules for Conventional Commits",
      },
      {
        tool: "commitlint",
        path: entryFile,
        ownership: "entry",
        content: styleJs(renderEntryFile(managed), settings.formatting),
        reason: `Project commitlint entry file that loads ${managed}`,
        reference: `./${managed}`,
      },
    );

    contribution.fields.push(
      ...["@commitlint/cli", "@commitlint/config-conventional"].map((name) =>
        npmDependency("commitlint", name, settings.npmRange(name, "community")),
      ),
    );

    contribution.competing.push(
      ...competingFiles.filter((path) => path !== entryFile).map((path) => ({ tool: "commitlint" as const, path })),
      { tool: "commitlint", path: "package.json", field: ["commitlint"] },
    );

    return contribution;
  },
};
