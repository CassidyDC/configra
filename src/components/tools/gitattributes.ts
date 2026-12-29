import type { ResolvedSettings, ToolId } from "../../contracts.js";
import { shellExtensions } from "./linters.js";
import { emptyContribution } from "./shared.js";
import type { PackageChecks, ToolDefinition } from "./types.js";

/**
 * Returns the line that makes Git check text files out with the configured line ending on every platform.
 */
export function lineEndingRule(settings: ResolvedSettings): string {
  return `* text=auto eol=${settings.formatting.endOfLine}`;
}

/** The files whose tools accept only LF, whatever the formatting settings say, by the tools that check them. */
const lfOnly: ReadonlyArray<{ tools: readonly ToolId[]; extensions: readonly string[] }> = [
  { tools: ["gofmt"], extensions: ["go"] },
  { tools: ["pint"], extensions: ["php"] },
  { tools: ["shellcheck", "shfmt"], extensions: shellExtensions },
  { tools: ["swift-format"], extensions: ["swift"] },
];

/**
 * Lists the extensions of the files that keep LF line endings with the CRLF setting, because a tool selected here
 * accepts nothing else.
 */
function ownLfOnlyExtensions(settings: ResolvedSettings): string[] {
  return settings.formatting.endOfLine === "lf"
    ? []
    : lfOnly
        .filter(({ tools }) => tools.some((tool) => settings.tools.includes(tool)))
        .flatMap(({ extensions }) => extensions)
        .sort();
}

/**
 * Lists the extensions of the files that keep LF line endings with the CRLF setting, because a tool selected here or
 * in a directory around a nested package accepts nothing else.
 */
export function lfOnlyExtensions(settings: ResolvedSettings): string[] {
  return settings.formatting.endOfLine === "lf"
    ? []
    : [...new Set([...ownLfOnlyExtensions(settings), ...settings.enclosingLfOnly])].sort();
}

/**
 * Quotes a pattern with a space, because Git splits a line at spaces.
 */
function quoted(pattern: string): string {
  return pattern.includes(" ") ? JSON.stringify(pattern) : pattern;
}

/**
 * Returns the lines that keep LF for those files, in the project or in a nested package's directory. They leave `text`
 * to the rule for every file, so the project's own `-text` still wins wherever they go.
 */
function lfOnlyRules(settings: ResolvedSettings, directory?: string): string[] {
  return ownLfOnlyExtensions(settings).map((extension) => {
    const pattern = directory === undefined ? `*.${extension}` : `${directory}/**/*.${extension}`;

    return `${quoted(pattern)} eol=lf`;
  });
}

/**
 * Returns the line for a nested package that sets another line ending than the directory around it, if it does.
 */
function packageRule(item: PackageChecks, packages: readonly PackageChecks[], project: ResolvedSettings): string[] {
  const around = packages
    .filter((other) => item.path.startsWith(`${other.path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0];
  const { endOfLine } = item.settings.formatting;

  return endOfLine === (around?.settings ?? project).formatting.endOfLine
    ? []
    : [`${quoted(`${item.path}/**`)} eol=${endOfLine}`];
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
 * Returns the line ending one of Configra's own rules sets.
 */
function lineEnding(rule: string): string | undefined {
  return / eol=(\w+)$/.exec(rule)?.[1];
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
  render: (settings, _checks, { packages }) => {
    const contribution = emptyContribution();

    // The packages are sorted by path, so the rules of an inner one override those of the one around it.
    const lines = [
      lineEndingRule(settings),
      ...lfOnlyRules(settings),
      ...packages.flatMap((item) => [
        ...packageRule(item, packages, settings),
        ...lfOnlyRules(item.settings, item.path),
      ]),
    ];

    contribution.lines.push({
      tool: "gitattributes",
      path: ".gitattributes",
      lines,
      reason: `Check out text files with ${settings.formatting.endOfLine.toUpperCase()} line endings on every platform`,
      position: "start",

      // The other rules override the rule for every file, however the project spells it, and Configra's own rules
      // before them with the other line ending.
      follows: (line, other) =>
        wildcardAttributes(line) === undefined &&
        (wildcardAttributes(other)?.has("eol") === true ||
          (lines.slice(0, lines.indexOf(line)).includes(other) && lineEnding(line) !== lineEnding(other))),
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
