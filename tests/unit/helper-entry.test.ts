/**
 * How the generated helper scripts start: each one runs when Node.js starts it through a symbolic link,
 * and refuses to run on a Node.js release below the minimum instead of exiting with code 0 unrun.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as commitMsg from "../../src/components/tools/assets/commit-msg.mjs";
import * as cargo from "../../src/components/tools/assets/cargo.mjs";
import * as files from "../../src/components/tools/assets/files.mjs";
import * as phpLint from "../../src/components/tools/php/assets/php-lint.mjs";
import * as stagedFiles from "../../src/components/tools/assets/staged-files.mjs";
import * as phpTool from "../../src/components/tools/assets/php-tool.mjs";
import * as pythonTool from "../../src/components/tools/python/assets/python-tool.mjs";
import { minimums } from "../../src/constants.js";
import { tempProject } from "../helpers.js";

const assets = fileURLToPath(new URL("../../src/components/tools/assets/", import.meta.url));
const pythonAssets = fileURLToPath(new URL("../../src/components/tools/python/assets/", import.meta.url));
const phpAssets = fileURLToPath(new URL("../../src/components/tools/php/assets/", import.meta.url));

/**
 * Runs a helper through a symbolic link to its assets directory, with an empty PATH so PHP can't start.
 */
function runLinked(
  directory: string,
  script: string,
  args: string[],
  cwd: string,
): { status: number | null; stderr: string } {
  const linked = join(tempProject(), "linked");

  symlinkSync(directory, linked, process.platform === "win32" ? "junction" : "dir");

  const bin = join(cwd, "empty-bin");

  mkdirSync(bin, { recursive: true });

  const result = spawnSync(process.execPath, [join(linked, script), ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, PATH: bin, Path: bin },
  });

  return { status: result.status, stderr: result.stderr };
}

describe("helper scripts started through a symbolic link", () => {
  it("runs commit-msg.mjs", () => {
    const root = tempProject();

    writeFileSync(join(root, "MSG"), "added things.\n");

    expect(runLinked(assets, "commit-msg.mjs", ["MSG"], root).status).toBe(1);
  });

  it("runs php-lint.mjs", () => {
    const root = tempProject({ "a.php": "<?php\n" });
    const result = runLinked(phpAssets, "php-lint.mjs", ["a.php"], root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("PHP isn't installed");
  });

  it("runs php-tool.mjs", () => {
    const root = tempProject();
    const result = runLinked(assets, "php-tool.mjs", ["phpcs"], root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("phpcs isn't installed");
  });

  it("runs gofmt.mjs", () => {
    const result = runLinked(assets, "gofmt.mjs", ["a.go"], tempProject({ "a.go": "package a\n" }));

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("gofmt isn't installed");
  });

  it("runs swift.mjs", () => {
    const result = runLinked(assets, "swift.mjs", ["swiftlint"], tempProject({ "a.swift": "" }));

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("SwiftLint isn't installed");
  });

  it("runs staged-files.mjs", () => {
    const result = runLinked(assets, "staged-files.mjs", ["cspell", "--", "a.md"], tempProject());

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("cspell isn't installed");
  });

  it("runs linters.mjs", () => {
    const result = runLinked(assets, "linters.mjs", ["shellcheck"], tempProject({ "a.sh": "" }));

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("ShellCheck isn't installed");
  });

  it("runs cargo.mjs", () => {
    const result = runLinked(assets, "cargo.mjs", ["src-tauri", "fmt"], tempProject({ "src-tauri/Cargo.toml": "" }));

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Cargo isn't installed");
  });

  it("runs python-tool.mjs", () => {
    const root = tempProject({ ".git/HEAD": "" });
    const result = runLinked(pythonAssets, "python-tool.mjs", ["ruff", "check"], root);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("The project has no Python virtual environment in .venv or venv");
  });
});

describe("helper scripts on an older Node.js release", () => {
  it.each([
    ["commit-msg.mjs", commitMsg.nodeSupported],
    ["php-lint.mjs", phpLint.nodeSupported],
    ["php-tool.mjs", phpTool.nodeSupported],
    ["python-tool.mjs", pythonTool.nodeSupported],
    ["files.mjs", files.nodeSupported],
    ["cargo.mjs", cargo.nodeSupported],
    ["staged-files.mjs", stagedFiles.nodeSupported],
  ])("%s accepts only the minimum and later", (_name, nodeSupported) => {
    const [major, minor] = minimums.node.split(".").map(Number) as [number, number];

    expect(nodeSupported(minimums.node)).toBe(true);
    expect(nodeSupported(`${major}.${minor + 1}.0`)).toBe(true);
    expect(nodeSupported(`${major + 1}.0.0`)).toBe(true);
    expect(nodeSupported(`${major}.${minor - 1}.9`)).toBe(false);
    expect(nodeSupported("22.20.0")).toBe(false);
  });
});
