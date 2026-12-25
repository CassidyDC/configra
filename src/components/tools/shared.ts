import { readFileSync } from "node:fs";
import type {
  CommandSpec,
  Contribution,
  FileContribution,
  FormatSettings,
  ManifestFieldContribution,
  ResolvedSettings,
  ToolId,
} from "../../contracts.js";
import { presetIds } from "../../ids.js";
import { ignoreGlobs } from "../exclusions.js";

/**
 * The presets a tool that checks the whole project works with. A WordPress site checks only its selected
 * directories.
 */
export const wholeProjectPresets = presetIds.filter((id) => id !== "wordpress-site");

/**
 * Returns an empty contribution to fill in.
 */
export function emptyContribution(): Contribution {
  return { files: [], lines: [], fields: [], settings: [], competing: [], diagnostics: [] };
}

/**
 * The first line of every Configra-owned file.
 */
export function managedHeader(entryFile: string): string {
  return `Managed by Configra. Put your changes in ${entryFile}.`;
}

/**
 * Returns the path of a JavaScript file Configra owns, such as `.configra/eslint.mjs`. It always uses
 * `.mjs`, so the file loads as ESM under any module type and never moves when the module type changes.
 */
export function configraFile(name: string): string {
  return `.configra/${name}.mjs`;
}

/**
 * Reads a script asset and points its usage comment at the generated path.
 */
export function scriptAsset(asset: URL, path: string): string {
  return readFileSync(asset, "utf8").replace(/\.configra\/scripts\/[\w-]+\.mjs/, path);
}

/** The generated module that finds the files for the helpers whose programs take no exclusions. */
const filesScript = configraFile("scripts/files");

/**
 * Returns the generated module that finds the files for the other helpers.
 */
export function filesModule(tool: ToolId): FileContribution {
  return {
    tool,
    path: filesScript,
    ownership: "file",
    content: scriptAsset(new URL("./assets/files.mjs", import.meta.url), filesScript),
    reason: "Finds the files that the other generated helpers check",
  };
}

/**
 * Returns a generated helper that runs a tool on the project's files, with the exclusions filled in, and the
 * module it finds the files with.
 */
export function fileHelper(
  tool: ToolId,
  settings: ResolvedSettings,
  asset: URL,
  path: string,
  reason: string,
): FileContribution[] {
  const entries = settings.exclusions.map((entry) => JSON.stringify(entry)).join(", ");

  return [
    filesModule(tool),
    {
      tool,
      path,
      ownership: "file",
      content: scriptAsset(asset, path).replace(/(?<=^export const excluded = ).*(?=;$)/m, () => `[${entries}]`),
      reason,
      executable: true,
    },
  ];
}

/**
 * Builds a glob such as `**\/*.{js,mjs}` for each scope prefix.
 */
export function scopeGlobs(settings: ResolvedSettings, extensions: readonly string[]): string[] {
  if (extensions.length === 0) {
    return [];
  }

  const suffix = extensions.length === 1 ? `*.${extensions[0]}` : `*.{${extensions.join(",")}}`;
  const files = settings.scopeFiles.filter((path) => extensions.some((extension) => path.endsWith(`.${extension}`)));

  return [...settings.scopePrefixes.map((prefix) => `${prefix}${suffix}`), ...files];
}

/**
 * Says why a check that covers files with these extensions has nothing to check: in a WordPress site, it
 * checks only selected directories, and every selected package is a single PHP file.
 */
export function idleWithoutDirectories(settings: ResolvedSettings, extensions: readonly string[]): string | undefined {
  return isScoped(settings) && scopeGlobs(settings, extensions).length === 0
    ? "it checks only selected plugin and theme directories, and the selected packages are single PHP files"
    : undefined;
}

/**
 * Declares a development dependency in the root `composer.json`.
 */
export function composerDependency(tool: ToolId, name: string, range: string): ManifestFieldContribution {
  return {
    tool,
    manifest: "composer.json",
    path: ["require-dev", name],
    value: range,
    reason: `Development dependency for ${tool}`,
    kind: "dependency",
  };
}

/**
 * Returns the indent unit for generated files that follow the formatting settings.
 */
