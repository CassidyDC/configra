import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseCliArgs, type ParsedArgs } from "../../src/cli/args.js";
import { planWorkflow } from "../../src/generator/workflow.js";
import { buildDocument } from "../../src/cli/output/document.js";
import { createStyle, renderText } from "../../src/cli/output/text.js";
import { readVersion } from "../../src/cli/version.js";
import { fakeRunner, fixtureDocument, runJson, tempProject, writeFiles } from "../helpers.js";

const examplesRoot = fileURLToPath(new URL("../../examples/", import.meta.url));
const update = process.env.UPDATE_EXAMPLES === "1";

/**
 * Representative selections. Each example's output is the plan for a fresh project that holds only the
 * example's seed files, which aren't part of the output.
 */
const examples: Array<{
  name: string;
  description: string;
  selections: Record<string, unknown>;
  files?: Record<string, string>;
}> = [
  { name: "node", description: "The node preset defaults.", selections: { version: 1, project: "node" } },
  {
    name: "node-typescript-react",
    description: "TypeScript and React with the community standard and Conventional Commits.",
    selections: {
      version: 1,
      project: "node",
      languages: ["typescript"],
      ui: ["react"],
      commitMessages: "conventional",
    },
  },
  {
    name: "node-vue-typescript",
    description:
      "TypeScript, SCSS, and Vue with the opt-in tools: the type check with vue-tsc, Stylelint for SCSS, commitlint, and VS Code.",
    selections: {
      version: 1,
      project: "node",
      languages: ["typescript", "scss"],
      ui: ["vue"],
      tools: [
        "editorconfig",
        "gitignore",
        "gitattributes",
        "prettier",
        "markdownlint",
        "eslint",
        "tsc",
        "stylelint-scss",
        "lefthook",
        "commitlint",
        "vscode",
      ],
    },
    files: {
      "src/App.vue":
        '<script setup lang="ts">\nconst title: string = "Hello";\n</script>\n\n<template>\n  <h1>{{ title }}</h1>\n</template>\n',
      "src/main.scss": "$accent: #336699;\n\nh1 {\n  color: $accent;\n}\n",
    },
  },
  {
    name: "node-php-compatibility",
    description:
      "PHP with the community standard and the opt-in PHP compatibility check, against a minimum of PHP 8.1, with a GitHub Actions workflow checked by actionlint, and an AGENTS.md guide.",
    selections: {
      version: 1,
      project: "node",
      languages: ["php"],
      php: { targetVersion: "8.1" },
      tools: [
        "editorconfig",
        "gitignore",
        "gitattributes",
        "prettier",
        "markdownlint",
        "php-lint",
        "phpcs",
        "php-compatibility",
        "phpstan",
        "actionlint",
        "lefthook",
        "github-actions",
        "agents-md",
      ],
    },
    files: { "src/Invoice.php": "<?php\n\ndeclare(strict_types=1);\n" },
  },
  {
    name: "web-frontend",
    description:
      "A React app in TypeScript and SCSS with the opt-in type check, Vite build, and GitHub Actions workflow.",
    selections: {
      version: 1,
      project: "web-frontend",
      languages: ["typescript", "css", "scss"],
      ui: ["react"],
      tools: [
        "editorconfig",
        "gitignore",
        "gitattributes",
        "prettier",
        "markdownlint",
        "eslint",
        "tsc",
        "stylelint",
        "vite",
        "lefthook",
        "github-actions",
      ],
    },
  },
  {
    name: "wordpress-plugin-builds",
    description:
      "A plugin whose blocks build with @wordpress/scripts and whose frontend assets build with Vite, with the GitHub Actions workflow and AGENTS.md.",
    selections: {
      version: 1,
      project: "wordpress-plugin",
      tools: [
        "editorconfig",
        "gitignore",
        "prettier",
        "eslint",
        "stylelint",
        "phpcs",
        "wp-scripts",
        "vite",
        "github-actions",
        "agents-md",
      ],
    },
    files: {
      "acme.php": "<?php\n/**\n * Plugin Name: Acme\n * Requires at least: 6.5\n * Text Domain: acme\n */\n",
    },
  },
  {
    name: "nextjs",
    description: "A Next.js application in TypeScript, linted with Next.js's own config and keeping its commands.",
    selections: { version: 1, project: "nextjs", languages: ["typescript"] },
    files: {
      "package.json":
        '{\n  "name": "shop",\n  "private": true,\n  "scripts": {\n    "dev": "next dev",\n    "build": "next build",\n    "start": "next start"\n  },\n  "dependencies": {\n    "next": "16.5.1",\n    "react": "19.3.1",\n    "react-dom": "19.3.1"\n  }\n}\n',
    },
  },
  {
    name: "php",
    description: "A Composer package with the community standard, whose composer.json sets the PHP target.",
    selections: { version: 1, project: "php" },
    files: {
      "composer.json":
        '{\n    "name": "example/billing",\n    "require": {\n        "php": "^8.2"\n    },\n    "scripts": {\n        "test": "phpunit"\n    }\n}\n',
      "src/Invoice.php": "<?php\n\ndeclare(strict_types=1);\n",
    },
  },
  {
    name: "laravel",
    description: "A Laravel application with the opt-in PHPStan, which loads Larastan, and a GitHub Actions workflow.",
    selections: {
      version: 1,
      project: "laravel",
      tools: [
        "editorconfig",
        "gitignore",
        "gitattributes",
        "prettier",
        "markdownlint",
        "php-lint",
        "pint",
        "phpstan",
        "lefthook",
        "github-actions",
      ],
    },
    files: {
      artisan: "#!/usr/bin/env php\n<?php\n",
      "composer.json":
        '{\n    "name": "example/shop",\n    "require": {\n        "php": "^8.3",\n        "laravel/framework": "^13.17"\n    },\n    "require-dev": {\n        "laravel/pint": "^1.27"\n    },\n    "scripts": {\n        "test": "@php artisan test"\n    }\n}\n',
      "package.json":
        '{\n    "private": true,\n    "type": "module",\n    "scripts": {\n        "build": "vite build"\n    }\n}\n',
      "vite.config.js":
        "import laravel from 'laravel-vite-plugin';\nimport { defineConfig } from 'vite';\n\nexport default defineConfig({\n    plugins: [laravel({ input: ['resources/js/app.js'] })],\n});\n",
    },
  },
  {
    name: "python",
    description:
      "A Python package that uv installs, with the opt-in mypy, VS Code, GitHub Actions workflow, and AGENTS.md guide.",
    selections: {
      version: 1,
      project: "python",
      tools: [
        "editorconfig",
        "gitignore",
        "gitattributes",
        "prettier",
        "markdownlint",
        "ruff",
        "mypy",
        "lefthook",
        "vscode",
        "github-actions",
        "agents-md",
      ],
    },
    files: {
      "pyproject.toml":
        '[project]\nname = "billing"\nversion = "1.2.0"\nrequires-python = ">=3.13"\ndependencies = [\n    "httpx>=0.28",\n]\n\n[dependency-groups]\ndev = [\n    "pytest>=9.0", # The test runner\n]\n\n# The package is in src/billing.\n[build-system]\nrequires = ["uv_build>=0.9,<1"]\nbuild-backend = "uv_build"\n',
      "src/billing/__init__.py": "",
    },
  },
  {
    name: "django",
    description:
      "A Django project that pip installs, with the opt-in mypy, which loads django-stubs, and a GitHub Actions workflow.",
    selections: {
      version: 1,
      project: "django",
      python: { installer: "pip" },
      tools: [
        "editorconfig",
        "gitignore",
        "gitattributes",
        "prettier",
        "markdownlint",
        "ruff",
        "mypy",
        "django-check",
        "lefthook",
        "github-actions",
      ],
    },
    files: {
      "manage.py":
        '#!/usr/bin/env python\nimport os\nimport sys\n\nif __name__ == "__main__":\n    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "shop.settings")\n\n    from django.core.management import execute_from_command_line\n\n    execute_from_command_line(sys.argv)\n',
      "shop/settings.py": 'SECRET_KEY = "development"\n',
      "requirements.txt": "Django~=6.0\n",
    },
  },
  {
    name: "go",
    description: "A Go module with the opt-in go vet and GitHub Actions workflow.",
    selections: {
      version: 1,
      project: "go",
      tools: [
        "editorconfig",
        "gitignore",
        "gitattributes",
        "prettier",
        "markdownlint",
        "gofmt",
        "go-vet",
        "lefthook",
        "github-actions",
      ],
    },
    files: { "go.mod": "module example.com/inventory\n\ngo 1.26\n" },
  },
  {
    name: "tauri",
    description:
      "A Tauri app in TypeScript and React whose Rust code is in src-tauri, with the opt-in Clippy, VS Code settings, and GitHub Actions workflow.",
    selections: {
      version: 1,
      project: "tauri",
      languages: ["typescript", "css", "rust"],
      ui: ["react"],
      tools: [
        "editorconfig",
        "gitignore",
        "gitattributes",
        "prettier",
        "markdownlint",
        "eslint",
        "stylelint",
        "rustfmt",
        "clippy",
        "lefthook",
        "vscode",
        "github-actions",
      ],
    },
    files: {
      "src-tauri/tauri.conf.json":
        '{ "build": { "beforeBuildCommand": "npm run build", "devUrl": "http://localhost:1420", "frontendDist": "../dist" } }\n',
      "src-tauri/Cargo.toml": '[package]\nname = "notes"\nversion = "0.1.0"\nedition = "2024"\n',
    },
  },
  {
    name: "wails",
    description:
      "A Wails app whose Go module is at the root and whose React frontend has its own tooling, with the opt-in go vet, GitHub Actions workflow, and AGENTS.md.",
    selections: {
      version: 1,
      project: "wails",
      tools: [
        "editorconfig",
        "gitignore",
        "gitattributes",
        "prettier",
        "markdownlint",
        "gofmt",
        "go-vet",
        "lefthook",
        "github-actions",
        "agents-md",
      ],
    },
    files: {
      "go.mod": "module notes\n\ngo 1.26\n\nrequire github.com/wailsapp/wails/v2 v2.17.1\n",
      "wails.json": '{ "name": "notes" }\n',
      "frontend/package.json":
        '{\n  "name": "frontend",\n  "private": true,\n  "type": "module",\n  "dependencies": {\n    "react": "^19.3.1"\n  }\n}\n',
      "frontend/src/main.tsx": "export {};\n",
    },
  },
  {
    name: "node-file-linters",
    description:
      "A Node.js project with the opt-in linters for shell scripts, SQL, Dockerfiles, PowerShell, TOML, and spelling, VS Code settings, and the GitHub Actions workflow that installs their programs.",
    selections: {
      version: 1,
      project: "node",
      tools: [
        "editorconfig",
        "gitignore",
        "gitattributes",
        "prettier",
        "markdownlint",
        "eslint",
        "shellcheck",
        "shfmt",
        "sqlfluff",
        "hadolint",
        "psscriptanalyzer",
        "tombi",
        "cspell",
        "lefthook",
        "vscode",
        "github-actions",
      ],
      sql: { dialect: "postgres" },
    },
  },
  {
    name: "macos-app",
    description:
      "A macOS app in an Xcode project, with the opt-in SwiftLint, Xcode build, VS Code settings, and GitHub Actions workflow, which runs on macOS.",
    selections: {
      version: 1,
      project: "macos-app",
      tools: [
        "editorconfig",
        "gitignore",
        "gitattributes",
        "prettier",
        "markdownlint",
        "swift-format",
        "swiftlint",
        "xcodebuild",
        "lefthook",
        "vscode",
        "github-actions",
      ],
    },
    files: {
      "Notes.xcodeproj/project.pbxproj": "SDKROOT = macosx;\n",
      "Notes.xcodeproj/xcshareddata/xcschemes/Notes.xcscheme": "<Scheme/>\n",
      "Notes/NotesApp.swift": "",
    },
  },
  {
    name: "node-wordpress-javascript",
    description: "JavaScript with the WordPress standard and WordPress formatting.",
    selections: { version: 1, project: "node", standards: { javascript: "wordpress" } },
  },
  {
    name: "node-nested",
    description:
      "A Node.js project in the nested layout: an app with TypeScript and React, a library with a tool directory inside it, and a PHP service, each with its own tooling.",
    selections: {
      version: 1,
      project: "node",
      layout: "nested",
      packages: ["apps/web", "packages/api", "packages/api/tools/gen", "services/billing"],
      overrides: {
        "apps/web": { languages: ["typescript", "css"], ui: ["react"] },
        "packages/api": { formatting: { lineWidth: 100 } },
        "services/billing": { languages: ["php"], php: { targetVersion: "8.3" } },
      },
    },
    files: {
      "index.js": "export const root = 1;\n",
      "apps/web/package.json": '{\n  "name": "web",\n  "private": true,\n  "type": "module"\n}\n',
      "apps/web/src/title.tsx": "export function Title() {\n  return <h1>Hello</h1>;\n}\n",
      "packages/api/src/index.js": "export const api = 1;\n",
      "packages/api/tools/gen/index.js": "export const gen = 1;\n",
      "services/billing/src/Invoice.php": "<?php\n\ndeclare(strict_types=1);\n",
    },
  },
  {
    name: "node-workspaces",
    description:
      "An npm workspace root in the nested layout: two workspaces selected by their registered names, which npm installs from the root, beside one the root checks.",
    selections: {
      version: 1,
      project: "node",
      layout: "nested",
      packages: ["@example/api", "@example/web"],
      overrides: { "@example/web": { languages: ["typescript"], ui: ["react"] } },
    },
    files: {
      "package.json":
        '{\n  "name": "example",\n  "private": true,\n  "type": "module",\n  "workspaces": [\n    "packages/*"\n  ]\n}\n',
      "packages/api/package.json": '{\n  "name": "@example/api",\n  "type": "module"\n}\n',
      "packages/api/index.js": "export const api = 1;\n",
      "packages/web/package.json": '{\n  "name": "@example/web",\n  "type": "module"\n}\n',
      "packages/web/title.tsx": "export function Title() {\n  return <h1>Hello</h1>;\n}\n",
      "packages/shared/package.json": '{\n  "name": "@example/shared",\n  "type": "module"\n}\n',
    },
  },
  {
    name: "wordpress-site",
    description: "A full WordPress site that checks one plugin and one theme beside an unselected plugin.",
    selections: {
      version: 1,
      project: "wordpress-site",
      packages: ["wp-content/plugins/example", "wp-content/themes/example"],
    },
    files: {
      "wp-config.php": "<?php\n",
      "wp-content/plugins/example/example.php":
        "<?php\n/**\n * Plugin Name: Example\n * Requires PHP: 8.1\n * Requires at least: 6.6\n * Text Domain: example\n */\n",
      "wp-content/plugins/unselected/unselected.php": "<?php\n/**\n * Plugin Name: Unselected\n */\n",
      "wp-content/themes/example/style.css": "/*\nTheme Name: Example\nRequires PHP: 8.1\nText Domain: example\n*/\n",
    },
  },
  {
    name: "wordpress-site-nested",
    description:
      "A WordPress site in the nested layout: a plugin with community JavaScript rules and a theme, each with its own tooling.",
    selections: {
      version: 1,
      project: "wordpress-site",
      layout: "nested",
      packages: ["wp-content/plugins/example", "wp-content/themes/example"],
      overrides: { "wp-content/plugins/example": { standards: { javascript: "community" } } },
    },
    files: {
      "wp-config.php": "<?php\n",
      "wp-content/plugins/example/example.php":
        "<?php\n/**\n * Plugin Name: Example\n * Requires PHP: 8.1\n * Requires at least: 6.6\n * Text Domain: example\n */\n",
      "wp-content/plugins/unselected/unselected.php": "<?php\n/**\n * Plugin Name: Unselected\n */\n",
      "wp-content/themes/example/style.css":
        "/*\nTheme Name: Example\nRequires PHP: 7.4\nText Domain: example-theme\n*/\n",
    },
  },
  {
    name: "wordpress-plugin",
    description: "A plugin in its own repository, with its text domain and prefix saved under the path `.`.",
    selections: {
      version: 1,
      project: "wordpress-plugin",
      wordpress: { packages: { ".": { textDomain: "example", prefix: "example" } } },
    },
    files: {
      "example.php":
        "<?php\n/**\n * Plugin Name: Example\n * Requires PHP: 8.1\n * Requires at least: 6.6\n * Text Domain: example\n */\n",
    },
  },
  {
    name: "wordpress-theme",
    description: "A theme in its own repository, with its text domain and prefix saved under the path `.`.",
    selections: {
      version: 1,
      project: "wordpress-theme",
      wordpress: { packages: { ".": { textDomain: "example", prefix: "example" } } },
    },
    files: {
      "style.css": "/*\nTheme Name: Example\nRequires PHP: 8.1\nRequires at least: 6.6\nText Domain: example\n*/\n",
      "functions.php": "<?php\n",
    },
  },
];

