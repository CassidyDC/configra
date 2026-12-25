import type { ResolvedSettings } from "../../contracts.js";
import { emptyContribution } from "./shared.js";
import type { ToolDefinition } from "./types.js";

/**
 * Returns the line that makes Git check text files out with the configured line ending on every platform.
 */
export function lineEndingRule(settings: ResolvedSettings): string {
  return `* text=auto eol=${settings.formatting.endOfLine}`;
}

/**
 * Returns the `text`, `eol`, `crlf`, and `binary` attributes a `.gitattributes` line sets for every file,
 * or undefined when the line has another pattern or is a comment.
 */
function wildcardAttributes(line: string): Map<string, string> | undefined {
  const [pattern, ...attributes] = line.trim().split(/\s+/);

  if (pattern !== "*") {
    return undefined;
  }

  const set = new Map<string, string>();

  for (const attribute of attributes) {
    const match = /^([-!]?)(text|eol|crlf|binary)(?:=(.*))?$/.exec(attribute);

    if (match) {
      set.set(match[2] as string, `${match[1] ?? ""}${match[3] ?? "set"}`);
    }
  }

  return set;
}

/**
 * Describes how an existing line sets line endings differently from Configra's rule, or returns undefined.
 */
function contradiction(line: string, settings: ResolvedSettings): string | undefined {
  const attributes = wildcardAttributes(line);

  if (attributes === undefined || attributes.size === 0) {
    return undefined;
  }

  const text = attributes.get("text");
  const eol = attributes.get("eol");
  const differs =
    attributes.has("binary") ||
    attributes.has("crlf") ||
    (text !== undefined && text !== "auto") ||
    (eol !== undefined && eol !== settings.formatting.endOfLine);

  return differs
    ? `.gitattributes has "${line.trim()}", which sets line endings differently from Configra's "${lineEndingRule(settings)}".`
    : undefined;
}

export const gitattributesTool: ToolDefinition = {
  id: "gitattributes",
  label: ".gitattributes",
  description: "A line-ending rule, so every checkout uses the line endings the formatting settings require.",
  languages: [],
  rootOnly: true,
  checks: () => [],
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.lines.push({
      tool: "gitattributes",
      path: ".gitattributes",
      lines: [lineEndingRule(settings)],
      reason: `Check out text files with ${settings.formatting.endOfLine.toUpperCase()} line endings on every platform`,
      position: "start",
      contradicts: (line) => contradiction(line, settings),
      notice: {
        code: "PLAN_LINE_ENDINGS_RENORMALIZE",
        severity: "info",
        path: ".gitattributes",
        message:
          "Files committed with other line endings show as modified once the .gitattributes rule applies. Run `git add --renormalize .` and commit the result to settle them.",
      },
    });

    return contribution;
  },
};
