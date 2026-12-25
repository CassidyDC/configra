/**
 * The nested layout of a WordPress site: each selected plugin and theme directory set up as its own project
 * that inherits the site's settings, with the root running every package's checks and routing staged files.
 */

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fullSite, pluginFile } from "../fixtures/wordpress.js";
import { accept, directoryRunner, runJson, runTerminal, tempProject, writeFiles } from "../helpers.js";
import { recordStagedRun } from "../hooks.js";

const shop = "wp-content/plugins/shop";
const brand = "wp-content/themes/brand";
const loader = "wp-content/mu-plugins/loader.php";
const nested = ["init", "--project", "wordpress-site", "--layout", "nested"];
const packages = ["--package", shop, "--package", brand, "--package", loader];

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Reads a project JSON file.
 */
function readJson<T = Record<string, unknown>>(root: string, path: string): T {
  return JSON.parse(read(root, path)) as T;
}

/**
 * Returns a diagnostic code list.
 */
function codes(document: { diagnostics: Array<{ code: string }> }): string[] {
  return document.diagnostics.map((diagnostic) => diagnostic.code);
}

/**
 * Writes the selections a caller passes with `--config` beside the project and returns the file's path.
 */
function selectionsFile(root: string, selections: Record<string, unknown>): string {
  const path = join(root, "..", "selections.json");

  writeFileSync(path, JSON.stringify({ version: 1, project: "wordpress-site", ...selections }));

  return path;
}

