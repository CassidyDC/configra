import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  exitCode,
  findPython,
  installHint,
  environments as defaultEnvironments,
} from "../../../src/components/tools/python/assets/python-tool.mjs";
import { environmentNames } from "../../../src/constants.js";
import {
  developmentRequirements,
  environmentPython,
  environmentVersions,
  findEnvironment,
  requirementLines,
  requirementName,
} from "../../../src/platform/package-managers/python.js";
import { memoryReader } from "../../../src/platform/project.js";
import { tempProject } from "../../helpers.js";

const repository = resolve("/repo");

/**
 * Finds the environment of a directory in a repository that holds the given environments.
 */
function found(directory: string, environments: string[], selected?: string, activated?: string): string | undefined {
  const files = Object.fromEntries(environments.map((path) => [`${path}/pyvenv.cfg`, ""]));
  const reader = memoryReader({ ".git/": "", [`${directory}/`]: "", ...files }, repository);

  return findEnvironment(resolve(repository, directory), selected, reader, activated);
}

describe("Python requirements", () => {
  it.each([
    ["ruff>=0.17", "ruff"],
    ["  Django_Stubs[compatible-mypy]~=6.1 ; python_version >= '3.11'", "django-stubs"],
    ["zope.interface", "zope-interface"],
    ["acme @ https://example.com/acme.whl", "acme"],
    ["-r requirements.txt", undefined],
    ["./packages/acme", undefined],
  ])("names the package of %s", (requirement, name) => {
    expect(requirementName(requirement)).toBe(name);
  });

  it("reads a requirements file without its comments, and keeps a URL's fragment", () => {
    const text = "# Tools\r\nruff==0.17.7  # pinned\r\n\r\nacme @ https://example.com/a.whl#sha256=ab\r\n";

    expect(requirementLines(text)).toEqual(["ruff==0.17.7", "acme @ https://example.com/a.whl#sha256=ab"]);
  });

  it("adds to the file the project compiles from before the compiled one", () => {
    const existing = new Set(["requirements/dev.txt", "requirements/dev.in"]);

    expect(developmentRequirements((path) => existing.has(path))).toBe("requirements/dev.in");
    expect(developmentRequirements(() => false)).toBe("requirements-dev.txt");
  });
});

describe("virtual environments", () => {
  it("finds the nearest one up to the repository's root, then the activated one", () => {
    const outside = resolve("/envs/shop");

    expect(found("services/api", [".venv", "services/api/venv"])).toBe("venv");
    expect(found("services/api", [".venv"])).toBe("../../.venv");
    expect(found("services/api", ["../.venv"])).toBeUndefined();
    expect(found(".", ["../envs/shop"], undefined, outside)?.replaceAll("\\", "/")).toBe(outside.replaceAll("\\", "/"));
    expect(found(".", [], undefined, outside)).toBeUndefined();
  });

  it("uses only the selected one when there is one", () => {
    expect(found(".", [".venv", "tools/env"], "tools/env")).toBe("tools/env");
    expect(found(".", [".venv"], "tools/env")).toBeUndefined();
  });

  it("names the interpreter each platform uses", () => {
    expect(environmentPython(".venv", "linux")).toBe(".venv/bin/python");
    expect(environmentPython(".venv", "win32")).toBe(".venv/Scripts/python.exe");
  });
});

describe("the generated Python runner", () => {
  it("looks for the same environments as Configra's install", () => {
    expect(defaultEnvironments).toEqual(environmentNames);
    expect(installHint).toContain("uv sync");
  });

  it("finds the interpreter in the directory, above it, and in the activated environment", () => {
    const root = tempProject({
      ".git/HEAD": "",
      "app/package.json": "{}",
      "app/venv/Scripts/python.exe": "",
      ".venv/bin/python": "",
      "active/bin/python": "",
    });
    const at = (...path: string[]) => resolve(root, ...path);
    const linux = { platform: "linux", activated: undefined } as const;

    expect(findPython(at("app"), { platform: "win32", activated: undefined })).toBe(at("app/venv/Scripts/python.exe"));
    expect(findPython(at("app"), linux)).toBe(at(".venv/bin/python"));

    const bare = tempProject({ ".git/HEAD": "" });

    expect(findPython(bare, { platform: "linux", activated: at("active") })).toBe(at("active/bin/python"));
    expect(findPython(bare, linux)).toBeUndefined();
  });

  it("passes mypy on a project without Python files, and reports every other failure", () => {
    const empty = "There are no .py[i] files in directory '.'\n";

    expect(exitCode("mypy", 2, empty)).toBe(0);
    expect(exitCode("mypy", 2, "mypy: error: Cannot find config file")).toBe(2);
    expect(exitCode("mypy", 1, "a.py:1: error: bad")).toBe(1);
    expect(exitCode("ruff", 2, empty)).toBe(2);
    expect(exitCode("ruff", null, "")).toBe(1);
  });
});

describe("the versions in a virtual environment", () => {
  const versions = (files: Record<string, string>) =>
    environmentVersions(
      join(repository, ".venv"),
      memoryReader(
        Object.fromEntries(Object.entries(files).map(([path, text]) => [`.venv/${path}`, text])),
        repository,
      ),
    );

  it("reads them from the files venv, virtualenv, and uv write", () => {
    const pip = { "lib/python3.13/site-packages/pip-25.2.dist-info/METADATA": "" };

    expect(versions({ "pyvenv.cfg": "home = /usr/bin\nversion = 3.13.7\n", ...pip })).toEqual({
      python: "3.13.7",
      pip: "25.2",
    });
    expect(versions({ "pyvenv.cfg": "virtualenv = 20.34.0\r\nversion_info = 3.12.3.final.0\r\n" })).toEqual({
      python: "3.12.3",
      pip: null,
    });
    expect(versions({ "pyvenv.cfg": "uv = 0.13.15\nversion_info = 3.12\n" }).python).toBe("3.12");
  });

  it("finds pip where Windows keeps it, and reports what isn't there as missing", () => {
    expect(versions({ "pyvenv.cfg": "", "Lib/site-packages/pip-24.0.dist-info/METADATA": "" })).toEqual({
      python: null,
      pip: "24.0",
    });
    expect(versions({ "lib/python3.13/site-packages/pip_tools-7.0.dist-info/METADATA": "" })).toEqual({
      python: null,
      pip: null,
    });
  });
});
