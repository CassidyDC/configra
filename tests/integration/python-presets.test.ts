/**
 * The Python and Django presets: who installs the tools, what Configra changes in the files that declare and
 * configure them, and how existing projects, virtual environments, and nested packages are set up.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { directoryRunner, runJson, runTerminal, tempProject, writeFiles } from "../helpers.js";

const uvProject = `# Billing
[project]
name = "billing"
version = "1.2.0"
requires-python = ">=3.12"
dependencies = ["httpx>=0.28"]

[dependency-groups]
dev = ["pytest>=9.0"] # Keep the test runner current

[tool.pytest.ini_options]
testpaths = ["tests"]
`;

const managePy = `import os

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "shop.settings")
`;

/** A Django project that pip installs, with its virtual environment. */
const pipProject = {
  "manage.py": managePy,
  "requirements.txt": "Django>=5.2\n",
};

const environment = (name: string) => ({
  [`${name}/pyvenv.cfg`]: "home = /usr/bin\ninclude-system-site-packages = false\nversion = 3.12.3\n",
  [`${name}/lib/python3.12/site-packages/pip-24.0.dist-info/METADATA`]: "Name: pip\n",
});

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Runs Configra and expects it to succeed.
 */
async function succeed(root: string, ...argv: string[]) {
  const { code, document } = await runJson(argv, root);

  expect(code, JSON.stringify([document.diagnostics, document.conflicts])).toBe(0);

  return document;
}

/**
 * Expects a further update to change nothing.
 */
async function expectSettled(root: string): Promise<void> {
  expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
}

/**
 * Returns the project's npm scripts.
 */
function scripts(root: string): Record<string, string> {
  return (JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> }).scripts;
}

/**
 * Returns the virtual environment each pip command installs into.
 */
function environments(calls: readonly string[]): string[] {
  return calls.flatMap((call) => {
    const python = /^\S+: (.+) -m pip install /.exec(call)?.[1];

    return python === undefined ? [] : [dirname(dirname(python))];
  });
}

const codes = (document: { diagnostics: Array<{ code: string }> }) => document.diagnostics.map(({ code }) => code);

