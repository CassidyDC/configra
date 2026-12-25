/**
 * Clean consumer installs for a WordPress site in both layouts, a plugin, and a theme with npm and Composer.
 * These tests install the shipped dependency ranges from the npm registry and Packagist, so they need
 * network access, PHP, and Composer. Run them with `npm run test:consumer`.
 */

import spawn from "cross-spawn";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../../src/cli/main.js";
import type { OutputDocument } from "../../src/cli/output/document.js";
import { systemRunner } from "../../src/platform/process.js";
import { siteWith } from "../fixtures/wordpress.js";
import { tempProject } from "../helpers.js";

const hasPhp = spawn.sync("php", ["--version"]).status === 0;
const hasComposer = spawn.sync("composer", ["--version"]).status === 0;

// The space checks that every generated check handles a package path with one.
const plugin = "wp-content/plugins/my shop";
const theme = "wp-content/themes/brand";

const site: Record<string, string> = siteWith({
  "wp-includes/js/core.js": "var   x=1;;\n",
  "readme.html": "<p>core\n",
  [`${plugin}/shop.php`]: [
    "<?php",
    "/**",
    " * Plugin Name: Shop",
    " * Requires PHP: 7.4",
    " * Text Domain: shop",
    " *",
    " * @package Shop",
    " */",
    "",
    "/**",
    " * Returns the greeting.",
    " *",
    " * @return string",
    " */",
    "function my_shop_greeting() {",
    "\treturn __( 'Hello', 'shop' );",
    "}",
    "",
  ].join("\n"),
  [`${theme}/style.css`]: "/*\nTheme Name: Brand\nText Domain: brand\n*/\n\nbody {\n\tcolor: #000;\n}\n",
  [`${theme}/main.js`]: "const greeting = 'Hello';\n\nexport default greeting;\n",
  "wp-content/plugins/other/broken.php": "<?php function (\n",
  "wp-content/mu-plugins/loader.php": "<?php\n",
});

/**
 * Runs a command in the project without a shell and returns its status and output.
 */
