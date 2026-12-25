/**
 * npm workspaces in the nested layout: each workspace selected by the name the project registers it under,
 * checked in its own directory, and installed from the project root, which holds the lockfile.
 */

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { workspacePackages, workspaceProject, workspaceSelections } from "../fixtures/nested.js";
import { pluginFile, siteWith } from "../fixtures/wordpress.js";
import { accept, directoryRunner, runJson, runTerminal, tempProject, type Answer } from "../helpers.js";
import { recordStagedRun } from "../hooks.js";

const { api, web, billing } = workspacePackages;
const nested = ["init", "--project", "node", "--layout", "nested"];
const npm = "npm install --ignore-scripts --no-audit --no-fund";

/** A PHP-only directory that the root's workspace pattern covers and that has no package.json of its own. */
const ledger = "packages/ledger";
const ledgerFiles = {
  [`${ledger}/composer.json`]: '{ "require": { "php": ">=8.3" } }\n',
  [`${ledger}/src/Ledger.php`]: "<?php\n",
};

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
 * Creates the workspace project and returns its root and the selections file a caller passes with `--config`.
 */
function workspace(extra: Record<string, string> = {}): { root: string; config: string } {
  const root = tempProject({ ...workspaceProject(), ...extra });
  const config = join(root, "..", "selections.json");

  writeFileSync(config, JSON.stringify(workspaceSelections()));

  return { root, config };
}