describe("a Python project uv installs", () => {
  it("gets a minimal project for uv to lock, whose fields are the project's from then on", async () => {
    const root = tempProject({}, "My App");
    const document = await succeed(root, "init", "--project", "python");

    expect(document.selections).toMatchObject({ languages: ["python"], python: { installer: "uv" } });
    expect(document.selections?.tools).toContain("ruff");
    expect(document.selections?.tools).not.toContain("mypy");
    expect(document.dependencies.python.add).toEqual({ ruff: expect.stringMatching(/^>=/) as string });
    expect(read(root, "pyproject.toml")).toMatch(
      /^\[project\]\nname = "my-app"\nversion = "0\.1\.0"\nrequires-python = ">=3\.12"\n\n\[dependency-groups\]\ndev = \[\n? *"ruff>=[^"]+",?\n?\]\n$/,
    );
    expect(read(root, "ruff.toml")).toContain('\nextend = ".configra/ruff.toml"\n');
    expect(read(root, ".configra/ruff.toml")).toContain("line-length = 88");
    expect(scripts(root)).toMatchObject({ "lint:python": "node .configra/scripts/python-tool.mjs ruff check" });
    await expectSettled(root);

    writeFileSync(join(root, "pyproject.toml"), read(root, "pyproject.toml").replace('"0.1.0"', '"2.0.0"'));
    await expectSettled(root);
  });

  it("keeps the project's tables, comments, and packages, and leaves the file as it was without the tools", async () => {
    const root = tempProject({ "pyproject.toml": uvProject, "uv.lock": "version = 1\n" });

    await succeed(root, "init", "--project", "python", "--add-tools", "mypy");

    const changed = read(root, "pyproject.toml");
    const added = [.../"((?:ruff|mypy)[^"]*)"/g[Symbol.matchAll](changed)].map((match) => match[1]);

    expect(added).toEqual([expect.stringMatching(/^ruff>=/), expect.stringMatching(/^mypy>=/)]);
    expect(changed).toContain("# Keep the test runner current");
    expect(changed).toContain('[tool.pytest.ini_options]\ntestpaths = ["tests"]\n');
    await expectSettled(root);

    await succeed(root, "update", "--remove-tools", "ruff,mypy");
    expect(read(root, "pyproject.toml")).toBe(uvProject);
    expect(existsSync(join(root, ".configra/ruff.toml"))).toBe(false);
  });

  it("leaves a tool the project already declares to the project", async () => {
    const declared = uvProject.replace('["pytest>=9.0"]', '["pytest>=9.0", "Ruff==0.15.*"]');
    const root = tempProject({ "pyproject.toml": declared, "uv.lock": "version = 1\n" });
    const document = await succeed(root, "init", "--project", "python");

    expect(document.dependencies.python.add).toEqual({});
    expect(read(root, "pyproject.toml")).toBe(declared);
  });

  it("lets a version the project sets in another group or file decide", async () => {
    const groups = `${uvProject}\n[project.optional-dependencies]\ntypes = ["mypy==2.3.0"]\n`;
    const separate = groups.replace("[tool.pytest", 'lint = ["ruff==0.16.1"]\n\n[tool.pytest');
    const argv = ["init", "--project", "python", "--add-tools", "mypy"];
    const root = tempProject({ "pyproject.toml": separate, "uv.lock": "version = 1\n" });

    // uv locks every group together, so a range of Configra's own could leave it without a solution.
    await succeed(root, ...argv);
    expect(read(root, "pyproject.toml")).toContain('dev = ["pytest>=9.0", "ruff", "mypy"]');
    await expectSettled(root);

    const included = separate.replace('["pytest>=9.0"]', '["pytest>=9.0", { include-group = "lint" }]');
    const through = tempProject({ "pyproject.toml": included, "uv.lock": "version = 1\n" });

    expect((await succeed(through, ...argv)).dependencies.python.add).toEqual({ mypy: "" });

    const pip = tempProject({
      "requirements-dev.txt": "-r requirements/lint.txt\n",
      "requirements/lint.txt": "ruff==0.16.1\n",
    });

    const document = await succeed(pip, ...argv, "--python-installer", "pip");

    expect(Object.keys(document.dependencies.python.add)).toEqual(["mypy"]);
  });

  it("stops once for a list it can't edit in place", async () => {
    const inline = 'project = { name = "x", version = "1" }\ndependency-groups = { dev = ["pytest"] }\n';
    const root = tempProject({ "pyproject.toml": inline, "uv.lock": "version = 1\n" });
    const { code, document } = await runJson(["init", "--project", "python", "--add-tools", "mypy"], root);

    expect(code).toBe(1);
    expect(codes(document).filter((found) => found === "PLAN_SETTINGS_INVALID")).toHaveLength(1);
    expect(existsSync(join(root, ".configra"))).toBe(false);
  });

  it("extends the Ruff configuration the project has, and asks before it replaces its extend", async () => {
    const table = `${uvProject}\n[tool.ruff]\nline-length = 100\n`;
    const root = tempProject({ "pyproject.toml": table, "uv.lock": "version = 1\n" });

    await succeed(root, "init", "--project", "python");
    expect(read(root, "pyproject.toml")).toContain('[tool.ruff]\nline-length = 100\nextend = ".configra/ruff.toml"\n');
    expect(existsSync(join(root, "ruff.toml"))).toBe(false);

    const extended = tempProject({ "pyproject.toml": uvProject, ".ruff.toml": 'extend = "../ruff.toml"\n' });
    const { code, document } = await runJson(["init", "--project", "python", "--python-installer", "uv"], extended);

    expect(code).toBe(2);
    expect(document.conflicts).toMatchObject([{ path: ".ruff.toml" }]);
  });

  it("uses the mypy configuration the project has", async () => {
    const root = tempProject({
      "pyproject.toml": `${uvProject}\n[tool.mypy]\nfiles = ["src"]\n`,
      "uv.lock": "version = 1\n",
    });

    await succeed(root, "init", "--project", "python", "--add-tools", "mypy");
    expect(existsSync(join(root, "mypy.ini"))).toBe(false);
    expect(scripts(root)["lint:mypy"]).toBe("node .configra/scripts/python-tool.mjs mypy");
  });

  it("warns when the project supports a Python version mypy doesn't run on", async () => {
    const root = tempProject({
      "pyproject.toml": uvProject.replace(">=3.12", ">=3.9"),
      "uv.lock": "version = 1\n",
    });

    expect(codes(await succeed(root, "init", "--project", "python"))).not.toContain("PLAN_PYTHON_BELOW_MINIMUM");
    expect(codes(await succeed(root, "update", "--add-tools", "mypy"))).toContain("PLAN_PYTHON_BELOW_MINIMUM");
  });

  it("installs with uv sync, which leaves other packages and the project's own build alone", async () => {
    const root = tempProject({ "pyproject.toml": uvProject, "uv.lock": "version = 1\n" });
    const runner = directoryRunner(root);
    const { code, document } = await runJson(["init", "--project", "python", "--install"], root, runner);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(runner.calls).toEqual([
      expect.stringMatching(/^\.: npm install /),
      ".: uv sync --inexact --no-install-project",
    ]);
    expect(document.prerequisites).toContainEqual(expect.objectContaining({ name: "uv", status: "ok" }));
  });
});

