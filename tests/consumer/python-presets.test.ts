/**
 * Clean consumer installs for the Python and Django presets: a uv project with a lockfile, a fresh project,
 * a Django project in a virtual environment that pip fills, and a Python package nested in a Node.js project.
 * These tests install from the npm registry and PyPI, so they need network access, Python, and uv. Run them
 * with `npm run test:consumer`.
 */

import spawn from "cross-spawn";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { environmentPython } from "../../src/platform/package-managers/python.js";
import { tempProject, writeFiles } from "../helpers.js";
import { configra, exec, expectFailures, expectPass, expectScriptsPass } from "./commands.js";

// The Windows installer names the interpreter `python`, and its `python3` opens the Microsoft Store.
const python = process.platform === "win32" ? "python" : "python3";
const hasPython = spawn.sync(python, ["--version"]).status === 0;
const hasUv = spawn.sync("uv", ["--version"]).status === 0;

// CI sets CONFIGRA_EXPECT_PROGRAMS so a missing program fails instead of skipping the tests.
const skip = !(hasPython && hasUv) && process.env.CONFIGRA_EXPECT_PROGRAMS !== "1";

const project = `# The billing service
[project]
name = "billing"
version = "1.2.0"
requires-python = ">=3.11"
dependencies = ["packaging>=24"]

[dependency-groups]
dev = ["iniconfig==2.0.0"] # Pinned on purpose

[tool.billing]
currency = "USD"
`;

const invoice = `"""Invoices."""

from packaging.version import Version


def total(amount: int, version: Version) -> int:
    return amount * version.major
`;

/** Files each check reports, by the script that finds the problem. */
const failures: Array<[script: string, path: string, content: string, text: string]> = [
  ["lint:python", "src/unused.py", "import os\n", "F401"],
  ["lint:python", "src/sorted.py", "import sys\nimport os\n\nprint(sys, os)\n", "I001"],
  ["format:check", "src/quotes.py", "name = 'one'\n", "quotes.py"],
  ["lint:mypy", "src/typed.py", 'count: int = "one"\n', "Incompatible types in assignment"],
];

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Replaces text in a project file.
 */
function edit(root: string, path: string, from: string, to: string): void {
  expect(read(root, path)).toContain(from);
  writeFileSync(join(root, path), read(root, path).replace(from, to));
}

describe.skipIf(skip)("Python preset consumer installs", () => {
  it("checks a project uv already locks, and keeps its tables, comments, and locked versions", async () => {
    const root = tempProject({
      "pyproject.toml": project,
      "src/invoice.py": invoice,
      "build/generated.py": "import os\n",
      ".gitignore": ".venv/\n",
    });

    expectPass(root, "uv", "sync", "--no-install-project");
    expectPass(root, "git", "init", "--initial-branch=main");
    expectPass(root, "git", "config", "user.email", "test@example.com");
    expectPass(root, "git", "config", "user.name", "Test");

    await configra(
      root,
      ...["init", "--project", "python", "--add-tools", "mypy", "--on-conflict", "replace"],
      ...["--install", "--install-hooks"],
    );

    const manifest = read(root, "pyproject.toml");

    expect(manifest).toContain("# The billing service\n[project]\n");
    expect(manifest).toContain("# Pinned on purpose");
    expect(manifest).toContain('[tool.billing]\ncurrency = "USD"\n');
    expect(read(root, "uv.lock")).toMatch(/name = "iniconfig"\nversion = "2.0.0"/);
    expect(read(root, "uv.lock")).toContain('name = "mypy"');

    // The generated workflow installs exactly what the lockfile records.
    expectPass(root, "uv", "sync", "--inexact", "--no-install-project", "--locked");
    expectScriptsPass(root);
    expectFailures(root, failures);

    writeFiles(root, { "src/unused.py": "import os\n" });
    expectPass(root, "npm", "run", "lint:fix");
    expect(read(root, "src/unused.py")).toBe("");

    // The staged check runs in the hook, on the staged files alone.
    writeFiles(root, { "src/unused.py": "import os\n", "src/other.py": "name = 'one'\n" });
    expectPass(root, "git", "add", "src/unused.py");

    const rejected = exec(root, "git", "commit", "-m", "Add a module");

    expect(rejected.status, rejected.output).not.toBe(0);
    expect(rejected.output).toContain("F401");
    expect(rejected.output).not.toContain("other.py");

    writeFiles(root, { "src/unused.py": "", "src/other.py": "" });
    expectPass(root, "git", "add", "--all");
    expectPass(root, "git", "commit", "-m", "Add a module");

    await configra(root, "update", "--dry-run", "--exit-code");
  });

  it("sets up an empty project with uv, whose checks pass before it has any code", async () => {
    const root = tempProject({}, "New Service");

    await configra(root, "init", "--project", "python", "--add-tools", "mypy", "--install");
    expect(existsSync(join(root, "uv.lock"))).toBe(true);
    expectScriptsPass(root);

    expectFailures(root, failures);
    await configra(root, "update", "--dry-run", "--exit-code");
  });

  it("gives a Python package in a Node.js project its own tools, and runs them from the root", async () => {
    const root = tempProject({
      "package.json": '{\n  "name": "shop",\n  "private": true,\n  "type": "module"\n}\n',
      "services/billing/pyproject.toml": project,
      "services/billing/src/invoice.py": invoice,
    });
    const service = join(root, "services/billing");

    expectPass(service, "uv", "lock");
    await configra(
      root,
      ...["init", "--project", "node", "--languages", "javascript", "--layout", "nested"],
      ...["--package", "services/billing", "--install"],
    );
    expect(existsSync(join(service, ".venv"))).toBe(true);
    expectScriptsPass(root);

    writeFiles(service, { "src/unused.py": "import os\n" });

    const result = exec(root, "npm", "run", "lint");

    expect(result.status, result.output).not.toBe(0);
    expect(result.output).toContain("F401");
  });
});