describe("nested WordPress sites", () => {
  it("sets up each selected plugin and theme as its own project", async () => {
    const root = tempProject(fullSite());
    const { code, document } = await runJson([...nested, ...packages], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);

    // Each directory is checked against its own versions, so nothing differs at the root.
    expect(codes(document)).not.toContain("SELECTION_PHP_VERSIONS_DIFFER");

    const config = readJson<{ layout: string; packages: string[]; overrides: Record<string, unknown> }>(
      root,
      ".configra/config.json",
    );

    expect(config.layout).toBe("nested");
    expect(config.packages).toEqual([loader, shop, brand]);
    expect(config.overrides).toEqual({
      [shop]: { project: "wordpress-plugin" },
      [brand]: { project: "wordpress-theme" },
    });

    // The child owns its config files, entry files, and manifests, but no saved selections, state, or hooks.
    for (const path of [
      ".configra/eslint.mjs",
      ".configra/phpcs.xml",
      ".configra/phpstan.neon",
      ".configra/scripts/php-tool.mjs",
      ".editorconfig",
      ".gitignore",
      ".prettierignore",
      "composer.json",
      "package.json",
      "phpcs.xml.dist",
    ]) {
      expect(existsSync(join(root, shop, path)), path).toBe(true);
    }

    for (const path of [".configra/config.json", ".configra/state.json", "lefthook.yml", ".gitattributes"]) {
      expect(existsSync(join(root, shop, path)), path).toBe(false);
    }

    // Each child is checked against the versions its own header declares.
    expect(read(root, `${shop}/.configra/phpstan.neon`)).toContain("phpVersion: 80100");
    expect(read(root, `${brand}/.configra/phpstan.neon`)).toContain("phpVersion: 70400");
    expect(read(root, `${shop}/.configra/phpcs.xml`)).toContain('<config name="minimum_wp_version" value="6.5"/>');
    expect(read(root, `${shop}/.configra/phpcs.xml`)).toContain('<element value="shop-text"/>');
    expect(read(root, `${shop}/.configra/phpcs.xml`)).toContain("<file>..</file>");

    // The root keeps the single file and its own files, and leaves the children to their own tooling.
    expect(read(root, ".configra/phpcs.xml")).toContain(`<file>../${loader}</file>`);
    expect(read(root, ".configra/phpcs.xml")).not.toContain("plugins/shop</file>");
    expect(read(root, ".prettierignore")).toContain(`/${shop}/`);
    expect(read(root, ".configra/eslint.mjs")).toContain(`${brand}/`);

    const state = readJson<{ files: Record<string, unknown>; packages: Record<string, unknown> }>(
      root,
      ".configra/state.json",
    );

    expect(Object.keys(state.files)).toContain(`${shop}/.configra/phpcs.xml`);
    expect(Object.keys(state.packages)).toEqual([shop, brand]);
  });

  it("runs each package's checks once from the root and leaves them runnable from the package", async () => {
    const root = tempProject(fullSite());
    const { document } = await runJson([...nested, ...packages], root);
    const scripts = readJson<{ scripts: Record<string, string> }>(root, "package.json").scripts;
    const child = readJson<{ scripts: Record<string, string> }>(root, `${shop}/package.json`).scripts;

    expect(scripts["lint:local"]).toBe(
      "npm run lint:md && npm run lint:js && npm run lint:css && npm run lint:php-syntax && npm run lint:phpcs && npm run lint:phpstan",
    );
    expect(scripts.lint).toBe(`npm run lint:local && npm --prefix ${shop} run lint && npm --prefix ${brand} run lint`);

    for (const name of ["lint:fix", "format:check", "format"]) {
      expect(scripts[name], name).toMatch(
        new RegExp(` && npm --prefix ${shop} run ${name} && npm --prefix ${brand} run ${name}$`),
      );
      expect(scripts[name]?.split(`--prefix ${shop} `), name).toHaveLength(2);
    }

    // The root's own scripts cover only its files, and the child's cover its whole directory.
    expect(scripts["lint:js"]).toContain('"*.{js,mjs,cjs}"');
    expect(scripts["lint:js"]).not.toContain("wp-content");
    expect(child["lint:local"]).toBeUndefined();
    expect(child.lint).toBe(scripts["lint:local"]);
    expect(child["lint:js"]).toMatch(/ \.$/);

    expect(document.scripts.filter((script) => script.package === shop).map((script) => script.name)).toContain(
      "lint:phpstan",
    );
    expect(document.commands.map((command) => `${command.cwd}: ${command.manager ?? command.phase}`)).toEqual([
      ".: npm",
      ".: composer",
      `${shop}: npm`,
      `${shop}: composer`,
      `${brand}: npm`,
      `${brand}: composer`,
      ".: activate-hooks",
    ]);
  });

  it("inherits the site's settings and applies each package's overrides", async () => {
    const root = tempProject({ ...fullSite(), [`${shop}/src/index.ts`]: "export const a: number = 1;\n" });

    const config = selectionsFile(root, {
      layout: "nested",
      packages: [shop, brand],
      formatting: { lineWidth: 100 },
      overrides: {
        [shop]: { standards: { javascript: "community" }, formatting: { lineWidth: 90 } },
        [brand]: { languages: ["php"], tools: ["editorconfig", "phpstan"], php: { targetVersion: "8.3" } },
      },
    });
    const { code, document } = await runJson(["init", "--config", config], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);

    // The plugin keeps the site's WordPress rules for CSS and PHP and takes community rules for JavaScript.
    expect(read(root, ".configra/eslint.mjs")).toContain("@wordpress/eslint-plugin");
    expect(read(root, `${shop}/.configra/eslint.mjs`)).not.toContain("@wordpress/eslint-plugin");
    expect(read(root, `${shop}/.configra/stylelint.mjs`)).toContain("@wordpress/stylelint-config");
    expect(read(root, `${shop}/.configra/phpcs.xml`)).toContain('<rule ref="WordPress"/>');
    expect(read(root, `${shop}/.editorconfig`)).toContain("max_line_length = 90");
    expect(read(root, ".editorconfig")).toContain("max_line_length = 100");

    // An explicit tool list replaces the inherited one, and its tools all come from Composer.
    const theme = readJson<{ scripts: Record<string, string>; devDependencies?: unknown }>(
      root,
      `${brand}/package.json`,
    );

    expect(Object.keys(theme.scripts)).toEqual(["lint:phpstan", "lint"]);
    expect(theme.devDependencies).toBeUndefined();
    expect(existsSync(join(root, brand, ".configra/phpcs.xml"))).toBe(false);
    expect(existsSync(join(root, brand, ".editorconfig"))).toBe(true);
    expect(read(root, `${brand}/.configra/phpstan.neon`)).toContain("phpVersion: 80300");
    expect(document.commands.map((command) => `${command.cwd}: ${command.manager ?? command.phase}`)).toEqual([
      ".: npm",
      `${shop}: npm`,
      `${shop}: composer`,
      `${brand}: composer`,
      ".: activate-hooks",
    ]);

    // The root delegates only the scripts a package has.
    const scripts = readJson<{ scripts: Record<string, string> }>(root, "package.json").scripts;

    expect(scripts.lint).toContain(`npm --prefix ${brand} run lint`);
    expect(scripts["format:check"]).toContain(`npm --prefix ${shop} run format:check`);
    expect(scripts["format:check"]).not.toContain(brand);
    expect(scripts["lint:fix"]).not.toContain(brand);
  });

  it("replays the saved selections on another checkout without drift", async () => {
    const root = tempProject(fullSite());

    expect((await runJson([...nested, ...packages], root)).code).toBe(0);

    const checkout = join(tempProject(), "checkout");

    cpSync(root, checkout, { recursive: true });

    for (const directory of [root, checkout]) {
      const check = await runJson(["update", "--dry-run", "--exit-code"], directory);

      expect(check.code, JSON.stringify(check.document.changes)).toBe(0);
      expect(check.document.changes).toEqual([]);
    }
  });

  it("installs in each package's directory and reconciles its Composer packages", async () => {
    const root = tempProject(fullSite());
    const runner = directoryRunner(root);
    const { code, document } = await runJson([...nested, ...packages, "--install"], root, runner);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);

    const npm = "npm install --ignore-scripts --no-audit --no-fund";
    const composer = "composer update --no-scripts --no-interaction --no-progress";

    expect(runner.calls).toEqual([
      `.: ${npm}`,
      `.: ${composer}`,
      `${shop}: ${npm}`,
      `${shop}: ${composer}`,
      `${brand}: ${npm}`,
      `${brand}: ${composer}`,
    ]);
    expect(
      document.phases?.map((phase) => `${phase.cwd ?? "."}: ${phase.manager ?? phase.phase} ${phase.status}`),
    ).toEqual([
      ".: apply done",
      ".: npm done",
      ".: composer done",
      `${shop}: npm done`,
      `${shop}: composer done`,
      `${brand}: npm done`,
      `${brand}: composer done`,
    ]);

    const state = readJson<{ pendingComposer?: string[]; packages?: unknown }>(root, ".configra/state.json");

    expect(state.pendingComposer).toBeUndefined();
    expect(state.packages).toEqual({ [shop]: {}, [brand]: {} });
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("reports every approved install, including the ones a failed install didn't reach", async () => {
    const root = tempProject(fullSite());
    const runner = directoryRunner(root, [0, 0, 1]);
    const { code, document } = await runJson([...nested, ...packages, "--install"], root, runner);
    const place = (item: { cwd?: string; manager?: string }) => `${item.cwd ?? "."}: ${item.manager}`;
    const installs = document.phases?.filter((phase) => phase.phase === "install") ?? [];

    expect(code).toBe(1);
    expect(runner.calls).toHaveLength(3);
    expect(installs.map((phase) => `${place(phase)} ${phase.status}`)).toEqual([
      ".: npm done",
      ".: composer done",
      `${shop}: npm failed`,
      `${shop}: composer skipped`,
      `${brand}: npm skipped`,
      `${brand}: composer skipped`,
    ]);
    expect(installs.map(place)).toEqual(
      document.commands.filter((command) => command.phase === "install" && command.approved).map(place),
    );
  });

  it("rejects a plugin with its own repository and keeps every check out of a repository inside a package", async () => {
    const root = tempProject({
      ...fullSite(),
      "wp-content/plugins/own/own.php": pluginFile("Own"),
      "wp-content/plugins/own/.git/HEAD": "ref: refs/heads/main\n",
      [`${shop}/library/.git/HEAD`]: "ref: refs/heads/main\n",
      [`${shop}/library/index.js`]: "const  messy = {a:1}\n",
    });

    const rejected = await runJson([...nested, "--package", shop, "--package", "wp-content/plugins/own"], root);

    expect(rejected.code).toBe(1);
    expect(codes(rejected.document)).toContain("SELECTION_PACKAGE_OUTSIDE_PROJECT");
    expect(existsSync(join(root, ".configra"))).toBe(false);

    const { code, document } = await runJson([...nested, "--package", shop], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(readJson<{ repositories: string[] }>(root, ".configra/config.json").repositories).toEqual([
      `${shop}/library`,
    ]);
    expect(read(root, `${shop}/.prettierignore`)).toContain("/library/");
    expect(read(root, `${shop}/.configra/eslint.mjs`)).toContain("library/");
    expect(read(root, `${shop}/.configra/phpcs.xml`)).toContain("library/");
    expect(read(root, "lefthook.yml")).toContain(`"${shop}/library/**"`);

    // Nothing was written into the plugin that has its own repository.
    expect(existsSync(join(root, "wp-content/plugins/own/.configra"))).toBe(false);
    expect(read(root, "lefthook.yml")).not.toContain("plugins/own");
  });

  it("drops a package before it becomes its own repository, and fills the manifest it left when it returns", async () => {
    const root = tempProject(fullSite());
    const update = ["update", "--package", brand];
    const manifest = `${shop}/composer.json`;

    expect((await runJson([...nested, "--package", shop, "--package", brand], root)).code).toBe(0);

    const before = read(root, manifest);

    expect(before).toContain('\n\t"require-dev"');

    // Configra's files in the package are outside the project once it has a repository, so nothing is deleted.
    writeFiles(root, { [`${shop}/.git/HEAD`]: "ref: refs/heads/main\n" });

    const saved = read(root, ".configra/config.json");
    const refused = await runJson(update, root);

    expect(refused.code).toBe(1);
    expect(codes(refused.document)).toContain("APPLY_UNSAFE_PATH");
    expect(read(root, ".configra/config.json")).toBe(saved);
    expect(read(root, manifest)).toBe(before);

    rmSync(join(root, shop, ".git"), { recursive: true });

    const dropped = await runJson(update, root);

    expect(dropped.code, JSON.stringify(dropped.document.diagnostics)).toBe(0);
    expect(existsSync(join(root, shop, ".configra"))).toBe(false);
    expect(read(root, manifest)).toBe("{}\n");

    expect((await runJson([...update, "--package", shop], root)).code).toBe(0);
    expect(read(root, manifest)).toBe(before);
  });

  it("has each package's PHPStan scan the site's other plugins and themes but not itself", async () => {
    const root = tempProject(fullSite());

    expect((await runJson([...nested, ...packages], root)).code).toBe(0);

    const neon = read(root, `${shop}/.configra/phpstan.neon`);
    const scan = read(root, `${shop}/.configra/phpstan-scan.php`);

    expect(neon).toMatch(/paths:\n\t\t- \.\.\n/);
    expect(neon).toContain("includes:\n\t- phpstan-extensions.php\n\t- phpstan-scan.php\n");
    expect(neon).toContain(
      "analyseAndScan:\n\t\t\t- '../../../mu-plugins/*/node_modules/*'\n\t\t\t- '../../*/node_modules/*'\n",
    );
    expect(scan).toContain("array( '../../mu-plugins', '..', '../../themes' )");
    expect(scan).toContain("if ( realpath( $entry ) === $self ) {");
    expect(read(root, `${brand}/.configra/phpstan-scan.php`)).toContain(
      "array( '../../mu-plugins', '../../plugins', '..' )",
    );

    // Only the scan file knows which cache fits the plugins and themes it finds.
    expect(neon).not.toContain("tmpDir");
    expect(scan).toContain("'/../.cache/phpstan/' . md5(");
  });

  it.skipIf(spawnSync("php", ["-v"]).status !== 0)(
    "gives PHPStan another cache when the site gains or loses a plugin",
    async () => {
      const root = tempProject(fullSite());

      expect((await runJson([...nested, ...packages], root)).code).toBe(0);

      const scan = () => {
        const code = "echo json_encode((require '.configra/phpstan-scan.php')['parameters']);";
        const result = spawnSync("php", ["-r", code], { cwd: join(root, shop), encoding: "utf8" });

        return JSON.parse(result.stdout) as { scanDirectories: string[]; tmpDir: string };
      };
      const before = scan();

      mkdirSync(join(root, "wp-content/plugins/late"));

      const after = scan();

      expect(after.scanDirectories).toHaveLength(before.scanDirectories.length + 1);
      expect(after.tmpDir).not.toBe(before.tmpDir);
      rmSync(join(root, "wp-content/plugins/late"), { recursive: true });
      expect(scan()).toEqual(before);
    },
  );
});

describe("nested layout hooks", () => {
  it("routes staged files to the package that holds them", async () => {
    const root = tempProject({
      ...fullSite(),
      [`${shop}/src/index.js`]: "export const a = 1;\n",
      [`${shop}/build/index.js`]: "var a=1\n",
      "wp-content/plugins/other/other.js": "var b=1\n",
      "root.js": "export const c = 1;\n",
    });

    expect((await runJson([...nested, ...packages], root)).code).toBe(0);

    const lefthook = read(root, "lefthook.yml");

    expect(lefthook).toContain(
      `    "${shop}:eslint":\n      root: "${shop}/"\n      glob:\n        - "${shop}/**/*.{js,mjs,cjs}"`,
    );
    expect(lefthook).toContain('pre-commit:\n  parallel: true\n  exclude:\n    - "**/node_modules/**"');
    expect(lefthook).not.toContain(`"${shop}/**/node_modules/**"`);
    expect(lefthook).toContain(`    "${brand}:phpstan":\n      root: "${brand}/"\n`);
    expect(lefthook).toMatch(/\n {4}eslint:\n {6}glob:\n {8}- "\*\.\{js,mjs,cjs\}"\n {6}exclude:\n/);
    expect(lefthook).toContain(`        - "${shop}/**"\n        - "${brand}/**"\n      run: npx --no -- eslint`);

    const seen = recordStagedRun(root, [
      "root.js",
      loader,
      `${shop}/src/index.js`,
      `${shop}/build/index.js`,
      `${shop}/shop.php`,
      `${brand}/style.css`,
      "wp-content/plugins/other/other.js",
    ]);

    // Each package's tools get its own files, relative to its directory, and skip its excluded build/.
    expect(seen.get(`${shop}: eslint`)).toEqual(["src/index.js"]);
    expect(seen.get(`${shop}: prettier`)).toEqual(["shop.php", "src/index.js"]);
    expect(seen.get(`${shop}: phpcs`)).toEqual(["shop.php"]);
    expect(seen.get(`${brand}: stylelint`)).toEqual(["style.css"]);
    expect(seen.get(`${brand}: eslint`)).toBeUndefined();

    // The root's tools get the root files and the selected single file, and nothing checks the rest.
    expect(seen.get(".: eslint")).toEqual(["root.js"]);
    expect(seen.get(".: phpcs")).toEqual([loader]);
    expect([...seen.values()].flat().some((file) => file.includes("other"))).toBe(false);
  });
});

describe("switching the layout", () => {
  it("removes a deselected package's tooling under the normal conflict rules", async () => {
    const root = tempProject(fullSite());

    expect((await runJson([...nested, ...packages], root)).code).toBe(0);
    writeFiles(root, { [`${brand}/.configra/phpcs.xml`]: "<ruleset/>\n" });

    const pendingBefore = readJson<{ pendingComposer: string[] }>(root, ".configra/state.json").pendingComposer;

    const blocked = await runJson(["update", "--package", shop, "--package", loader], root);

    expect(blocked.code).toBe(2);
    expect(blocked.document.conflicts.map((conflict) => conflict.id)).toEqual([`${brand}/.configra/phpcs.xml`]);
    expect(existsSync(join(root, brand, ".configra/eslint.mjs"))).toBe(true);

    const removed = await runJson(
      ["update", "--package", shop, "--package", loader, "--decision", `${brand}/.configra/phpcs.xml=retain`],
      root,
    );

    expect(removed.code, JSON.stringify(removed.document.diagnostics)).toBe(0);

    const note = removed.document.diagnostics.find((item) => item.code === "PLAN_PACKAGE_TOOLING_REMOVED");

    expect(note?.path).toBe(brand);
    expect(note?.message).toContain("no longer selected");

    // The theme's removed Composer packages aren't the root's to reconcile, and its record is gone.
    const state = readJson<{ pendingComposer: string[]; packages: Record<string, unknown> }>(
      root,
      ".configra/state.json",
    );

    expect(state.pendingComposer).toEqual(pendingBefore);
    expect(Object.keys(state.packages)).toEqual([shop]);
    expect(existsSync(join(root, brand, ".configra/eslint.mjs"))).toBe(false);
    expect(existsSync(join(root, brand, ".editorconfig"))).toBe(false);
    expect(read(root, `${brand}/.configra/phpcs.xml`)).toBe("<ruleset/>\n");

    // The theme's own files stay, the entry files it now owns stay, and the plugin is untouched.
    expect(existsSync(join(root, brand, "functions.php"))).toBe(true);
    expect(existsSync(join(root, brand, "phpcs.xml.dist"))).toBe(true);
    expect(existsSync(join(root, shop, ".configra/eslint.mjs"))).toBe(true);
    expect(read(root, "package.json")).not.toContain(brand);
    expect(read(root, "lefthook.yml")).not.toContain(brand);

    const config = readJson<{ packages: string[]; overrides: Record<string, unknown>; decisions?: unknown }>(
      root,
      ".configra/config.json",
    );

    expect(config.packages).toEqual([loader, shop]);
    expect(config.overrides).toEqual({ [shop]: { project: "wordpress-plugin" } });
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("restores each package's overrides after a switch to the single layout and back", async () => {
    const root = tempProject({
      ...fullSite(),
      [`${shop}/src/index.js`]: "export const a = 1;\n",
      [`${brand}/main.js`]: "export const b = 1;\n",
    });
    const config = selectionsFile(root, {
      layout: "nested",
      packages: [shop, brand],
      overrides: { [shop]: { standards: { javascript: "community" } } },
    });

    expect((await runJson(["init", "--config", config], root)).code).toBe(0);

    const generated = [`${shop}/.configra/eslint.mjs`, `${brand}/.configra/eslint.mjs`, `${shop}/package.json`];
    const before = generated.map((path) => read(root, path));

    expect(before[0]).not.toContain("@wordpress/eslint-plugin");
    expect(before[1]).toContain("@wordpress/eslint-plugin");

    const single = await runJson(["update", "--layout", "single"], root);

    expect(single.code, JSON.stringify(single.document.diagnostics)).toBe(0);

    // The preview says which package's checks change, and the site's rules now check both directories.
    const notes = single.document.diagnostics.filter((item) => item.code === "PLAN_PACKAGE_TOOLING_REMOVED");

    expect(notes.map((note) => note.path)).toEqual([shop, brand]);
    expect(notes[0]?.message).toContain("Its own standards settings stay saved");
    expect(notes[1]?.message).not.toContain("stay saved");
    expect(existsSync(join(root, shop, ".configra"))).toBe(false);
    expect(read(root, "lefthook.yml")).not.toContain("root:");
    expect(readJson<{ scripts: Record<string, string> }>(root, "package.json").scripts["lint:js"]).toContain(
      `"${shop}/**/*.{js,mjs,cjs}"`,
    );
    expect(readJson<{ scripts: Record<string, string> }>(root, "package.json").scripts["lint:local"]).toBeUndefined();

    const saved = readJson<{ layout?: string; overrides: Record<string, unknown> }>(root, ".configra/config.json");

    expect(saved.layout).toBeUndefined();
    expect(saved.overrides).toEqual({
      [shop]: { project: "wordpress-plugin", standards: { javascript: "community" } },
      [brand]: { project: "wordpress-theme" },
    });

    const back = await runJson(["update", "--layout", "nested"], root);

    expect(back.code, JSON.stringify(back.document.diagnostics)).toBe(0);
    expect(generated.map((path) => read(root, path))).toEqual(before);
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("warns about overrides for a directory that isn't selected and a root-only tool in a package", async () => {
    const root = tempProject(fullSite());
    const config = selectionsFile(root, {
      layout: "nested",
      packages: [shop],
      overrides: {
        [shop]: { tools: ["prettier", "lefthook"] },
        [brand]: { standards: { css: "community" } },
      },
    });
    const { code, document } = await runJson(["init", "--config", config], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(codes(document)).toEqual(
      expect.arrayContaining(["SELECTION_OVERRIDE_UNUSED", "SELECTION_PACKAGE_TOOL_ROOT_ONLY"]),
    );
    expect(existsSync(join(root, shop, "lefthook.yml"))).toBe(false);
    expect(existsSync(join(root, shop, ".configra/prettier.mjs"))).toBe(true);
  });

  it("stops when a package is given a preset that selects packages of its own", async () => {
    const root = tempProject(fullSite());
    const config = selectionsFile(root, {
      layout: "nested",
      packages: [shop],
      overrides: { [shop]: { project: "wordpress-site" } },
    });
    const { code, document } = await runJson(["init", "--config", config], root);

    expect(code).toBe(1);
    expect(codes(document)).toContain("SELECTION_PACKAGE_PRESET_UNSUPPORTED");
    expect(existsSync(join(root, ".configra"))).toBe(false);
  });
});

describe("nested layout in the wizard", () => {
  it("asks where the checks for the selected directories live", async () => {
    const root = tempProject(fullSite());
    const run = await runTerminal(["init"], root, [accept, [shop, brand], "nested", accept, accept, "save"]);

    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.asked).toEqual([
      "What kind of project is this?",
      "Which plugin and theme directories should the checks cover?",
      "Where should the checks for the selected directories live?",
      "Use the WordPress site defaults?",
      "Use these text domains and prefixes for the WordPress checks?",
      "What should Configra do?",
    ]);
    expect(run.stdout).toContain(`Scripts (run from ${shop})`);

    const config = readJson<{ layout: string; overrides: Record<string, unknown> }>(root, ".configra/config.json");

    expect(config.layout).toBe("nested");
    expect(Object.keys(config.overrides)).toEqual([shop, brand]);
  });

  it("doesn't ask for a layout when only single files are selected", async () => {
    const root = tempProject(fullSite());
    const run = await runTerminal(["init"], root, [accept, [loader], accept, accept, "save"]);

    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.asked).not.toContain("Where should the checks for the selected directories live?");
    expect(readJson<{ layout?: string }>(root, ".configra/config.json").layout).toBeUndefined();
  });
});