describe("a Python project pip installs", () => {
  it("is configured without declarations until an installer is chosen, and an install stops before it writes", async () => {
    const root = tempProject(pipProject);
    const stopped = await runJson(["init", "--project", "django", "--install"], root);

    expect(stopped.code).not.toBe(0);
    expect(codes(stopped.document)).toContain("INSTALL_PYTHON_INSTALLER_UNSELECTED");
    expect(existsSync(join(root, ".configra"))).toBe(false);

    const document = await succeed(root, "init", "--project", "django");

    expect(codes(document)).toContain("PLAN_PYTHON_INSTALLER_UNSELECTED");
    expect(document.selections).not.toHaveProperty("python");
    expect(document.dependencies.python.add).toEqual({});
    expect(existsSync(join(root, "ruff.toml"))).toBe(true);
    expect(existsSync(join(root, "requirements-dev.txt"))).toBe(false);

    // A later run doesn't choose one either, even when the files that left it open are gone.
    expect(codes(await succeed(root, "update"))).toContain("PLAN_PYTHON_INSTALLER_UNSELECTED");
  });

  it("installs into the virtual environment the project has, and needs one", async () => {
    const root = tempProject(pipProject);
    const argv = ["init", "--project", "django", "--python-installer", "pip", "--install"];
    const missing = await runJson(argv, root);

    expect(missing.code).not.toBe(0);
    expect(codes(missing.document)).toContain("INSTALL_PYTHON_ENVIRONMENT_MISSING");
    expect(existsSync(join(root, ".configra"))).toBe(false);

    writeFiles(root, environment("venv"));

    const runner = directoryRunner(root);
    const { code, document } = await runJson(argv, root, runner);

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(environments(runner.calls)).toEqual([join(root, "venv")]);
    expect(runner.calls[1]).toContain(
      " -m pip install --disable-pip-version-check -r requirements.txt -r requirements-dev.txt",
    );
    expect(read(root, "requirements-dev.txt")).toMatch(/^ruff>=.+\n$/);
    expect(read(root, "requirements.txt")).toBe("Django>=5.2\n");
    await expectSettled(root);
  });

  it("adds to the development requirements the project has, and removes only its own lines", async () => {
    const own = "-r requirements.txt\npytest  # tests\n";
    const root = tempProject({ ...pipProject, "requirements-dev.txt": own });

    await succeed(root, "init", "--project", "django", "--python-installer", "pip", "--add-tools", "mypy");
    expect(read(root, "requirements-dev.txt")).toMatch(
      /^-r requirements\.txt\npytest {2}# tests\nruff>=.+\nmypy>=.+\ndjango-stubs\[compatible-mypy\]>=.+\n$/,
    );

    await succeed(root, "update", "--remove-tools", "ruff,mypy");
    expect(read(root, "requirements-dev.txt")).toBe(own);
  });

  it("saves a virtual environment with another name, and keeps every check out of it", async () => {
    const root = tempProject({ ...pipProject, ...environment("env") });

    const document = await succeed(root, "init", "--project", "django", "--python-environment", "env");

    expect(document.selections?.python).toEqual({ installer: "pip", environment: "env" });
    expect(read(root, ".configra/scripts/python-tool.mjs")).toContain('export const environments = ["env"];');
    expect(read(root, ".configra/ruff.toml")).toContain('"../env"');
    expect(read(root, ".gitignore")).toContain("/env/\n");
    expect(read(root, ".prettierignore")).toContain("/env/\n");

    const cleared = await succeed(root, "update", "--python-environment=");

    expect(cleared.selections?.python).toEqual({ installer: "pip" });

    const outside = await runJson(["update", "--python-environment", "../env"], root);

    expect(codes(outside.document)).toContain("SELECTION_INVALID_PYTHON_ENVIRONMENT");
  });
});

