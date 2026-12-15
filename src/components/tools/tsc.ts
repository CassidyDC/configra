/**
 * The TypeScript compiler's type check, with a starter `tsconfig.json` for a project that has none.
 */

import type { ResolvedCheck, ResolvedSettings, StandardId } from "../../contracts.js";
import { tsconfigExcludes } from "../exclusions.js";
import { emptyContribution, indentUnit, isScoped, npmDependency } from "./shared.js";
import type { ToolDefinition } from "./types.js";

/** The project's TypeScript configuration, which the type check and ESLint's type-aware rules read. */
export const tsconfigFile = "tsconfig.json";

/**
 * Returns whether the project has Vue components, which `vue-tsc` checks and `tsc` can't read.
 */
function usesVue(settings: ResolvedSettings): boolean {
  return settings.selections.ui.includes("vue");
}

/**
 * The JavaScript standard, whose dependency set holds the TypeScript range ESLint is tested with.
 */
function scriptStandard(settings: ResolvedSettings): StandardId {
  const { standards } = settings.selections;

  return standards.typescript ?? standards.javascript ?? "community";
}

/**
 * Renders one `"key": [...]` line as Prettier formats it: on one line when it fits the line width, and
 * otherwise with one value on each line.
 */
function renderArray(settings: ResolvedSettings, key: string, values: readonly string[], depth: number, last: boolean) {
  const unit = indentUnit(settings.formatting);
  const comma = last ? "" : ",";
  const inline = `${JSON.stringify(key)}: [${values.map((value) => JSON.stringify(value)).join(", ")}]${comma}`;

  // Prettier counts a tab as wide as the indent size.
  if (depth * settings.formatting.indentSize + inline.length <= settings.formatting.lineWidth) {
    return [`${unit.repeat(depth)}${inline}`];
  }

  return [
    `${unit.repeat(depth)}${JSON.stringify(key)}: [`,
    ...values.map(
      (value, index) => `${unit.repeat(depth + 1)}${JSON.stringify(value)}${index < values.length - 1 ? "," : ""}`,
    ),
    `${unit.repeat(depth)}]${comma}`,
  ];
}

/**
 * Renders the starter `tsconfig.json`: strict checks that emit nothing, module settings for Node.js or a
 * bundler, and the directories every check skips.
 */
function renderTsconfig(settings: ResolvedSettings): string {
  const unit = indentUnit(settings.formatting);
  const vue = usesVue(settings);

  // Code for a browser or a UI framework goes through a bundler, which resolves imports without extensions.
  const bundled = settings.globals === "browser" || settings.selections.ui.length > 0;

  const options: Array<[string, string | boolean | string[]]> = [
    ["target", "ES2022"],
    ...(bundled
      ? ([
          ["module", "ESNext"],
          ["moduleResolution", "Bundler"],
          ["lib", ["ES2022", "DOM", "DOM.Iterable"]],
        ] as Array<[string, string | string[]]>)
      : ([["module", "NodeNext"]] as Array<[string, string]>)),
    ...(settings.selections.ui.includes("react") ? ([["jsx", "react-jsx"]] as Array<[string, string]>) : []),
    // Vite's types cover what it adds, such as imported CSS files and `import.meta.env`.
    ...(settings.tools.includes("vite") ? ([["types", ["vite/client"]]] as Array<[string, string[]]>) : []),
    ["strict", true],
    ["noEmit", true],
    ["skipLibCheck", true],
  ];

  // TypeScript checks every file under the project by default. A WordPress site checks only its own root
  // files and the selected directories, and Vue components are named, because `tsc` skips them.
  const include =
    isScoped(settings) || vue
      ? settings.scopePrefixes.flatMap((prefix) => [`${prefix}*`, ...(vue ? [`${prefix}*.vue`] : [])])
      : [];

  const exclude = tsconfigExcludes(settings.exclusions);

  return [
    "{",
    `${unit}"compilerOptions": {`,
    ...options.flatMap(([key, value], index) =>
      Array.isArray(value)
        ? renderArray(settings, key, value, 2, index === options.length - 1)
        : [`${unit.repeat(2)}${JSON.stringify(key)}: ${JSON.stringify(value)}${index < options.length - 1 ? "," : ""}`],
    ),
    `${unit}},`,
    ...(include.length > 0 ? renderArray(settings, "include", include, 1, false) : []),
    ...renderArray(settings, "exclude", exclude, 1, true),
    "}",
    "",
  ].join("\n");
}

export const tscTool: ToolDefinition = {
  id: "tsc",
  label: "TypeScript type check",
  description: "Type-checks the project with `tsc --noEmit` and turns on ESLint's type-aware rules.",
  languages: ["typescript"],
  optIn: true,
  checks: (settings): ResolvedCheck[] => [
    {
      id: "tsc",
      tool: "tsc",
      script: "typecheck",
      command: { executable: usesVue(settings) ? "vue-tsc" : "tsc", args: ["--noEmit"] },
      hook: "pre-push",
      extensions: settings.extensions.typescript ?? [],
      usesStagedFiles: false,
      aggregate: "lint",
    },
  ],
  render: (settings) => {
    const contribution = emptyContribution();
    const standard = scriptStandard(settings);

    // An entry file that loads nothing is the project's whatever it holds, so an existing one stays as it is.
    contribution.files.push({
      tool: "tsc",
      path: tsconfigFile,
      ownership: "entry",
      content: renderTsconfig(settings),
      reason: "Starter TypeScript configuration for the type check",
    });

    contribution.fields.push(
      npmDependency("tsc", "typescript", settings.npmRange("typescript", standard)),
      ...(usesVue(settings) ? [npmDependency("tsc", "vue-tsc", settings.npmRange("vue-tsc", "community"))] : []),
    );

    return contribution;
  },
};
