import { describe, expect, it } from "vitest";
import { presetIds } from "../../src/ids.js";
import { parseCliArgs } from "../../src/cli/args.js";

describe("parseCliArgs", () => {
  it("parses a command with list, repeatable, and boolean options", () => {
    const result = parseCliArgs([
      "init",
      "--project",
      "wordpress-site",
      "--package",
      "wp-content/plugins/a",
      "--package",
      "wp-content/themes/b",
      "--languages",
      "javascript, typescript",
      "--standard",
      "php=community",
      "--dry-run",
    ]);

    expect(result.ok).toBe(true);
    expect(result.args).toMatchObject({
      command: "init",
      project: "wordpress-site",
      packages: ["wp-content/plugins/a", "wp-content/themes/b"],
      languages: ["javascript", "typescript"],
      standards: ["php=community"],
      dryRun: true,
      hasSelectionFlags: true,
    });
  });

  it("takes a layout as a selection flag and rejects an unknown one", () => {
    const nested = parseCliArgs(["update", "--layout", "nested"]);
    const unknown = parseCliArgs(["update", "--layout", "workspace"]);

    expect(nested.ok).toBe(true);
    expect(nested.args).toMatchObject({ layout: "nested", hasSelectionFlags: true });
    expect(!unknown.ok && unknown.diagnostics[0]?.code).toBe("ARG_INVALID_VALUE");
  });

  it("treats an empty list value as an explicit empty list", () => {
    const result = parseCliArgs(["update", "--ui=", "--package="]);

    expect(result.ok).toBe(true);
    expect(result.args.ui).toEqual([]);
    expect(result.args.packages).toEqual([]);
    expect(parseCliArgs(["update", "--package=", "--package", "a"]).args.packages).toEqual(["a"]);
  });

  it("takes the tools to add and remove as selection flags", () => {
    const result = parseCliArgs(["update", "--add-tools", "tsc, commitlint", "--remove-tools=stylelint"]);

    expect(result.ok).toBe(true);
    expect(result.args).toMatchObject({
      addTools: ["tsc", "commitlint"],
      removeTools: ["stylelint"],
      hasSelectionFlags: true,
    });
    expect(result.args.tools).toBeUndefined();
  });

  it("rejects unknown options and commands with stable codes", () => {
    const unknownOption = parseCliArgs(["init", "--nope"]);
    const unknownCommand = parseCliArgs(["deploy"]);

    expect(unknownOption.ok).toBe(false);
    expect(!unknownOption.ok && unknownOption.diagnostics[0]?.code).toBe("ARG_UNKNOWN_OPTION");
    expect(!unknownCommand.ok && unknownCommand.diagnostics[0]?.code).toBe("ARG_UNKNOWN_COMMAND");
  });

  it("rejects command options without a command", () => {
    const result = parseCliArgs(["--dry-run"]);

    expect(!result.ok && result.diagnostics[0]?.code).toBe("ARG_OPTION_NOT_SUPPORTED");
  });

  it("rejects --interactive with --dry-run or --json", () => {
    for (const flag of ["--dry-run", "--json"]) {
      const result = parseCliArgs(["init", "--interactive", flag]);

      expect(!result.ok && result.diagnostics.map((diagnostic) => diagnostic.code)).toContain("ARG_CONFLICT");
    }
  });

  it("requires --dry-run for --exit-code", () => {
    const result = parseCliArgs(["update", "--exit-code"]);

    expect(!result.ok && result.diagnostics[0]?.code).toBe("ARG_REQUIRES");
  });

  it("parses a decision for each conflict, splitting at the last equals sign", () => {
    const result = parseCliArgs([
      "update",
      "--decision",
      ".editorconfig=retain",
      "--decision",
      "package.json#/scripts/a=b=replace",
    ]);

    expect(result.ok).toBe(true);
    expect(result.args.decisions).toEqual({ ".editorconfig": "retain", "package.json#/scripts/a=b": "replace" });
  });

  it("rejects a malformed or repeated decision", () => {
    for (const values of [["=retain"], [".editorconfig"], [".editorconfig=keep"], ["a=retain", "a=replace"]]) {
      const result = parseCliArgs(["update", ...values.flatMap((value) => ["--decision", value])]);

      expect(!result.ok && result.diagnostics.map((diagnostic) => diagnostic.code), values.join()).toEqual([
        "ARG_INVALID_VALUE",
      ]);
    }
  });

  it("rejects --decision with --interactive", () => {
    const result = parseCliArgs(["update", "--interactive", "--decision", "a=retain"]);

    expect(!result.ok && result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["ARG_CONFLICT"]);
  });

  it("validates single-value options against the registry", () => {
    const result = parseCliArgs(["init", "--project", "rails"]);

    expect(!result.ok && result.diagnostics[0]?.message).toContain(presetIds.join(", "));
  });
});
