/**
 * The generated helpers for programs npm doesn't provide: which files gofmt, the Swift tools, and the file linters
 * get, how their results become an exit code, and where Cargo runs.
 */

import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cargo } from "../../src/components/tools/assets/cargo.mjs";
import { batches, collectFiles, isExcluded, pathArguments } from "../../src/components/tools/assets/files.mjs";
import { gofmt, isGoFile } from "../../src/components/tools/assets/gofmt.mjs";
import { covers, isDockerfile, runLinter } from "../../src/components/tools/assets/linters.mjs";
import { runSwift } from "../../src/components/tools/assets/swift.mjs";
import { isExcluded as isExcludedPhp } from "../../src/components/tools/php/assets/php-lint.mjs";
import { tempProject } from "../helpers.js";

const isWindows = process.platform === "win32";

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * Collects what a helper writes to a stream.
 */
function captured(stream: "stdout" | "stderr"): string[] {
  const written: string[] = [];

  vi.spyOn(process[stream], "write").mockImplementation((text) => {
    written.push(String(text));

    return true;
  });

  return written;
}

describe("the files the helpers check", () => {
  it("reads exclusions the way the PHP syntax check does", () => {
    const excluded = ["vendor/", "/dev/archive/", "*_gen.go"];
    const paths = ["a/vendor/b.go", "vendor", "dev/archive/b.go", "src/dev/archive/b.go", "a_gen.go", "a/gen.go"];

    expect(paths.map((path) => isExcluded(path, excluded))).toEqual([true, false, true, false, true, false]);
    expect(paths.map((path) => isExcluded(path, excluded))).toEqual(paths.map((path) => isExcludedPhp(path, excluded)));
  });

  it("matches a directory glob, such as the one for Xcode projects", () => {
    const paths = ["App.xcodeproj/project.swift", "a/App.xcodeproj/b.swift", "xcodeproj/a.swift", "App.xcodeproj"];

    expect(paths.map((path) => isExcluded(path, ["*.xcodeproj/"]))).toEqual([true, true, false, false]);
  });

  it("collects the project's Go files without the ones it excludes or Go ignores", () => {
    const root = tempProject(
      Object.fromEntries(
        [
          "main.go",
          "cmd/app/main.go",
          "cmd/app/readme.md",
          "node_modules/flatted/golang/flatted.go",
          "parser/testdata/broken.go",
          "_examples/main.go",
          ".cache/main.go",
          "tools/other/go.mod",
          "tools/other/main.go",
        ].map((path) => [path, ""]),
      ),
    );

    expect(collectFiles(["."], ["node_modules/"], isGoFile, root)).toEqual([
      "cmd/app/main.go",
      "main.go",
      "tools/other/main.go",
    ]);

    // The hook passes staged files, which can name an excluded one and, for a deletion, a missing one.
    expect(
      collectFiles(["main.go", "node_modules/flatted/golang/flatted.go", "gone.go"], ["node_modules/"], isGoFile, root),
    ).toEqual(["main.go"]);
  });

  it.skipIf(isWindows)("leaves out symbolic links, which can lead out of the project or around in a circle", () => {
    const outside = tempProject({ "other.go": "package other\n" }, "outside");
    const root = tempProject({ "cmd/main.go": "package main\n" });

    symlinkSync(outside, join(root, "cmd/linked"));
    symlinkSync(join(outside, "other.go"), join(root, "other.go"));
    symlinkSync("..", join(root, "cmd/up"));
    symlinkSync("..", join(root, "cmd/again"));
    symlinkSync("loop.go", join(root, "loop.go"));

    expect(collectFiles(["."], [], isGoFile, root)).toEqual(["cmd/main.go"]);
    expect(collectFiles(["other.go", "loop.go", "cmd/main.go"], [], isGoFile, root)).toEqual(["cmd/main.go"]);
  });

  it("splits long file lists into batches", () => {
    const files = Array.from({ length: 10 }, (_, index) => `${"a".repeat(20)}${index}.go`);

    expect(batches(files, 10, 100).flat()).toEqual(files);
    expect(batches(files, 10, 100).length).toBeGreaterThan(3);
    expect(batches([], 10)).toEqual([]);
  });

  it("reads the staged files after the hook's `--`, and covers the project without any", () => {
    expect(pathArguments(["--", "a.go", "b.go"])).toEqual(["a.go", "b.go"]);
    expect(pathArguments(["cmd"])).toEqual(["cmd"]);
    expect(pathArguments([])).toEqual(["."]);
  });
});

describe("the gofmt helper", () => {
  it("fails for a file gofmt lists, and passes once it writes them", () => {
    const calls: string[][] = [];
    const out = captured("stdout");

    const run = (_executable: string, args: string[]) => {
      calls.push(args);

      return { status: 0, stdout: "bad.go\r\n" };
    };

    expect(gofmt(["bad.go", "-odd.go"], false, run)).toBe(1);
    expect(gofmt(["bad.go"], true, run)).toBe(0);
    expect(calls).toEqual([
      ["-l", "bad.go", "./-odd.go"],
      ["-l", "-w", "bad.go"],
    ]);
    expect(out.join("")).toBe("Not formatted with gofmt:\n  bad.go\nFormatted:\n  bad.go\n");
  });

  it("fails for a file gofmt can't parse, and never runs without files", () => {
    expect(gofmt(["broken.go"], true, () => ({ status: 2, stdout: "" }))).toBe(1);
    expect(gofmt([], false, () => expect.unreachable())).toBe(0);
  });
});

