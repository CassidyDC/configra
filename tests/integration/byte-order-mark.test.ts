/**
 * JSON files that start with a byte-order mark, which some Windows editors write and npm accepts.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runJson, tempProject } from "../helpers.js";

const mark = "﻿";

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

describe("JSON files with a byte-order mark", () => {
  it("reads package.json and keeps the mark when it adds fields", async () => {
    const root = tempProject({
      "package.json": `${mark}{\n  "name": "example",\n  "dependencies": { "react": "^19.0.0" }\n}\n`,
      "src/index.js": "export {};\n",
    });

    const { code, document } = await runJson(["init"], root);
    const manifest = read(root, "package.json");

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(manifest.startsWith(`${mark}{`)).toBe(true);
    expect(JSON.parse(manifest.slice(1)).name).toBe("example");
    expect((await runJson(["update", "--dry-run"], root)).document.changes).toEqual([]);
  });

  it("reads a config file and a saved config with the mark, and keeps it in the saved config", async () => {
    const root = tempProject({ "src/index.js": "export {};\n" });
    const selections = join(root, "..", "selections.json");

    writeFileSync(selections, `${mark}${JSON.stringify({ version: 1, project: "node", commitMessages: "off" })}\n`);

    expect((await runJson(["init", "--config", selections], root)).code).toBe(0);

    writeFileSync(join(root, ".configra/config.json"), `${mark}${read(root, ".configra/config.json")}`);

    const update = await runJson(["update", "--commit-messages", "plain"], root);

    expect(update.code, JSON.stringify(update.document.diagnostics)).toBe(0);
    expect(read(root, ".configra/config.json").startsWith(`${mark}{`)).toBe(true);
    expect(JSON.parse(read(root, ".configra/config.json").slice(1)).commitMessages).toBe("plain");
  });

  it("reads composer.json with the mark", async () => {
    const root = tempProject({
      "wp-config.php": "<?php\n",
      "wp-content/plugins/shop/shop.php": "<?php\n",
      "composer.json": `${mark}{\n    "name": "acme/site"\n}\n`,
    });

    const { code, document } = await runJson(
      ["init", "--project", "wordpress-site", "--package", "wp-content/plugins/shop"],
      root,
    );

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(read(root, "composer.json").startsWith(`${mark}{`)).toBe(true);
    expect(JSON.parse(read(root, "composer.json").slice(1))["require-dev"]).toBeDefined();
  });
});
