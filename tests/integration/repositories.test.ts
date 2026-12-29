/**
 * Nested Git repositories: the saved list in `.configra/config.json` that keeps every check out of them,
 * and the same committed files planning the same setup on machines that do and don't hold them.
 */

import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { devellaSelections, devellaSite, fullSite } from "../fixtures/wordpress.js";
import { runJson, tempProject } from "../helpers.js";

/**
 * Reads the saved selections.
 */
function savedConfig(root: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, ".configra/config.json"), "utf8")) as Record<string, unknown>;
}

const child = {
  "child/.git/HEAD": "ref: refs/heads/main\n",
  "child/index.js": "const  messy = {a:1}\n",
};

describe("nested Git repositories", () => {
  it("saves each one discovery finds and excludes it from every tool", async () => {
    const root = tempProject({ "README.md": "# Project\n", ...child });
    const result = await runJson(["init"], root);

    expect(result.code).toBe(0);
    expect(savedConfig(root).repositories).toEqual(["child"]);
    expect(readFileSync(join(root, ".prettierignore"), "utf8")).toContain("child/");
    expect(readFileSync(join(root, ".configra/eslint.mjs"), "utf8")).toContain("child/");
  });

  it("plans no drift in a checkout that doesn't hold the repository", async () => {
    const first = tempProject({ "README.md": "# Project\n", ...child });

    expect((await runJson(["init"], first)).code).toBe(0);

    const second = tempProject();

    cpSync(first, second, { recursive: true });
    rmSync(join(second, "child"), { recursive: true, force: true });

    for (const root of [first, second]) {
      const check = await runJson(["update", "--dry-run", "--exit-code"], root);

      expect(check.code, JSON.stringify(check.document.changes)).toBe(0);
      expect(check.document.changes).toEqual([]);
    }

    expect(savedConfig(second).repositories).toEqual(["child"]);
  });

  it("keeps an entry added by hand and rejects one the ignore rules can't hold", async () => {
    const root = tempProject({ "README.md": "# Project\n" });

    expect((await runJson(["init"], root)).code).toBe(0);

    const config = savedConfig(root);

    writeFileSync(join(root, ".configra/config.json"), JSON.stringify({ ...config, repositories: ["vendor/lib"] }));

    const added = await runJson(["update"], root);

    expect(added.code).toBe(0);
    expect(savedConfig(root).repositories).toEqual(["vendor/lib"]);
    expect(readFileSync(join(root, ".prettierignore"), "utf8")).toContain("vendor/lib/");

    for (const entry of ["../outside", "lib[1]", "."]) {
      writeFileSync(join(root, ".configra/config.json"), JSON.stringify({ ...config, repositories: [entry] }));

      const rejected = await runJson(["update", "--dry-run"], root);

      expect(rejected.code).toBe(1);
      expect(rejected.document.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
        "SELECTION_INVALID_REPOSITORY",
      );
    }
  });

  it("warns about a discovered repository whose path breaks the character rule", async () => {
    const root = tempProject({ "README.md": "# Project\n", "lib#1/.git/HEAD": "ref: refs/heads/main\n" });
    const result = await runJson(["init"], root);
    const warning = result.document.diagnostics.find(
      (diagnostic) => diagnostic.code === "DISCOVERY_REPOSITORY_UNSUPPORTED",
    );

    expect(result.code).toBe(0);
    expect(warning?.path).toBe("lib#1");
    expect(warning?.message).toContain("Rename the directory or move it out of the project");
    expect(savedConfig(root).repositories).toBeUndefined();
  });

  it("saves the ones inside a WordPress site's selected directories and excludes them from every tool", async () => {
    const shop = "wp-content/plugins/shop";
    const root = tempProject({
      ...fullSite(),
      [`${shop}/library/.git/HEAD`]: "ref: refs/heads/main\n",
      [`${shop}/library/index.js`]: "const  messy = {a:1}\n",
      "wp-content/plugins/standalone/.git/HEAD": "ref: refs/heads/main\n",
    });
    const result = await runJson(["init", "--project", "wordpress-site", "--package", shop], root);

    expect(result.code, JSON.stringify(result.document.diagnostics)).toBe(0);
    expect(savedConfig(root).repositories).toEqual([`${shop}/library`]);

    for (const path of [".prettierignore", ".configra/eslint.mjs", ".configra/phpstan.neon"]) {
      expect(readFileSync(join(root, path), "utf8"), path).toContain(`${shop}/library/`);
    }

    // PHP_CodeSniffer counts a relative pattern from the one directory its ruleset names.
    expect(readFileSync(join(root, ".configra/phpcs.xml"), "utf8")).toContain(
      '<exclude-pattern type="relative">^library/*</exclude-pattern>',
    );

    expect(readFileSync(join(root, "lefthook.yml"), "utf8")).toContain(`"${shop}/library/**"`);
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("records none outside a WordPress site's selected directories", async () => {
    const root = tempProject({
      ...devellaSite(),
      "wp-content/plugins/standalone/.git/HEAD": "ref: refs/heads/main\n",
    });

    writeFileSync(join(root, "../selections.json"), JSON.stringify(devellaSelections()));

    const result = await runJson(["init", "--config", "../selections.json"], root);

    expect(result.code, JSON.stringify(result.document.diagnostics)).toBe(0);
    expect(savedConfig(root).repositories).toBeUndefined();
  });
});
