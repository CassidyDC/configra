import { describe, expect, it } from "vitest";
import {
  exclusionProblem,
  ignoreGlobs,
  phpcsPatterns,
  phpstanPatterns,
  repositoryExclusion,
  userExclusion,
} from "../../src/components/exclusions.js";
import { normalizeSelections } from "../../src/generator/normalize.js";

describe("exclusion entries", () => {
  it.each(["build/", "docs/api/", "*.min.js", "generated.d.ts", "Makefile", "my docs/"])("accepts %j", (entry) => {
    expect(exclusionProblem(entry)).toBeUndefined();
  });

  it.each([
    "",
    " ",
    "/generated/",
    "!keep.js",
    "file?.js",
    "[ab].js",
    "**/build/",
    "docs/**/api/",
    "a\nb/",
    "a\r\n",
    "docs/*.js",
    "build*/",
    "../outside/",
    "docs/./api/",
    "docs//api/",
    "C:\\build\\",
  ])("rejects %j", (entry) => {
    expect(exclusionProblem(entry)).toBeTypeOf("string");
  });

  it("anchors a directory path and a repository to the project root", () => {
    expect(userExclusion("build/")).toBe("build/");
    expect(userExclusion("docs/api/")).toBe("/docs/api/");
    expect(userExclusion("*.min.js")).toBe("*.min.js");
    expect(repositoryExclusion("child")).toBe("/child/");
    expect(repositoryExclusion("packages/lib")).toBe("/packages/lib/");
  });

  it("translates each form for the glob-based tools", () => {
    const entries = ["build/", "/docs/api/", "*.min.js"];

    expect(ignoreGlobs(entries)).toEqual(["**/build/**", "docs/api/**", "**/*.min.js"]);
  });

  it("anchors the PHP tools' patterns below the project, wherever it's checked out", () => {
    const entries = ["build/", ".cache/", "/docs/api/", "*.min.js", "*.gen.php", "legacy*"];
    const relative = (pattern: string) => ({ relative: true, pattern });

    expect(phpcsPatterns(entries, ["."])).toEqual([
      relative("^(*/)?build/*"),
      relative(String.raw`^(*/)?\.cache/*`),
      relative("^docs/api/*"),
      relative(String.raw`^(*/)?[^/]{0,}\.gen\.php$`),
      relative("^(*/)?legacy[^/]{0,}$"),
    ]);

    expect(phpstanPatterns(entries)).toEqual([
      "../build/*",
      "../*/build/*",
      "../.cache/*",
      "../*/.cache/*",
      "../docs/api/*",
      "../*.gen.php",
      "../legacy*",
      "../*/legacy*",
    ]);
  });

  it("writes a name without a wildcard as a pattern for PHPStan, which requires any other path to exist", () => {
    expect(phpstanPatterns(["_ide_helper.php", "été.php"])).toEqual([
      "../[_]ide_helper.php",
      "../*/_ide_helper.php",
      "../é[t]é.php",
      "../*/été.php",
    ]);
  });

  it("counts a directory path from the only directory a ruleset names, and matches the full path for several", () => {
    const entry = "/plugins/shop/docs/";

    expect(phpcsPatterns([entry], ["plugins/shop", "mu-plugins/loader.php"])).toEqual([
      { relative: true, pattern: "^docs/*" },
    ]);
    expect(phpcsPatterns([entry], ["plugins/shop", "plugins/blog"])).toEqual([
      { relative: false, pattern: "*/plugins/shop/docs/*" },
    ]);
    expect(phpcsPatterns(["/other/docs/"], ["plugins/shop"])).toEqual([
      { relative: false, pattern: "*/other/docs/*" },
    ]);
  });
});

describe("normalizing exclusions", () => {
  it("reports an invalid added exclusion as an error", () => {
    const { selections, diagnostics } = normalizeSelections(
      {},
      { version: 1, project: "node", exclusions: { add: ["", "/generated/"] } },
      "node",
    );

    expect(selections).toBeUndefined();
    expect(diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.path])).toEqual([
      ["SELECTION_INVALID_EXCLUSION", ""],
      ["SELECTION_INVALID_EXCLUSION", "/generated/"],
    ]);
  });

  it("warns about a removed exclusion that isn't a default", () => {
    const { selections, diagnostics } = normalizeSelections(
      {},
      { version: 1, project: "node", exclusions: { remove: ["dist/", "generated/"] } },
      "node",
    );

    expect(selections?.exclusions.remove).toEqual(["dist/", "generated/"]);
    expect(diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.severity, diagnostic.path])).toEqual([
      ["SELECTION_UNKNOWN_EXCLUSION", "warning", "generated/"],
    ]);
  });
});
