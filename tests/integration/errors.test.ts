/**
 * Failures the planner doesn't expect still produce a document in the requested format.
 */

import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runCli, runJson, tempProject } from "../helpers.js";

const isWindows = process.platform === "win32";

describe("unexpected input", () => {
  it.each(["null", "[]", '"text"', "42"])("reports a package.json holding %s as a diagnostic", async (value) => {
    const root = tempProject({ "package.json": `${value}\n` });
    const { code, document } = await runJson(["init", "--dry-run"], root);

    expect(code).toBe(1);
    expect(document.diagnostics.map((diagnostic) => diagnostic.path)).toContain("package.json");
  });

  it.skipIf(isWindows || process.getuid?.() === 0)("reports an unreadable file as a diagnostic", async () => {
    const root = tempProject({ ".editorconfig": "root = true\n" });

    chmodSync(join(root, ".editorconfig"), 0o000);

    try {
      const { code, document } = await runJson(["init", "--dry-run"], root);

      expect(code).toBe(1);
      expect(document.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.path])).toContainEqual([
        "PLAN_PATH_UNREADABLE",
        ".editorconfig",
      ]);
    } finally {
      chmodSync(join(root, ".editorconfig"), 0o644);
    }
  });

  it.each([
    [
      "UTF-16",
      "requirements-dev.txt",
      Buffer.from("\uFEFFdjango\r\n", "utf16le"),
      ["--project", "python", "--python-installer", "pip"],
    ],
    ["UTF-16 without a mark", ".gitignore", Buffer.from("dist/\n", "utf16le"), ["--project", "node"]],
    ["Latin-1", ".gitignore", Buffer.from("café/\n", "latin1"), ["--project", "node"]],
  ])("stops before it edits a file in %s", async (_name, path, content, flags) => {
    const root = tempProject({ "app.py": "print(1)\n" });

    writeFileSync(join(root, path), content);

    for (const mode of ["--dry-run", "--yes"]) {
      const { code, document } = await runJson(["init", ...flags, mode], root);

      expect(code).toBe(1);
      expect(document.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([
        expect.objectContaining({ code: "PLAN_PATH_UNREADABLE", path, message: expect.stringContaining("UTF-8") }),
      ]);
    }

    expect(readFileSync(join(root, path)).equals(content)).toBe(true);
  });

  it("reads a file it doesn't edit in any encoding", async () => {
    const root = tempProject();
    const header = Buffer.from("<?php\n/*\n * Plugin Name: Café\n * Requires PHP: 8.1\n */\n", "latin1");

    writeFileSync(join(root, "cafe.php"), header);

    const { code, document } = await runJson(["init", "--project", "wordpress-plugin", "--dry-run"], root);

    expect(code).toBe(0);
    expect(document.selections?.php?.targetVersion).toBe("8.1");
  });

  it.each([
    ["no version", "{}", "doesn't have a schema version"],
    ["a non-object", "[]", "doesn't have a schema version"],
    ["another version", '{ "version": 2 }', "has schema version 2"],
  ])("says what's wrong with a config that has %s", async (_name, content, message) => {
    const root = tempProject({ ".configra/config.json": content });
    const { code, document } = await runJson(["update", "--dry-run"], root);

    expect(code).toBe(1);
    expect(document.diagnostics[0]?.message).toContain(message);
  });
});

describe("internal errors", () => {
  it("reports an unexpected exception as INTERNAL_ERROR in the requested format", async () => {
    const root = tempProject();
    const failing = {
      run: () => {
        throw new Error("boom");
      },
      stream: () => {
        throw new Error("boom");
      },
    };

    const json = await runJson(["init", "--dry-run"], root, failing);

    expect(json.code).toBe(1);
    expect(json.document.status).toBe("error");
    expect(json.document.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["INTERNAL_ERROR"]);

    const text = await runCli(["init", "--dry-run"], root, false, failing);

    expect(text.code).toBe(1);
    expect(text.stderr).toContain("INTERNAL_ERROR");
    expect(text.stderr).toContain("boom");
  });
});