function exec(root: string, command: string, ...args: string[]): { status: number | null; output: string } {
  const result = spawn.sync(command, args, { cwd: root, encoding: "utf8" });

  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/**
 * Runs Git without a shell, so arguments with spaces stay intact on Windows.
 */
function git(root: string, ...args: string[]): { status: number | null } {
  return spawnSync("git", args, { cwd: root, encoding: "utf8" });
}

/**
 * Runs Configra in-process with real executables and returns its JSON document.
 */
async function configra(root: string, ...argv: string[]): Promise<OutputDocument> {
  let stdout = "";

  await run([...argv, "--json"], {
    stdout: (text) => (stdout += text),
    stderr: () => undefined,
    cwd: root,
    stdinIsTTY: false,
    stdoutIsTTY: false,
    env: {},
    runner: systemRunner,
  });

  return JSON.parse(stdout) as OutputDocument;
}

/**
 * Writes a project file.
 */
function write(root: string, path: string, content: string): void {
  writeFileSync(join(root, path), content);
}

// CI sets CONFIGRA_EXPECT_PROGRAMS so a missing program fails instead of skipping the tests.
const skip = (!hasPhp || !hasComposer) && process.env.CONFIGRA_EXPECT_PROGRAMS !== "1";

describe.skipIf(skip)("WordPress site consumer installs", () => {
  it("installs npm and Composer tools and runs every check on the selected directories only", async () => {
    // No check may count the directories above the project, such as this one that every check excludes inside it.
    const root = tempProject(site, "build/project");

    const document = await configra(
      root,
      "init",
      "--project",
      "wordpress-site",
      "--package",
      plugin,
      "--package",
      theme,
      "--install",
    );

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expect(document.phases?.map((phase) => phase.status)).toEqual(["done", "done", "done"]);

    // Core files and the unselected plugin would fail these checks if they were in scope.
    for (const script of ["lint", "format:check"]) {
      const result = exec(root, "npm", "run", script);

      expect(result.status, `${script}: ${result.output}`).toBe(0);
    }

    const failures: Array<[string, string, string]> = [
      ["lint:php-syntax", `${plugin}/syntax.php`, "<?php function broken( {\n"],
      ["lint:phpcs", `${plugin}/style.php`, '<?php\nfunction no_prefix() { echo $_GET["x"]; }\n'],
      [
        "lint:phpstan",
        `${plugin}/undefined.php`,
        "<?php\n/**\n * Calls a missing function.\n *\n * @package Shop\n */\n\nshop_missing();\n",
      ],
      ["lint:css", `${theme}/bad.css`, "a {\n\tcolour: red;\n}\n"],
      ["lint:js", `${theme}/bad.js`, "const unused = 1;\n"],
    ];

    for (const [script, path, content] of failures) {
      write(root, path, content);
      expect(exec(root, "npm", "run", script).status, script).not.toBe(0);
      rmSync(join(root, path));
    }

    // Every JavaScript and CSS check skips what the project's .gitignore matches.
    write(root, ".gitignore", `${readFileSync(join(root, ".gitignore"), "utf8")}/${theme}/out/\n`);
    mkdirSync(join(root, theme, "out"));
    write(root, `${theme}/out/bad.css`, "a {\n\tcolour: red;\n}\n");
    write(root, `${theme}/out/bad.js`, "const unused = 1;\n");

    for (const script of ["lint:css", "lint:js"]) {
      const result = exec(root, "npm", "run", script);

      expect(result.status, `${script}: ${result.output}`).toBe(0);
    }

    rmSync(join(root, theme, "out"), { recursive: true });

    // PHP_CodeSniffer 3, which the WordPress standard uses, reports success after fixing what it can,
    // even when problems it can't fix remain.
    write(root, `${plugin}/unfixable.php`, "<?php\nfunction no_prefix() { echo $_GET['x']; }\n");

    const fixed = exec(root, "node", ".configra/scripts/php-tool.mjs", "phpcbf");

    expect(fixed.status, fixed.output).toBe(0);
    rmSync(join(root, `${plugin}/unfixable.php`));

    // A fresh clone without Configra runs the same checks after installing the declared tools, which
    // also proves the generated .gitignore keeps every file the checks need. The clone converts line
    // endings as Git for Windows does by default, so the generated .gitattributes rule must keep LF.
    const checkout = join(tempProject(), "checkout");

    for (const args of [
      ["init", "-q"],
      ["add", "-A"],
      ["-c", "user.name=T", "-c", "user.email=t@e.com", "commit", "-qm", "Set up"],
    ]) {
      expect(git(root, ...args).status).toBe(0);
    }

    expect(git(root, "clone", "-q", "-c", "core.autocrlf=true", ".", checkout).status).toBe(0);

    // A checkout without mu-plugins/ plans no drift, and PHPStan skips the missing directory.
    rmSync(join(checkout, "wp-content/mu-plugins"), { recursive: true });
    expect((await configra(checkout, "update", "--dry-run", "--exit-code")).exitCode).toBe(0);

    for (const [command, ...args] of [
      ["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
      ["composer", "install", "--no-scripts", "--no-interaction"],
      ["npm", "run", "lint"],
      ["npm", "run", "format:check"],
    ] as Array<[string, ...string[]]>) {
      const result = exec(checkout, command, ...args);

      expect(result.status, `${[command, ...args].join(" ")}: ${result.output}`).toBe(0);
    }

    // The pre-commit hook checks staged files whose names look like options. Each file has a problem only
    // its tool reports, so a commit that passes skipped the file.
    expect(exec(root, "npx", "--no", "--", "lefthook", "install").status).toBe(0);

    const optionNames: Array<[string, string, string]> = [
      [`${theme}/--fix.css`, "a {\n\tcolour: red;\n}\n", "colour"],
      [`${plugin}/--version.php`, "<?php function broken( {\n", "Errors parsing"],
      [`${plugin}/--report.php`, '<?php\nfunction no_prefix() { echo $_GET["x"]; }\n', "FILE:"],
    ];

    for (const [path, content, problem] of optionNames) {
      write(root, path, content);
      expect(git(root, "add", "--", path).status).toBe(0);

      const commit = spawnSync("git", ["-c", "user.name=T", "-c", "user.email=t@e.com", "commit", "-qm", "Add"], {
        cwd: root,
        encoding: "utf8",
      });
      const output = `${commit.stdout}${commit.stderr}`;

      expect(commit.status, `${path}: ${output}`).not.toBe(0);
      expect(output, path).toContain(problem);
      expect(git(root, "rm", "-q", "--cached", "--", path).status).toBe(0);
      rmSync(join(root, path));
    }
  });

  it.each(["wordpress", "community"])(
    "passes format:check and lint:phpcs in a fresh CRLF clone with the %s PHP standard",
    async (standard) => {
      // A file that passes each standard: the WordPress plugin file, or a PSR-12 class.
      const greeter = [
        "<?php",
        "",
        "namespace Shop;",
        "",
        "class Greeter",
        "{",
        "    public function greet(): string",
        "    {",
        "        return 'Hello';",
        "    }",
        "}",
        "",
      ].join("\n");
      const root = tempProject(
        siteWith(
          standard === "wordpress"
            ? { [`${plugin}/shop.php`]: site[`${plugin}/shop.php`] as string }
            : { [`${plugin}/src/Greeter.php`]: greeter },
        ),
      );
      const selections = join(root, "..", "selections.json");

      writeFileSync(
        selections,
        JSON.stringify({
          version: 1,
          project: "wordpress-site",
          packages: [plugin],
          languages: ["php"],
          standards: { php: standard },
          formatting: { endOfLine: "crlf" },
        }),
      );

      const document = await configra(root, "init", "--config", selections, "--install");

      expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);

      // The generated .gitattributes checks every text file out with CRLF.
      const checkout = join(tempProject(), "checkout");

      for (const args of [
        ["init", "-q"],
        ["add", "-A"],
        ["-c", "user.name=T", "-c", "user.email=t@e.com", "commit", "-qm", "Set up"],
      ]) {
        expect(git(root, ...args).status).toBe(0);
      }

      expect(git(root, "clone", "-q", ".", checkout).status).toBe(0);
      expect(readFileSync(join(checkout, "wp-config.php"), "utf8")).toBe("<?php\r\n");

      for (const [command, ...args] of [
        ["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
        ["composer", "install", "--no-scripts", "--no-interaction"],
        ["npm", "run", "format:check"],
        ["npm", "run", "lint:phpcs"],
      ] as Array<[string, ...string[]]>) {
        const result = exec(checkout, command, ...args);

        expect(result.status, `${[command, ...args].join(" ")}: ${result.output}`).toBe(0);
      }
    },
  );

  it("runs every generated check when the only selection is a single-file must-use plugin", async () => {
    const root = tempProject(site);
    const loader = "wp-content/mu-plugins/loader.php";

    write(root, loader, "<?php\n/**\n * Plugin Name: Loader\n *\n * @package Loader\n */\n");

    // ESLint, Stylelint, and markdownlint check only directories, so they're left out instead of failing.
    const document = await configra(root, "init", "--project", "wordpress-site", "--package", loader, "--install");

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);

    for (const script of ["lint", "format:check"]) {
      const result = exec(root, "npm", "run", script);

      expect(result.status, `${script}: ${result.output}`).toBe(0);
    }

    write(root, loader, "<?php function broken( {\n");
    expect(exec(root, "npm", "run", "lint:php-syntax").status).not.toBe(0);
  });

  it("installs the community CSS and PHP standards", async () => {
    const root = tempProject(
      siteWith({
        [`${plugin}/src/Greeter.php`]: [
          "<?php",
          "",
          "namespace Shop;",
          "",
          "class Greeter",
          "{",
          "    public function greet(): string",
          "    {",
          "        return 'Hello';",
          "    }",
          "}",
          "",
        ].join("\n"),
        [`${plugin}/style.css`]: "a {\n\tcolor: #000;\n}\n",
      }),
    );

    const document = await configra(
      root,
      "init",
      "--project",
      "wordpress-site",
      "--package",
      plugin,
      "--languages",
      "css,php",
      "--standard",
      "css=community",
      "--standard",
      "php=community",
      "--install",
    );

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);

    for (const script of ["lint:css", "lint:php-syntax", "lint:phpcs", "lint:phpstan"]) {
      const result = exec(root, "npm", "run", script);

      expect(result.status, `${script}: ${result.output}`).toBe(0);
    }

    // PHP_CodeSniffer 4, which the community standard uses, fails a fix that leaves problems it can't fix.
    write(root, `${plugin}/src/bad_name.php`, "<?php\n\nclass bad_name\n{\n}\n");

    const fixed = exec(root, "node", ".configra/scripts/php-tool.mjs", "phpcbf");

    expect(fixed.status, fixed.output).not.toBe(0);
    rmSync(join(root, `${plugin}/src/bad_name.php`));

    write(root, `${plugin}/src/bad.php`, "<?php\nfunction badName( ){ return 1 ;}\n");
    expect(exec(root, "npm", "run", "lint:phpcs").status).not.toBe(0);
    write(root, `${plugin}/bad.css`, "a {\n\tcolour: red;\n}\n");
    expect(exec(root, "npm", "run", "lint:css").status).not.toBe(0);
  });

  it("keeps unrelated locked versions, skips lifecycle scripts, and respects plugin settings", async () => {
    const root = tempProject({ ...site });

    // Lock an older psr/log, then widen the constraint so a full update would upgrade it.
    const composer = (log: string) => ({
      require: { "psr/log": log },
      scripts: { "post-update-cmd": "php -r \"touch('lifecycle-ran');\"" },
      config: { "allow-plugins": { "composer/installers": true, "php-http/discovery": false } },
    });

    write(root, "composer.json", `${JSON.stringify(composer("1.1.4"), null, "\t")}\n`);
    expect(exec(root, "composer", "update", "--no-scripts", "--no-interaction").status).toBe(0);
    write(root, "composer.json", `${JSON.stringify(composer("^1.1 || ^2 || ^3"), null, "\t")}\n`);

    const document = await configra(root, "init", "--project", "wordpress-site", "--package", plugin, "--install");

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);

    const lock = JSON.parse(readFileSync(join(root, "composer.lock"), "utf8")) as {
      packages: Array<{ name: string; version: string }>;
    };
    const manifest = JSON.parse(readFileSync(join(root, "composer.json"), "utf8")) as {
      config: { "allow-plugins": Record<string, boolean> };
    };

    expect(lock.packages.find((entry) => entry.name === "psr/log")?.version).toBe("1.1.4");
    expect(existsSync(join(root, "lifecycle-ran"))).toBe(false);
    expect(manifest.config["allow-plugins"]).toEqual({
      "composer/installers": true,
      "php-http/discovery": false,
      "dealerdirect/phpcodesniffer-composer-installer": true,
    });
    expect(exec(root, "npm", "run", "lint:phpcs").status).toBe(0);

    // Repeating the install changes neither lockfile.
    const locks = () => ["composer.lock", "package-lock.json"].map((path) => readFileSync(join(root, path), "utf8"));
    const before = locks();
    const repeated = await configra(root, "update", "--install");

    expect(repeated.exitCode, JSON.stringify(repeated.diagnostics)).toBe(0);
    expect(repeated.phases?.find((phase) => phase.manager === "composer")?.status).toBe("skipped");
    expect(locks()).toEqual(before);

    // Removing the PHP tools without --install leaves them locked until a later install reconciles them.
    const removed = await configra(
      root,
      "update",
      "--languages",
      "javascript",
      "--tools",
      "editorconfig,gitignore,gitattributes,prettier,eslint",
    );

    expect(removed.exitCode, JSON.stringify(removed.diagnostics)).toBe(0);

    const reconciled = await configra(root, "update", "--install");
    const after = JSON.parse(readFileSync(join(root, "composer.lock"), "utf8")) as typeof lock;

    expect(reconciled.exitCode, JSON.stringify(reconciled.diagnostics)).toBe(0);
    expect(after.packages.map((entry) => entry.name)).not.toContain("phpstan/phpstan");
    expect(after.packages.find((entry) => entry.name === "psr/log")?.version).toBe("1.1.4");
  });
});