describe("npm workspaces in the nested layout", () => {
  it("selects each workspace by its registered name and saves it under that name", async () => {
    const { root, config } = workspace();
    const { code, document } = await runJson(["init", "--config", config], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);

    const saved = readJson<{ packages: string[]; overrides: Record<string, unknown> }>(root, ".configra/config.json");

    expect(saved.packages).toEqual([api.name, web.name, billing]);
    expect(saved.overrides).toEqual({
      [api.name]: { project: "node" },
      [web.name]: { languages: ["typescript"], ui: ["react"], project: "node" },
      [billing]: { languages: ["php"], project: "node" },
    });
    expect(document.selections?.packages).toEqual(saved.packages);

    // Each workspace's tooling sits in its directory, and everything else goes by that path.
    expect(read(root, `${api.path}/.configra/eslint.mjs`)).toContain("configra/javascript");
    expect(read(root, `${web.path}/.configra/eslint.mjs`)).toContain("typescript-eslint");
    expect(read(root, ".prettierignore")).toContain(`/${api.path}/\n`);
    expect(read(root, ".prettierignore")).not.toContain("shared");
    expect(document.scripts.filter((script) => script.package === api.path).map((script) => script.name)).toContain(
      "lint",
    );

    const state = readJson<{ packages: Record<string, unknown> }>(root, ".configra/state.json");

    expect(Object.keys(state.packages)).toEqual([api.path, web.path, billing]);

    // The root's manifest keeps its workspaces, and each workspace's keeps its name.
    expect(readJson<{ workspaces: string[] }>(root, "package.json").workspaces).toEqual(["packages/*"]);
    expect(readJson<{ name: string }>(root, `${api.path}/package.json`).name).toBe(api.name);
  });

  it("replays the saved names on another checkout without drift", async () => {
    const { root, config } = workspace();

    expect((await runJson(["init", "--config", config], root)).code).toBe(0);

    const checkout = join(tempProject(), "checkout");

    cpSync(root, checkout, { recursive: true });

    for (const directory of [root, checkout]) {
      const check = await runJson(["update", "--dry-run", "--exit-code"], directory);

      expect(check.code, JSON.stringify(check.document.changes)).toBe(0);
      expect(check.document.changes).toEqual([]);
    }
  });

  it("installs every workspace's npm packages once, from the root that holds the lockfile", async () => {
    const { root, config } = workspace();
    const runner = directoryRunner(root);
    const { code, document } = await runJson(["init", "--config", config, "--install"], root, runner);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(runner.calls).toEqual([
      `.: ${npm}`,
      `${billing}: ${npm}`,
      `${billing}: composer update --no-scripts --no-interaction --no-progress`,
    ]);
    expect(
      document.phases?.map((phase) => `${phase.cwd ?? "."}: ${phase.manager ?? phase.phase} ${phase.status}`),
    ).toEqual([".: apply done", ".: npm done", `${billing}: npm done`, `${billing}: composer done`]);

    // A change to one workspace's manifest alone still plans the root's install.
    const changed = join(root, "..", "changed.json");
    const selections = workspaceSelections() as { overrides: Record<string, unknown> };

    writeFileSync(
      changed,
      JSON.stringify({
        ...selections,
        overrides: { ...selections.overrides, [api.name]: { languages: ["javascript", "css"] } },
      }),
    );

    const update = await runJson(["update", "--config", changed, "--dry-run"], root);

    expect(update.document.changes.map((change) => change.path)).toContain(`${api.path}/package.json`);
    expect(update.document.changes.map((change) => change.path)).not.toContain("package.json");
    expect(update.document.commands.map((command) => `${command.cwd}: ${command.manager}`)).toEqual([".: npm"]);
  });

  it("visits each selected workspace once from the root and leaves the others to the root's checks", async () => {
    const { root, config } = workspace();

    expect((await runJson(["init", "--config", config], root)).code).toBe(0);

    const scripts = readJson<{ scripts: Record<string, string> }>(root, "package.json").scripts;

    expect(scripts.lint).toBe(
      `npm run lint:local && npm --prefix ${api.path} run lint && npm --prefix ${web.path} run lint && npm --prefix ${billing} run lint`,
    );

    const seen = recordStagedRun(root, [
      "index.js",
      `${api.path}/src/index.js`,
      `${web.path}/src/title.tsx`,
      "packages/shared/index.js",
      `${billing}/src/Invoice.php`,
    ]);

    expect(seen.get(".: eslint")).toEqual(["index.js", "packages/shared/index.js"]);
    expect(seen.get(`${api.path}: eslint`)).toEqual(["src/index.js"]);
    expect(seen.get(`${web.path}: eslint`)).toEqual(["src/title.tsx"]);
    expect(seen.get(`${billing}: phpcs`)).toEqual(["src/Invoice.php"]);
  });

  it("stops when two registered workspaces share a name, even when neither is selected", async () => {
    const { root } = workspace({
      "package.json": `${JSON.stringify({ name: "acme", private: true, workspaces: ["packages/*", "libs/*"] })}\n`,
      "libs/shared/package.json": `${JSON.stringify({ name: "@acme/shared" })}\n`,
    });

    const { code, document } = await runJson([...nested, "--package", billing], root);

    expect(code).toBe(1);
    expect(codes(document)).toEqual(["SELECTION_WORKSPACE_DUPLICATE"]);
    expect(document.diagnostics[0]?.message).toContain("libs/shared and packages/shared");
    expect(existsSync(join(root, ".configra"))).toBe(false);

    // The single layout checks everything from the root, so the names don't matter to it.
    expect((await runJson(["init", "--project", "node"], root)).code).toBe(0);
  });

  it("stops when a workspace is selected by its path or a name isn't registered", async () => {
    const { root } = workspace();
    const path = await runJson([...nested, "--package", api.path], root);

    expect(path.code).toBe(1);
    expect(codes(path.document)).toEqual(["SELECTION_WORKSPACE_BY_PATH"]);
    expect(path.document.diagnostics[0]?.message).toContain(`--package ${api.name}`);

    const unknown = await runJson([...nested, "--package", "@acme/missing"], root);

    expect(unknown.code).toBe(1);
    expect(codes(unknown.document)).toEqual(["SELECTION_PACKAGE_NOT_FOUND"]);
  });

  it("finds a workspace without a manifest name by its folder name, and saves its path", async () => {
    const { root } = workspace({ "packages/tools/package.json": "{}\n", "packages/tools/index.js": "export {};\n" });
    const { code, document } = await runJson([...nested, "--package", "tools"], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(readJson<{ packages: string[] }>(root, ".configra/config.json").packages).toEqual(["packages/tools"]);
    expect(existsSync(join(root, "packages/tools/.configra/eslint.mjs"))).toBe(true);
    expect(document.commands.map((command) => `${command.cwd}: ${command.manager ?? command.phase}`)).toEqual([
      ".: npm",
      ".: activate-hooks",
    ]);
  });

  it("keeps a directory's path once Configra's package.json makes it a workspace", async () => {
    const { root } = workspace(ledgerFiles);
    const runner = directoryRunner(root);
    const flags = ["--package", ledger, "--package", billing];
    const { code, document } = await runJson([...nested, ...flags, "--install"], root, runner);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);

    const saved = readJson<{ packages: string[]; overrides: Record<string, unknown> }>(root, ".configra/config.json");

    expect(saved.packages).toEqual([billing, ledger].sort());
    expect(saved.overrides).toMatchObject({ [ledger]: { project: "php" } });

    // npm installs a workspace's packages from the root.
    expect(runner.calls).not.toContain(`${ledger}: ${npm}`);
    expect(runner.calls).toContain(`${ledger}: composer update --no-scripts --no-interaction --no-progress`);

    const check = await runJson(["update", "--dry-run", "--exit-code"], root);

    expect(check.code, JSON.stringify(check.document.diagnostics)).toBe(0);

    // A deleted package.json comes back.
    rmSync(join(root, ledger, "package.json"));
    expect((await runJson(["update", "--on-conflict", "replace"], root)).code).toBe(0);
    expect(existsSync(join(root, ledger, "package.json"))).toBe(true);
  });

  it("sets up a saved directory that has no package.json yet", async () => {
    const { root } = workspace(ledgerFiles);
    const run = await runTerminal(["init"], root, [accept, [ledger], accept, "save"]);

    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(readJson<{ packages: string[] }>(root, ".configra/config.json").packages).toEqual([ledger]);
    expect(existsSync(join(root, ledger, "package.json"))).toBe(false);

    const { code, document } = await runJson(["update"], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(existsSync(join(root, ledger, "package.json"))).toBe(true);
    expect(existsSync(join(root, ledger, ".configra/phpcs.xml"))).toBe(true);
  });

  it("stops when a directory would get the name another workspace has", async () => {
    const { root } = workspace({ ...ledgerFiles, "packages/shared/package.json": '{ "name": "ledger" }\n' });
    const { code, document } = await runJson([...nested, "--package", ledger], root);

    expect(code).toBe(1);
    expect(codes(document)).toEqual(["SELECTION_WORKSPACE_DUPLICATE"]);
  });

  it("keeps a directory's settings when it becomes a workspace and its selection changes to the name", async () => {
    const { root } = workspace({ ...ledgerFiles, "package.json": '{ "name": "acme", "private": true }\n' });
    const config = join(root, "..", "selections.json");

    writeFileSync(
      config,
      JSON.stringify({
        ...{ version: 1, project: "node", layout: "nested", packages: [ledger] },
        overrides: { [ledger]: { formatting: { lineWidth: 100 } } },
      }),
    );
    expect((await runJson(["init", "--config", config], root)).code).toBe(0);

    const before = read(root, `${ledger}/.configra/phpcs.xml`);
    const manifest = readJson(root, "package.json");

    writeFileSync(
      join(root, "package.json"),
      `${JSON.stringify({ ...manifest, workspaces: ["packages/*"] }, null, 2)}\n`,
    );
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);

    // npm's name for it needs the name only once the two differ.
    const own = { name: "@acme/ledger", ...readJson(root, `${ledger}/package.json`) };

    writeFileSync(join(root, ledger, "package.json"), `${JSON.stringify(own, null, 2)}\n`);
    expect(codes((await runJson(["update"], root)).document)).toEqual(["SELECTION_WORKSPACE_BY_PATH"]);

    // The wizard changes the selection to the name by itself.
    const copy = join(tempProject(), "copy");

    cpSync(root, copy, { recursive: true });

    const wizard = await runTerminal(["update", "--interactive"], copy, [accept, accept, accept, accept]);

    expect(wizard.code, wizard.stdout + wizard.stderr).toBe(0);
    expect(readJson<{ packages: string[] }>(copy, ".configra/config.json").packages).toEqual(["@acme/ledger"]);

    const { code, document } = await runJson(["update", "--package", "@acme/ledger"], root);

    expect(readJson(copy, ".configra/config.json")).toEqual(readJson(root, ".configra/config.json"));
    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(codes(document)).not.toContain("SELECTION_OVERRIDE_UNUSED");
    expect(readJson<{ overrides: unknown }>(root, ".configra/config.json").overrides).toEqual({
      "@acme/ledger": { formatting: { lineWidth: 100 }, project: "php" },
    });
    expect(read(root, `${ledger}/.configra/phpcs.xml`)).toBe(before);
  });

  it("reports the registered workspaces in a dry run", async () => {
    const { root } = workspace();
    const { document } = await runJson(["init", "--project", "node", "--dry-run"], root);

    expect(document.discovery?.workspaces).toEqual([
      { name: api.name, path: api.path },
      { name: "@acme/shared", path: "packages/shared" },
      { name: web.name, path: web.path },
    ]);
    expect(document.discovery?.packages).toEqual([api.path, "packages/shared", web.path]);
  });

  it("sets up a directory and the workspace that has its path as a folder name", async () => {
    const root = tempProject({
      "package.json": '{ "name": "acme", "private": true, "workspaces": ["packages/*"] }\n',
      "api/composer.json": '{ "name": "acme/api" }\n',
      "packages/api/composer.json": '{ "name": "acme/packages-api" }\n',
    });
    const saved = () => readJson<{ packages: string[] }>(root, ".configra/config.json").packages;

    expect((await runJson([...nested, "--package", "api"], root)).code).toBe(0);
    expect(saved()).toEqual(["api"]);
    expect((await runJson(["update", "--package", "api", "--package", "packages/api"], root)).code).toBe(0);
    expect(saved()).toEqual(["api", "packages/api"]);

    // Configra's package.json registers packages/api as "api", and the path still means the directory.
    const { code, document } = await runJson(["update", "--dry-run", "--exit-code"], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect((await runJson(["update", "--package", "api"], root)).code).toBe(0);
    expect(existsSync(join(root, "api/.configra/phpcs.xml"))).toBe(true);
    expect(existsSync(join(root, "packages/api/.configra"))).toBe(false);
  });

  it("stops when a name of a workspace's own is also a directory, and selects both by path", async () => {
    const root = tempProject({
      "package.json": '{ "name": "acme", "private": true, "workspaces": ["packages/*"] }\n',
      "docs/index.js": "export {};\n",
      "packages/site/package.json": '{ "name": "docs" }\n',
    });
    const unclear = await runJson([...nested, "--package", "docs"], root);

    expect(unclear.code).toBe(1);
    expect(unclear.document.diagnostics).toEqual([
      expect.objectContaining({ code: "SELECTION_WORKSPACE_DUPLICATE", path: "docs" }),
    ]);
    expect(unclear.document.diagnostics[0]?.message).toContain("Pass packages/site");

    const site = await runJson([...nested, "--package", "packages/site"], root);

    expect(site.code, JSON.stringify(site.document.diagnostics)).toBe(0);
    expect((await runJson(["update", "--package", "docs", "--package", "packages/site"], root)).code).toBe(0);
    expect(readJson<{ packages: string[] }>(root, ".configra/config.json").packages).toEqual(["docs", "packages/site"]);
    expect(existsSync(join(root, "docs/.configra"))).toBe(true);
    expect(existsSync(join(root, "packages/site/.configra"))).toBe(true);
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  describe("a saved workspace name that something else in the project comes to share", () => {
    const site = "packages/docs-site";
    const manifest = '{ "name": "acme", "private": true, "workspaces": ["packages/*"] }\n';

    /** Sets up a workspace named `docs` with settings of its own, selected by an entry of `packages`. */
    async function docsSite(entry: string, files: Record<string, string> = {}) {
      const root = tempProject({
        "package.json": manifest,
        [`${site}/package.json`]: '{ "name": "docs" }\n',
        [`${site}/index.php`]: "<?php\n",
        [`${site}/index.js`]: "export {};\n",
        ...files,
      });
      const config = join(tempProject(), "selections.json");
      const overrides = { [entry]: { project: "php", formatting: { lineWidth: 77 } } };

      writeFileSync(
        config,
        JSON.stringify({ version: 1, project: "node", layout: "nested", packages: [entry], overrides }),
      );

      const { code, document } = await runJson(["init", "--config", config], root);

      expect(code, JSON.stringify(document.diagnostics)).toBe(0);

      return root;
    }

    const selection = (root: string) => {
      const { packages, overrides } = readJson<{ packages: string[]; overrides: unknown }>(
        root,
        ".configra/config.json",
      );

      return { packages, overrides };
    };
    const own = { project: "php", formatting: { lineWidth: 77 } };

    it.each([
      ["a directory", "docs/guide.md"],
      ["a directory in another case", "Docs/guide.md"],
      ["a file", "docs"],
    ])("keeps the workspace when %s gets the name", async (_, path) => {
      const root = await docsSite("docs");

      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), "# Guide\n");

      const { code, document } = await runJson(["update", "--dry-run", "--exit-code"], root);

      expect(code, JSON.stringify(document.diagnostics)).toBe(0);
      expect(selection(root)).toEqual({ packages: ["docs"], overrides: { docs: own } });

      // Its path selects it too, with the same settings.
      const byPath = await runJson(["update", "--package", site], root);

      if (path === "docs/guide.md") {
        expect(byPath.code, JSON.stringify(byPath.document.diagnostics)).toBe(0);
        expect(codes(byPath.document)).not.toContain("SELECTION_OVERRIDE_UNUSED");
        expect(selection(root)).toEqual({ packages: [site], overrides: { [site]: own } });

        // A checkout without the directory keeps the saved path.
        rmSync(join(root, "docs"), { recursive: true });
        expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
      }
    });

    it("moves the settings to the path when an unclear name is replaced by it", async () => {
      const root = await docsSite("docs");

      mkdirSync(join(root, "docs"));
      rmSync(join(root, ".configra/state.json"));
      expect(codes((await runJson(["update"], root)).document)).toEqual(["SELECTION_WORKSPACE_DUPLICATE"]);

      const { code, document } = await runJson(["update", "--package", site, "--on-conflict", "replace"], root);

      expect(code, JSON.stringify(document.diagnostics)).toBe(0);
      expect(selection(root)).toEqual({ packages: [site], overrides: { [site]: own } });
    });

    it("keeps a file from standing in for a workspace's name", async () => {
      const root = await docsSite("docs", { docs: "" });

      expect(selection(root)).toEqual({ packages: ["docs"], overrides: { docs: own } });
    });

    it("offers a workspace by its path in the wizard when a directory has its name", async () => {
      const root = tempProject({
        "package.json": manifest,
        "docs/guide.md": "# Guide\n",
        [`${site}/package.json`]: '{ "name": "docs" }\n',
      });
      const run = await runTerminal(["init"], root, [accept, [site], accept, "save"]);

      expect(run.code, run.stdout + run.stderr).toBe(0);
      expect(selection(root).packages).toEqual([site]);
    });

    it.each([["{}\n"], ['{ "name": "api" }\n'], ['{ "name": "api" }\n', "packages/server"]])(
      "doesn't move a deleted directory's setup to a workspace with its name, from %j in %s",
      async (named, directory = "packages/api") => {
        const root = tempProject({
          "package.json": manifest,
          "api/composer.json": "{}\n",
          [`${directory}/other.js`]: "export {};\n",
        });

        expect((await runJson([...nested, "--package", "api"], root)).code).toBe(0);
        writeFileSync(join(root, directory, "package.json"), named);
        rmSync(join(root, "api"), { recursive: true });

        const { document } = await runJson(["update"], root);

        expect(codes(document)).toEqual(["SELECTION_PACKAGE_NOT_FOUND"]);
        expect(document.diagnostics[0]?.message).toContain(`pass ${directory}`);
        expect(existsSync(join(root, directory, ".configra"))).toBe(false);
        expect((await runJson(["update", "--package", directory], root)).code).toBe(0);
      },
    );
  });

  it("keeps checking the same plugin after the single layout's cleanup removes its package.json", async () => {
    const plugin = "wp-content/plugins/shop";
    const root = tempProject({
      ...siteWith({
        [`${plugin}/shop.php`]: pluginFile("Shop"),
        "wp-content/themes/shop/style.css": "/*\nTheme Name: Shop\n*/\n",
      }),
      "package.json":
        '{ "name": "acme", "private": true, "workspaces": ["wp-content/plugins/*", "wp-content/themes/*"] }\n',
    });
    const site = ["init", "--project", "wordpress-site", "--layout", "nested", "--package", plugin];

    expect((await runJson(site, root)).code).toBe(0);
    expect((await runJson(["update", "--layout", "single"], root)).code).toBe(0);
    rmSync(join(root, plugin, "package.json"));

    const { code, document } = await runJson(["update"], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(document.selections?.packages).toEqual([plugin]);
    expect(read(root, ".configra/phpcs.xml")).toContain(`<file>../${plugin}</file>`);
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).document.changes).toEqual([]);

    // The folder name alone names nothing here, because neither directory is a workspace.
    expect(codes((await runJson(["update", "--package", "shop"], root)).document)).toEqual([
      "SELECTION_PACKAGE_NOT_FOUND",
    ]);
  });

  it("saves the text domain and prefix the wizard asks for under the workspace's name", async () => {
    const root = tempProject({
      ...siteWith({ "wp-content/plugins/shop/shop.php": pluginFile("Shop") }),
      "package.json": '{ "name": "acme", "private": true, "workspaces": ["wp-content/plugins/*"] }\n',
      "wp-content/plugins/shop/package.json": '{ "name": "@acme/shop" }\n',
    });
    const names: Answer[] = [false, "shop-text", "acme_shop"];
    const run = await runTerminal(["init"], root, [accept, ["@acme/shop"], "nested", accept, ...names, "save"]);

    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(readJson<{ wordpress: unknown }>(root, ".configra/config.json").wordpress).toMatchObject({
      packages: { "@acme/shop": { textDomain: "shop-text", prefix: "acme_shop" } },
    });
  });

  it("lets the wizard change a site's workspaces to their own setup", async () => {
    const root = tempProject({
      ...siteWith({ "wp-content/plugins/shop/shop.php": pluginFile("Shop") }),
      "package.json": '{ "name": "acme", "private": true, "workspaces": ["wp-content/plugins/*"] }\n',
      "wp-content/plugins/shop/package.json": '{ "name": "@acme/shop" }\n',
      "wp-content/plugins/cart/cart.php": "<?php\n/*\n * Plugin Name: Cart\n * Text Domain: acme-cart-text\n */\n",
      "wp-content/plugins/cart/package.json": '{ "name": "@acme/cart-plugin" }\n',
    });
    const saved = () => readJson<{ packages: string[] }>(root, ".configra/config.json").packages;
    const site = ["init", "--project", "wordpress-site", "--package", "wp-content/plugins/shop"];

    // The single layout accepts the path, and the nested one needs the name.
    expect((await runJson(site, root)).code).toBe(0);
    expect(saved()).toEqual(["wp-content/plugins/shop"]);

    const both = ["@acme/cart-plugin", "@acme/shop"];
    const run = await runTerminal(["update", "--interactive"], root, [accept, both, "nested", accept, accept, accept]);

    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.notes.join("\n")).toContain("@acme/cart-plugin\n  text domain: acme-cart-text");
    expect(saved()).toEqual(both);
    expect(existsSync(join(root, "wp-content/plugins/shop/.configra"))).toBe(true);
  });

  it("offers each workspace by its name in the wizard", async () => {
    const { root } = workspace();
    const run = await runTerminal(["init"], root, [accept, [api.name], accept, "save"]);

    expect(run.code, run.stdout + run.stderr).toBe(0);

    const saved = readJson<{ layout: string; packages: string[] }>(root, ".configra/config.json");

    expect(saved.layout).toBe("nested");
    expect(saved.packages).toEqual([api.name]);
  });
});

