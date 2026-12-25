import { configPath } from "../../constants.js";
import type { ResolvedSettings } from "../../contracts.js";
import { lfOnlyExtensions } from "./gitattributes.js";
import { emptyContribution } from "./shared.js";
import type { ToolDefinition } from "./types.js";

/**
 * Renders `.editorconfig` from the resolved formatting settings, which also drive Prettier.
 */
function renderEditorConfig(settings: ResolvedSettings): string {
  const { formatting } = settings;

  const lines = [
    `# Managed by Configra. Change formatting through the formatting settings in ${configPath}.`,
    "# EditorConfig has no import mechanism, so Configra owns this whole file.",
    "# See https://editorconfig.org",
    "root = true",
    "",
    "[*]",
    "charset = utf-8",
    `end_of_line = ${formatting.endOfLine}`,
    `indent_size = ${formatting.indentSize}`,
    `indent_style = ${formatting.indentStyle}`,
    "insert_final_newline = true",
    `max_line_length = ${formatting.lineWidth}`,
    "trim_trailing_whitespace = true",
    "",
    "[*.md]",
    "trim_trailing_whitespace = false",
  ];

  if (formatting.indentStyle === "tab" || formatting.indentSize !== 2) {
    // YAML can't be indented with tabs, and is written with two spaces almost everywhere, as Prettier's
    // config here also has it.
    lines.push("", "[*.{yml,yaml}]", "indent_size = 2", "indent_style = space");
  }

  // PSR-12 and Laravel's style indent PHP with four spaces, whatever the rest of the project uses.
  if (
    settings.selections.standards.php === "community" &&
    (formatting.indentStyle === "tab" || formatting.indentSize !== 4)
  ) {
    lines.push("", "[*.php]", "indent_size = 4", "indent_style = space");
  }

  // Python's style guide indents with four spaces, and so does Ruff's configuration here.
  if (
    settings.selections.languages.includes("python") &&
    (formatting.indentStyle === "tab" || formatting.indentSize !== 4)
  ) {
    lines.push("", "[*.{py,pyi}]", "indent_size = 4", "indent_style = space");
  }

  // gofmt indents with tabs and leaves long lines alone, and neither can be changed.
  if (settings.selections.languages.includes("go")) {
    lines.push("", "[{*.go,go.mod,go.work}]", "indent_size = 4", "indent_style = tab", "max_line_length = off");
  }

  // rustfmt's default style.
  if (settings.selections.languages.includes("rust")) {
    lines.push("", "[*.rs]", "indent_size = 4", "indent_style = space", "max_line_length = 100");
  }

  // shfmt reads these two here. Both follow Google's shell style, and shfmt's own defaults do neither.
  if (settings.tools.includes("shfmt")) {
    lines.push("", "[*.{sh,bash}]", "binary_next_line = true", "switch_case_indent = true");
  }

  // Xcode's own indentation, which swift-format gets here too, and Xcode writes its own files as it likes.
  if (settings.selections.languages.includes("swift")) {
    if (formatting.indentStyle === "tab" || formatting.indentSize !== 4) {
      lines.push("", "[*.swift]", "indent_size = 4", "indent_style = space");
    }

    lines.push(
      "",
      "[{*.pbxproj,*.xcscheme,*.xcworkspacedata,*.xcstrings,*.entitlements,Info.plist,**.xcassets/**}]",
      "indent_size = unset",
      "indent_style = unset",
      "insert_final_newline = unset",
      "trim_trailing_whitespace = unset",
    );
  }

  const lfOnly = lfOnlyExtensions(settings);

  if (lfOnly.length > 0) {
    lines.push("", lfOnly.length === 1 ? `[*.${lfOnly[0]}]` : `[*.{${lfOnly.join(",")}}]`, "end_of_line = lf");
  }

  return `${lines.join("\n")}\n`;
}

export const editorconfigTool: ToolDefinition = {
  id: "editorconfig",
  label: "EditorConfig",
  description: "Shared editor settings for indentation, line endings, and whitespace.",
  languages: [],
  checks: () => [],
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.files.push({
      tool: "editorconfig",
      path: ".editorconfig",
      ownership: "file",
      content: renderEditorConfig(settings),
      reason: "EditorConfig settings derived from the formatting settings",
    });

    return contribution;
  },
};
