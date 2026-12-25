/**
 * Paths Configra must not write through or into: symbolic links, directories, and paths outside the
 * project. Creating a file symlink needs extra rights on Windows, so those cases skip there, and
 * directory links use junctions.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../../src/cli/main.js";
import { siteWith } from "../fixtures/wordpress.js";
import { fakeRunner, parseDocument, runJson, tempProject, writeFiles } from "../helpers.js";

const isWindows = process.platform === "win32";

/**
 * Reads every file in a directory tree, so a test can show that nothing changed.
 */
function snapshotTree(root: string): Record<string, string> {
  const files: Record<string, string> = {};

  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const path = join(entry.parentPath, entry.name);

      files[
        path
          .slice(root.length + 1)
          .split("\\")
          .join("/")
      ] = readFileSync(path, "utf8");
    }
  }

  return files;
}

describe("unwritable targets", () => {
  it.skipIf(isWindows).each([".gitignore", ".prettierignore", "package.json"])(
    "reports a symlinked %s in the preview and writes nothing",
    async (path) => {
      const parent = tempProject({ "outside.txt": "{}\n" }, "outside");
      const root = tempProject();

      symlinkSync(join(parent, "outside.txt"), join(root, path));

      const preview = await runJson(["init", "--dry-run"], root);

      expect(preview.code).toBe(1);
      expect(preview.document.diagnostics).toContainEqual(
        expect.objectContaining({ code: "PLAN_PATH_NOT_A_FILE", path }),
      );

      const before = snapshotTree(root);
      const run = await runJson(["init"], root);

      expect(run.code).toBe(1);
      expect(snapshotTree(root)).toEqual(before);
      expect(readFileSync(join(parent, "outside.txt"), "utf8")).toBe("{}\n");
    },
  );

  it.skipIf(isWindows)("reports a symlinked composer.json in a WordPress site", async () => {
    const parent = tempProject({ "composer.json": "{}\n" }, "outside");
    const root = tempProject(siteWith({ "wp-content/plugins/shop/shop.php": "<?php\n" }));

    symlinkSync(join(parent, "composer.json"), join(root, "composer.json"));

    const preview = await runJson(
      ["init", "--dry-run", "--project", "wordpress-site", "--package", "wp-content/plugins/shop"],
      root,
    );

    expect(preview.document.diagnostics).toContainEqual(
      expect.objectContaining({ code: "PLAN_PATH_NOT_A_FILE", path: "composer.json" }),
    );
  });

  it("reports a directory where a line-based file belongs", async () => {
    const root = tempProject({ ".gitignore/keep": "" });
    const preview = await runJson(["init", "--dry-run"], root);

    expect(preview.document.diagnostics).toContainEqual(
      expect.objectContaining({ code: "PLAN_PATH_NOT_A_FILE", path: ".gitignore" }),
    );
  });

  it("reports a linked parent directory in the preview and writes nothing", async () => {
    const outside = tempProject({}, "outside");
    const root = tempProject();

    symlinkSync(outside, join(root, ".configra"), "junction");

    const preview = await runJson(["init", "--dry-run"], root);

    expect(preview.code).toBe(1);
    expect(preview.document.diagnostics.map((diagnostic) => diagnostic.code)).toContain("PLAN_PATH_NOT_A_FILE");
    expect((await runJson(["init"], root)).code).toBe(1);
    expect(readdirSync(outside)).toEqual([]);
  });

  it("checks every target before the first write", async () => {
    const root = tempProject();

    expect((await runJson(["init"], root)).code).toBe(0);

    const before = snapshotTree(root);
    let stdout = "";

    // A repository appears inside .configra/ after planning, which the snapshot can't see.
    const code = await run(["update", "--commit-messages", "conventional", "--json"], {
      stdout: (text) => (stdout += text),
      stderr: () => undefined,
      cwd: root,
      stdinIsTTY: false,
      stdoutIsTTY: false,
      env: {},
      runner: fakeRunner,
      applyHooks: { afterPlanCheck: () => mkdirSync(join(root, ".configra/.git")) },
    });

    expect(code).toBe(1);
    expect(parseDocument(stdout).diagnostics.map((diagnostic) => diagnostic.code)).toContain("APPLY_UNSAFE_PATH");
    expect(snapshotTree(root)).toEqual(before);
  });

  it("rejects state paths that aren't normalized project-relative paths", async () => {
    const root = tempProject();

    expect((await runJson(["init"], root)).code).toBe(0);

    const statePath = join(root, ".configra/state.json");
    const state = JSON.parse(readFileSync(statePath, "utf8")) as { files: Record<string, unknown> };

    for (const path of ["../outside.txt", "/etc/hosts", "./package.json", "a//b"]) {
      writeFileSync(
        statePath,
        JSON.stringify({ ...state, files: { ...state.files, [path]: { kind: "file", hash: "0" } } }),
      );

      const before = snapshotTree(root);
      const update = await runJson(["update"], root);

      expect(update.code, path).toBe(1);
      expect(update.document.diagnostics).toContainEqual(expect.objectContaining({ code: "STATE_INVALID" }));
      expect(snapshotTree(root)).toEqual(before);
    }
  });
});

