import { describe, expect, it } from "vitest";
import {
  exclusionProblem,
  ignoreGlobs,
  phpPatterns,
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

  it("translates each form for the glob-based tools and the PHP tools", () => {
    const entries = ["build/", "/docs/api/", "*.min.js"];

    expect(ignoreGlobs(entries)).toEqual(["**/build/**", "docs/api/**", "**/*.min.js"]);
    expect(phpPatterns(entries)).toEqual(["*/build/*", "*/docs/api/*", "*/*.min.js"]);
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
