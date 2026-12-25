/**
 * The additions to the launch languages and commit checks: the opt-in type check, SCSS, Vue, PHP
 * compatibility, commitlint, and the exclusions a hook lists once for all of its commands.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pluginFile } from "../fixtures/wordpress.js";
import { runJson, tempProject, writeFiles } from "../helpers.js";
import { recordStagedRun } from "../hooks.js";

interface Manifest {
  scripts: Record<string, string>;
  devDependencies: Record<string, string>;
}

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
 * Sets up a new project with the given flags and expects the run to succeed.
 */
async function init(flags: string[], files: Record<string, string> = {}): Promise<string> {
  const root = tempProject(files);
  const { code, document } = await runJson(["init", ...flags], root);

  expect(code, JSON.stringify(document.diagnostics)).toBe(0);

  return root;
}

describe("opt-in tools", () => {
  it("leaves them out of the defaults and takes them from --add-tools and out with --remove-tools", async () => {
    const root = await init(["--project", "node", "--languages", "javascript,typescript,css,scss,php"]);
    const tools = () => readJson<{ tools: string[] }>(root, ".configra/config.json").tools;

    expect(tools()).toEqual([
      "editorconfig",
      "gitignore",
      "gitattributes",
      "prettier",
      "markdownlint",
      "eslint",
      "stylelint",
      "php-lint",
      "phpcs",
      "phpstan",
      "lefthook",
    ]);

    const added = await runJson(["update", "--add-tools", "tsc,stylelint-scss,php-compatibility"], root);

    expect(added.code, JSON.stringify(added.document.diagnostics)).toBe(0);
    expect(tools()).toEqual([
      "editorconfig",
      "gitignore",
      "gitattributes",
      "prettier",
      "markdownlint",
      "eslint",
      "tsc",
      "stylelint",
      "stylelint-scss",
      "php-lint",
      "phpcs",
      "php-compatibility",
      "phpstan",
      "lefthook",
    ]);
    expect(readJson<Manifest>(root, "package.json").scripts.lint).toBe(
      "npm run lint:md && npm run lint:js && npm run typecheck && npm run lint:css && npm run lint:scss && npm run lint:php-syntax && npm run lint:phpcs && npm run lint:php-compatibility && npm run lint:phpstan",
    );

    const removed = await runJson(["update", "--remove-tools", "tsc,stylelint-scss"], root);

    expect(removed.code, JSON.stringify(removed.document.diagnostics)).toBe(0);
    expect(tools()).not.toContain("tsc");
    expect(tools()).not.toContain("stylelint-scss");
    expect(tools()).toContain("php-compatibility");
    expect(codes(await runJson(["update", "--add-tools", "tslint"], root).then((run) => run.document))).toEqual([
      "SELECTION_UNKNOWN_ID",
    ]);
  });

  it("needs the language each one checks", async () => {
    const root = tempProject();
    const { code, document } = await runJson(["init", "--project", "node", "--add-tools", "tsc,stylelint-scss"], root);

    expect(code).toBe(1);
    expect(document.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      "TypeScript type check needs typescript in the language list.",
      "Stylelint for SCSS needs scss in the language list.",
    ]);
  });
});

