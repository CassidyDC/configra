import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contentProject, fullSite, pluginFile, siteWith } from "../fixtures/wordpress.js";
import { accept, recordingRunner, runJson, runTerminal, tempProject, writeFiles } from "../helpers.js";

const site = ["init", "--project", "wordpress-site"];

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Returns the labels of the tools a run left out because they have nothing to check.
 */
function idleTools(document: { diagnostics: Array<{ code: string; message: string }> }): string[] {
  return document.diagnostics
    .filter((diagnostic) => diagnostic.code === "SELECTION_TOOL_NOTHING_TO_CHECK")
    .map((diagnostic) => diagnostic.message.replace(/ has nothing to check.*/, ""));
}

/**
 * Returns a diagnostic code list.
 */
function codes(document: { diagnostics: Array<{ code: string }> }): string[] {
  return document.diagnostics.map((diagnostic) => diagnostic.code);
}

describe("WordPress site checks", () => {
  it("checks only the selected plugin and theme in a full site", async () => {
    const root = tempProject(fullSite());
    const packages = ["--package", "wp-content/plugins/shop", "--package", "wp-content/themes/brand"];
    const { code, document } = await runJson([...site, ...packages], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);

    const phpcs = read(root, ".configra/phpcs.xml");
    const phpstan = read(root, ".configra/phpstan.neon");
    const scripts = (JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> }).scripts;
    const lefthook = read(root, "lefthook.yml");

    expect(phpcs).toContain("<file>../wp-content/plugins/shop</file>");
    expect(phpcs).toContain("<file>../wp-content/themes/brand</file>");
    expect(phpcs).not.toContain("other");
    expect(phpstan).toMatch(/paths:\n\t\t- \.\.\/wp-content\/plugins\/shop\n\t\t- \.\.\/wp-content\/themes\/brand\n/);
    expect(phpstan).toContain(
      "includes:\n\t- ../vendor/szepeviktor/phpstan-wordpress/extension.neon\n\t- phpstan-scan.php\n",
    );
    expect(phpstan).not.toContain("plugins/other");
    expect(read(root, ".configra/phpstan-scan.php")).toContain(
      "array( 'wp-content/mu-plugins', 'wp-content/plugins', 'wp-content/themes' )",
    );

    for (const script of Object.values(scripts)) {
      expect(script).not.toMatch(/wp-includes|wp-admin|plugins\/other/);
    }

    expect(scripts["lint:js"]).toContain('"wp-content/plugins/shop/**/*.{js,mjs,cjs}"');
    expect(scripts["format:check"]).not.toContain(" .");
    expect(lefthook).toContain('- "wp-content/plugins/shop/**/*.php"');
    expect(lefthook).toMatch(/pre-push:\n {2}commands:\n {4}phpstan:/);
    expect(lefthook).not.toContain("wp-includes");

    // The personal override files are ignored, but the managed configs they share a name with are not.
    spawnSync("git", ["init", "-q"], { cwd: root });

    const ignored = spawnSync(
      "git",
      ["check-ignore", "phpcs.xml", "phpstan.neon", ".configra/phpcs.xml", ".configra/phpstan.neon"],
      { cwd: root, encoding: "utf8" },
    );

    expect(ignored.stdout.split(/\r?\n/).filter(Boolean)).toEqual(["phpcs.xml", "phpstan.neon"]);
  });

  it("finds plugins and themes at the root of a wp-content project", async () => {
    const root = tempProject(contentProject());
    const preview = await runJson(["init", "--dry-run"], root);

    expect(codes(preview.document)).toContain("INIT_WORDPRESS_DETECTED");
    expect(preview.document.discovery?.wordpress).toEqual({
      kind: "wp-content",
      candidates: ["plugins/other", "plugins/shop", "themes/brand"],
      links: [],
    });

    expect((await runJson([...site, "--package", "plugins/shop"], root)).code).toBe(0);
    expect(read(root, ".configra/phpstan-scan.php")).toContain("array( 'mu-plugins', 'plugins', 'themes' )");
  });

  it("checks a selected single-file must-use plugin directly and leaves out the directory checks", async () => {
    const root = tempProject(fullSite());
    const { code, document } = await runJson([...site, "--package", "wp-content/mu-plugins/loader.php"], root);
    const scripts = (JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> }).scripts;

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(read(root, ".configra/phpcs.xml")).toContain("<file>../wp-content/mu-plugins/loader.php</file>");
    expect(read(root, "lefthook.yml")).toContain('- "wp-content/mu-plugins/loader.php"');

    // markdownlint, ESLint, and Stylelint check only directories, so they would get no files.
    expect(idleTools(document)).toEqual(["markdownlint", "ESLint", "Stylelint"]);
    expect(existsSync(join(root, ".configra/eslint.mjs"))).toBe(false);
    expect(Object.keys(scripts)).not.toContain("lint:js");
    expect(document.selections?.tools).toEqual(expect.arrayContaining(["eslint", "stylelint", "markdownlint"]));
  });

  it("keeps the PHP tools saved while a site has no plugin or theme, and sets them up for the first one", async () => {
    const root = tempProject(fullSite());
    const first = await runJson(site, root);
    const tools = first.document.selections?.tools;

    expect(first.code, JSON.stringify(first.document.diagnostics)).toBe(0);
    expect(idleTools(first.document)).toEqual(["php -l", "PHP_CodeSniffer", "PHPStan"]);
    expect(tools).toEqual(expect.arrayContaining(["php-lint", "phpcs", "phpstan"]));
    expect(existsSync(join(root, ".configra/phpcs.xml"))).toBe(false);
    expect(existsSync(join(root, "composer.json"))).toBe(false);

    const gained = await runJson(["update", "--package", "wp-content/plugins/shop"], root);

    expect(gained.code, JSON.stringify(gained.document.diagnostics)).toBe(0);
    expect(idleTools(gained.document)).toEqual([]);
    expect(gained.document.selections?.tools).toEqual(tools);
    expect(read(root, ".configra/phpcs.xml")).toContain("<file>../wp-content/plugins/shop</file>");

    // A caller such as Devella edits the saved packages and runs update with the same tool list.
    const config = JSON.parse(read(root, ".configra/config.json")) as Record<string, unknown>;

    writeFileSync(join(root, ".configra/config.json"), JSON.stringify({ ...config, packages: [] }));

    const lost = await runJson(["update"], root);

    expect(lost.code, JSON.stringify(lost.document.diagnostics)).toBe(0);
    expect(idleTools(lost.document)).toEqual(["php -l", "PHP_CodeSniffer", "PHPStan"]);
    expect(lost.document.selections?.tools).toEqual(tools);
    expect(existsSync(join(root, ".configra/phpcs.xml"))).toBe(false);
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("rejects a tool passed with --tools that has nothing to check", async () => {
    const { code, document } = await runJson(
      [...site, "--dry-run", "--languages", "php", "--tools", "prettier,phpcs"],
      tempProject(fullSite()),
    );

    expect(code).toBe(1);
    expect(document.diagnostics).toContainEqual({
      code: "SELECTION_TOOL_NOTHING_TO_CHECK",
      severity: "error",
      message:
        "PHP_CodeSniffer has nothing to check because it checks only selected plugins and themes, and none is selected. Select a plugin or theme directory with --package, or leave phpcs out of --tools.",
    });

    const rootOnly = await runJson(
      [...site, "--dry-run", "--languages", "javascript", "--tools", "prettier"],
      tempProject(fullSite()),
    );

    expect(rootOnly.code).toBe(0);
  });

  it("saves versions, text domains, and prefixes from the headers and keeps them on reruns", async () => {
    const root = tempProject(fullSite());
    const packages = ["--package", "wp-content/plugins/shop", "--package", "wp-content/themes/brand"];
    const { document } = await runJson([...site, ...packages], root);

    expect(codes(document)).toContain("SELECTION_PHP_VERSIONS_DIFFER");

    const config = JSON.parse(read(root, ".configra/config.json")) as Record<string, unknown>;

    expect(config.php).toEqual({ targetVersion: "7.4" });
    expect(config.wordpress).toEqual({
      minimumVersion: "6.5",
      packages: {
        "wp-content/plugins/shop": { textDomain: "shop-text", prefix: "shop" },
        "wp-content/themes/brand": { textDomain: "brand", prefix: "brand" },
      },
    });
    expect(read(root, ".configra/phpstan.neon")).toContain("phpVersion: 70400");
    expect(read(root, ".configra/phpcs.xml")).toContain('<config name="minimum_wp_version" value="6.5"/>');

    // A header change doesn't move saved values, so another checkout plans the same files.
    writeFileSync(join(root, "wp-content/plugins/shop/shop.php"), pluginFile("Shop", " * Text Domain: renamed\n"));

    const rerun = await runJson(["update", "--dry-run", "--exit-code"], root);

    expect(rerun.document.changes).toEqual([]);
  });

  it("drops a deselected directory from every check without touching its files", async () => {
    const root = tempProject(fullSite());
    const theme = join(root, "wp-content/themes/brand");
    const before = readdirSync(theme).map((name) => [name, read(theme, name)]);

    await runJson([...site, "--package", "wp-content/plugins/shop", "--package", "wp-content/themes/brand"], root);

    const { code, document } = await runJson(["update", "--package", "wp-content/plugins/shop"], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(read(root, ".configra/phpcs.xml")).not.toContain("themes/brand</file>");
    expect(read(root, ".configra/phpstan.neon")).not.toContain("themes/brand");
    expect(JSON.parse(read(root, ".configra/config.json")).wordpress.packages).not.toHaveProperty(
      "wp-content/themes/brand",
    );
    expect(readdirSync(theme).map((name) => [name, read(theme, name)])).toEqual(before);
  });
});

describe("PHPStan's scanned directories", () => {
  it("plans the same files whichever plugins, themes, and content directories a checkout holds", async () => {
    const first = tempProject(fullSite());
    const packages = ["--package", "wp-content/plugins/shop"];

    expect((await runJson([...site, ...packages], first)).code).toBe(0);

    const second = tempProject();

    cpSync(first, second, { recursive: true });
    rmSync(join(second, "wp-content/mu-plugins"), { recursive: true });
    rmSync(join(second, "wp-content/plugins/other"), { recursive: true });
    writeFiles(first, { "wp-content/plugins/added/added.php": pluginFile("Added") });

    for (const root of [first, second]) {
      const check = await runJson(["update", "--dry-run", "--exit-code"], root);

      expect(check.code, JSON.stringify(check.document.changes)).toBe(0);
    }
  });

  it("excludes the directories php.scanDirectories.remove lists from scanning", async () => {
    const root = tempProject(fullSite());

    await runJson([...site, "--package", "wp-content/plugins/shop"], root);

    const config = JSON.parse(read(root, ".configra/config.json")) as Record<string, Record<string, unknown>>;

    writeFileSync(
      join(root, ".configra/config.json"),
      JSON.stringify({ ...config, php: { ...config.php, scanDirectories: { remove: ["wp-content/plugins/other"] } } }),
    );

    expect((await runJson(["update"], root)).code).toBe(0);
    expect(read(root, ".configra/phpstan.neon")).toContain(
      "\t\tanalyseAndScan:\n\t\t\t- '../wp-content/plugins/other (?)'\n",
    );
  });
});

describe(".gitignore in a WordPress site", () => {
  it("ignores only the root vendor directory, where Composer installs", async () => {
    const root = tempProject({
      ...fullSite(),
      "wp-content/themes/brand/assets/vendor/slider.js": "export {};\n",
      "wp-content/plugins/shop/vendor/autoload.php": "<?php\n",
    });
    const packages = ["--package", "wp-content/plugins/shop", "--package", "wp-content/themes/brand"];

    expect((await runJson([...site, ...packages], root)).code).toBe(0);

    const git = (...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

    git("init", "--quiet");

    const ignored = git(
      "check-ignore",
      "vendor/autoload.php",
      "wp-content/themes/brand/assets/vendor/slider.js",
      "wp-content/plugins/shop/vendor/autoload.php",
    );

    expect(read(root, ".gitignore").split("\n")).toContain("/vendor/");
    expect(ignored.stdout.trim().split("\n")).toEqual(["vendor/autoload.php"]);
  });
});

describe("composer.json", () => {
  const packages = ["--package", "wp-content/plugins/shop"];

  it("reuses a compatible production requirement and asks about an incompatible one", async () => {
    const compatible = tempProject({
      ...fullSite(),
      "composer.json": '{\n\t"require": {\n\t\t"phpstan/phpstan": "^2.3.9"\n\t}\n}\n',
    });

    expect((await runJson([...site, ...packages], compatible)).code).toBe(0);

    const manifest = JSON.parse(read(compatible, "composer.json")) as Record<string, Record<string, string>>;

    expect(manifest.require).toEqual({ "phpstan/phpstan": "^2.3.9" });
    expect(manifest["require-dev"]).not.toHaveProperty("phpstan/phpstan");

    const incompatible = tempProject({
      ...fullSite(),
      "composer.json": '{\n\t"require": {\n\t\t"phpstan/phpstan": "^1.12"\n\t}\n}\n',
    });

    const { code, document } = await runJson([...site, ...packages], incompatible);

    expect(code).toBe(2);
    expect(document.conflicts.map((conflict) => conflict.id)).toContain("composer.json#/require/phpstan~1phpstan");
  });

  it("keeps a plugin denial and stops an install that would leave the standard unregistered", async () => {
    const denied = {
      ...fullSite(),
      "composer.json":
        '{\n\t"config": {\n\t\t"allow-plugins": {\n\t\t\t"dealerdirect/phpcodesniffer-composer-installer": false\n\t\t}\n\t}\n}\n',
    };

    const root = tempProject(denied);
    const preview = await runJson([...site, ...packages, "--dry-run"], root);

    expect(codes(preview.document)).toContain("PLAN_COMPOSER_PLUGIN_DENIED");

    const install = await runJson([...site, ...packages, "--install"], root, recordingRunner());

    expect(install.code).toBe(1);
    expect(codes(install.document)).toContain("INSTALL_COMPOSER_PLUGIN_DENIED");
    expect(read(root, "composer.json")).toBe(denied["composer.json"]);

    // A blanket allowance already covers the installer, so no entry is added.
    const allowed = tempProject({
      ...fullSite(),
      "composer.json": '{\n\t"config": {\n\t\t"allow-plugins": true\n\t}\n}\n',
    });

    await runJson([...site, ...packages], allowed);
    expect(JSON.parse(read(allowed, "composer.json")).config).toEqual({ "allow-plugins": true });
  });

  it("updates only the managed packages when a lockfile exists and installs npm first", async () => {
    const root = tempProject({ ...fullSite(), "composer.lock": "{}\n" });
    const runner = recordingRunner();
    const { code, document } = await runJson([...site, ...packages, "--install"], root, runner);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(runner.calls).toEqual([
      "npm install --ignore-scripts --no-audit --no-fund",
      "composer update dealerdirect/phpcodesniffer-composer-installer phpstan/phpstan squizlabs/php_codesniffer szepeviktor/phpstan-wordpress wp-coding-standards/wpcs --with-dependencies --minimal-changes --no-scripts --no-interaction --no-progress",
    ]);
    expect(document.phases?.map((phase) => [phase.phase, phase.manager, phase.status])).toEqual([
      ["apply", undefined, "done"],
      ["install", "npm", "done"],
      ["install", "composer", "done"],
    ]);
  });

  it("removes the last managed requirement and reconciles it on a later install", async () => {
    const root = tempProject({ ...fullSite(), "composer.lock": "{}\n" });

    await runJson([...site, ...packages], root);

    const jsOnly = ["update", "--languages", "javascript", "--tools", "editorconfig,gitignore,prettier,eslint"];
    const removed = await runJson(jsOnly, root);

    expect(removed.code, JSON.stringify(removed.document.diagnostics)).toBe(0);
    expect(removed.document.dependencies.composer.remove).toContain("phpstan/phpstan");
    expect(removed.document.commands.find((command) => command.manager === "composer")?.args).toContain(
      "phpstan/phpstan",
    );
    expect(JSON.parse(read(root, "composer.json"))["require-dev"] ?? {}).toEqual({});
  });
});

describe("PHPStan's PHP version", () => {
  it("raises a target below PHPStan's lowest version and warns with the declared one", async () => {
    const root = tempProject({
      ...fullSite(),
      "wp-content/plugins/legacy/legacy.php": pluginFile("Legacy", " * Requires PHP: 5.6\n"),
    });
    const { code, document } = await runJson([...site, "--package", "wp-content/plugins/legacy"], root);
    const warning = document.diagnostics.find((diagnostic) => diagnostic.code === "PLAN_PHPSTAN_VERSION_RAISED");

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(read(root, ".configra/phpstan.neon")).toContain("phpVersion: 70100");
    expect(warning?.message).toContain("5.6");

    // A saved target is treated the same way.
    const config = JSON.parse(read(root, ".configra/config.json")) as Record<string, Record<string, unknown>>;

    writeFileSync(
      join(root, ".configra/config.json"),
      JSON.stringify({ ...config, php: { ...config.php, targetVersion: "5.4" } }),
    );

    const saved = await runJson(["update", "--dry-run"], root);

    expect(codes(saved.document)).toContain("PLAN_PHPSTAN_VERSION_RAISED");
    expect(saved.document.changes.map((change) => change.path)).not.toContain(".configra/phpstan.neon");
  });
});

describe("custom Composer directories", () => {
  const packages = ["--package", "wp-content/plugins/shop"];

  /**
   * Returns a site whose composer.json sets Composer's directories.
   */
  function siteWith(config: Record<string, string>): Record<string, string> {
    return { ...fullSite(), "composer.json": `${JSON.stringify({ config }, null, "\t")}\n` };
  }

  it("uses the vendor and bin directories composer.json sets", async () => {
    const root = tempProject(siteWith({ "vendor-dir": "lib/composer", "bin-dir": "tools/bin" }));
    const probes: string[] = [];
    const runner = recordingRunner();
    const recording = {
      ...runner,
      run: (executable: string, args: string[], cwd: string) => {
        if (executable === "php") {
          probes.push(args.join(" "));
        }

        return runner.run(executable, args, cwd);
      },
    };

    const { code, document } = await runJson([...site, ...packages, "--install"], root, recording);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(read(root, ".gitignore").split("\n")).toContain("/lib/composer/");
    expect(read(root, ".gitignore").split("\n")).not.toContain("/vendor/");
    expect(read(root, ".configra/phpstan.neon")).toContain(
      "../lib/composer/szepeviktor/phpstan-wordpress/extension.neon",
    );
    expect(probes).toContain(`${join("tools", "bin", "phpcs")} -i`);
  });

  it("rejects a Composer directory outside the project", async () => {
    const root = tempProject(siteWith({ "vendor-dir": "../shared/vendor" }));
    const { code, document } = await runJson([...site, ...packages, "--dry-run"], root);

    expect(code).toBe(1);
    expect(codes(document)).toContain("PLAN_COMPOSER_DIRECTORY_UNSUPPORTED");
  });
});

describe("pending Composer installs", () => {
  const packages = ["--package", "wp-content/plugins/shop"];
  const jsOnly = ["update", "--languages", "javascript", "--tools", "editorconfig,gitignore,prettier,eslint"];
  const npmCall = "npm install --ignore-scripts --no-audit --no-fund";
  const flags = "--no-scripts --no-interaction --no-progress";

  /** A site whose composer.json already requires an unrelated, locked package. */
  const lockedSite = {
    ...fullSite(),
    "composer.json": '{\n\t"require": {\n\t\t"psr/log": "^1.1"\n\t}\n}\n',
    "composer.lock": "{}\n",
  };

  /**
   * Returns the planned Composer command, or undefined when none is planned.
   */
  function composerCommand(document: { commands: Array<{ manager?: string; args: string[] }> }): string | undefined {
    const command = document.commands.find((item) => item.manager === "composer");

    return command && ["composer", ...command.args].join(" ");
  }

  /**
   * Marks the managed Composer packages as installed, as Composer records them.
   */
  function markInstalled(root: string, names: string[]): void {
    writeFiles(root, {
      "vendor/composer/installed.json": JSON.stringify({ packages: names.map((name) => ({ name })) }),
    });
  }

  it("reconciles removed packages on a later install after a generate-only run", async () => {
    const root = tempProject(lockedSite);

    expect((await runJson([...site, ...packages], root)).code).toBe(0);
    expect((await runJson(jsOnly, root)).code).toBe(0);

    const later = await runJson(["update", "--install", "--dry-run"], root);
    const command = composerCommand(later.document);

    expect(command).toContain("composer update");
    expect(command).toContain("phpstan/phpstan");
    expect(command).not.toContain("psr/log");

    // composer.json no longer allows the removed installer plugin, which Composer 2.7 refuses while the
    // plugin is still locked, so this update runs without plugins.
    expect(read(root, "composer.json")).not.toContain("dealerdirect/phpcodesniffer-composer-installer");
    expect(command).toContain("dealerdirect/phpcodesniffer-composer-installer");
    expect(command).toContain("--no-plugins");
  });

  it("keeps plugins on while the installer plugin stays managed", async () => {
    const root = tempProject(lockedSite);
    const first = await runJson([...site, ...packages, "--install", "--dry-run"], root);

    expect(composerCommand(first.document)).toContain("dealerdirect/phpcodesniffer-composer-installer");
    expect(composerCommand(first.document)).not.toContain("--no-plugins");
  });

  it("keeps the pending packages after a failed install", async () => {
    const root = tempProject(lockedSite);

    expect((await runJson([...site, ...packages], root)).code).toBe(0);

    const failed = await runJson([...jsOnly, "--install"], root, recordingRunner([0, 1]));

    expect(failed.code).toBe(1);

    const later = await runJson(["update", "--install", "--dry-run"], root);

    expect(composerCommand(later.document)).toContain("phpstan/phpstan");
    expect(composerCommand(later.document)).not.toContain("psr/log");
  });

  it("skips Composer on a repeated install and installs from the lock when the tools are missing", async () => {
    const root = tempProject(lockedSite);
    const first = await runJson([...site, ...packages, "--install"], root, recordingRunner());

    expect(first.code, JSON.stringify(first.document.diagnostics)).toBe(0);
    markInstalled(
      root,
      first.document.dependencies.composer.add ? Object.keys(first.document.dependencies.composer.add) : [],
    );

    const repeated = recordingRunner();
    const second = await runJson(["update", "--install"], root, repeated);

    expect(second.code, JSON.stringify(second.document.diagnostics)).toBe(0);
    expect(repeated.calls).toEqual([npmCall]);
    expect(second.document.phases?.map((phase) => [phase.phase, phase.manager, phase.status])).toEqual([
      ["apply", undefined, "skipped"],
      ["install", "npm", "done"],
      ["install", "composer", "skipped"],
    ]);

    rmSync(join(root, "vendor"), { recursive: true });

    const fresh = recordingRunner();

    expect((await runJson(["update", "--install"], root, fresh)).code).toBe(0);
    expect(fresh.calls).toEqual([npmCall, `composer install ${flags}`]);
  });
});

describe("WordPress setup wizard", () => {
  it("suggests the site's directories and asks to confirm text domains and prefixes", async () => {
    const root = tempProject(fullSite());

    const run = await runTerminal(["init"], root, [
      accept,
      ["wp-content/plugins/shop"],
      accept,
      accept,
      false,
      "shop-text",
      "shop_",
      "generate",
    ]);

    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.asked).toEqual([
      "What kind of project is this?",
      "Which plugin and theme directories should the checks cover?",
      "Where should the checks for the selected directories live?",
      "Use the WordPress site defaults?",
      "Use these text domains and prefixes for the WordPress checks?",
      "Text domain for wp-content/plugins/shop",
      "Prefix for global functions, classes, and hooks in wp-content/plugins/shop",
      "What should Configra do?",
    ]);
    expect(JSON.parse(read(root, ".configra/config.json")).wordpress.packages).toEqual({
      "wp-content/plugins/shop": { textDomain: "shop-text", prefix: "shop_" },
    });
  });

  it("previews a site without plugins or themes and keeps the PHP tools for later", async () => {
    const root = tempProject(fullSite());
    const run = await runTerminal(["init"], root, [accept, [], accept, "save"]);

    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.asked.at(-1)).toBe("What should Configra do?");
    expect(run.stdout).toContain("SELECTION_TOOL_NOTHING_TO_CHECK");
    expect(JSON.parse(read(root, ".configra/config.json")).tools).toContain("phpcs");
  });

  it("asks where the plugins and themes are when the layout is ambiguous", async () => {
    const root = tempProject(siteWith(contentProject()));
    const run = await runTerminal(["init"], root, [accept, "root", ["plugins/shop"], accept, accept, accept, "save"]);

    expect(run.code, run.stdout + run.stderr).toBe(0);
    expect(run.asked[1]).toBe("Where are the site's plugins and themes?");
    expect(JSON.parse(read(root, ".configra/config.json")).packages).toEqual(["plugins/shop"]);
  });
});
