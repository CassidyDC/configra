import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Selections } from "../../../src/contracts.js";
import { formattingDefaults, resolveSettings } from "../../../src/generator/resolve.js";
import { memorySnapshot, root, selectionsFor } from "../../fixtures/memory.js";

/**
 * Resolves settings for a memory project.
 */
function resolveFor(files: Record<string, string>, selections: Selections = selectionsFor()) {
  return resolveSettings(selections, memorySnapshot(files));
}

describe("resolving settings", () => {
  it("formats with the JavaScript standard first and applies saved formatting over its defaults", () => {
    const wordpress = selectionsFor({ languages: ["javascript", "css"], standards: ["javascript=wordpress"] });
    const settings = resolveFor({}, { ...wordpress, formatting: { lineWidth: 100 } });

    expect(settings.formattingStandard).toBe("wordpress");
    expect(settings.formatting).toEqual({ ...formattingDefaults.wordpress, lineWidth: 100 });
    expect(resolveFor({}, selectionsFor({ languages: ["css"] })).formattingStandard).toBe("community");
  });

  it("keeps an existing manifest's module type and names entry files for it", () => {
    const commonjs = resolveFor({ "package.json": '{ "type": "commonjs" }' });
    const untyped = resolveFor({ "package.json": "{}" });

    expect([commonjs.moduleType, commonjs.entryExtension]).toEqual(["commonjs", ".mjs"]);
    expect([untyped.moduleType, untyped.entryExtension]).toEqual([undefined, ".mjs"]);
  });

  it("chooses a new manifest's module type from the enclosing package, then from the scripts", () => {
    const enclosing = resolveFor({ [join(dirname(root), "package.json")]: '{ "type": "commonjs" }' });
    const scripts = resolveFor({ "src/index.js": "module.exports = {};\n" });
    const fresh = resolveFor({ "src/index.mjs": "export {};\n" });

    expect(enclosing.moduleType).toBe("commonjs");
    expect(scripts.moduleType).toBeUndefined();
    expect([fresh.moduleType, fresh.entryExtension]).toEqual(["module", ".js"]);
  });

  it("combines the default, saved, repository, and Composer vendor exclusions once each", () => {
    const selections: Selections = {
      ...selectionsFor(),
      exclusions: { add: ["docs/api/", "*.gen.js", "build/"], remove: ["dist/"] },
      repositories: ["packages/forked"],
    };

    const settings = resolveFor({ "composer.json": '{ "config": { "vendor-dir": "lib/composer" } }' }, selections);

    expect(settings.exclusions).not.toContain("dist/");
    expect(settings.exclusions.filter((entry) => entry === "build/")).toHaveLength(1);
    expect(settings.exclusions).toEqual(
      expect.arrayContaining(["/docs/api/", "*.gen.js", "/packages/forked/", "/lib/composer/"]),
    );
    expect(settings.composerDirectories).toEqual({ vendor: "lib/composer", bin: "lib/composer/bin" });
  });

  it("scopes a Node.js project to the whole tree and a site to its selected packages", () => {
    const node = resolveFor({});
    const site = selectionsFor({
      project: "wordpress-site",
      packages: ["wp-content/plugins/shop", "wp-content/mu-plugins/loader.php"],
    });

    const settings = resolveFor({ "wp-config.php": "<?php\n" }, site);
    const empty = resolveFor({ "wp-config.php": "<?php\n" }, { ...site, packages: [] });

    expect([node.scopePrefixes, node.scopeFiles, node.phpPaths]).toEqual([["**/"], [], ["."]]);
    expect(settings.scopePrefixes).toEqual(["wp-content/plugins/shop/**/"]);
    expect(settings.scopeFiles).toEqual(["wp-content/mu-plugins/loader.php"]);
    expect(settings.phpPaths).toEqual(site.packages);
    expect(settings.scanParents).toEqual(["wp-content/mu-plugins", "wp-content/plugins", "wp-content/themes"]);
    expect(empty.scopePrefixes).toEqual([""]);
  });

  it("adds UI file extensions to the selected languages", () => {
    const settings = resolveFor({}, selectionsFor({ languages: ["javascript", "typescript"], ui: ["react"] }));

    expect(settings.extensions.javascript).toContain("jsx");
    expect(settings.extensions.typescript).toContain("tsx");
  });

  it("returns the shipped ranges and refuses a package it doesn't ship", () => {
    const settings = resolveFor({});

    expect(settings.npmRange("prettier")).toMatch(/^\^\d/);
    expect(() => settings.npmRange("left-pad")).toThrow("No shipped npm range for left-pad");
    expect(() => settings.composerRange("acme/none")).toThrow("No shipped Composer range for acme/none");
  });
});