/**
 * Renders one example's files: its selections, its generated files, and its JSON plan.
 */
function renderExample(example: (typeof examples)[number]): Map<string, string> {
  const caller = tempProject({ "selections.json": `${JSON.stringify(example.selections, null, 2)}\n` });
  const target = join(caller, "project");

  mkdirSync(target);
  writeFiles(target, example.files ?? {});

  const parsed = parseCliArgs(["init", "--dry-run", "--config", "selections.json", "--cwd", "project"]);
  const result = planWorkflow("init", parsed.args as ParsedArgs, {
    cwd: caller,
    version: readVersion(),
    runner: fakeRunner,
    interactive: false,
  });
  const files = new Map<string, string>();
  const document = fixtureDocument(buildDocument(result));

  files.set("selections.json", `${JSON.stringify(example.selections, null, 2)}\n`);
  files.set("plan.json", `${JSON.stringify(document, null, 2)}\n`);
  files.set("preview.txt", renderText(document, createStyle(false), "project"));

  for (const write of result.plan?.writes ?? []) {
    if (write.content !== null) {
      files.set(`output/${write.path}`, write.content);
    }
  }

  return files;
}

/**
 * Lists the files under a directory as POSIX relative paths.
 */
function listFiles(root: string): string[] {
  try {
    return readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) =>
        join(entry.parentPath, entry.name)
          .slice(root.length + 1)
          .split("\\")
          .join("/"),
      )
      .sort();
  } catch {
    return [];
  }
}

describe("published examples", () => {
  it.each(examples)("$name matches the generated output", (example) => {
    const directory = join(examplesRoot, example.name);
    const expected = renderExample(example);

    if (update) {
      rmSync(directory, { recursive: true, force: true });

      for (const [path, content] of expected) {
        mkdirSync(dirname(join(directory, path)), { recursive: true });
        writeFileSync(join(directory, path), content);
      }
    }

    expect(listFiles(directory)).toEqual([...expected.keys()].sort());

    for (const [path, content] of expected) {
      expect(
        readFileSync(join(directory, path), "utf8"),
        `${example.name}/${path} is out of date; run npm run examples:update`,
      ).toBe(content);
    }
  });

  it.each(examples)("$name plans no changes on a second run after apply", async (example) => {
    const root = tempProject(example.files ?? {});

    for (const [path, content] of renderExample(example)) {
      if (path.startsWith("output/")) {
        writeFiles(root, { [path.slice("output/".length)]: content });
      }
    }

    const second = await runJson(["update", "--dry-run"], root);

    expect(second.document.changes).toEqual([]);
    expect(second.document.conflicts).toEqual([]);
    expect(second.document.status).toBe("ok");
  });
});