describe("the TypeScript type check", () => {
  const flags = ["--project", "node", "--languages", "javascript,typescript"];

  it("adds the typecheck script, a starter tsconfig.json, and the type-aware lint rules", async () => {
    const root = await init([...flags, "--add-tools", "tsc"]);
    const manifest = readJson<Manifest>(root, "package.json");
    const eslint = read(root, ".configra/eslint.mjs");

    expect(manifest.scripts.typecheck).toBe("tsc --noEmit");
    expect(manifest.scripts.lint).toBe("npm run lint:md && npm run lint:js && npm run typecheck");
    expect(manifest.devDependencies.typescript).toBe("~6.0.3");
    expect(readJson(root, "tsconfig.json")).toEqual({
      compilerOptions: { target: "ES2022", module: "NodeNext", strict: true, noEmit: true, skipLibCheck: true },
      exclude: ["**/node_modules", "**/vendor", "**/build", "**/dist", "**/.configra", "**/.cache"],
    });
    expect(eslint).toContain("extends: [js.configs.recommended, tseslint.configs.recommendedTypeChecked],");
    expect(eslint).toContain("parserOptions: { projectService: true, tsconfigRootDir: projectRoot },");
    expect(eslint).toContain('const projectRoot = fileURLToPath(new URL("..", import.meta.url));');
    expect(read(root, "lefthook.yml")).toContain(
      "pre-push:\n  commands:\n    tsc:\n      run: npx --no -- tsc --noEmit\n",
    );
  });

  it("leaves the lint rules untyped without it", async () => {
    const eslint = read(await init(flags), ".configra/eslint.mjs");

    expect(eslint).toContain("extends: [js.configs.recommended, tseslint.configs.recommended],");
    expect(eslint).not.toContain("projectService");
  });

  it("uses an existing tsconfig.json as it is, and leaves it when the type check is removed", async () => {
    const existing = '{\n  // The project\'s own settings.\n  "compilerOptions": { "strict": false }\n}\n';
    const root = tempProject({ "tsconfig.json": existing });
    const first = await runJson(["init", ...flags, "--add-tools", "tsc"], root);

    expect(first.code, JSON.stringify(first.document.diagnostics)).toBe(0);
    expect(first.document.conflicts).toEqual([]);
    expect(first.document.changes.map((change) => change.path)).not.toContain("tsconfig.json");
    expect(read(root, "tsconfig.json")).toBe(existing);

    const removed = await runJson(["update", "--remove-tools", "tsc"], root);
    const note = removed.document.diagnostics.find((diagnostic) => diagnostic.code === "ENTRY_ORPHANED");

    expect(removed.code, JSON.stringify(removed.document.diagnostics)).toBe(0);
    expect(note?.path).toBe("tsconfig.json");
    expect(note?.message).toContain("The type check that reads it is being removed");
    expect(read(root, "tsconfig.json")).toBe(existing);
    expect(readJson<Manifest>(root, "package.json").scripts.typecheck).toBeUndefined();
    expect(read(root, ".configra/eslint.mjs")).not.toContain("projectService");
  });

  it("checks without the type-aware rules under the WordPress standard, which bundles its own parser", async () => {
    const root = await init([...flags, "--standard", "javascript=wordpress", "--standard", "typescript=wordpress"], {
      "tsconfig.json": "{}\n",
    });
    const update = await runJson(["update", "--add-tools", "tsc"], root);

    expect(update.code, JSON.stringify(update.document.diagnostics)).toBe(0);
    expect(readJson<Manifest>(root, "package.json").scripts.typecheck).toBe("tsc --noEmit");
    expect(read(root, ".configra/eslint.mjs")).not.toContain("projectService");
  });
});

describe("SCSS", () => {
  it("is formatted with the project and linted only with the opt-in tool", async () => {
    const root = await init(["--project", "node", "--languages", "css,scss"]);

    expect(readJson<{ standards: unknown }>(root, ".configra/config.json").standards).toEqual({
      css: "community",
      scss: "community",
    });
    expect(readJson<Manifest>(root, "package.json").scripts["lint:scss"]).toBeUndefined();
    expect(read(root, ".configra/stylelint.mjs")).not.toContain("overrides");

    const update = await runJson(["update", "--add-tools", "stylelint-scss"], root);
    const manifest = readJson<Manifest>(root, "package.json");
    const config = read(root, ".configra/stylelint.mjs");

    expect(update.code, JSON.stringify(update.document.diagnostics)).toBe(0);
    expect(manifest.scripts["lint:scss"]).toBe(
      'stylelint --allow-empty-input --ignore-path .gitignore --ignore-path .stylelintignore "**/*.scss"',
    );
    expect(manifest.devDependencies).toMatchObject({
      stylelint: "^18.1.0",
      "stylelint-config-standard": "^41.1.0",
      "stylelint-config-standard-scss": "^18.0.0",
    });
    expect(config).toContain('extends: ["stylelint-config-standard"],');
    expect(config).toContain('      files: ["**/*.scss"],\n      extends: ["stylelint-config-standard-scss"],');
    expect(read(root, "lefthook.yml")).toContain(
      '    stylelint-scss:\n      glob:\n        - "**/*.scss"\n      run: npx --no -- stylelint',
    );
  });

  it("is linted alone, with the WordPress rules for SCSS under that standard", async () => {
    const root = await init([
      "--project",
      "node",
      "--languages",
      "scss",
      "--standard",
      "scss=wordpress",
      "--add-tools",
      "stylelint-scss",
    ]);
    const manifest = readJson<Manifest>(root, "package.json");
    const config = read(root, ".configra/stylelint.mjs");

    expect(Object.keys(manifest.scripts)).not.toContain("lint:css");
    expect(manifest.devDependencies).toMatchObject({
      stylelint: "^17.16.0",
      "@wordpress/stylelint-config": "^27.2.0",
      "stylelint-scss": "^7.5.0",
    });
    expect(config).not.toMatch(/^ {2}extends:/m);
    expect(config).toContain('      extends: ["@wordpress/stylelint-config/scss"],');
    expect(read(root, "stylelint.config.js")).toContain("./.configra/stylelint.mjs");
  });

  it("shares the CSS standard, because both use one Stylelint installation", async () => {
    const { code, document } = await runJson(
      ["init", "--project", "node", "--languages", "css,scss", "--standard", "scss=wordpress"],
      tempProject(),
    );

    expect(code).toBe(1);
    expect(codes(document)).toEqual(["SELECTION_UNSUPPORTED_STANDARDS"]);
    expect(document.diagnostics[0]?.message).toContain("css and scss share one Stylelint installation");
  });
});