describe("npm workspaces in the single layout", () => {
  it("stops when the name of a plugin and a theme is the same", async () => {
    const root = tempProject(
      siteWith({
        "package.json": '{ "private": true, "workspaces": ["wp-content/plugins/*", "wp-content/themes/*"] }\n',
        "wp-content/plugins/shop/shop.php": pluginFile("Shop"),
        "wp-content/plugins/shop/package.json": "{}\n",
        "wp-content/themes/shop/style.css": "/*\nTheme Name: Shop\n*/\n",
        "wp-content/themes/shop/package.json": "{}\n",
      }),
    );
    const site = ["init", "--project", "wordpress-site", "--package"];

    expect(codes((await runJson([...site, "shop"], root)).document)).toEqual(["SELECTION_WORKSPACE_DUPLICATE"]);
    expect((await runJson([...site, "wp-content/themes/shop"], root)).code).toBe(0);
  });

  it("lets a site select a workspace by its name or its path", async () => {
    const shop = "wp-content/plugins/shop";
    const other = "wp-content/plugins/other";
    const root = tempProject(
      siteWith({
        "package.json": `${JSON.stringify({ private: true, workspaces: ["wp-content/plugins/*"] })}\n`,
        [`${shop}/shop.php`]: pluginFile("Shop"),
        [`${shop}/package.json`]: `${JSON.stringify({ name: "@acme/shop" })}\n`,
        [`${other}/other.php`]: pluginFile("Other"),
        [`${other}/package.json`]: `${JSON.stringify({ name: "@acme/other" })}\n`,
      }),
    );

    const { code, document } = await runJson(
      ["init", "--project", "wordpress-site", "--package", "@acme/shop", "--package", other],
      root,
    );

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);

    const saved = readJson<{ packages: string[]; wordpress: { packages: Record<string, unknown> } }>(
      root,
      ".configra/config.json",
    );

    expect(saved.packages).toEqual(["@acme/shop", other]);
    expect(Object.keys(saved.wordpress.packages).sort()).toEqual(["@acme/shop", other]);
    expect(read(root, ".configra/phpcs.xml")).toContain(`<file>../${shop}</file>`);
    expect(read(root, ".configra/phpcs.xml")).toContain(`<file>../${other}</file>`);
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);

    // The nested layout needs the name for every workspace.
    expect(codes((await runJson(["update", "--layout", "nested", "--dry-run"], root)).document)).toEqual([
      "SELECTION_WORKSPACE_BY_PATH",
    ]);
  });
});
