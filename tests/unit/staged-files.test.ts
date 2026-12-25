import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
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

  it("leaves out the Markdown files that the project's .gitignore matches, as lint:md does", () => {
    const script = fileURLToPath(new URL("../../src/components/tools/assets/staged-files.mjs", import.meta.url));
    const root = tempProject({
      ".gitignore": "notes/\n*.local.md\n",
      "personal-excludes": "docs/\n",
      "site/.gitignore": "!keep.local.md\n",
      "site/node_modules/markdownlint-cli2/package.json": '{"bin":"./cli.mjs"}',
      "site/node_modules/markdownlint-cli2/cli.mjs": "console.log(JSON.stringify(process.argv.slice(2)));",
    });
    const git = (...args: string[]) => expect(spawnSync("git", args, { cwd: root }).status).toBe(0);

    /** Runs the helper in `site/`, as the hook does for a nested package, and returns the tool's arguments. */
    const run = (files: string[], env: NodeJS.ProcessEnv = {}) => {
      const result = spawnSync(process.execPath, [script, "markdownlint-cli2", "--fix", "--", ...files], {
        cwd: join(root, "site"),
        encoding: "utf8",
        env: { ...process.env, ...env },
      });

      expect(result.status, result.stderr).toBe(0);

      return result.stdout === "" ? undefined : (JSON.parse(result.stdout) as string[]);
    };

    // Without a repository, nothing is known to be ignored.
    expect(run(["a.local.md"])).toEqual(["--fix", ":a.local.md"]);

    git("init", "--quiet");
    git("config", "core.excludesFile", join(root, "personal-excludes"));

    expect(run(["a.md", "notes/b.md", "c.local.md", "keep.local.md", "docs/[é].md"])).toEqual([
      "--fix",
      ":a.md",
      ":keep.local.md",
      ":docs/[é].md",
    ]);
    expect(run(["notes/b.md"])).toBeUndefined();

    // Git sets this in a hook that runs in a linked worktree.
    expect(run(["notes/b.md"], { GIT_DIR: join(root, ".git") })).toBeUndefined();
  });

  it("fails for a tool it doesn't know", () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);

    expect(runTool("prettier", ["--", "a.md"])).toBe(1);
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining("not prettier"));
    stderr.mockRestore();
  });
});