describe("the Swift helper", () => {
  it("checks strictly, fixes in place, and returns the exit code", () => {
    const calls: string[][] = [];

    const run = (executable: string, args: string[]) => {
      calls.push([executable, ...args]);

      return { status: args.includes("--strict") ? 1 : 0 };
    };

    expect(runSwift("swift-format", ["a.swift", "-b.swift"], false, run)).toBe(1);
    expect(runSwift("swift-format", ["a.swift"], true, run)).toBe(0);
    expect(runSwift("swiftlint", ["a.swift"], false, run)).toBe(1);
    expect(runSwift("swiftlint", [], false, () => expect.unreachable())).toBe(0);
    expect(calls).toEqual([
      ["xcrun", "swift-format", "lint", "--strict", "--parallel", "a.swift", "./-b.swift"],
      ["xcrun", "swift-format", "format", "--in-place", "--parallel", "a.swift"],
      ["swiftlint", "lint", "--strict", "--quiet", "--force-exclude", "a.swift"],
    ]);
  });

  it("says what a missing program needs", () => {
    const errors = captured("stderr");
    const error = Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });

    expect(runSwift("swift-format", ["a.swift"], false, () => ({ status: null, error }))).toBe(1);
    expect(runSwift("swiftlint", ["a.swift"], false, () => ({ status: null, error }))).toBe(1);
    expect(errors.join("")).toContain("needs macOS with Xcode 16 or later");
    expect(errors.join("")).toContain("brew install swiftlint");
  });

  it("says that SwiftLint needs Xcode when it crashes", () => {
    const errors = captured("stderr");

    expect(runSwift("swiftlint", ["a.swift"], false, () => ({ status: null, signal: "SIGTRAP" }))).toBe(1);
    expect(errors.join("")).toContain("needs Xcode itself");
  });
});

describe("the linter helper", () => {
  it("knows each program's files", () => {
    const paths = ["Dockerfile", "a/Dockerfile.dev", "app.Dockerfile", "Containerfile", "Dockerfile.dockerignore"];

    expect([...paths, "MyDockerfile", "Dockerfiles/a"].map(isDockerfile)).toEqual([
      ...[true, true, true, true, false],
      ...[false, false],
    ]);
    expect(["a.sh", "a.bash", "a.zsh", "sh"].map((path) => covers("shellcheck", path))).toEqual([
      ...[true, true],
      ...[false, false],
    ]);
    expect(["a.ps1", "A.PSM1", "a.psd1", "a.ps1xml"].map((path) => covers("psscriptanalyzer", path))).toEqual([
      ...[true, true, true],
      false,
    ]);
  });

  it("passes the options on, checks or fixes, and returns the exit code", () => {
    const calls: string[][] = [];

    const run = (executable: string, args: string[]) => {
      calls.push([executable, ...args]);

      return { status: args.includes("lint") ? 1 : 0 };
    };

    const options = ["--dialect=mysql"];

    expect(runLinter("sqlfluff", ["a.sql", "-b.sql"], { options }, run)).toBe(1);
    expect(runLinter("sqlfluff", ["a.sql"], { fix: true, options }, run)).toBe(0);
    expect(runLinter("shfmt", ["a.sh"], {}, run)).toBe(0);
    expect(runLinter("hadolint", [], {}, () => expect.unreachable())).toBe(0);
    expect(calls).toEqual([
      ["sqlfluff", "lint", "--dialect=mysql", "a.sql", "./-b.sql"],
      ["sqlfluff", "fix", "--dialect=mysql", "a.sql"],
      ["shfmt", "-d", "a.sh"],
    ]);
  });

  it("gives PowerShell the paths as ASCII input instead of arguments", () => {
    const inputs: unknown[] = [];

    const status = runLinter("psscriptanalyzer", ["a[1].ps1", "é'.ps1"], {}, (executable, args, { input }) => {
      inputs.push(input);
      expect(executable).toBe("pwsh");
      expect(args.join(" ")).not.toContain("a[1].ps1");

      return { status: 0 };
    });

    expect(status).toBe(0);
    expect(inputs).toEqual([String.raw`{"files":["a[1].ps1","\u00e9'.ps1"],"fix":false}`]);
    expect(runLinter("psscriptanalyzer", [], {}, () => expect.unreachable())).toBe(0);
  });

  it("says where a missing program comes from", () => {
    const errors = captured("stderr");
    const error = Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });

    expect(runLinter("hadolint", ["Dockerfile"], {}, () => ({ status: null, error }))).toBe(1);
    expect(errors.join("")).toContain("Hadolint isn't installed");
  });
});

describe("the Cargo helper", () => {
  it("runs Cargo in the given directory and returns its exit code", () => {
    const calls: unknown[] = [];

    const status = cargo(["src-tauri", "clippy", "--", "-D", "warnings"], (executable, args, { cwd }) => {
      calls.push([executable, args, cwd]);

      return { status: 101 };
    });

    expect(status).toBe(101);
    expect(calls).toEqual([["cargo", ["clippy", "--", "-D", "warnings"], "src-tauri"]]);
  });

  it("says when Cargo is missing", () => {
    const errors = captured("stderr");
    const error = Object.assign(new Error("spawn cargo ENOENT"), { code: "ENOENT" });

    expect(cargo(["src-tauri", "fmt"], () => ({ status: null, error }))).toBe(1);
    expect(errors.join("")).toContain("Install Rust from");
  });
});
