/**
 * The Go, Rust, Tauri, and Wails presets: which directory each check runs in, what the checks skip, and what
 * the generated hooks and workflow do for each one.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { recordStagedRun } from "../hooks.js";
import { accept, runJson, runTerminal, tempProject, writeFiles } from "../helpers.js";

const goModule = "module example.com/app\n\ngo 1.24.2\n";
const crate = '[package]\nname = "app"\nversion = "0.1.0"\nedition = "2024"\n';

const tauriApp = {
  "package.json":
    '{\n  "name": "app",\n  "private": true,\n  "type": "module",\n  "scripts": {\n    "build": "vite build"\n  }\n}\n',
  "index.html": "<!doctype html>\n",
  "src/main.js": "export const one = 1;\n",
  "src-tauri/tauri.conf.json": '{ "build": { "beforeBuildCommand": "npm run build", "frontendDist": "../out" } }\n',
  "src-tauri/Cargo.toml": crate,
  "src-tauri/src/main.rs": "fn main() {}\n",
};

const wailsApp = {
  "go.mod": `${goModule}\nrequire github.com/wailsapp/wails/v2 v2.17.1\n`,
  "wails.json": '{ "name": "app" }\n',
  "main.go": "package main\n\nfunc main() {}\n",
  "frontend/package.json":
    '{\n  "name": "frontend",\n  "private": true,\n  "type": "module",\n  "dependencies": {\n    "react": "^19.0.0"\n  }\n}\n',
  "frontend/src/main.tsx": "export const one = 1;\n",
  "frontend/wailsjs/go/main/App.js": "export function Greet() {}\n",
};

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Returns a directory's npm scripts.
 */
