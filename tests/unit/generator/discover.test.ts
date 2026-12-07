import { describe, expect, it } from "vitest";
import { discover, hasTypeDependentScripts, wordpressCandidates } from "../../../src/generator/discover.js";
import { contentProject, fullSite } from "../../fixtures/wordpress.js";
import { memorySnapshot } from "../../fixtures/memory.js";

describe("discovering a project", () => {
  it("lists the languages it finds in language order, skipping vendored and minified files", () => {
    const report = discover(
      memorySnapshot({
        "index.php": "<?php\n",
        "src/app.ts": "export {};\n",
        "src/types.d.ts": "export {};\n",
        "node_modules/lib/index.js": "\n",
        "vendor/lib/style.css": "\n",
        "public/app.min.js": "\n",
      }),
    );

    expect(report.languages).toEqual(["typescript", "php"]);
    expect(report.ui).toEqual([]);
  });

  it("detects React from a dependency or from JSX files", () => {
    expect(discover(memorySnapshot({ "package.json": '{ "dependencies": { "react": "^19.0.0" } }' })).ui).toEqual([
      "react",
    ]);
    expect(discover(memorySnapshot({ "src/App.tsx": "\n" })).ui).toEqual(["react"]);
  });

  it("reports nested Git repositories without entering them", () => {
    const report = discover(memorySnapshot({ "packages/forked/.git/": "", "packages/forked/index.php": "<?php\n" }));

    expect(report.repositories).toEqual(["packages/forked"]);
    expect(report.languages).toEqual([]);
  });

  it("detects the package managers from lockfiles and the packageManager field", () => {
    const report = discover(
      memorySnapshot({ "yarn.lock": "\n", "package.json": '{ "packageManager": "pnpm@10.0.0" }' }),
    );

    expect(report.packageManagers).toEqual(["pnpm", "yarn"]);
  });

  it("tells a full site, a wp-content project, and an ambiguous layout apart", () => {
    const site = discover(memorySnapshot(fullSite())).wordpress;
    const content = discover(memorySnapshot(contentProject())).wordpress;
    const ambiguous = discover(memorySnapshot({ ...contentProject(), "wp-config.php": "<?php\n" })).wordpress;

    expect(site).toEqual({
      kind: "site",
      candidates: [
        "wp-content/plugins/other",
        "wp-content/plugins/shop",
        "wp-content/mu-plugins/loader.php",
        "wp-content/themes/brand",
      ],
      links: [],
    });
    expect(content).toEqual({
      kind: "wp-content",
      candidates: ["plugins/other", "plugins/shop", "themes/brand"],
      links: [],
    });
    expect(ambiguous.kind).toBe("ambiguous");
    expect(discover(memorySnapshot({})).wordpress).toEqual({ kind: "none", candidates: [], links: [] });
  });

  it("leaves hidden directories and nested repositories out of the candidates", () => {
    const snapshot = memorySnapshot({
      "plugins/.hidden/index.php": "<?php\n",
      "plugins/forked/.git/": "",
      "plugins/shop/shop.php": "<?php\n",
    });

    expect(wordpressCandidates(snapshot, "")).toEqual(["plugins/shop"]);
  });

  it("finds scripts whose module system follows package.json, except the ones it's told to ignore", () => {
    const snapshot = memorySnapshot({ "eslint.config.js": "export default [];\n", "tool.mjs": "\n" });

    expect(hasTypeDependentScripts(snapshot)).toBe(true);
    expect(hasTypeDependentScripts(snapshot, new Set(["eslint.config.js"]))).toBe(false);
  });
});
