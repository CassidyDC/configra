import { describe, expect, it } from "vitest";
import { detectPackagePreset, discover, suggestedPackages } from "../../../src/generator/discover.js";
import { nativeSettings } from "../../../src/generator/native.js";
import { memorySnapshot } from "../../fixtures/memory.js";

const wails2 = "module app\n\ngo 1.23.0\n\nrequire github.com/wailsapp/wails/v2 v2.17.1\n";
const wails3 = "module app\n\ngo 1.27\n\nrequire (\n\tgithub.com/wailsapp/wails/v3 v3.1.0\n)\n";
const vite = { "package.json": '{ "devDependencies": { "vite": "^8.0.0" } }', "index.html": "" };
const tauri = (build: unknown) => ({ "src-tauri/tauri.conf.json": JSON.stringify({ build }) });

const detected = (files: Record<string, string>) => detectPackagePreset(memorySnapshot(files));

describe("detecting Go and Rust projects", () => {
  it("names the preset of a module, a crate, and the apps built around them", () => {
    expect(detected({ "go.mod": "module app\n" })).toBe("go");
    expect(detected({ "Cargo.toml": "[package]\n" })).toBe("rust");
    expect(detected({ ...vite, ...tauri({}), "src-tauri/Cargo.toml": "" })).toBe("tauri");
    expect(detected({ ...vite, "src-tauri/Tauri.toml": "" })).toBe("tauri");
    expect(detected({ "go.mod": wails2 })).toBe("wails");
    expect(detected({ "go.mod": wails3 })).toBe("wails");
    expect(detected({ "wails.json": "{}" })).toBe("wails");
  });

  it("leaves a directory with more than one language's manifest undecided", () => {
    expect(detected({ "go.mod": "module app\n", "package.json": "{}" })).toBeUndefined();
    expect(detected({ "go.mod": "module app\n\nrequire github.com/wailsapp/mimetype v1.4.1\n" })).toBe("go");
  });

  it("lists nested modules and crates, without a Tauri app's own crate or Cargo's build directory", () => {
    const report = discover(
      memorySnapshot({
        "apps/desktop/package.json": "{}",
        "apps/desktop/src-tauri/Cargo.toml": "",
        "apps/desktop/src-tauri/src/main.rs": "",
        "services/api/go.mod": "module api\n",
        "services/api/main.go": "",
        "target/CACHEDIR.TAG": "",
        "target/debug/build/out/Cargo.toml": "",
        "target/debug/build/out/generated.py": "",
      }),
    );

    expect(report.packages).toEqual(["apps/desktop", "services/api"]);
    expect(report.languages).toEqual(["go", "rust"]);
  });
});

describe("resolving the Go and Rust setup", () => {
  it("finds the crate at the root or in src-tauri, and the version go.mod names", () => {
    expect(nativeSettings("go", memorySnapshot({ "go.mod": "module app\n\ngo 1.24.2\n" }))).toEqual({
      go: { version: "1.24.2" },
      generated: [],
    });
    expect(nativeSettings("go", memorySnapshot({ "go.mod": "module app\n" })).go).toEqual({});
    expect(nativeSettings("rust", memorySnapshot({ "Cargo.toml": "" })).cargo).toEqual({ directory: "." });
    expect(nativeSettings("tauri", memorySnapshot({ "src-tauri/Cargo.toml": "" })).cargo).toEqual({
      directory: "src-tauri",
    });

    // A workspace at the root covers the app's crate too.
    expect(nativeSettings("tauri", memorySnapshot({ "Cargo.toml": "", "src-tauri/Cargo.toml": "" })).cargo).toEqual({
      directory: ".",
    });
    expect(nativeSettings("rust", memorySnapshot({}))).toEqual({ generated: [] });
  });

  it("skips a Tauri app's frontend build, and not a source directory the app serves as it is", () => {
    const generated = (build: unknown) => nativeSettings("tauri", memorySnapshot(tauri(build))).generated;

    expect(generated({ beforeBuildCommand: "npm run build", frontendDist: "../out" })).toEqual(["out"]);
    expect(generated({ beforeBuildCommand: { script: "vite build" }, frontendDist: "../web/out" })).toEqual([
      "web/out",
    ]);
    expect(generated({ frontendDist: "../src" })).toEqual([]);
    expect(generated({ beforeBuildCommand: "", frontendDist: "../src" })).toEqual([]);
    expect(generated({ beforeBuildCommand: "x", frontendDist: "https://example.com" })).toEqual([]);
    expect(generated({ beforeBuildCommand: "x", frontendDist: "../../elsewhere" })).toEqual([]);
    expect(generated({ beforeBuildCommand: "x", frontendDist: ["index.html"] })).toEqual([]);
  });

  it("finds a Wails app's frontend and the bindings its version writes", () => {
    const settings = (files: Record<string, string>) => nativeSettings("wails", memorySnapshot(files));

    expect(settings({ "go.mod": wails2, "wails.json": "{}" })).toMatchObject({
      wails: { version: 2, frontend: "frontend" },
      generated: ["frontend/wailsjs"],
    });
    expect(settings({ "go.mod": wails3 })).toMatchObject({
      wails: { version: 3, frontend: "frontend" },
      generated: ["frontend/bindings"],
    });
    expect(
      settings({ "go.mod": wails2, "wails.json": '{ "frontend:dir": "./ui/", "wailsjsdir": "./ui/src" }' }),
    ).toMatchObject({ wails: { frontend: "ui" }, generated: ["ui/src/wailsjs"] });
    expect(settings({ "go.mod": "module app\n" }).wails).toBeUndefined();
  });

  it("suggests a Wails app's frontend only when it's a directory of the project with npm packages", () => {
    const suggested = (files: Record<string, string>) => suggestedPackages("wails", memorySnapshot(files));

    expect(suggested({ "go.mod": wails2, "frontend/package.json": "{}" })).toEqual(["frontend"]);
    expect(suggested({ "go.mod": wails2, "frontend/index.html": "" })).toEqual([]);
    expect(suggested({ "go.mod": wails2, "frontend/package.json": "{}", "frontend/.git/": "" })).toEqual([]);
    expect(
      suggested({
        "go.mod": wails2,
        "package.json": '{ "workspaces": ["frontend"] }',
        "frontend/package.json": '{ "name": "@app/ui" }',
      }),
    ).toEqual(["@app/ui"]);
    expect(suggestedPackages("go", memorySnapshot({ "go.mod": wails2, "frontend/package.json": "{}" }))).toEqual([]);
  });
});
