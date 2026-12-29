/**
 * The macOS app preset: which files swift-format and SwiftLint get, what stays out of every check, and how the
 * Xcode build finds its scheme.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { recordStagedRun } from "../hooks.js";
import { runJson, runTerminal, tempProject, writeFiles } from "../helpers.js";

const scheme = (name: string) => ({ [`App.xcodeproj/xcshareddata/xcschemes/${name}.xcscheme`]: "<Scheme/>\n" });

const app = {
  "App.xcodeproj/project.pbxproj": "SDKROOT = macosx;\n",
  "App/AppMain.swift": "let one = 1\n",
  "App/Assets.xcassets/Contents.json": '{ "info" : { "version" : 1 } }\n',
  "App/Localizable.xcstrings": '{ "version" : "1.0" }\n',
  "App/Info.plist": "<plist/>\n",
};

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Returns the project's npm scripts.
 */
function scripts(root: string): Record<string, string> {
  return (JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> }).scripts;
}

/**
 * Runs Configra and expects it to succeed.
 */
async function succeed(root: string, ...argv: string[]) {
  const { code, document } = await runJson(argv, root);

  expect(code, JSON.stringify([document.diagnostics, document.conflicts])).toBe(0);

  return document;
}

describe("the macOS app preset", () => {
  it("is named by init when the Xcode project builds for macOS", async () => {
    const { code, document } = await runJson(["init"], tempProject(app));

    expect(code).toBe(1);
    expect(document.diagnostics[0]).toMatchObject({ code: "INIT_PRESET_DETECTED" });
    expect(document.diagnostics[0]?.message).toContain("--project macos-app");
  });

  it("formats with swift-format, and skips what Xcode writes and builds", async () => {
    const root = tempProject(app);
    const document = await succeed(root, "init", "--project", "macos-app", "--add-tools", "vscode");

    expect(scripts(root)["format:check"]).toMatch(/ && node \.configra\/scripts\/swift\.mjs swift-format$/);
    expect(scripts(root).format).toMatch(/ && node \.configra\/scripts\/swift\.mjs swift-format --fix$/);
    expect(JSON.parse(read(root, ".swift-format"))).toEqual({
      version: 1,
      lineLength: 100,
      indentation: { spaces: 4 },
    });
    expect(document.prerequisites).toContainEqual(
      expect.objectContaining({ name: "swift-format", found: "6.4.4", status: "ok" }),
    );
    expect(read(root, ".configra/scripts/swift.mjs")).toMatch(/^export const excluded = \[.*"\*\.xcodeproj\/".*\];$/m);
    expect(read(root, ".prettierignore")).toContain("\n*.xcodeproj/\n*.xcworkspace/\n*.xcassets/\n*.xcstrings\n");
    expect(read(root, ".gitignore")).toContain("\nxcuserdata/\n");
    expect(read(root, ".gitignore")).not.toContain("Package.resolved");
    expect(read(root, ".editorconfig")).toContain("[*.swift]\nindent_size = 4\nindent_style = space\n");
    expect(JSON.parse(read(root, ".vscode/settings.json"))).toMatchObject({
      "[swift]": { "editor.defaultFormatter": "swiftlang.swift-vscode", "editor.formatOnSave": true },
    });
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);

    const staged = [...Object.keys(app), "Package.resolved", ".build/checkouts/Lib/Lib.swift"];

    writeFiles(root, { "Package.resolved": "{}\n", ".build/checkouts/Lib/Lib.swift": "\n" });
    expect(recordStagedRun(root, staged)).toEqual(
      new Map([
        [".: prettier", ["App/AppMain.swift", "Package.resolved"]],
        [".: swift-format", ["App/AppMain.swift"]],
      ]),
    );
  });

  it("keeps the project's own swift-format rules, and asks about a setting it would change", async () => {
    const root = tempProject({
      ...app,
      ".swift-format": '{\n  "version": 1,\n  "lineLength": 120,\n  "rules": { "NeverForceUnwrap": true }\n}\n',
    });

    const first = await runJson(["init", "--project", "macos-app"], root);

    expect(first.code).toBe(2);
    expect(first.document.conflicts.map(({ id }) => id)).toEqual([".swift-format#/lineLength"]);

    await succeed(root, "init", "--project", "macos-app", "--decision", ".swift-format#/lineLength=replace");
    expect(JSON.parse(read(root, ".swift-format"))).toMatchObject({
      lineLength: 100,
      rules: { NeverForceUnwrap: true },
    });
  });

  it("adds SwiftLint without the rules swift-format has, in an entry file the project owns", async () => {
    const root = tempProject(app);

    await succeed(root, "init", "--project", "macos-app", "--add-tools", "swiftlint,github-actions");
    expect(scripts(root)["lint:swift"]).toBe("node .configra/scripts/swift.mjs swiftlint");
    expect(scripts(root)["lint:fix"]).toContain("node .configra/scripts/swift.mjs swiftlint --fix");
    expect(read(root, ".swiftlint.yml")).toContain("\nparent_config: .configra/swiftlint.yml\n");
    expect(read(root, ".configra/swiftlint.yml")).toContain("\n  - trailing_comma\n");

    const workflow = read(root, ".github/workflows/quality.yml");

    expect(workflow).toContain("runs-on: macos-latest\n");
    expect(workflow).toContain("command -v swiftlint || brew install swiftlint\n");
  });
});