describe("package paths", () => {
  it("saves each segment the way the filesystem spells it", async () => {
    const root = tempProject(siteWith({ "wp-content/plugins/Shop/shop.php": "<?php\n" }));
    const typed = "WP-Content/Plugins/shop";
    const probe = existsSync(join(root, typed));
    const preview = await runJson(
      ["init", "--dry-run", "--project", "wordpress-site", "--package", typed, "--languages", "css"],
      root,
    );

    if (probe) {
      // A case-insensitive filesystem finds the directory, so the real spelling is saved.
      expect(preview.document.selections?.packages).toEqual(["wp-content/plugins/Shop"]);
    } else {
      expect(preview.document.diagnostics.map((diagnostic) => diagnostic.code)).toContain(
        "SELECTION_PACKAGE_NOT_FOUND",
      );
    }
  });

  it("says a symlinked plugin is a link, and lists the links discovery skipped", async () => {
    const root = tempProject(siteWith({ "wp-content/plugins/shop/shop.php": "<?php\n" }));
    const linked = tempProject({ "linked.php": "<?php\n" }, "linked");

    symlinkSync(linked, join(root, "wp-content/plugins/linked"), process.platform === "win32" ? "junction" : "dir");

    const selected = await runJson(
      ["init", "--dry-run", "--project", "wordpress-site", "--package", "wp-content/plugins/linked"],
      root,
    );

    const preview = await runJson(
      ["init", "--dry-run", "--project", "wordpress-site", "--package", "wp-content/plugins/shop"],
      root,
    );

    expect(selected.code).toBe(1);
    expect(selected.document.diagnostics).toContainEqual(
      expect.objectContaining({ code: "SELECTION_PACKAGE_SYMLINK", path: "wp-content/plugins/linked" }),
    );
    expect(preview.document.discovery?.wordpress).toEqual({
      kind: "site",
      candidates: ["wp-content/plugins/shop"],
      links: ["wp-content/plugins/linked"],
    });
  });

  it("refuses a package below a symbolic link or another repository while planning", async () => {
    const outside = tempProject({ "api/package.json": "{}\n" });
    const root = tempProject({ "package.json": "{}\n", "vendored/.git/HEAD": "", "vendored/web/package.json": "{}\n" });

    symlinkSync(outside, join(root, "linked"), "junction");

    for (const [path, code, parent] of [
      ["linked/api", "SELECTION_PACKAGE_SYMLINK", "linked"],
      ["vendored/web", "SELECTION_PACKAGE_OUTSIDE_PROJECT", "vendored"],
    ] as const) {
      const args = ["init", "--project", "node", "--layout", "nested", "--package", path];

      for (const flags of [["--dry-run"], []]) {
        const { code: exitCode, document } = await runJson([...args, ...flags], root);

        expect(exitCode).toBe(1);
        expect(document.diagnostics).toEqual([
          expect.objectContaining({
            code,
            path,
            message: expect.stringContaining(`${path} is in ${parent}, `) as string,
          }),
        ]);
      }
    }

    expect(existsSync(join(root, ".configra"))).toBe(false);
    expect(existsSync(join(outside, "api/.configra"))).toBe(false);
  });

  it("checks a plugin in the single layout when the content directory is a link or a repository of its own", async () => {
    const shop = { "plugins/shop/shop.php": "<?php\n/*\nPlugin Name: Shop\n*/\n" };
    const linked = tempProject(siteWith());
    const repository = tempProject(siteWith({ "wp-content/.git/HEAD": "" }));

    symlinkSync(tempProject(shop, "content"), join(linked, "wp-content"), "junction");
    writeFiles(join(repository, "wp-content"), shop);

    for (const root of [linked, repository]) {
      const { code, document } = await runJson(
        ["init", "--project", "wordpress-site", "--package", "wp-content/plugins/shop"],
        root,
      );

      expect(code, JSON.stringify(document.diagnostics)).toBe(0);
      expect(existsSync(join(root, "wp-content/plugins/shop/package.json"))).toBe(false);
      expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
    }
  });
});