/** A site whose plugin calls a function that only an unselected sibling plugin defines. */
const nestedSite: Record<string, string> = siteWith({
  "wp-includes/js/core.js": "var   x=1;;\n",
  [`${plugin}/shop.php`]: [
    "<?php",
    "/**",
    " * Plugin Name: Shop",
    " * Requires PHP: 7.4",
    " * Text Domain: shop",
    " *",
    " * @package Shop",
    " */",
    "",
    "/**",
    " * Returns the greeting.",
    " *",
    " * @return string",
    " */",
    "function my_shop_greeting() {",
    "\treturn __( 'Hello', 'shop' ) . helper_plugin_value();",
    "}",
    "",
  ].join("\n"),
  [`${plugin}/assets/shop.js`]: "const greeting = 'Hello';\n\nexport default greeting;\n",
  "wp-content/plugins/helper/helper.php":
    "<?php\n/**\n * Plugin Name: Helper\n */\nfunction helper_plugin_value() {\n\treturn 'value';\n}\n",
  "wp-content/plugins/other/broken.php": "<?php function (\n",
  "wp-content/mu-plugins/loader.php": "<?php\n/**\n * Plugin Name: Loader\n *\n * @package Loader\n */\n",
  [`${theme}/style.css`]: "/*\nTheme Name: Brand\nText Domain: brand\n*/\n",

  // Community formatting: double quotes, which the site's WordPress rules reject.
  [`${theme}/main.js`]: 'const greeting = "Hello";\n\nexport default greeting;\n',
});