describe("Vue", () => {
  it("lints components with eslint-plugin-vue and reads TypeScript script blocks", async () => {
    const root = await init(["--project", "node", "--languages", "javascript,typescript", "--ui", "vue"]);
    const eslint = read(root, ".configra/eslint.mjs");

    expect(eslint).toContain('import vue from "eslint-plugin-vue";');
    expect(eslint).toContain('files: ["**/*.{js,mjs,cjs}"],');
    expect(eslint).toContain('files: ["**/*.{ts,mts,cts}"],');
    expect(eslint).toContain(
      [
        '    name: "configra/vue",',
        '    files: ["**/*.vue"],',
        '    extends: [js.configs.recommended, tseslint.configs.recommended, vue.configs["flat/essential"]],',
        "    languageOptions: { globals: { ...globals.node }, parserOptions: { parser: tseslint.parser } },",
        '    rules: { "no-undef": "off" },',
      ].join("\n"),
    );
    expect(readJson<Manifest>(root, "package.json").devDependencies).toMatchObject({
      "eslint-plugin-vue": "^10.13.0",
      "vue-eslint-parser": "^10.5.1",
    });
    expect(read(root, "lefthook.yml")).toContain(
      '    eslint:\n      glob:\n        - "**/*.{js,mjs,cjs,vue,ts,mts,cts}"',
    );
  });

  it("reads JavaScript script blocks without TypeScript", async () => {
    const eslint = read(await init(["--project", "node", "--ui", "vue"]), ".configra/eslint.mjs");

    expect(eslint).not.toContain("tseslint");
    expect(eslint).toContain('extends: [js.configs.recommended, vue.configs["flat/essential"]],');
    expect(eslint).toContain('files: ["**/*.vue"],');
  });

  it("type-checks components with vue-tsc", async () => {
    const root = await init(["--project", "node", "--languages", "typescript", "--ui", "vue", "--add-tools", "tsc"]);
    const manifest = readJson<Manifest>(root, "package.json");

    expect(manifest.scripts.typecheck).toBe("vue-tsc --noEmit");
    expect(manifest.devDependencies["vue-tsc"]).toBe("^3.4.1");
    expect(readJson(root, "tsconfig.json")).toMatchObject({
      compilerOptions: { module: "ESNext", moduleResolution: "Bundler", lib: ["ES2022", "DOM", "DOM.Iterable"] },
      include: ["**/*", "**/*.vue"],
    });

    // TypeScript alone can't read a component that a TypeScript file imports, so the type-aware rules stay off.
    expect(read(root, ".configra/eslint.mjs")).not.toContain("recommendedTypeChecked");
    expect(read(root, ".configra/eslint.mjs")).not.toContain("projectService");
  });

  it("is set up for the community JavaScript standard only", async () => {
    const { code, document } = await runJson(
      ["init", "--project", "node", "--ui", "vue", "--standard", "javascript=wordpress"],
      tempProject(),
    );

    expect(code).toBe(1);
    expect(codes(document)).toEqual(["SELECTION_UI_STANDARD_UNSUPPORTED"]);
    expect(document.diagnostics[0]?.message).toContain("--standard javascript=community");
  });

  it("is detected from the vue dependency or a component, and SCSS from its files", async () => {
    const root = tempProject({
      "package.json": '{ "dependencies": { "vue": "^3.5.0" } }\n',
      "src/App.vue": "<template><div /></template>\n",
      "src/app.scss": "$gap: 1rem;\n",
    });
    const { document } = await runJson(["init", "--project", "node", "--dry-run"], root);

    expect(document.discovery?.ui).toEqual(["vue"]);
    expect(document.discovery?.languages).toEqual(["scss"]);
  });
});