describe("the Xcode build", () => {
  it("builds the only scheme the project shares, in lint and not in a hook", async () => {
    const root = tempProject({ ...app, ...scheme("My App") });
    const document = await succeed(root, "init", "--project", "macos-app", "--add-tools", "xcodebuild");

    expect(document.selections?.xcode).toEqual({ scheme: "My App" });
    expect(scripts(root)["lint:xcode"]).toBe(
      'xcodebuild -quiet -scheme "My App" -destination platform=macOS build CODE_SIGNING_ALLOWED=NO',
    );
    expect(scripts(root).lint).toContain("npm run lint:xcode");
    expect(document.hooks.map(({ name }) => name)).not.toContain("xcodebuild");
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("asks for a scheme when the project shares several or none, and takes --xcode-scheme", async () => {
    const root = tempProject({ ...app, ...scheme("App"), ...scheme("App Beta") });
    const refused = await runJson(["init", "--project", "macos-app", "--add-tools", "xcodebuild"], root);

    expect(refused.code).toBe(1);
    expect(refused.document.diagnostics[0]?.message).toContain("The project shares App, App Beta");
    expect(refused.document.diagnostics[0]?.message).toContain("--xcode-scheme <name>");

    const flags = ["--add-tools", "xcodebuild", "--xcode-scheme"];
    const unsafe = await runJson(["init", "--project", "macos-app", ...flags, "$(id)"], root);

    expect(unsafe.document.diagnostics[0]?.code).toBe("SELECTION_INVALID_XCODE_SCHEME");
    expect(existsSync(join(root, "package.json"))).toBe(false);

    await succeed(root, "init", "--project", "macos-app", ...flags, "App Beta");
    expect(scripts(root)["lint:xcode"]).toContain('-scheme "App Beta"');

    const cleared = await succeed(root, "update", "--xcode-scheme=");

    expect(cleared.selections).not.toHaveProperty("xcode");
    expect(scripts(root)).not.toHaveProperty("lint:xcode");
  });

  it("saves the scheme of a nested app with that directory", async () => {
    const nested = Object.fromEntries(
      Object.entries({ ...app, ...scheme("App") }).map(([path, text]) => [`apps/mac/${path}`, text]),
    );
    const root = tempProject({ "package.json": '{ "name": "root", "private": true }\n', ...nested });

    writeFiles(root, {
      "../selections.json": JSON.stringify({
        version: 1,
        project: "node",
        layout: "nested",
        packages: ["apps/mac"],
        overrides: { "apps/mac": { tools: ["prettier", "swift-format", "xcodebuild"] } },
      }),
    });

    const document = await succeed(root, "init", "--config", "../selections.json");

    expect(document.selections?.overrides?.["apps/mac"]).toMatchObject({
      project: "macos-app",
      xcode: { scheme: "App" },
    });
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });
});

describe("the wizard's Xcode scheme step", () => {
  const question = "Which Xcode scheme should the build check build?";
  const tools = ["prettier", "swift-format", "xcodebuild"];

  it("offers the schemes the project shares, and can leave the check for later", async () => {
    const root = tempProject({ ...app, ...scheme("App"), ...scheme("App Beta") });
    const answers = (name: string) => ["macos-app", "customize", ["swift"], [], tools, "plain", name, "generate"];
    const { code, asked, notes } = await runTerminal(["init"], root, answers("App Beta"));

    expect(code, notes.join("\n")).toBe(0);
    expect(asked).toContain(`${question} The project shares App, App Beta.`);
    expect(scripts(root)["lint:xcode"]).toContain('-scheme "App Beta"');

    const later = tempProject(app);

    expect((await runTerminal(["init"], later, answers(""))).code).toBe(0);
    expect(scripts(later)).not.toHaveProperty("lint:xcode");
  });

  it("isn't asked when the project shares one scheme", async () => {
    const root = tempProject({ ...app, ...scheme("App") });
    const { code, asked } = await runTerminal(["init"], root, [
      ...["macos-app", "customize", ["swift"], [], tools, "plain"],
      "generate",
    ]);

    expect(code).toBe(0);
    expect(asked.some((message) => message.startsWith(question))).toBe(false);
    expect(scripts(root)["lint:xcode"]).toContain("-scheme App ");
  });
});