describe("the Django preset", () => {
  it("is suggested for a manage.py with settings, and runs Django's own checks with them", async () => {
    const root = tempProject({ ...pipProject, "package.json": '{ "private": true }\n' });
    const stopped = await runJson(["init"], root);

    expect(stopped.document.discovery?.project).toBe("django");

    await succeed(root, "init", "--project", "django", "--python-installer", "uv", "--add-tools", "mypy");
    expect(scripts(root)).toMatchObject({
      "lint:django": "node .configra/scripts/python-tool.mjs manage.py check",
      "lint:mypy": "node .configra/scripts/python-tool.mjs mypy .",
    });
    expect(read(root, "mypy.ini")).toContain(
      "plugins = mypy_django_plugin.main\n\n[mypy.plugins.django-stubs]\ndjango_settings_module = shop.settings\n",
    );
    expect(read(root, "lefthook.yml")).toContain("run: node .configra/scripts/python-tool.mjs manage.py check");
    await expectSettled(root);
  });

  it("leaves Django's checks out until the project has a manage.py, and finds one a level down", async () => {
    const root = tempProject();
    const document = await succeed(root, "init", "--project", "django");

    expect(codes(document)).toContain("SELECTION_TOOL_NOTHING_TO_CHECK");
    expect(scripts(root)).not.toHaveProperty("lint:django");

    writeFiles(root, { "site/manage.py": managePy });
    await succeed(root, "update", "--add-tools", "mypy");
    expect(read(root, "mypy.ini")).toContain("\nmypy_path = $MYPY_CONFIG_FILE_DIR/site\n");
    expect(scripts(root)["lint:django"]).toBe("node .configra/scripts/python-tool.mjs site/manage.py check");
  });

  it("rejects Django's checks and the WordPress standard where they don't fit", async () => {
    const tool = await runJson(["init", "--project", "python", "--add-tools", "django-check"], tempProject());
    const standard = await runJson(["init", "--project", "python", "--standard", "python=wordpress"], tempProject());

    expect(codes(tool.document)).toContain("SELECTION_TOOL_PRESET_UNSUPPORTED");
    expect(standard.document.diagnostics[0]).toMatchObject({
      code: "SELECTION_INVALID_STANDARD",
      message: "Python has only the community standard, not wordpress.",
    });
  });
});

describe("nested Python packages", () => {
  it("take their installer from their own files, then from the project, and keep it", async () => {
    const root = tempProject({
      "package.json": '{ "private": true }\n',
      "services/api/pyproject.toml": uvProject,
      "services/api/uv.lock": "version = 1\n",
      "services/shop/manage.py": managePy,
      "services/shop/requirements.txt": "Django>=5.2\n",
    });
    const document = await succeed(
      root,
      ...["init", "--project", "node", "--layout", "nested"],
      ...["--package", "services/api", "--package", "services/shop"],
    );

    expect(document.selections?.overrides).toEqual({
      "services/api": { project: "python", python: { installer: "uv" } },
      "services/shop": { project: "django" },
    });
    expect(read(root, "services/api/pyproject.toml")).toContain('"ruff>=');
    expect(read(root, "services/api/ruff.toml")).toContain('extend = ".configra/ruff.toml"');

    const warning = document.diagnostics.find(({ code }) => code === "PLAN_PYTHON_INSTALLER_UNSELECTED");

    expect(warning?.path).toBe("services/shop");
    expect(warning?.message).toContain("python.installer under overrides");
    await expectSettled(root);
  });

  it("share the project's environment and installer", async () => {
    const root = tempProject({
      ...pipProject,
      ...environment("env"),
      "jobs/pyproject.toml": '[project]\nname = "jobs"\nversion = "0.1.0"\ndependencies = ["httpx"]\n',
    });
    const argv = ["init", "--project", "django", "--layout", "nested", "--package", "jobs"];
    const runner = directoryRunner(root);
    const { code, document } = await runJson(
      [...argv, "--python-environment", "env", "--add-tools", "github-actions", "--install"],
      root,
      runner,
    );

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(document.selections?.overrides).toMatchObject({ jobs: { python: { installer: "pip" } } });
    expect(environments(runner.calls)).toEqual([join(root, "env"), join(root, "env")]);
    expect(runner.calls.at(-1)).toMatch(/^jobs: .* -r requirements-dev\.txt$/);
    expect(read(root, "jobs/.configra/scripts/python-tool.mjs")).toContain('environments = ["../env"]');

    const workflow = read(root, ".github/workflows/quality.yml");

    expect(workflow).toContain("      - run: python -m venv env\n");
    expect(workflow.match(/python -m venv/g)).toHaveLength(1);
    expect(workflow).toContain("run: ../env/bin/python -m pip install -e . -r requirements-dev.txt\n");
  });
});