describe("PHP compatibility", () => {
  it("checks against the saved minimum PHP version with PHPCompatibility", async () => {
    const root = tempProject({ "src/Invoice.php": "<?php\n" });
    const config = join(root, "..", "selections.json");

    writeFileSync(
      config,
      JSON.stringify({
        version: 1,
        project: "node",
        languages: ["php"],
        tools: ["editorconfig", "gitignore", "php-lint", "php-compatibility", "lefthook"],
        php: { targetVersion: "8.1" },
      }),
    );

    const preview = await runJson(["init", "--config", config, "--dry-run"], root);
    const { code, document } = await runJson(["init", "--config", config], root);
    const ruleset = read(root, ".configra/php-compatibility.xml");
    const composer = readJson<{ "require-dev": Record<string, string>; config: Record<string, unknown> }>(
      root,
      "composer.json",
    );

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(ruleset).toContain('<config name="testVersion" value="8.1-"/>');
    expect(ruleset).toContain('<rule ref="PHPCompatibility"/>');
    expect(ruleset).toContain("<file>..</file>");
    expect(ruleset).toContain('<exclude-pattern type="relative">^(*/)?vendor/*</exclude-pattern>');
    expect(read(root, "php-compatibility.xml.dist")).toContain('<rule ref="./.configra/php-compatibility.xml"/>');
    expect(composer["require-dev"]).toEqual({
      "dealerdirect/phpcodesniffer-composer-installer": "^1.2.1",
      "phpcompatibility/php-compatibility": "^10.0.0-alpha3",
      "squizlabs/php_codesniffer": "^4.0.4",
    });
    expect(composer.config).toEqual({ "allow-plugins": { "dealerdirect/phpcodesniffer-composer-installer": true } });
    expect(readJson<Manifest>(root, "package.json").scripts["lint:php-compatibility"]).toBe(
      "node .configra/scripts/php-tool.mjs phpcs --standard=php-compatibility.xml.dist",
    );
    expect(read(root, "lefthook.yml")).toContain(
      "run: node .configra/scripts/php-tool.mjs phpcs --standard=php-compatibility.xml.dist -- {staged_files}",
    );
    expect(preview.document.prerequisites.map((entry) => entry.name)).toContain("composer");
  });

  it("checks a WordPress plugin against its header's PHP version with PHPCompatibilityWP", async () => {
    const root = await init(["--project", "wordpress-plugin", "--add-tools", "php-compatibility"], {
      "shop.php": pluginFile("Shop", " * Requires PHP: 7.2\n * Text Domain: shop\n"),
    });
    const ruleset = read(root, ".configra/php-compatibility.xml");
    const composer = readJson<{ "require-dev": Record<string, string> }>(root, "composer.json");

    expect(ruleset).toContain('<config name="testVersion" value="7.2-"/>');
    expect(ruleset).toContain('<rule ref="PHPCompatibilityWP"/>');
    expect(composer["require-dev"]).toMatchObject({
      "phpcompatibility/phpcompatibility-wp": "^2.1.8",
      "squizlabs/php_codesniffer": "^3.13.5",
      "wp-coding-standards/wpcs": "^3.4.1",
    });
    expect(composer["require-dev"]).not.toHaveProperty("phpcompatibility/php-compatibility");
  });
});

describe("commitlint", () => {
  it("checks Conventional Commits in place of the generated script", async () => {
    const root = await init(["--project", "node", "--add-tools", "commitlint"]);
    const manifest = readJson<Manifest>(root, "package.json");
    const lefthook = read(root, "lefthook.yml");

    expect(readJson<{ commitMessages: string }>(root, ".configra/config.json").commitMessages).toBe("conventional");
    expect(manifest.devDependencies).toMatchObject({
      "@commitlint/cli": "^21.3.0",
      "@commitlint/config-conventional": "^21.3.0",
    });
    expect(read(root, ".configra/commitlint.mjs")).toContain('extends: ["@commitlint/config-conventional"],');
    expect(read(root, ".configra/commitlint.mjs")).toContain('"header-max-length": [2, "always", 72],');
    expect(read(root, "commitlint.config.js")).toContain('import configra from "./.configra/commitlint.mjs";');
    expect(lefthook).toContain(
      'commit-msg:\n  commands:\n    commit-message:\n      run: npx --no -- commitlint --edit "{1}"\n',
    );
    expect(lefthook).not.toContain("commit-msg.mjs");
    expect(() => read(root, ".configra/scripts/commit-msg.mjs")).toThrow();
  });

  it("replaces the generated script on an update and is rejected with the other modes", async () => {
    const root = await init(["--project", "node", "--commit-messages", "conventional"]);

    expect(read(root, ".configra/scripts/commit-msg.mjs")).toContain("Managed by Configra");

    const update = await runJson(["update", "--add-tools", "commitlint"], root);

    expect(update.code, JSON.stringify(update.document.diagnostics)).toBe(0);
    expect(update.document.changes.find((change) => change.path === ".configra/scripts/commit-msg.mjs")?.action).toBe(
      "delete",
    );

    for (const mode of ["plain", "off"]) {
      const rejected = await runJson(["update", "--commit-messages", mode], root);

      expect(rejected.code).toBe(1);
      expect(codes(rejected.document)).toContain("SELECTION_COMMITLINT_NEEDS_CONVENTIONAL");
    }
  });

  it("reports a competing commitlint config", async () => {
    const root = tempProject({ ".commitlintrc.json": '{ "extends": ["@commitlint/config-angular"] }\n' });
    const { code, document } = await runJson(["init", "--project", "node", "--add-tools", "commitlint"], root);

    expect(code).toBe(2);
    expect(document.conflicts.map((conflict) => [conflict.id, conflict.kind])).toEqual([
      [".commitlintrc.json", "competing-config"],
    ]);
  });
});

