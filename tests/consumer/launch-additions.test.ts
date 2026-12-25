/**
 * Clean consumer installs for the additions to the launch languages and commit checks: Vue, SCSS, the
 * opt-in type check, PHP compatibility, and commitlint. These tests install the shipped dependency ranges
 * from the npm registry and Packagist, so they need network access, and the PHP cases need PHP and
 * Composer. Run them with `npm run test:consumer`.
 */

import spawn from "cross-spawn";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../../src/cli/main.js";
import type { OutputDocument } from "../../src/cli/output/document.js";
import { systemRunner } from "../../src/platform/process.js";
import { tempProject, writeFiles } from "../helpers.js";

const hasPhp = spawn.sync("php", ["--version"]).status === 0;
const hasComposer = spawn.sync("composer", ["--version"]).status === 0;

// CI sets CONFIGRA_EXPECT_PROGRAMS so a missing program fails instead of skipping the tests.
const skipPhp = (!hasPhp || !hasComposer) && process.env.CONFIGRA_EXPECT_PROGRAMS !== "1";

interface Outcome {
  status: number | null;
  output: string;
}

/**
 * Runs a command in the project without a shell and returns its status and output.
 */
function exec(root: string, command: string, ...args: string[]): Outcome {
  const result = spawn.sync(command, args, { cwd: root, encoding: "utf8" });

  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/**
 * Runs Git without a shell, so arguments with spaces stay intact on Windows.
 */
function git(root: string, ...args: string[]): Outcome {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8" });

  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

/**
 * Creates a Git repository with a committer identity.
 */
function repository(root: string): void {
  for (const args of [
    ["init", "-q"],
    ["config", "user.name", "Test"],
    ["config", "user.email", "test@example.com"],
  ]) {
    expect(git(root, ...args).status).toBe(0);
  }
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
 * Returns a consumer's `package.json` in the indentation its standard formats with.
 */
function manifest(indent: string | number, dependencies?: Record<string, string>): string {
  return `${JSON.stringify({ name: "consumer", private: true, type: "module", dependencies }, null, indent)}\n`;
}

/**
 * Expects the project's check scripts to pass. A project without Prettier has no `format:check`.
 */
function expectChecksPass(root: string, scripts: string[] = ["lint", "format:check"]): void {
  for (const script of scripts) {
    const result = exec(root, "npm", "run", script);

    expect(result.status, `${script}: ${result.output}`).toBe(0);
  }
}

/**
 * Writes each file in turn and expects its script to fail with the given text in the output.
 */
function expectFailures(root: string, failures: Array<[script: string, path: string, content: string, text: string]>) {
  for (const [script, path, content, text] of failures) {
    writeFiles(root, { [path]: content });

    const result = exec(root, "npm", "run", script);

    expect(result.status, `${script} with ${path}: ${result.output}`).not.toBe(0);
    expect(result.output, `${script} with ${path}`).toContain(text);
    rmSync(join(root, path));
  }
}

/**
 * Makes a fixup, a squash, a revert, and a merge of the last commit, which must change a file, and expects
 * the commit-msg hook to pass the subject Git writes for each.
 */
function expectGitSubjectsPass(root: string, branch: string): void {
  const subject = git(root, "log", "-1", "--format=%s").output.trim();

  for (const args of [
    ["commit", "-q", "--allow-empty", "--fixup", "HEAD"],
    ["commit", "-q", "--allow-empty", "--squash", "HEAD~1", "--no-edit"],
    ["revert", "--no-edit", "HEAD~2"],
    ["switch", "-q", "-c", branch, "HEAD~3"],
  ]) {
    const result = git(root, ...args);

    expect(result.status, `git ${args.join(" ")}: ${result.output}`).toBe(0);
  }

  writeFiles(root, { [`${branch}.md`]: "# Notes\n" });
  expect(git(root, "add", `${branch}.md`).status).toBe(0);

  for (const args of [
    ["commit", "-q", "-m", "docs: add notes"],
    ["switch", "-q", "-"],
    ["merge", "-q", "--no-ff", "--no-edit", branch],
  ]) {
    const result = git(root, ...args);

    expect(result.status, `git ${args.join(" ")}: ${result.output}`).toBe(0);
  }

  expect(git(root, "log", "--first-parent", "--format=%s", "-4").output.trim().split("\n")).toEqual([
    `Merge branch '${branch}'`,
    `Revert "${subject}"`,
    `squash! ${subject}`,
    `fixup! ${subject}`,
  ]);
}

const component = (script: string, template: string, style = "") =>
  `${script}\n\n<template>\n${template}\n</template>\n${style}`;

const vueFiles = {
  "src/App.vue": component(
    '<script setup lang="ts">\nimport { ref } from "vue";\n\nconst count = ref<number>(0);\n</script>',
    '  <button type="button" @click="count++">{{ count }}</button>',
    '\n<style lang="scss" scoped>\n$accent: #345678;\n\nbutton {\n  color: $accent;\n}\n</style>\n',
  ),
  "src/PlainTitle.vue": component('<script setup>\nconst title = "Plain";\n</script>', "  <h1>{{ title }}</h1>"),
  "src/main.ts": 'import { createApp } from "vue";\nimport App from "./App.vue";\n\ncreateApp(App).mount("#app");\n',
};

const scss = (indent: string) =>
  `$accent: #345678;\n\n.title {\n${indent}color: $accent;\n\n${indent}&:hover {\n${indent}${indent}text-decoration: underline;\n${indent}}\n}\n`;

const listWithoutKeys = (language: string) =>
  component(
    `<script setup${language}>\nconst items = ["a", "b"];\n</script>`,
    '  <ul>\n    <li v-for="item in items">{{ item }}</li>\n  </ul>',
  );

describe.concurrent("launch additions consumer installs", () => {
  it("checks Vue components and SCSS in every script and hook, and commit messages with commitlint", async () => {
    const root = tempProject({
      "package.json": manifest(2, { vue: "^3.5.0" }),
      "README.md": "# Consumer\n\nA sample project.\n",
      "src/base.css": "body {\n  margin: 0;\n}\n",
      "src/main.scss": scss("  "),
      ...vueFiles,
    });

    repository(root);

    const document = await configra(
      root,
      "init",
      "--languages",
      "javascript,typescript,css,scss",
      "--ui",
      "vue",
      "--add-tools",
      "tsc,stylelint-scss,commitlint",
      "--install",
      "--install-hooks",
    );

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expect(document.phases?.map((phase) => `${phase.manager ?? phase.phase} ${phase.status}`)).toEqual([
      "apply done",
      "npm done",
      "activate-hooks done",
    ]);
    expectChecksPass(root);

    // The shipped ranges satisfy each other's peer ranges.
    const listing = exec(root, "npm", "ls", "--all");

    expect(listing.status, listing.output).toBe(0);

    const failures: Array<[string, string, string, string]> = [
      ["lint:js", "src/KeylessList.vue", listWithoutKeys(' lang="ts"'), "vue/require-v-for-key"],
      [
        "lint:js",
        "src/UnusedName.vue",
        component("<script setup>\nconst unused = 1;\n</script>", "  <p>Unused</p>"),
        "no-unused-vars",
      ],
      [
        "typecheck",
        "src/TypedCount.vue",
        component('<script setup lang="ts">\nconst count: number = "one";\n</script>', "  <p>{{ count }}</p>"),
        "TS2322",
      ],
      [
        "format:check",
        "src/MessyBlock.vue",
        component('<script setup lang="ts">\nconst  title = {text:"Messy"}\n</script>', "  <p>{{ title.text }}</p>"),
        "MessyBlock.vue",
      ],
      ["format:check", "src/messy.scss", ".title{color:red}\n", "messy.scss"],
      ["lint:scss", "src/unknown.scss", ".title {\n  colour: red;\n}\n", "property-no-unknown"],
      ["lint:css", "src/unknown.css", ".title {\n  colour: red;\n}\n", "property-no-unknown"],
    ];

    expectFailures(root, failures);

    const commit = (message: string, ...flags: string[]) => git(root, "commit", "-q", ...flags, "-m", message);

    expect(git(root, "add", "-A").status).toBe(0);

    const first = commit("chore: set up the tooling");

    expect(first.status, first.output).toBe(0);

    // The pre-commit hook checks staged components and SCSS files.
    for (const [, path, content, text] of failures.filter(([script]) => script !== "typecheck")) {
      writeFiles(root, { [path]: content });
      expect(git(root, "add", "--", path).status).toBe(0);

      const result = commit("feat: add a file");

      expect(result.status, `${path}: ${result.output}`).not.toBe(0);
      expect(result.output, path).toContain(text);
      expect(git(root, "rm", "-q", "--cached", "--", path).status).toBe(0);
      rmSync(join(root, path));
    }

    // commitlint checks Conventional Commits with a header of 72 characters at most.
    const untyped = commit("Add a readme", "--allow-empty");
    const long = commit(`feat: ${"x".repeat(70)}`, "--allow-empty");

    expect(untyped.status).not.toBe(0);
    expect(untyped.output).toContain("type-empty");
    expect(long.status).not.toBe(0);
    expect(long.output).toContain("header-max-length");

    writeFiles(root, { "README.md": "# Consumer\n\nA sample project with commit checks.\n" });
    expect(git(root, "add", "README.md").status).toBe(0);

    const typed = commit("docs: describe the commit checks");

    expect(typed.status, typed.output).toBe(0);
    expectGitSubjectsPass(root, "topic-commitlint");

    // In a linked worktree, Git passes the message file as an absolute path, which may hold a space.
    const linked = join(root, "..", "linked tree");

    expect(git(root, "worktree", "add", "-q", "-b", "linked", linked).status).toBe(0);
    symlinkSync(join(root, "node_modules"), join(linked, "node_modules"), "junction");
    expect(git(linked, "commit", "-q", "--allow-empty", "-m", "Add a change").output).toContain("type-empty");

    const spaced = git(linked, "commit", "-q", "--allow-empty", "-m", "docs: add a change");

    expect(spaced.status, spaced.output).toBe(0);

    // The generated script takes over when commitlint is removed, and passes the same subjects.
    const removed = await configra(root, "update", "--remove-tools", "commitlint");

    expect(removed.exitCode, JSON.stringify(removed.diagnostics)).toBe(0);
    expect(readFileSync(join(root, "lefthook.yml"), "utf8")).toContain(
      'run: node .configra/scripts/commit-msg.mjs --mode conventional "{1}"',
    );
    expect(git(root, "add", "-A").status).toBe(0);
    expect(commit("Use the generated script").status).not.toBe(0);

    const switched = commit("chore: use the generated commit-message script");

    expect(switched.status, switched.output).toBe(0);

    // Reverting the switch itself would bring commitlint back, so the subjects follow another commit.
    writeFiles(root, { "README.md": "# Consumer\n\nA sample project with a commit-message script.\n" });
    expect(git(root, "add", "README.md").status).toBe(0);

    const described = commit("docs: describe the commit-message script");

    expect(described.status, described.output).toBe(0);
    expectGitSubjectsPass(root, "topic-script");
  });

  it("checks Vue components with JavaScript script blocks alone", async () => {
    const root = tempProject({
      "package.json": manifest(2),
      "src/PlainTitle.vue": vueFiles["src/PlainTitle.vue"],
    });
    const document = await configra(root, "init", "--languages", "javascript", "--ui", "vue", "--install");

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expectChecksPass(root);
    expectFailures(root, [["lint:js", "src/KeylessList.vue", listWithoutKeys(""), "vue/require-v-for-key"]]);
  });

  it("type-checks with a starter tsconfig.json and runs the type-aware lint rules", async () => {
    const root = tempProject({
      "package.json": manifest(2),
      "src/count.ts": "export function count(items: string[]): number {\n  return items.length;\n}\n",
    });
    const document = await configra(root, "init", "--languages", "typescript", "--add-tools", "tsc", "--install");

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expectChecksPass(root);
    expectFailures(root, [
      ["typecheck", "src/wrong.ts", 'export const size: number = "one";\n', "TS2322"],
      // The starter is strict.
      ["typecheck", "src/empty.ts", "export const size: number = null;\n", "TS2322"],
      [
        "lint:js",
        "src/floating.ts",
        "export function load(): Promise<number> {\n  return Promise.resolve(1);\n}\n\nload();\n",
        "@typescript-eslint/no-floating-promises",
      ],
    ]);
  });

  it("type-checks with the project's own tsconfig.json and leaves it as it is", async () => {
    const tsconfig =
      '{\n  "compilerOptions": {\n    "target": "ES2020",\n    "module": "NodeNext",\n    "strict": false,\n    "noEmit": true\n  },\n  "include": ["src"]\n}\n';
    const root = tempProject({
      "package.json": manifest(2),
      "tsconfig.json": tsconfig,
      // Only a configuration that isn't strict accepts this.
      "src/size.ts": "export const size: number = null;\n",
    });
    const document = await configra(root, "init", "--languages", "typescript", "--add-tools", "tsc", "--install");

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expect(readFileSync(join(root, "tsconfig.json"), "utf8")).toBe(tsconfig);
    expectChecksPass(root);
    expectFailures(root, [["typecheck", "src/wrong.ts", 'export const size: number = "one";\n', "TS2322"]]);

    // The type check skips a file the configuration leaves out, and ESLint's type-aware rules report it.
    writeFiles(root, { "tools/extra.ts": 'export const size: number = "one";\n' });
    expect(exec(root, "npm", "run", "typecheck").status).toBe(0);

    const linted = exec(root, "npm", "run", "lint:js");

    expect(linted.status, linted.output).not.toBe(0);
    expect(linted.output).toContain("was not found by the project service");
  });

  it("type-checks under the WordPress standard, which gets the script without the type-aware rules", async () => {
    const root = tempProject({
      "package.json": manifest("\t"),
      "src/count.ts": "export function count(items: string[]): number {\n\treturn items.length;\n}\n",
    });

    const document = await configra(
      root,
      "init",
      "--languages",
      "typescript",
      "--standard",
      "typescript=wordpress",
      "--add-tools",
      "tsc",
      "--install",
    );

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expectChecksPass(root);
    expectFailures(root, [["typecheck", "src/wrong.ts", "export const size: number = 'one';\n", "TS2322"]]);
  });

  it("lints SCSS with the WordPress rules beside CSS", async () => {
    const root = tempProject({
      "package.json": manifest("\t"),
      "src/base.css": "body {\n\tmargin: 0;\n}\n",
      "src/main.scss": scss("\t"),
    });

    const document = await configra(
      root,
      "init",
      "--languages",
      "css,scss",
      "--standard",
      "css=wordpress",
      "--standard",
      "scss=wordpress",
      "--add-tools",
      "stylelint-scss",
      "--install",
    );

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expectChecksPass(root);
    expectFailures(root, [
      ["lint:scss", "src/unknown.scss", ".title {\n\tcolour: red;\n}\n", "property-no-unknown"],
      ["lint:css", "src/unknown.css", ".title {\n\tcolour: red;\n}\n", "property-no-unknown"],
      ["format:check", "src/messy.scss", ".title{color:red}\n", "messy.scss"],
    ]);
  });
});

/** A property type, which PHP accepts from 7.4. */
const typedProperty = "Typed properties are not supported in PHP 7.3 or earlier";

/**
 * Sets the minimum PHP version in the saved selections.
 */
function savePhpVersion(root: string, version: string): void {
  const path = join(root, ".configra/config.json");
  const config = JSON.parse(readFileSync(path, "utf8")) as { php?: Record<string, unknown> };

  writeFileSync(path, `${JSON.stringify({ ...config, php: { ...config.php, targetVersion: version } }, null, 2)}\n`);
}

/**
 * Expects the compatibility check to report a typed property under a minimum of PHP 7.2, in the script and
 * in the command the pre-commit hook runs, and to accept it once the saved minimum is PHP 7.4.
 */
async function expectCompatibilityFollowsMinimum(root: string, path: string, content: string): Promise<void> {
  const staged = [".configra/scripts/php-tool.mjs", "phpcs", "--standard=php-compatibility.xml.dist", "--", path];

  writeFiles(root, { [path]: content });

  for (const result of [exec(root, "npm", "run", "lint:php-compatibility"), exec(root, "node", ...staged)]) {
    expect(result.status, result.output).not.toBe(0);
    expect(result.output).toContain(typedProperty);
  }

  savePhpVersion(root, "7.4");

  const updated = await configra(root, "update");

  expect(updated.exitCode, JSON.stringify(updated.diagnostics)).toBe(0);

  for (const result of [exec(root, "npm", "run", "lint:php-compatibility"), exec(root, "node", ...staged)]) {
    expect(result.status, result.output).toBe(0);
  }
}

describe.skipIf(skipPhp).concurrent("PHP compatibility consumer installs", () => {
  it("checks against the saved minimum PHP version with PHPCompatibility beside PSR-12", async () => {
    const root = tempProject({
      "package.json": manifest(2),
      "src/Counter.php": [
        "<?php",
        "",
        "declare(strict_types=1);",
        "",
        "namespace Consumer;",
        "",
        "final class Counter",
        "{",
        "    /** @var int */",
        "    private $count = 0;",
        "",
        "    public function next(): int",
        "    {",
        "        return ++$this->count;",
        "    }",
        "}",
        "",
      ].join("\n"),
    });
    const selections = join(root, "..", "selections.json");

    writeFileSync(
      selections,
      JSON.stringify({
        version: 1,
        project: "node",
        languages: ["php"],
        tools: ["editorconfig", "gitignore", "php-lint", "phpcs", "php-compatibility", "lefthook"],
        php: { targetVersion: "7.2" },
      }),
    );

    const document = await configra(root, "init", "--config", selections, "--install");

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expect(document.phases?.map((phase) => `${phase.manager ?? phase.phase} ${phase.status}`)).toEqual([
      "apply done",
      "npm done",
      "composer done",
    ]);
    expectChecksPass(root, ["lint"]);

    await expectCompatibilityFollowsMinimum(
      root,
      "src/Total.php",
      "<?php\n\ndeclare(strict_types=1);\n\nnamespace Consumer;\n\nfinal class Total\n{\n    private int $total = 0;\n}\n",
    );
  });

  it("checks a WordPress plugin against its minimum PHP version with PHPCompatibilityWP beside WordPress", async () => {
    const root = tempProject(
      {
        "my-shop.php": [
          "<?php",
          "/**",
          " * Plugin Name: Shop",
          " * Requires PHP: 7.2",
          " * Text Domain: my-shop",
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
          "\treturn __( 'Hello', 'my-shop' );",
          "}",
          "",
        ].join("\n"),
      },
      "vendor/my-shop",
    );

    const document = await configra(
      root,
      "init",
      "--project",
      "wordpress-plugin",
      "--languages",
      "php",
      "--tools",
      "editorconfig,gitignore,php-lint,phpcs,php-compatibility,lefthook",
      "--install",
    );

    expect(document.exitCode, JSON.stringify(document.diagnostics)).toBe(0);
    expect(readFileSync(join(root, ".configra/php-compatibility.xml"), "utf8")).toContain(
      '<config name="testVersion" value="7.2-"/>',
    );
    expectChecksPass(root, ["lint"]);

    await expectCompatibilityFollowsMinimum(
      root,
      "includes/class-shop-total.php",
      "<?php\n/**\n * Total.\n *\n * @package Shop\n */\n\n/**\n * Holds a total.\n */\nclass Shop_Total {\n\t/**\n\t * The total.\n\t *\n\t * @var int\n\t */\n\tprivate int $total = 0;\n}\n",
    );
  });
});
