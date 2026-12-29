/**
 * The nested layout outside WordPress sites: a project of any preset whose selected directories each carry
 * their own setup, including a directory inside another selected one.
 */

import { cpSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mixedPackages, mixedProject, mixedSelections } from "../fixtures/nested.js";
import { pluginFile } from "../fixtures/wordpress.js";
import { accept, directoryRunner, runJson, runTerminal, tempProject } from "../helpers.js";
import { recordStagedRun } from "../hooks.js";

const { web, api, gen, billing } = mixedPackages;
const shop = "plugins/shop";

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
 * Creates the mixed project with a plugin directory added, and returns its root and the selections file
 * a caller passes with `--config`.
 */
function mixed(extra: Record<string, string> = {}): { root: string; config: string } {
  const root = tempProject({ ...mixedProject(), [`${shop}/shop.php`]: pluginFile("Shop"), ...extra });
  const config = join(root, "..", "selections.json");
  const selections = mixedSelections();

  writeFileSync(config, JSON.stringify({ ...selections, packages: [...(selections.packages as string[]), shop] }));

  return { root, config };
}

describe("nested projects", () => {
  it("sets up each selected directory with its own tooling and the preset it detects", async () => {
    const { root, config } = mixed();
    const { code, document } = await runJson(["init", "--config", config], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);

    const saved = readJson<{
      layout: string;
      packages: string[];
      overrides: Record<string, { project: string }>;
      wordpress: unknown;
    }>(root, ".configra/config.json");

    expect(saved.layout).toBe("nested");
    expect(saved.packages).toEqual([web, api, gen, shop, billing]);
    expect(Object.fromEntries(Object.entries(saved.overrides).map(([path, value]) => [path, value.project]))).toEqual({
      [web]: "node",
      [api]: "node",
      [gen]: "node",
      [shop]: "wordpress-plugin",
      [billing]: "node",
    });

    // A directory with the project's preset inherits its selections, and its overrides replace them.
    expect(read(root, ".configra/eslint.mjs")).not.toContain("typescript-eslint");
    expect(read(root, `${web}/.configra/eslint.mjs`)).toContain("typescript-eslint");
    expect(read(root, `${web}/.configra/eslint.mjs`)).toContain("eslint-plugin-react");
    expect(read(root, `${web}/.configra/eslint.mjs`)).not.toContain("configra/javascript");
    expect(existsSync(join(root, web, ".configra/stylelint.mjs"))).toBe(true);
    expect(read(root, `${api}/.configra/eslint.mjs`)).toContain("configra/javascript");

    // A PHP directory gets the PHP tools and the root's tools that apply to it, with the root's standard.
    expect(existsSync(join(root, billing, ".configra/eslint.mjs"))).toBe(false);
    expect(read(root, `${billing}/.configra/phpcs.xml`)).toContain('<rule ref="PSR12"/>');
    expect(read(root, `${billing}/.configra/phpstan.neon`)).toContain("phpVersion: 80300");
    expect(Object.keys(readJson<{ scripts: object }>(root, `${billing}/package.json`).scripts)).toEqual([
      "lint:md",
      "lint:php-syntax",
      "lint:phpcs",
      "lint:phpstan",
      "lint",
      "lint:fix",
      "format:check",
      "format",
    ]);

    // A plugin starts from the plugin preset's defaults, and the project saves its text domain and prefix.
    expect(read(root, `${shop}/.configra/eslint.mjs`)).toContain("@wordpress/eslint-plugin");
    expect(read(root, `${shop}/.configra/phpcs.xml`)).toContain('<rule ref="WordPress"/>');
    expect(saved.wordpress).toEqual({ packages: { [shop]: { textDomain: "shop", prefix: "shop" } } });

    // A directory inside another selected one takes that directory's settings, not the root's.
    expect(read(root, ".editorconfig")).toContain("max_line_length = 80");
    expect(read(root, `${api}/.editorconfig`)).toContain("max_line_length = 100");
    expect(read(root, `${gen}/.editorconfig`)).toContain("max_line_length = 100");

    // Each directory's checks skip the directories inside it that have their own.
    expect(read(root, ".prettierignore")).toContain(`/${api}/\n`);
    expect(read(root, ".prettierignore")).not.toContain("tools/gen");
    expect(read(root, `${api}/.prettierignore`)).toContain("/tools/gen/\n");
    expect(read(root, `${api}/.configra/eslint.mjs`)).toContain('"tools/gen/**"');

    const state = readJson<{ packages: Record<string, unknown> }>(root, ".configra/state.json");

    expect(Object.keys(state.packages)).toEqual([web, api, gen, shop, billing]);
  });

  it("visits each package once from the root, through the package that contains it", async () => {
    const { root, config } = mixed();
    const runner = directoryRunner(root);
    const { code, document } = await runJson(["init", "--config", config, "--install"], root, runner);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);

    const scripts = (path: string) => readJson<{ scripts: Record<string, string> }>(root, path).scripts;

    // A path with a space is quoted for the shell.
    const visits = [`"${web}"`, api, shop, billing].map((path) => `npm --prefix ${path} run lint`).join(" && ");

    expect(scripts("package.json").lint).toBe(`npm run lint:local && ${visits}`);
    expect(scripts("package.json").lint).not.toContain(gen);
    expect(scripts(`${api}/package.json`).lint).toBe("npm run lint:local && npm --prefix tools/gen run lint");
    expect(scripts(`${api}/package.json`)["format:check"]).toMatch(/ \. && npm --prefix tools\/gen run format:check$/);
    expect(scripts(`${gen}/package.json`)["lint:local"]).toBeUndefined();
    expect(scripts(`${gen}/package.json`).lint).toBe("npm run lint:md && npm run lint:js");

    // Every package installs in its own directory, and Composer runs only where PHP tools are declared.
    const npm = "npm install --ignore-scripts --no-audit --no-fund";
    const composer = "composer update --no-scripts --no-interaction --no-progress";

    expect(runner.calls).toEqual([
      `.: ${npm}`,
      `${web}: ${npm}`,
      `${api}: ${npm}`,
      `${gen}: ${npm}`,
      `${shop}: ${npm}`,
      `${shop}: ${composer}`,
      `${billing}: ${npm}`,
      `${billing}: ${composer}`,
    ]);
  });

  it("selects directories by path with flags and replays them on another checkout without drift", async () => {
    const root = tempProject(mixedProject());
    const packages = [web, api, gen, billing].flatMap((path) => ["--package", path]);
    const { code, document } = await runJson(["init", "--project", "node", "--layout", "nested", ...packages], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(readJson<{ packages: string[] }>(root, ".configra/config.json").packages).toEqual([web, api, gen, billing]);

    // Without overrides, each directory checks the languages the root checks.
    expect(read(root, `${billing}/.configra/eslint.mjs`)).toContain("configra/javascript");
    expect(existsSync(join(root, billing, ".configra/phpcs.xml"))).toBe(false);

    const checkout = join(tempProject(), "checkout");

    cpSync(root, checkout, { recursive: true });

    for (const directory of [root, checkout]) {
      const check = await runJson(["update", "--dry-run", "--exit-code"], directory);

      expect(check.code, JSON.stringify(check.document.changes)).toBe(0);
      expect(check.document.changes).toEqual([]);
    }
  });

  it("routes each staged file to the innermost package that holds it", async () => {
    const { root, config } = mixed({ [`${api}/dist/index.js`]: "var a=1\n" });

    expect((await runJson(["init", "--config", config], root)).code).toBe(0);

    const lefthook = read(root, "lefthook.yml");

    expect(lefthook).toContain(
      `    "${gen}:eslint":\n      root: "${gen}/"\n      glob:\n        - "${gen}/**/*.{js,mjs,cjs}"`,
    );

    // The hook lists the shared exclusions once, and a package's command adds only the packages inside it.
    expect(lefthook).toContain('pre-commit:\n  parallel: true\n  exclude:\n    - "**/node_modules/**"');
    expect(lefthook).toContain(`      exclude:\n        - "${gen}/**"\n      run: npx --no -- eslint`);
    expect(lefthook).not.toContain(`"${api}/**/dist/**"`);

    const seen = recordStagedRun(root, [
      "index.js",
      `${web}/src/title.tsx`,
      `${web}/src/title.css`,
      `${api}/src/index.js`,
      `${api}/dist/index.js`,
      `${gen}/index.js`,
      `${billing}/src/Invoice.php`,
      `${shop}/shop.php`,
    ]);

    expect(seen.get(".: eslint")).toEqual(["index.js"]);
    expect(seen.get(`${web}: eslint`)).toEqual(["src/title.tsx"]);
    expect(seen.get(`${web}: stylelint`)).toEqual(["src/title.css"]);
    expect(seen.get(`${web}: prettier`)).toEqual(["src/title.css", "src/title.tsx"]);
    expect(seen.get(`${api}: eslint`)).toEqual(["src/index.js"]);
    expect(seen.get(`${gen}: eslint`)).toEqual(["index.js"]);
    expect(seen.get(`${gen}: prettier`)).toEqual(["index.js"]);
    expect(seen.get(`${billing}: phpcs`)).toEqual(["src/Invoice.php"]);
    expect(seen.get(`${billing}: eslint`)).toBeUndefined();
    expect(seen.get(`${shop}: phpcs`)).toEqual(["shop.php"]);

    // A root command's own exclude lists the nested directories, and one in lefthook-project.yml replaces it.
    writeFileSync(
      join(root, "lefthook-project.yml"),
      'pre-commit:\n  commands:\n    eslint:\n      exclude:\n        - "legacy/**"\n',
    );

    // The files of the first run are still staged.
    const replaced = recordStagedRun(root, ["index.js"]);

    expect(replaced.get(".: eslint")).toEqual(["index.js", `${api}/src/index.js`, `${gen}/index.js`]);
    expect(replaced.get(`${api}: eslint`)).toEqual(["src/index.js"]);
  });

  it("takes no selected directories in the single layout and removes their tooling when they're cleared", async () => {
    const { root, config } = mixed();
    const single = await runJson(["init", "--project", "node", "--package", api], root);

    expect(single.code).toBe(1);
    expect(codes(single.document)).toEqual(["SELECTION_PACKAGES_UNSUPPORTED"]);
    expect(single.document.diagnostics[0]?.message).toContain("--layout nested");
    expect((await runJson(["init", "--config", config], root)).code).toBe(0);

    // The saved directories still stop the single layout until they're cleared.
    expect(codes((await runJson(["update", "--layout", "single"], root)).document)).toContain(
      "SELECTION_PACKAGES_UNSUPPORTED",
    );

    // A directory that leaves the selection goes back to the tooling of the package that contains it.
    const packages = [web, api, shop, billing].flatMap((path) => ["--package", path]);
    const inner = await runJson(["update", ...packages], root);
    const note = inner.document.diagnostics.find((item) => item.code === "PLAN_PACKAGE_TOOLING_REMOVED");

    expect(inner.code, JSON.stringify(inner.document.diagnostics)).toBe(0);
    expect(note?.path).toBe(gen);
    expect(note?.message).toContain(`The tooling of ${api} now checks it`);
    expect(existsSync(join(root, gen, ".configra"))).toBe(false);
    expect(read(root, `${api}/.prettierignore`)).not.toContain("tools/gen");
    expect(readJson<{ scripts: Record<string, string> }>(root, `${api}/package.json`).scripts.lint).toBe(
      "npm run lint:md && npm run lint:js",
    );

    const cleared = await runJson(["update", "--layout", "single", "--package="], root);
    const notes = cleared.document.diagnostics.filter((item) => item.code === "PLAN_PACKAGE_TOOLING_REMOVED");

    expect(cleared.code, JSON.stringify(cleared.document.diagnostics)).toBe(0);
    expect(notes.map((item) => item.path)).toEqual([web, api, shop, billing]);
    expect(notes[0]?.message).toContain("The project's tooling now checks it with the project's settings.");
    expect(notes[0]?.message).not.toContain("stay saved");

    // Overrides with settings are dropped along with their directories, which the run says.
    expect(
      cleared.document.diagnostics.filter((item) => item.code === "SELECTION_OVERRIDE_UNUSED").map((item) => item.path),
    ).toEqual([web, api, billing]);

    const saved = readJson<Record<string, unknown>>(root, ".configra/config.json");

    expect(saved.layout).toBeUndefined();
    expect(saved.packages).toBeUndefined();
    expect(saved.overrides).toBeUndefined();
    expect(saved.wordpress).toBeUndefined();
    expect(read(root, ".prettierignore")).not.toContain(api);
    expect(readJson<{ scripts: Record<string, string> }>(root, "package.json").scripts["lint:local"]).toBeUndefined();
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("names only the entry files that load removed files when a directory leaves the selection", async () => {
    const tsconfig = '{\n  "compilerOptions": { "strict": true, "noEmit": true }\n}\n';
    const root = tempProject({
      "package.json": "{}\n",
      "packages/api/package.json": "{}\n",
      "packages/api/tsconfig.json": tsconfig,
      "packages/api/src/index.ts": "export const a = 1;\n",
      "packages/web/package.json": "{}\n",
    });
    const flags = ["--languages", "typescript", "--add-tools", "tsc", "--layout", "nested"];
    const selected = ["--package", "packages/api", "--package", "packages/web"];
    const created = await runJson(["init", "--project", "node", ...flags, ...selected], root);

    expect(created.code, JSON.stringify(created.document.diagnostics)).toBe(0);

    const removed = await runJson(["update", "--package", "packages/web"], root);
    const about = (code: string) => removed.document.diagnostics.filter((item) => item.code === code);
    const [note] = about("PLAN_PACKAGE_TOOLING_REMOVED");

    expect(removed.code, JSON.stringify(removed.document.diagnostics)).toBe(0);
    expect(note?.path).toBe("packages/api");
    expect(note?.message).toMatch(
      /Delete packages\/api\/\S.*eslint\.config\.m?js.*, which load files this run removes/,
    );
    expect(note?.message).not.toContain("tsconfig.json");
    expect(note?.message).not.toContain("packages/web");

    // The type check that read it is gone, and the file may be the project's own.
    expect(about("ENTRY_ORPHANED").find((item) => item.path === "packages/api/tsconfig.json")?.message).toContain(
      "Delete it if nothing else needs it.",
    );
    expect(read(root, "packages/api/tsconfig.json")).toBe(tsconfig);
  });

  it("reports the directories that hold a manifest of their own", async () => {
    const root = tempProject({
      ...mixedProject(),
      "node_modules/left-pad/package.json": "{}\n",
      "vendor/acme/tool/composer.json": "{}\n",
      [`${billing}/composer.json`]: "{}\n",
    });

    const { document } = await runJson(["init", "--project", "node", "--dry-run"], root);

    expect(document.discovery?.packages).toEqual([web, billing]);
  });
});

describe("nested projects in the wizard", () => {
  const question =
    "Which directories should get their own config files, scripts, and installed tools? The root checks the rest, and everything when none is selected.";

  it("offers the directories that hold a manifest of their own", async () => {
    const root = tempProject(mixedProject());
    const run = await runTerminal(["init"], root, [accept, [web], accept, "save"]);

    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.asked).toEqual([
      "What kind of project is this?",
      question,
      "Use the Node.js defaults?",
      "What should Configra do?",
    ]);

    const saved = readJson<{ layout: string; packages: string[]; overrides: unknown }>(root, ".configra/config.json");

    expect(saved.layout).toBe("nested");
    expect(saved.packages).toEqual([web]);
    expect(saved.overrides).toEqual({ [web]: { project: "node" } });
  });

  it("keeps the single layout when no directory is selected", async () => {
    const root = tempProject(mixedProject());
    const run = await runTerminal(["init"], root, [accept, [], accept, "save"]);

    expect(run.code, run.stdout + run.stderr).toBe(0);

    const saved = readJson<Record<string, unknown>>(root, ".configra/config.json");

    expect(saved.layout).toBeUndefined();
    expect(saved.packages).toBeUndefined();
  });

  it("forgets the text domain and prefix of a plugin that's no longer selected", async () => {
    const plugin = "plugins/billing";
    const root = tempProject({
      ...mixedProject(),
      [`${plugin}/billing.php`]: "<?php\n/**\n * Plugin Name: Billing\n */\n",
    });

    await runJson(["init", "--project", "node", "--layout", "nested", "--package", web, "--package", plugin], root);

    const names = () =>
      readJson<{ wordpress?: { packages?: Record<string, unknown> } }>(root, ".configra/config.json").wordpress;

    expect(names()?.packages).toHaveProperty([plugin]);

    const run = await runTerminal(["update", "--interactive"], root, [accept, [web], accept, "generate"]);

    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(names()).toBeUndefined();
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).document.changes).toEqual([]);
  });

  it("doesn't ask in a project without one", async () => {
    const root = tempProject({ "index.js": "export const a = 1;\n", "src/package.js": "export const b = 2;\n" });
    const run = await runTerminal(["init"], root, [accept, accept, "save"]);

    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.asked).not.toContain(question);
  });
});