describe.skipIf(skip)("nested WordPress site consumer installs", () => {
  it("installs each package's tools in its own directory and runs its checks from the root and the package", async () => {
    const root = tempProject(nestedSite, "build/project");
    const selections = join(root, "..", "selections.json");
    const loader = "wp-content/mu-plugins/loader.php";

    writeFileSync(
      selections,
      JSON.stringify({
        version: 1,
        project: "wordpress-site",
        layout: "nested",
        packages: [plugin, theme, loader],
        overrides: { [theme]: { languages: ["javascript"], standards: { javascript: "community" } } },
      }),
    );

    const document = await configra(root, "init", "--config", selections, "--install");

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expect(
      document.phases?.map((phase) => `${phase.cwd ?? "."}: ${phase.manager ?? phase.phase} ${phase.status}`),
    ).toEqual([
      ".: apply done",
      ".: npm done",
      ".: composer done",
      `${plugin}: npm done`,
      `${plugin}: composer done`,
      `${theme}: npm done`,
    ]);

    // The root runs its own checks and each package's. The plugin's PHPStan resolves the sibling
    // plugin's function, and the theme's files pass the community rules its overrides select.
    for (const script of ["lint", "format:check"]) {
      const result = exec(root, "npm", "run", script);

      expect(result.status, `${script}: ${result.output}`).toBe(0);
    }

    for (const directory of [plugin, theme]) {
      for (const script of ["lint", "format:check"]) {
        const result = exec(join(root, directory), "npm", "run", script);

        expect(result.status, `${directory} ${script}: ${result.output}`).toBe(0);
      }
    }

    // A problem in a package fails the package's script and the root's aggregate, but not the root's own checks.
    write(root, `${plugin}/assets/unused.js`, "const unused = 1;\n");
    expect(exec(join(root, plugin), "npm", "run", "lint:js").status).not.toBe(0);
    expect(exec(root, "npm", "run", "lint").status).not.toBe(0);
    expect(exec(root, "npm", "run", "lint:local").status).toBe(0);
    rmSync(join(root, `${plugin}/assets/unused.js`));

    const failures: Array<[string, string, string, string]> = [
      [plugin, "lint:php-syntax", "syntax.php", "<?php function broken( {\n"],
      [plugin, "lint:phpcs", "style.php", '<?php\nfunction no_prefix() { echo $_GET["x"]; }\n'],
      [
        plugin,
        "lint:phpstan",
        "undefined.php",
        "<?php\n/**\n * Calls a missing function.\n *\n * @package Shop\n */\n\nshop_missing();\n",
      ],

      // Single quotes pass the site's WordPress formatting and fail the theme's community formatting.
      [theme, "format:check", "quotes.js", "const greeting = 'Hello';\n\nexport default greeting;\n"],
    ];

    for (const [directory, script, name, content] of failures) {
      write(root, `${directory}/${name}`, content);
      expect(exec(join(root, directory), "npm", "run", script).status, `${directory} ${script}`).not.toBe(0);
      rmSync(join(root, directory, name));
    }

    // PHPStan notices a plugin that was added to the site or deleted since its last run.
    const late = "wp-content/plugins/late";
    const analyze = () => exec(join(root, plugin), "npm", "run", "lint:phpstan");

    mkdirSync(join(root, late), { recursive: true });
    write(root, `${late}/late.php`, "<?php\nfunction late_ready(): void {}\n");
    write(
      root,
      `${plugin}/late.php`,
      "<?php\n/**\n * Calls another plugin.\n *\n * @package Shop\n */\n\nlate_ready();\n",
    );

    const added = analyze();

    expect(added.status, added.output).toBe(0);
    rmSync(join(root, late), { recursive: true });

    const deleted = analyze();

    expect(deleted.status).not.toBe(0);
    expect(deleted.output).toContain("Function late_ready not found");
    rmSync(join(root, `${plugin}/late.php`));

    // The committed files hold everything a package needs: a fresh clone plans no drift, and the plugin
    // passes its checks after installing in its own directory alone.
    const checkout = join(tempProject(), "checkout");

    for (const args of [
      ["init", "-q"],
      ["add", "-A"],
      ["-c", "user.name=T", "-c", "user.email=t@e.com", "commit", "-qm", "Set up"],
    ]) {
      expect(git(root, ...args).status).toBe(0);
    }

    expect(git(root, "clone", "-q", ".", checkout).status).toBe(0);
    expect(existsSync(join(checkout, plugin, "node_modules"))).toBe(false);
    expect(existsSync(join(checkout, plugin, "vendor"))).toBe(false);
    expect((await configra(checkout, "update", "--dry-run", "--exit-code")).exitCode).toBe(0);

    for (const [command, ...args] of [
      ["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
      ["composer", "install", "--no-scripts", "--no-interaction"],
      ["npm", "run", "lint"],
      ["npm", "run", "format:check"],
    ] as Array<[string, ...string[]]>) {
      const result = exec(join(checkout, plugin), command, ...args);

      expect(result.status, `${[command, ...args].join(" ")}: ${result.output}`).toBe(0);
    }

    // The root's hooks route each staged file to the package that holds it, so each one is checked with
    // its package's tools and settings.
    expect(exec(root, "npx", "--no", "--", "lefthook", "install").status).toBe(0);

    const commit = () =>
      spawnSync("git", ["-c", "user.name=T", "-c", "user.email=t@e.com", "commit", "-qm", "Add"], {
        cwd: root,
        encoding: "utf8",
      });

    const rejected: Array<[string, string, string]> = [
      [`${plugin}/assets/unused.js`, "const unused = 1;\n", "unused"],
      [`${plugin}/broken.php`, "<?php function broken( {\n", "Errors parsing"],
      [`${theme}/quotes.js`, "const greeting = 'Hello';\n\nexport default greeting;\n", "quotes.js"],
    ];

    for (const [path, content, problem] of rejected) {
      write(root, path, content);
      expect(git(root, "add", "--", path).status).toBe(0);

      const result = commit();
      const output = `${result.stdout}${result.stderr}`;

      expect(result.status, `${path}: ${output}`).not.toBe(0);
      expect(output, path).toContain(problem);
      expect(git(root, "rm", "-q", "--cached", "--", path).status).toBe(0);
      rmSync(join(root, path));
    }

    // Double quotes pass in the theme, where the root's WordPress formatting would reject them.
    write(root, `${theme}/accepted.js`, 'const accepted = "Hello";\n\nexport default accepted;\n');
    write(root, `${plugin}/assets/accepted.js`, "const accepted = 'Hello';\n\nexport default accepted;\n");
    expect(git(root, "add", "--", `${theme}/accepted.js`, `${plugin}/assets/accepted.js`).status).toBe(0);

    const accepted = commit();

    expect(accepted.status, `${accepted.stdout}${accepted.stderr}`).toBe(0);

    // The single layout moves the checks to the root's tooling, which checks both directories with the
    // site's settings once the entry files the packages leave behind are deleted.
    const single = await configra(root, "update", "--layout", "single", "--install");

    expect(single.exitCode, JSON.stringify(single.diagnostics)).toBe(0);
    expect(
      single.diagnostics.filter((item) => item.code === "PLAN_PACKAGE_TOOLING_REMOVED").map((item) => item.path),
    ).toEqual([plugin, theme]);

    for (const orphan of single.diagnostics.filter((item) => item.code === "ENTRY_ORPHANED")) {
      rmSync(join(root, orphan.path as string));
    }

    for (const script of ["lint:php-syntax", "lint:phpcs", "lint:phpstan"]) {
      const result = exec(root, "npm", "run", script);

      expect(result.status, `${script}: ${result.output}`).toBe(0);
    }

    const formatting = exec(root, "npm", "run", "format:check");

    expect(formatting.status, formatting.output).not.toBe(0);
    expect(formatting.output).toContain("main.js");
  });
});

/** A plugin and a theme in their own repositories, each named after the directory that holds it. */
const standalone: Array<{ preset: string; name: string; files: Record<string, string> }> = [
  {
    preset: "wordpress-plugin",
    name: "my-shop",
    files: {
      "my-shop.php": site[`${plugin}/shop.php`] as string,
      "assets/shop.css": "body {\n\tcolor: #000;\n}\n",
      "assets/shop.js": "const greeting = 'Hello';\n\nexport default greeting;\n",
      "README.md": "# Shop\n\nA sample plugin.\n",
    },
  },
  {
    preset: "wordpress-theme",
    name: "brand",
    files: {
      // The installer loads the WordPress extension too, and PHPStan fails when it's loaded twice.
      "composer.json": `${JSON.stringify(
        {
          "require-dev": { "phpstan/extension-installer": "^1.4" },
          config: { "allow-plugins": { "phpstan/extension-installer": true } },
        },
        null,
        "\t",
      )}\n`,
      "style.css": "/*\nTheme Name: Brand\nRequires PHP: 7.4\nText Domain: brand\n*/\n\nbody {\n\tcolor: #000;\n}\n",
      "functions.php": [
        "<?php",
        "/**",
        " * Theme functions.",
        " *",
        " * @package Brand",
        " */",
        "",
        "/**",
        " * Sets up the theme.",
        " *",
        " * @return void",
        " */",
        "function brand_setup() {",
        "\tadd_theme_support( 'title-tag' );",
        "}",
        "add_action( 'after_setup_theme', 'brand_setup' );",
        "",
      ].join("\n"),
      "assets/main.js": "const greeting = 'Hello';\n\nexport default greeting;\n",
    },
  },
];

describe.skipIf(skip)("WordPress plugin and theme consumer installs", () => {
  it.each(standalone)("installs the tools at the root of a $preset and runs every check", async (project) => {
    const root = tempProject(project.files, project.name);
    const document = await configra(root, "init", "--project", project.preset, "--install");

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expect(document.phases?.map((phase) => phase.status)).toEqual(["done", "done", "done"]);

    // The installed node_modules/ and vendor/ would fail these checks if they were in scope, and PHPStan
    // resolves WordPress functions from the stubs alone.
    for (const script of ["lint", "format:check"]) {
      const result = exec(root, "npm", "run", script);

      expect(result.status, `${script}: ${result.output}`).toBe(0);
    }

    const failures: Array<[string, string, string]> = [
      ["lint:php-syntax", "includes/syntax.php", "<?php function broken( {\n"],
      ["lint:phpcs", "includes/style.php", '<?php\nfunction no_prefix() { echo $_GET["x"]; }\n'],
      [
        "lint:phpstan",
        "includes/undefined.php",
        "<?php\n/**\n * Calls a missing function.\n *\n * @package Shop\n */\n\nshop_missing();\n",
      ],
      ["lint:css", "assets/bad.css", "a {\n\tcolour: red;\n}\n"],
      ["lint:js", "assets/bad.js", "const unused = 1;\n"],
    ];

    mkdirSync(join(root, "includes"));

    for (const [script, path, content] of failures) {
      write(root, path, content);
      expect(exec(root, "npm", "run", script).status, script).not.toBe(0);
      rmSync(join(root, path));
    }

    rmSync(join(root, "includes"), { recursive: true });

    // A fresh clone under another directory name generates the same files and passes the same checks,
    // because the saved text domain and prefix don't depend on the name.
    const checkout = join(tempProject(), "checkout");

    for (const args of [
      ["init", "-q"],
      ["add", "-A"],
      ["-c", "user.name=T", "-c", "user.email=t@e.com", "commit", "-qm", "Set up"],
    ]) {
      expect(git(root, ...args).status).toBe(0);
    }

    expect(git(root, "clone", "-q", ".", checkout).status).toBe(0);
    expect((await configra(checkout, "update", "--dry-run", "--exit-code")).exitCode).toBe(0);

    for (const [command, ...args] of [
      ["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
      ["composer", "install", "--no-scripts", "--no-interaction"],
      ["npm", "run", "lint"],
      ["npm", "run", "format:check"],
    ] as Array<[string, ...string[]]>) {
      const result = exec(checkout, command, ...args);

      expect(result.status, `${[command, ...args].join(" ")}: ${result.output}`).toBe(0);
    }
  });
});
