/**
 * The Swift tools: Apple's swift-format, which checks and formats Swift files, SwiftLint, and a build with
 * Xcode. All of them need macOS, and Configra installs none of them.
 */

import type { ResolvedCheck, ResolvedSettings, ToolId } from "../../contracts.js";
import { swiftExclusions } from "../exclusions.js";
import { configraFile, emptyContribution, fileHelper, managedHeader, wholeProjectPresets } from "./shared.js";
import type { ToolDefinition } from "./types.js";

/** The tools whose checks run only on macOS. */
export const swiftTools: readonly ToolId[] = ["swift-format", "swiftlint", "xcodebuild"];

/** The generated helper that runs swift-format and SwiftLint on the files the checks cover. */
const swiftScript = configraFile("scripts/swift");

const swiftlintConfig = ".configra/swiftlint.yml";

/**
 * The SwiftLint rules that check what swift-format already formats or reports. Some of them contradict it, such
 * as the one that forbids the trailing commas it adds. `todo` is here because the check fails on warnings.
 */
const swiftlintDisabled = [
  "closing_brace",
  "colon",
  "comma",
  "control_statement",
  "empty_parentheses_with_trailing_closure",
  "implicit_getter",
  "leading_whitespace",
  "line_length",
  "multiple_closures_with_trailing_closure",
  "no_fallthrough_only",
  "opening_brace",
  "function_name_whitespace",
  "private_over_fileprivate",
  "redundant_void_return",
  "return_arrow_whitespace",
  "statement_position",
  "switch_case_alignment",
  "syntactic_sugar",
  "todo",
  "trailing_comma",
  "trailing_newline",
  "trailing_semicolon",
  "trailing_whitespace",
  "vertical_parameter_alignment",
  "vertical_whitespace",
  "void_return",
];

/**
 * Returns the generated helper's files.
 */
function swiftFiles(tool: ToolId, settings: ResolvedSettings) {
  return fileHelper(
    tool,
    settings,
    new URL("./assets/swift.mjs", import.meta.url),
    swiftScript,
    "Runs the Swift tools on the project's Swift files",
  );
}

/**
 * Returns a check that runs a program on the project's Swift files through the helper.
 */
function swiftCheck(tool: "swift-format" | "swiftlint", script: string, aggregate: "lint" | "format"): ResolvedCheck {
  return {
    id: tool,
    tool,
    script,
    command: { executable: "node", args: [swiftScript, tool] },
    fixCommand: { executable: "node", args: [swiftScript, tool, "--fix"] },
    hook: "pre-commit",
    extensions: ["swift"],
    stagedArgs: [swiftScript, tool],
    usesStagedFiles: true,
    direct: true,
    aggregate,
  };
}

export const swiftFormatTool: ToolDefinition = {
  id: "swift-format",
  label: "swift-format",
  description: "Formats Swift files with the formatter that comes with Xcode.",
  languages: ["swift"],
  presets: wholeProjectPresets,
  exclusions: swiftExclusions,
  prerequisites: [
    { name: "swift-format", executable: "xcrun", args: ["swift-format", "--version"], neededFor: "Swift formatting" },
  ],
  checks: () => [swiftCheck("swift-format", "format:check", "format")],
  render: (settings) => {
    const contribution = emptyContribution();
    const setting = (key: string, value: number | { spaces: number }) => ({
      tool: "swift-format" as const,
      path: ".swift-format",
      key: [key],
      value,
    });

    contribution.files.push(...swiftFiles("swift-format", settings));
    contribution.settings.push(
      setting("version", 1),
      setting("lineLength", settings.formatting.lineWidth),

      // Xcode's own default, whatever the other files use.
      setting("indentation", { spaces: 4 }),
    );

    return contribution;
  },
};

export const swiftlintTool: ToolDefinition = {
  id: "swiftlint",
  label: "SwiftLint",
  description: "Lints Swift files with the rules swift-format doesn't have.",
  languages: ["swift"],
  presets: wholeProjectPresets,
  exclusions: swiftExclusions,
  optIn: true,
  prerequisites: [
    {
      name: "swiftlint",
      args: ["version"],
      neededFor: "Swift linting",
      workflowInstall: ["command -v swiftlint || brew install swiftlint"],
    },
  ],
  checks: () => [swiftCheck("swiftlint", "lint:swift", "lint")],
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.files.push(
      ...swiftFiles("swiftlint", settings),
      {
        tool: "swiftlint",
        path: swiftlintConfig,
        ownership: "file",
        content: [
          `# ${managedHeader(".swiftlint.yml")}`,
          "# swift-format covers these rules, except `todo`, which would fail the check for every TODO comment.",
          "disabled_rules:",
          ...swiftlintDisabled.map((rule) => `  - ${rule}`),
          "",
        ].join("\n"),
        reason: "SwiftLint rules that leave formatting to swift-format",
      },
      {
        tool: "swiftlint",
        path: ".swiftlint.yml",
        ownership: "entry",
        content: [
          "# SwiftLint configuration.",
          "#",
          `# Configra manages ${swiftlintConfig}. Add your own rules below.`,
          "# See https://realm.github.io/SwiftLint/rule-directory.html",
          `parent_config: ${swiftlintConfig}`,
          "",
        ].join("\n"),
        reason: `Project SwiftLint entry file that loads ${swiftlintConfig}`,
        reference: swiftlintConfig,
      },
    );

    contribution.competing.push({ tool: "swiftlint", path: ".swiftlint.yaml" });

    return contribution;
  },
};

export const xcodebuildTool: ToolDefinition = {
  id: "xcodebuild",
  label: "Xcode build",
  description: "Builds an Xcode scheme for macOS, so the checks report code that doesn't compile.",
  languages: ["swift"],
  presets: ["macos-app"],
  exclusions: swiftExclusions,
  optIn: true,
  prerequisites: [{ name: "xcodebuild", args: ["-version"], minimum: "16.0.0", neededFor: "Xcode builds" }],
  idle: ({ xcode }) =>
    xcode.scheme === undefined
      ? `no Xcode scheme is selected${xcode.shared.length > 0 ? `. The project shares ${xcode.shared.join(", ")}` : ""}`
      : undefined,
  idleRemedy: "Name a scheme that Xcode shares with `--xcode-scheme <name>`",
  checks: ({ xcode }): ResolvedCheck[] => [
    {
      id: "xcodebuild",
      tool: "xcodebuild",
      script: "lint:xcode",
      command: {
        executable: "xcodebuild",

        // A build that nobody runs needs no signature, and a CI runner has no certificate for one.
        args: [
          "-quiet",
          ...["-scheme", xcode.scheme ?? ""],
          ...["-destination", "platform=macOS"],
          "build",
          "CODE_SIGNING_ALLOWED=NO",
        ],
      },
      extensions: ["swift"],
      usesStagedFiles: false,
      direct: true,
      aggregate: "lint",
    },
  ],
  render: () => emptyContribution(),
};
