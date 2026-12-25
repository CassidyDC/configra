/**
 * Clean consumer installs for the Go, Rust, Tauri, and Wails presets, with Go's and Rust's own tools. The app
 * fixtures hold the files that decide where each check runs, without the frameworks themselves, whose system
 * libraries the checks don't need. These tests install from the npm registry, so they need network access, Go,
 * and Rust. Run them with `npm run test:consumer`.
 */

import spawn from "cross-spawn";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tempProject, writeFiles } from "../helpers.js";
import { configra, exec, expectFailures, expectPass, expectScriptsPass } from "./commands.js";

const hasGo = spawn.sync("go", ["version"]).status === 0;
const hasRust = spawn.sync("cargo", ["fmt", "--version"]).status === 0;

// CI sets CONFIGRA_EXPECT_PROGRAMS so a missing program fails instead of skipping the tests.
const expected = process.env.CONFIGRA_EXPECT_PROGRAMS === "1";
const skipGo = !hasGo && !expected;
const skipRust = !hasRust && !expected;

const goModule = "module example.com/app\n\ngo 1.23\n";
const crate = (name: string) => `[package]\nname = "${name}"\nversion = "0.1.0"\nedition = "2021"\n`;

const badGo = "package main\nfunc unformatted() {}\n";
const badRust = 'fn main() {let x=1;println!("{x}")}\n';
const goodRust = 'fn main() {\n    println!("Hello");\n}\n';
const needless = "pub fn one() -> i32 {\n    return 1;\n}\n";

/**
 * Starts a Git repository for a project.
 */
function initGit(root: string): void {
  expectPass(root, "git", "init", "--initial-branch=main");
  expectPass(root, "git", "config", "user.email", "test@example.com");
  expectPass(root, "git", "config", "user.name", "Test");
}

/**
 * Stages the given files and commits them through the installed hooks.
 */
function commit(root: string, ...paths: string[]) {
  expectPass(root, "git", "add", ...paths);

  return exec(root, "git", "commit", "-m", "Change the code");
}

describe.skipIf(skipGo)("Go preset consumer install", () => {
  it("checks a module with gofmt and go vet, and formats staged files in the hook", async () => {
    const root = tempProject({
      "go.mod": goModule,
      "main.go": 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("Hello")\n}\n',
      "testdata/broken.go": "package broken\nfunc (\n",
      "vendor/lib/lib.go": "package lib\nfunc   X(){}\n",
    });

    initGit(root);
    await configra(root, "init", "--project", "go", "--add-tools", "go-vet", "--install", "--install-hooks");
    expectScriptsPass(root);

    expectFailures(root, [
      ["format:check", "cmd/tool/main.go", badGo, "cmd/tool/main.go"],
      ["format:check", "broken.go", "package main\nfunc (\n", "expected"],
      [
        "lint:go",
        "verbs.go",
        'package main\n\nimport "fmt"\n\nfunc verbs() {\n\tfmt.Printf("%d", "one")\n}\n',
        "wrong type",
      ],
    ]);

    expectPass(root, "git", "add", "--all");
    expectPass(root, "git", "commit", "-m", "Set up the checks");
    writeFiles(root, { "bad.go": badGo, "other.go": badGo.replace("unformatted", "other") });

    const rejected = commit(root, "bad.go");

    expect(rejected.status, rejected.output).not.toBe(0);
    expect(rejected.output).toContain("Not formatted with gofmt:");
    expect(rejected.output).not.toContain("other.go");

    expectPass(root, "npm", "run", "format");
    expect(readFileSync(join(root, "bad.go"), "utf8")).toBe("package main\n\nfunc unformatted() {}\n");

    const accepted = commit(root, "--all");

    expect(accepted.status, accepted.output).toBe(0);
    await configra(root, "update", "--dry-run", "--exit-code");
  });

  it("passes in a CRLF checkout, where Go files keep LF", async () => {
    const root = tempProject({ "go.mod": goModule, "main.go": "package main\n\nfunc main() {}\n" });
    const selections = join(root, "..", "selections.json");

    writeFileSync(selections, JSON.stringify({ version: 1, project: "go", formatting: { endOfLine: "crlf" } }));
    initGit(root);
    await configra(root, "init", "--config", selections, "--install");
    expectPass(root, "npm", "run", "format");
    expectPass(root, "git", "add", "--all");
    expectPass(root, "git", "commit", "-m", "Set up the checks");

    // Git writes every file again with the line endings the generated .gitattributes sets.
    expectPass(root, "git", "rm", "-r", "-q", "--cached", ".");
    expectPass(root, "git", "reset", "-q", "--hard");
    expect(readFileSync(join(root, "package.json"), "utf8")).toContain("\r\n");
    expect(readFileSync(join(root, "main.go"), "utf8")).not.toContain("\r");
    expectScriptsPass(root);
  });
});