describe("hook exclusions", () => {
  const staged = [
    "src/index.js",
    "src/style.css",
    "README.md",
    "build/bundle.js",
    "dist/bundle.css",
    "vendor/library/index.js",
    "node_modules/package/index.js",
    ".cache/report.md",
    "docs/api/reference.md",
    "src/library.min.js",
    "src/library.min.css",
    "legacy/old.js",
    "legacy/old.css",
  ];

  /**
   * Sets up a project that holds a file under each excluded path and a few outside them.
   */
  async function project(): Promise<string> {
    const root = tempProject(Object.fromEntries(staged.map((path) => [path, "\n"])));
    const config = join(root, "..", "selections.json");

    writeFileSync(
      config,
      JSON.stringify({
        version: 1,
        project: "node",
        languages: ["javascript", "css"],
        exclusions: { add: ["docs/api/"] },
      }),
    );

    const { code, document } = await runJson(["init", "--config", config], root);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);

    return root;
  }

  it("lists the exclusions once for each hook, and every command skips the files under them", async () => {
    const root = await project();
    const lefthook = read(root, "lefthook.yml");

    expect(lefthook).toContain(
      [
        "pre-commit:",
        "  parallel: true",
        "  exclude:",
        '    - "**/node_modules/**"',
        '    - "**/vendor/**"',
        '    - "**/build/**"',
        '    - "**/dist/**"',
        '    - "**/.configra/**"',
        '    - "**/.cache/**"',
        '    - "**/*.min.js"',
        '    - "**/*.min.css"',
        '    - "docs/api/**"',
        "  commands:",
        "    prettier:",
        "      run: npx --no -- prettier",
      ].join("\n"),
    );
    expect(lefthook.match(/exclude:/g)).toHaveLength(1);

    const seen = recordStagedRun(root, staged);

    expect(seen.get(".: prettier")).toEqual([
      "README.md",
      "legacy/old.css",
      "legacy/old.js",
      "src/index.js",
      "src/style.css",
    ]);
    expect(seen.get(".: markdownlint")).toEqual(["README.md"]);
    expect(seen.get(".: eslint")).toEqual(["legacy/old.js", "src/index.js"]);
    expect(seen.get(".: stylelint")).toEqual(["legacy/old.css", "src/style.css"]);
  });

  it("adds a command's exclude in lefthook-project.yml to the list, and replaces it with a hook's", async () => {
    const root = await project();

    writeFiles(root, {
      "lefthook-project.yml": 'pre-commit:\n  commands:\n    eslint:\n      exclude:\n        - "legacy/**"\n',
    });

    const added = recordStagedRun(root, staged);

    expect(added.get(".: eslint")).toEqual(["src/index.js"]);
    expect(added.get(".: stylelint")).toEqual(["legacy/old.css", "src/style.css"]);

    writeFiles(root, { "lefthook-project.yml": 'pre-commit:\n  exclude:\n    - "legacy/**"\n' });

    const replaced = recordStagedRun(root, staged);

    expect(replaced.get(".: eslint")).toEqual([
      "build/bundle.js",
      "node_modules/package/index.js",
      "src/index.js",
      "src/library.min.js",
      "vendor/library/index.js",
    ]);
    expect(replaced.get(".: stylelint")).toEqual(["dist/bundle.css", "src/library.min.css", "src/style.css"]);
  });
});
