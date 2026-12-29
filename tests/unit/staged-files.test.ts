import { spawnSync } from "node:child_process";
import { existsSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { findCommand, literalArguments, runTool } from "../../src/components/tools/assets/staged-files.mjs";
import { tempProject } from "../helpers.js";

describe("staged-files.mjs", () => {
  it("passes each file as a path and leaves the options alone", () => {
    expect(literalArguments("markdownlint-cli2", ["--", "app/(shop)/[id].md", "#a.md", "!b.md", "{a}.md"])).toEqual([
      "./app/\\(shop\\)/\\[id\\].md",
      "./#a.md",
      "./!b.md",
      "./[{]a[}].md",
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

  it("checks the same Markdown files as lint:md, whatever their names", () => {
    const files = [
      "a.md",
      "app/(shop)/[id]/notes.md",
      "docs/[...slug].md",
      "#h.md",
      "!b.md",
      "!(x).md",
      "-d.md",
      "{eu}/x.md",
      "{a,b}/{1..3}.md",
      "a+b @(x) [!a] [a-c] a^b $x ~t é.md",

      // Windows doesn't allow these characters in a file name.
      ...(process.platform === "win32" ? [] : ["(a|b).md", "s*r?.md", ":(draft).md", ":c.md"]),
    ];
    const root = tempProject({
      ".gitignore": "gen/\nnode_modules\n",
      ".git/info/exclude": "a.md\n",
      ".markdownlint-cli2.mjs": 'export default { gitignore: true, ignores: ["build/**"] };\n',
      ...Object.fromEntries([...files, "gen/a.md", "build/a.md"].map((name) => [name, "# Title\n\n[link]()\n"])),
    });

    symlinkSync(fileURLToPath(new URL("../../node_modules", import.meta.url)), join(root, "node_modules"), "junction");

    const reported = (...args: string[]) => {
      const { stderr } = spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" });

      return [...new Set([...stderr.matchAll(/^(.+?):\d+(?::\d+)? error MD042/gm)].map((match) => match[1]))].sort();
    };
    const script = fileURLToPath(new URL("../../src/components/tools/assets/staged-files.mjs", import.meta.url));
    const expected = files.sort();

    expect(spawnSync("git", ["init", "--quiet"], { cwd: root }).status).toBe(0);

    expect(reported("node_modules/markdownlint-cli2/markdownlint-cli2-bin.mjs", "**/*.md")).toEqual(expected);
    expect(reported(script, "markdownlint-cli2", "--", ...files, "gen/a.md", "build/a.md")).toEqual(expected);
    expect(reported(script, "markdownlint-cli2", "--", "gen/a.md")).toEqual([]);

    // Lefthook puts "./" before a file in a command with its own root.
    expect(reported(script, "markdownlint-cli2", "--", ...files.map((name) => `./${name}`))).toEqual(expected);
  });

  it("passes each file as the file system spells it, in the case and accents Git may list differently", () => {
    const stored = "re\u0301sume\u0301s (new)/Cafe\u0301 (draft).md";
    const listed = "r\u00e9sum\u00e9s (new)/caf\u00e9 (draft).md";
    const root = tempProject({ [stored]: "# Title\n\n[link]()\n", "target.md": "# Title\n" });

    // Windows creates a link to a file only with extra rights.
    if (process.platform !== "win32") {
      symlinkSync("target.md", join(root, "Link.md"));
    }

    symlinkSync(fileURLToPath(new URL("../../node_modules", import.meta.url)), join(root, "node_modules"), "junction");

    // A file system that tells the two names apart, as on Linux, has no file with the listed one.
    const isSame = existsSync(join(root, listed));

    expect(literalArguments("cspell", ["--", listed, "Link.md", "missing.md"], root)).toEqual([
      `--file=${isSame ? stored : listed}`,
      "--file=Link.md",
      "--file=missing.md",
    ]);

    const script = fileURLToPath(new URL("../../src/components/tools/assets/staged-files.mjs", import.meta.url));
    const args = [script, "markdownlint-cli2", "--", isSame ? listed : stored];

    expect(spawnSync(process.execPath, args, { cwd: root, encoding: "utf8" }).stderr).toContain("MD042");
  });

  it("fails for a tool it doesn't know", () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);

    expect(runTool("prettier", ["--", "a.md"])).toBe(1);
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("not prettier"));
    stderr.mockRestore();
  });
});