describe("the generated workflow for Python", () => {
  it("installs what uv.lock records", async () => {
    const root = tempProject({ "pyproject.toml": uvProject, "uv.lock": "version = 1\n" });

    await succeed(root, "init", "--project", "python", "--add-tools", "github-actions");

    const workflow = read(root, ".github/workflows/quality.yml");

    expect(workflow).toMatch(/- uses: astral-sh\/setup-uv@[0-9a-f]{40} # v/);
    expect(workflow).toContain("- run: uv sync --inexact --no-install-project --locked\n");
    expect(workflow).not.toContain("setup-python");
  });

  it("creates the environment for pip, on a Python version the tools run on", async () => {
    const root = tempProject({ ...pipProject, ".python-version": "3.13.2\n" });

    await succeed(root, "init", "--project", "django", "--python-installer", "pip", "--add-tools", "github-actions");

    const workflow = read(root, ".github/workflows/quality.yml");

    expect(workflow).toContain('          python-version: "3.13"\n      - run: python -m venv .venv\n');
    expect(workflow).toContain(".venv/bin/python -m pip install -r requirements.txt -r requirements-dev.txt\n");
  });

  it("says that the Python checks need an installer", async () => {
    const root = tempProject(pipProject);
    const document = await succeed(root, "init", "--project", "django", "--add-tools", "github-actions");
    const warning = document.diagnostics.find(({ code }) => code === "PLAN_PYTHON_INSTALLER_UNSELECTED");

    expect(warning?.message).toContain("the generated workflow");
    expect(read(root, ".github/workflows/quality.yml")).not.toContain("setup-python");
  });
});

describe("the wizard's Python installer step", () => {
  it("isn't asked when the project's files settle the installer, and no standard is either", async () => {
    const root = tempProject({ "pyproject.toml": uvProject, "uv.lock": "version = 1\n" });
    const { code, asked } = await runTerminal(["init"], root, ["python", "defaults", "generate"]);

    expect(code).toBe(0);
    expect(asked.some((message) => message.includes("installs this project's Python packages"))).toBe(false);
    expect(read(root, ".configra/config.json")).toContain('"installer": "uv"');
  });

  it("asks for the installer and the environment, and can change them after an error", async () => {
    const root = tempProject({ ...pipProject, ...environment("tools/env") });
    const { code, asked, notes } = await runTerminal(["init"], root, [
      ...["django", "defaults", "pip", ""],
      ...["install", "python", "pip", "tools/env"],
      "generate",
    ]);

    expect(code, notes.join("\n")).toBe(0);
    expect(asked.filter((message) => message === "What installs this project's Python packages?")).toHaveLength(2);
    expect(asked.some((message) => message.includes("has no virtual environment"))).toBe(true);
    expect(JSON.parse(read(root, ".configra/config.json"))).toMatchObject({
      python: { installer: "pip", environment: "tools/env" },
    });
  });

  it("can leave the installer open", async () => {
    const root = tempProject(pipProject);

    await runTerminal(["init"], root, ["django", "defaults", "later", "generate"]);
    expect(read(root, ".configra/config.json")).not.toContain("installer");
    expect(existsSync(join(root, "requirements-dev.txt"))).toBe(false);
  });
});
