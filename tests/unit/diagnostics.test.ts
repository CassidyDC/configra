import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildDocument } from "../../src/cli/output/document.js";
import { diagnosticCatalog, diagnosticCodes, error, warning } from "../../src/diagnostics.js";
import { emptyReport } from "../../src/generator/workflow.js";

const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");

/**
 * Returns the codes the README's diagnostic reference lists, in order.
 */
function documentedCodes(): string[] {
  const section = readme.split("### Diagnostic codes")[1]?.split(/\n## /)[0] ?? "";

  return [...section.matchAll(/^\| `([A-Z_]+)` +\|/gm)].map((match) => match[1] as string);
}

describe("diagnostic catalog", () => {
  it("is listed in full, in catalog order, in the README", () => {
    expect(documentedCodes()).toEqual(diagnosticCodes);
  });

  it("describes each code in the README as the catalog does", () => {
    for (const code of diagnosticCodes) {
      const row = readme.split("\n").find((line) => new RegExp(`^\\| \`${code}\` +\\|`).test(line));

      expect(row?.replace(/\s+/g, " "), code).toContain(diagnosticCatalog[code].replaceAll("|", "\\|"));
    }
  });

  it("builds diagnostics with the severity in their name", () => {
    expect(error("APPLY_LOCKED", "Locked.")).toEqual({ code: "APPLY_LOCKED", severity: "error", message: "Locked." });
    expect(warning("HOOKS_CLEANUP", "Clean up.", "lefthook.yml")).toEqual({
      code: "HOOKS_CLEANUP",
      severity: "warning",
      message: "Clean up.",
      path: "lefthook.yml",
    });
  });

  it("words a fix for flags and for the wizard, and publishes only the flag wording", () => {
    const diagnostic = error("HOOKS_NO_REPOSITORY", { flags: "Run `git init`.", wizard: "Initialize Git." }, ".");
    const report = { ...emptyReport(), diagnostics: [diagnostic] };
    const document = buildDocument({ configra: "0.1.0", command: "init", dryRun: true, report });

    expect(diagnostic).toEqual({
      code: "HOOKS_NO_REPOSITORY",
      severity: "error",
      message: "Run `git init`.",
      wizard: "Initialize Git.",
      path: ".",
    });
    expect(document.diagnostics).toEqual([
      { code: "HOOKS_NO_REPOSITORY", severity: "error", message: "Run `git init`.", path: "." },
    ]);
  });
});