describe.skipIf(skipRust)("Rust preset consumer install", () => {
  it("checks every crate of a workspace with rustfmt and Clippy, and the hook skips other commits", async () => {
    const root = tempProject({
      "Cargo.toml": '[workspace]\nresolver = "2"\nmembers = ["app", "core"]\n',
      "app/Cargo.toml": crate("app"),
      "app/src/main.rs": goodRust,
      "core/Cargo.toml": crate("core-lib"),
      "core/src/lib.rs": "pub fn one() -> i32 {\n    1\n}\n",
    });

    initGit(root);
    await configra(root, "init", "--project", "rust", "--add-tools", "clippy", "--install", "--install-hooks");
    expectScriptsPass(root);
    expectPass(root, "git", "add", "--all");
    expectPass(root, "git", "commit", "-m", "Set up the checks");

    writeFiles(root, { "core/src/lib.rs": needless });

    const lint = exec(root, "npm", "run", "lint:rust");

    expect(lint.status, lint.output).not.toBe(0);
    expect(lint.output).toContain("needless_return");

    // Unformatted code that isn't staged doesn't stop a commit without Rust files.
    writeFiles(root, { "app/src/main.rs": badRust, "notes.md": "# Notes\n" });

    const other = commit(root, "notes.md");

    expect(other.status, other.output).toBe(0);

    const rejected = commit(root, "app/src/main.rs");

    expect(rejected.status, rejected.output).not.toBe(0);
    expect(rejected.output).toContain("main.rs");

    expectPass(root, "npm", "run", "format");
    expectPass(root, "npm", "run", "format:check");
    await configra(root, "update", "--dry-run", "--exit-code");
  });
});

describe.skipIf(skipRust)("Tauri preset consumer install", () => {
  it("checks the frontend at the root and the crate in src-tauri", async () => {
    const root = tempProject({
      "package.json": '{\n  "name": "app",\n  "private": true,\n  "type": "module"\n}\n',
      "src/main.ts": "export const one: number = 1;\n",
      "out/main.js": "var  built=1\n",
      "src-tauri/tauri.conf.json": '{ "build": { "beforeBuildCommand": "npm run build", "frontendDist": "../out" } }\n',
      "src-tauri/Cargo.toml": crate("app"),
      "src-tauri/src/main.rs": goodRust,
      "src-tauri/gen/schemas/desktop.json": '{"generated":   true}\n',

      // Cargo reads this file only from the directory it runs in or one above it.
      "src-tauri/.cargo/config.toml": '[env]\nCONFIGRA_DIRECTORY = "src-tauri"\n',
    });
    const languages = ["--languages", "typescript,css,rust"];

    initGit(root);
    await configra(root, "init", "--project", "tauri", ...languages, "--add-tools", "clippy", "--install");

    // Formatting belongs to the project's own files, which Configra leaves as they are.
    expectPass(root, "npm", "run", "format");
    expectScriptsPass(root);

    writeFiles(root, {
      "src-tauri/src/main.rs": 'fn main() {\n    println!("{}", env!("CONFIGRA_DIRECTORY"));\n}\n',
    });
    expectPass(root, "npm", "run", "lint:rust");

    writeFiles(root, { "src-tauri/src/main.rs": badRust });

    const format = exec(root, "npm", "run", "format:check");

    expect(format.status, format.output).not.toBe(0);
    expect(format.output).toContain("main.rs");

    writeFiles(root, { "src-tauri/src/main.rs": `${goodRust}\n${needless}` });
    expectFailures(root, [["lint:js", "src/bad.ts", "const unused = 1;\n", "no-unused-vars"]]);

    const lint = exec(root, "npm", "run", "lint:rust");

    expect(lint.status, lint.output).not.toBe(0);
    expect(lint.output).toContain("needless_return");
    await configra(root, "update", "--dry-run", "--exit-code");
  });
});

describe.skipIf(skipGo)("Wails preset consumer install", () => {
  it("checks the module at the root and the frontend in its own directory, without the bindings", async () => {
    const root = tempProject({
      "go.mod": goModule,
      "wails.json": '{ "name": "app", "frontend:install": "npm install" }\n',
      "main.go":
        'package main\n\nimport "embed"\n\n//go:embed all:frontend/dist\nvar assets embed.FS\n\nfunc main() {\n\t_ = assets\n}\n',
      "frontend/package.json": '{\n  "name": "frontend",\n  "private": true,\n  "type": "module"\n}\n',
      "frontend/src/main.ts": "export const one: number = 1;\n",
      "frontend/dist/index.html": "<!doctype html>\n<title>App</title>\n",
      "frontend/wailsjs/go/main/App.js": "var  unused=1\n",
    });
    const frontend = join(root, "frontend");

    initGit(root);
    await configra(root, "init", "--project", "wails", "--add-tools", "go-vet", "--install", "--install-hooks");
    expectPass(root, "npm", "run", "format");

    // Prettier leaves the bindings as Wails wrote them.
    expect(readFileSync(join(frontend, "wailsjs/go/main/App.js"), "utf8")).toBe("var  unused=1\n");
    expectScriptsPass(root);

    expectFailures(root, [
      ["format:check", "bad.go", badGo, "bad.go"],
      ["lint", "frontend/src/bad.ts", "const unused = 1;\n", "no-unused-vars"],
    ]);

    expectPass(root, "git", "add", "--all");
    expectPass(root, "git", "commit", "-m", "Set up the checks");
    writeFiles(root, { "bad.go": badGo, "frontend/src/bad.ts": "const unused = 1;\n" });

    const rejected = commit(root, "bad.go", "frontend/src/bad.ts");

    expect(rejected.status, rejected.output).not.toBe(0);
    expect(rejected.output).toContain("Not formatted with gofmt:");
    expect(rejected.output).toContain("no-unused-vars");
    await configra(root, "update", "--dry-run", "--exit-code");
  });
});