describe.skipIf(skip)("Django preset consumer install", () => {
  it("checks a new project in an existing virtual environment, with and without mypy", async () => {
    const root = tempProject({ "requirements.txt": "Django>=5.2\n" });
    const environment = join(root, environmentPython("env"));

    expectPass(root, python, "-m", "venv", "env");
    expectPass(root, environment, "-m", "pip", "install", "--disable-pip-version-check", "-r", "requirements.txt");
    mkdirSync(join(root, "site"));
    expectPass(root, environment, "-m", "django", "startproject", "shop", "site");

    await configra(root, "init", "--project", "django", "--python-environment", "env", "--install");
    expect(read(root, "requirements.txt")).toBe("Django>=5.2\n");
    expect(read(root, "requirements-dev.txt")).toMatch(/^ruff>=.+\n$/);

    // Formatting belongs to the project's own files, which Configra leaves as they are.
    expectPass(root, "npm", "run", "format");
    expectScriptsPass(root);

    // Django's checks import the project's settings and apps.
    const settings = read(root, "site/shop/settings.py");

    edit(root, "site/shop/settings.py", '"django.contrib.admin",', '"django.contrib.admin",\n    "shop.missing",');

    const broken = exec(root, "npm", "run", "lint:django");

    expect(broken.status, broken.output).not.toBe(0);
    expect(broken.output).toContain("shop.missing");
    writeFileSync(join(root, "site/shop/settings.py"), settings);

    await configra(root, "update", "--add-tools", "mypy", "--install");
    expect(read(root, "requirements-dev.txt")).toMatch(/^ruff>=.+\nmypy>=.+\ndjango-stubs\[compatible-mypy\]>=.+\n$/);

    // Django's template leaves this setting without a type, which is mypy's only finding in it.
    const first = exec(root, "npm", "run", "lint:mypy");

    expect(first.output).toContain("Found 1 error");
    edit(root, "site/shop/settings.py", "ALLOWED_HOSTS = []", "ALLOWED_HOSTS: list[str] = []");
    expectScriptsPass(root);

    // The stubs know the model's attributes, so mypy reports one that doesn't exist.
    expectFailures(root, [
      [
        "lint:mypy",
        "site/shop/reader.py",
        "from django.contrib.auth.models import User\n\n\ndef read(user: User) -> str:\n    return user.nope\n",
        'has no attribute "nope"',
      ],
      ["format:check", "site/shop/quotes.py", "name = 'one'\n", "quotes.py"],
    ]);

    await configra(root, "update", "--dry-run", "--exit-code");
  });
});