export function indentUnit(formatting: FormatSettings): string {
  return formatting.indentStyle === "tab" ? "\t" : " ".repeat(formatting.indentSize);
}

/**
 * Returns whether checks cover only selected directories, as in a WordPress site, instead of the whole project.
 */
export function isScoped(settings: ResolvedSettings): boolean {
  return !settings.scopePrefixes.includes("**/");
}

/**
 * Converts the exclusions to globs relative to the project root, such as `**\/build/**` and `docs/api/**`.
 */
export function exclusionGlobs(settings: ResolvedSettings): string[] {
  return ignoreGlobs(settings.exclusions);
}

/** An argument that every shell reads as it is. */
const plainArg = /^[\w@%+=:,./-]+$/;

/**
 * Quotes one command argument for a package script, which runs in `cmd.exe` on Windows and in `sh` elsewhere. Both
 * take double quotes.
 */
export function quoteArg(arg: string): string {
  return plainArg.test(arg) ? arg : `"${arg.replaceAll('"', '\\"')}"`;
}

/**
 * Quotes one command argument for a Git hook, which Lefthook runs in `sh` on every platform. On Windows it puts the
 * whole command between double quotes without escaping it, so a double quote inside ends the command early.
 */
export function quoteHookArg(arg: string): string {
  return plainArg.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`;
}

/**
 * Renders a command for a package script.
 */
export function renderCommand(command: CommandSpec): string {
  return [command.executable, ...command.args].map(quoteArg).join(" ");
}

/**
 * Returns the command that installs a Go program in the generated workflow. actions/setup-go tells Go to use only
 * the version that `go.mod` names, and the program may need a newer one.
 */
export function goInstall(program: string): string {
  return `GOTOOLCHAIN=auto go install ${program}`;
}

/**
 * Declares a development dependency in the root `package.json`.
 */
export function npmDependency(tool: ToolId, name: string, range: string): ManifestFieldContribution {
  return {
    tool,
    manifest: "package.json",
    path: ["devDependencies", name],
    value: range,
    reason: `Development dependency for ${tool}`,
    kind: "dependency",
  };
}

/**
 * Renders a JavaScript string array literal on one line.
 */
export function jsArray(values: readonly string[]): string {
  return `[${values.map((value) => JSON.stringify(value)).join(", ")}]`;
}

/**
 * Restyles a simple generated JavaScript file, written with 2-space indents, double quotes, semicolons,
 * and trailing commas, so it already passes Prettier with the project's formatting settings. Comments
 * are left alone, as Prettier leaves them.
 */
export function styleJs(source: string, formatting: FormatSettings): string {
  const unit = formatting.indentStyle === "tab" ? "\t" : " ".repeat(formatting.indentSize);
  const lines = source.split("\n");
  const isComment = (line: string) => /^\s*(\/\/|\/\*\*|\*)/.test(line);

  const styled = lines.map((line) => {
    if (isComment(line) || line.trim() === "") {
      const indent = /^( *)\/\//.exec(line)?.[1] ?? "";

      return indent.length > 0 && indent.length % 2 === 0
        ? `${unit.repeat(indent.length / 2)}${line.trimStart()}`
        : line;
    }

    const indent = /^( *)/.exec(line)?.[1] ?? "";
    let code = line.slice(indent.length);

    if (formatting.quoteStyle === "single") {
      code = code.replaceAll(/"([^"'\\]*)"/g, "'$1'");
    }

    if (!formatting.bracketSpacing) {
      code = code.replaceAll(/\{ ([^{}]*?) \}/g, "{$1}");
    }

    if (!formatting.semicolons) {
      code = code.replace(/;$/, "");
    }

    return `${unit.repeat(indent.length / 2)}${code}`;
  });

  if (formatting.trailingCommas === "none") {
    for (let index = 0; index < styled.length; index += 1) {
      const next = styled.slice(index + 1).find((line) => !isComment(line) && line.trim() !== "");

      if (!isComment(styled[index] as string) && next !== undefined && /^\s*[\]})]/.test(next)) {
        styled[index] = (styled[index] as string).replace(/,$/, "");
      }
    }
  }

  return styled.join("\n");
}
