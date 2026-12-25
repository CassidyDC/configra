import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { findCommand, literalArguments, runTool } from "../../src/components/tools/assets/staged-files.mjs";
import { tempProject } from "../helpers.js";

describe("staged-files.mjs", () => {
  it("passes each file as a path and leaves the options alone", () => {
    expect(literalArguments("markdownlint-cli2", ["--", "app/(shop)/[id].md", "#a.md", "!b.md"])).toEqual([
      ":app/(shop)/[id].md",
      ":#a.md",
      ":!b.md",
    ]);
    expect(literalArguments("cspell", ["lint", "--no-progress", "--", "-a.md", "[id].md"])).toEqual([
      "lint",
      "--no-progress",
      "--file=-a.md",
      "--file=[id].md",
    ]);
    expect(
      literalArguments("tombi", ["lint", "--", "config/{eu}/app.toml", "-a.toml", "(eu)/[id]/{b}.toml", "-[a].toml"]),
    ).toEqual(["lint", "config/{eu}/app.toml", "./-a.toml", "(eu)/\\[id\\]/\\{b\\}.toml", "\\-\\[a\\].toml"]);
  });

  it("finds the command in the nearest node_modules", () => {
    const root = tempProject({
      "node_modules/cspell/package.json": '{"bin":{"cspell":"bin.mjs","cspell-esm":"esm.mjs"}}',
      "node_modules/markdownlint-cli2/package.json": '{"bin":"./cli.mjs"}',
      "packages/site/node_modules/cspell/package.json": '{"bin":{"cspell":"own.mjs"}}',
      "packages/site/index.js": "",
    });
    const site = join(root, "packages/site");

    expect(findCommand("cspell", root)).toBe(join(root, "node_modules/cspell/bin.mjs"));
    expect(findCommand("cspell", site)).toBe(join(site, "node_modules/cspell/own.mjs"));
    expect(findCommand("markdownlint-cli2", site)).toBe(join(root, "node_modules/markdownlint-cli2/cli.mjs"));
  });

  it("fails for a tool it doesn't know", () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);

    expect(runTool("prettier", ["--", "a.md"])).toBe(1);
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("not prettier"));
    stderr.mockRestore();
  });
});