function scripts(root: string, directory = "."): Record<string, string> {
  return (JSON.parse(read(root, join(directory, "package.json"))) as { scripts: Record<string, string> }).scripts;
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

const codes = (document: { diagnostics: Array<{ code: string }> }) => document.diagnostics.map(({ code }) => code);

describe("the Go preset", () => {
  it("formats with gofmt by default, and adds go vet to the checks but not to the hooks", async () => {
    const root = tempProject({ "go.mod": goModule, "main.go": "package main\n" });
    const document = await succeed(root, "init", "--project", "go", "--add-tools", "go-vet,vscode");

    expect(document.selections).toMatchObject({ languages: ["go"], standards: { go: "community" } });
    expect(scripts(root)).toMatchObject({ "lint:go": "go vet ./..." });
    expect(scripts(root)["format:check"]).toMatch(/ && node \.configra\/scripts\/gofmt\.mjs$/);
    expect(scripts(root).format).toMatch(/ && node \.configra\/scripts\/gofmt\.mjs --write$/);
    expect(document.hooks.map(({ name }) => name)).toEqual(["prettier", "markdownlint", "gofmt", "commit-message"]);
    expect(document.prerequisites).toContainEqual({
      name: "go",
      required: "any version",
      found: "1.27.5",
      status: "ok",
      neededFor: ["Go formatting", "Go analysis"],
    });
    expect(read(root, ".configra/scripts/gofmt.mjs")).toMatch(/^export const excluded = \["node_modules\/", .*\];$/m);
    expect(read(root, ".editorconfig")).toContain("[{*.go,go.mod,go.work}]\nindent_size = 4\nindent_style = tab\n");
    expect(JSON.parse(read(root, ".vscode/settings.json"))).toMatchObject({
      "[go]": { "editor.defaultFormatter": "golang.go", "editor.formatOnSave": true },
    });
    await expectSettled(root);
  });

  it("leaves go vet out until there's a module, and says what's missing when it's selected", async () => {
    const root = tempProject();
    const refused = await runJson(["init", "--project", "go", "--add-tools", "go-vet"], root);

    expect(refused.code).toBe(1);
    expect(refused.document.diagnostics[0]?.message).toContain(
      "go vet has nothing to check because the project has no go.mod",
    );
    expect(refused.document.diagnostics[0]?.message).toContain("go mod init");

    await succeed(root, "init", "--project", "go");
    expect(scripts(root)["format:check"]).toContain("gofmt.mjs");
  });
});

describe("the Rust preset", () => {
  it("runs Cargo at the root, and the hook formats only when a Rust file is staged", async () => {
    const root = tempProject({ "Cargo.toml": crate, "src/main.rs": "fn main() {}\n" });
    const document = await succeed(root, "init", "--project", "rust", "--add-tools", "clippy,vscode");

    expect(scripts(root)).toMatchObject({ "lint:rust": "cargo clippy --workspace --all-targets -- -D warnings" });
    expect(scripts(root)["format:check"]).toMatch(/ && cargo fmt --all --check$/);
    expect(scripts(root).format).toMatch(/ && cargo fmt --all$/);
    expect(document.prerequisites.filter(({ name }) => ["rustfmt", "clippy"].includes(name))).toMatchObject([
      { name: "rustfmt", found: "1.11.0", status: "ok" },
      { name: "clippy", found: "0.1.100", status: "ok" },
    ]);
    expect(existsSync(join(root, ".configra/scripts/cargo.mjs"))).toBe(false);
    expect(read(root, ".gitignore")).toContain("\n/target/\n");
    expect(read(root, ".prettierignore")).toContain("\ntarget/\n");
    expect(JSON.parse(read(root, ".vscode/settings.json"))).toMatchObject({ "rust-analyzer.check.command": "clippy" });
    await expectSettled(root);

    writeFiles(root, { "notes.md": "# Notes\n", "target/debug/out.rs": "fn x() {}\n" });
    expect(recordStagedRun(root, ["notes.md", "target/debug/out.rs"]).has(".: rustfmt")).toBe(false);
    expect(recordStagedRun(root, ["notes.md", "src/main.rs"]).get(".: rustfmt")).toEqual([]);
  });

  it("sets up a project without a crate, and adds its checks once there is one", async () => {
    const root = tempProject();
    const document = await succeed(root, "init", "--project", "rust");

    expect(codes(document)).toContain("SELECTION_TOOL_NOTHING_TO_CHECK");
    expect(scripts(root)["format:check"]).not.toContain("cargo");

    writeFiles(root, { "Cargo.toml": crate });
    await succeed(root, "update");
    expect(scripts(root)["format:check"]).toContain("cargo fmt --all --check");
    await expectSettled(root);
  });
});

describe("the Tauri preset", () => {
  it("checks the frontend at the root and runs Cargo in src-tauri, and skips what Tauri and its build write", async () => {
    const root = tempProject(tauriApp);

    await succeed(root, "init", "--project", "tauri", "--add-tools", "clippy,github-actions");

    const names = scripts(root);

    expect(names["lint:js"]).toContain("eslint");
    expect(names["lint:rust"]).toBe(
      "node .configra/scripts/cargo.mjs src-tauri clippy --workspace --all-targets -- -D warnings",
    );
    expect(names["format:check"]).toMatch(/ && node \.configra\/scripts\/cargo\.mjs src-tauri fmt --all --check$/);

    // The project's own build command stays as it is.
    expect(names.build).toBe("vite build");
    expect(read(root, ".prettierignore")).toMatch(/\ntarget\/\n\/src-tauri\/gen\/\n\/out\/\n/);
    expect(read(root, ".gitignore")).toContain("\n/src-tauri/target/\n/src-tauri/gen/schemas/\n");

    const workflow = read(root, ".github/workflows/quality.yml");

    expect(workflow).toContain(
      '        run: rustup component add rustfmt clippy\n        working-directory: "src-tauri"\n',
    );
    expect(workflow).toContain("sudo apt-get install --yes libwebkit2gtk-4.1-dev");
    await expectSettled(root);

    expect(recordStagedRun(root, ["src-tauri/src/main.rs", "src/main.js"])).toEqual(
      new Map([
        [".: prettier", ["src-tauri/src/main.rs", "src/main.js"]],
        [".: eslint", ["src/main.js"]],
        [".: rustfmt", []],
      ]),
    );
  });

  it("installs no system libraries for an app whose code the workflow doesn't compile", async () => {
    const root = tempProject(tauriApp);

    await succeed(root, "init", "--project", "tauri", "--add-tools", "github-actions");

    const workflow = read(root, ".github/workflows/quality.yml");

    expect(workflow).toContain("rustup component add rustfmt\n");
    expect(workflow).not.toContain("apt-get");
  });
});

describe("the Wails preset", () => {
  it("gives the frontend its own setup with the languages its files use, and skips the bindings", async () => {
    const root = tempProject(wailsApp);
    const document = await succeed(root, "init", "--project", "wails", "--add-tools", "go-vet,github-actions");

    expect(document.selections).toMatchObject({
      project: "wails",
      layout: "nested",
      packages: ["frontend"],
      languages: ["go"],
      overrides: {
        frontend: { project: "web-frontend", languages: ["javascript", "typescript", "css"], ui: ["react"] },
      },
    });
    expect(scripts(root)["lint:go"]).toBe("go vet ./...");
    expect(scripts(root).lint).toBe("npm run lint:local && npm --prefix frontend run lint");
    expect(scripts(root, "frontend")["lint:js"]).toContain("eslint");
    expect(read(root, "frontend/.prettierignore")).toContain("\n/wailsjs/\n");
    expect(read(root, ".prettierignore")).toContain("\n/frontend/\n");
    expect(read(root, ".gitignore")).toContain("\n/build/bin/\n/frontend/dist/\n");

    const workflow = read(root, ".github/workflows/quality.yml");

    expect(workflow).toContain('          go-version-file: "go.mod"\n');
    expect(workflow).toContain("libwebkit2gtk-4.1-dev");
    expect(workflow).toContain("mkdir -p frontend/dist && touch frontend/dist/index.html\n");
    await expectSettled(root);

    const staged = Object.keys(wailsApp).filter((path) => path !== "go.mod");
    const seen = recordStagedRun(root, staged);

    expect(seen.get(".: gofmt")).toEqual(["main.go"]);
    expect(seen.get("frontend: eslint")).toEqual(["src/main.tsx"]);
    expect([...seen.values()].flat()).not.toContain("wailsjs/go/main/App.js");
  });

  it("selects the frontend for a config that names only the preset", async () => {
    const root = tempProject(wailsApp);

    writeFiles(root, { "../selections.json": '{ "version": 1, "project": "wails" }' });

    const document = await succeed(root, "init", "--config", "../selections.json");

    expect(document.selections).toMatchObject({ layout: "nested", packages: ["frontend"] });
  });

  it("keeps what the project saved, and takes --layout single as an answer", async () => {
    const root = tempProject(wailsApp);

    await succeed(root, "init", "--project", "wails", "--layout", "single");
    expect(existsSync(join(root, "frontend/.prettierignore"))).toBe(false);
    expect(read(root, ".prettierignore")).toContain("\n/frontend/wailsjs/\n");

    const document = await succeed(root, "update");

    expect(document.selections).not.toHaveProperty("layout");
    expect(document.changes).toEqual([]);
  });

  it("reads where version 3 puts its bindings, builds, and libraries", async () => {
    const root = tempProject({
      "go.mod": `${goModule}\nrequire github.com/wailsapp/wails/v3 v3.1.0\n`,
      "frontend/package.json": '{ "name": "frontend", "private": true }\n',
    });

    await succeed(root, "init", "--project", "wails", "--add-tools", "go-vet,github-actions");
    expect(read(root, "frontend/.prettierignore")).toContain("\n/bindings/\n");
    expect(read(root, ".gitignore")).toContain("\n/bin/\n/.task/\n/.wails/\n/frontend/dist/\n");
    expect(read(root, ".github/workflows/quality.yml")).toContain("libgtk-4-dev libwebkitgtk-6.0-dev");
  });

  it("starts the wizard with the frontend selected, and with Go alone at the root", async () => {
    const root = tempProject(wailsApp);
    const { code, asked } = await runTerminal(["init"], root, [accept, accept, "defaults", "generate"]);

    expect(code, asked.join(" | ")).toBe(0);
    expect(asked[1]).toContain("Which directories should get their own config files");
    expect(JSON.parse(read(root, ".configra/config.json"))).toMatchObject({
      project: "wails",
      layout: "nested",
      packages: ["frontend"],
      languages: ["go"],
      overrides: { frontend: { languages: ["javascript", "typescript", "css"] } },
    });
  });
});

describe("nested Go and Rust packages", () => {
  it("runs each one's checks in its directory, and one workflow sets up both languages", async () => {
    const root = tempProject({
      "package.json": '{\n  "name": "shop",\n  "private": true,\n  "type": "module"\n}\n',
      "services/api/go.mod": goModule,
      "services/api/main.go": "package main\n",
      "services/worker/go.mod": goModule.replace("1.24.2", "1.27"),
      "crates/core/Cargo.toml": crate,
      "crates/core/src/lib.rs": "pub fn one() {}\n",
    });
    const packages = ["services/api", "services/worker", "crates/core"].flatMap((path) => ["--package", path]);
    const document = await succeed(
      root,
      ...["init", "--project", "node", "--layout", "nested", ...packages, "--add-tools", "github-actions"],
    );

    expect(document.selections?.overrides).toMatchObject({
      "services/api": { project: "go" },
      "crates/core": { project: "rust" },
    });
    expect(scripts(root, "crates/core")["format:check"]).toContain("cargo fmt --all --check");

    const workflow = read(root, ".github/workflows/quality.yml");

    expect(workflow.match(/actions\/setup-go@/g)).toHaveLength(1);
    expect(workflow).toContain('go-version-file: "services/worker/go.mod"');
    expect(workflow).toContain('rustup component add rustfmt\n        working-directory: "crates/core"');

    const seen = recordStagedRun(root, ["services/api/main.go", "crates/core/src/lib.rs"]);

    expect(seen.get("services/api: gofmt")).toEqual(["main.go"]);
    expect(seen.get("crates/core: rustfmt")).toEqual([]);
    expect(seen.has("services/worker: gofmt")).toBe(false);
  });
});
