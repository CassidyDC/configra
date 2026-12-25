/**
 * Clean consumer installs for the macOS app preset, with Apple's swift-format, SwiftLint, and Xcode. They run on
 * macOS alone. SwiftLint and the build need Xcode itself, where swift-format also comes with the Command Line Tools. These
 * tests install from the npm registry, so they need network access. Run them with `npm run test:consumer`.
 */

import spawn from "cross-spawn";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { macosApp } from "../fixtures/xcode.js";
import { tempProject, writeFiles } from "../helpers.js";
import { configra, exec, expectFailures, expectPass, expectScriptsPass } from "./commands.js";

const isMac = process.platform === "darwin";
const runs = (executable: string, ...args: string[]) => spawn.sync(executable, args).status === 0;

// A missing program fails instead of skipping the tests where CONFIGRA_EXPECT_PROGRAMS is set. Xcode has a
// variable of its own, because the test VMs have only the Command Line Tools.
const expected = process.env.CONFIGRA_EXPECT_PROGRAMS === "1";
const expectsXcode = process.env.CONFIGRA_EXPECT_XCODE === "1";

const hasSwiftFormat = isMac && (expected || runs("xcrun", "swift-format", "--version"));
const hasXcode = isMac && (expectsXcode || runs("xcodebuild", "-version"));
const hasSwiftLint = hasXcode && (expectsXcode || runs("swiftlint", "version"));

const badFormat = "struct Widget {\n  let size: Int = 1;\n}\n";

/** Formatted code whose force cast only SwiftLint reports. */
const badLint = "func count(_ value: Any) -> Int {\n    value as! Int\n}\n";

/**
 * Starts a Git repository for a project.
 */
function initGit(root: string): void {
  expectPass(root, "git", "init", "--initial-branch=main");
  expectPass(root, "git", "config", "user.email", "test@example.com");
  expectPass(root, "git", "config", "user.name", "Test");
}

describe.skipIf(!hasSwiftFormat)("macOS app preset consumer install", () => {
  it("checks and formats Swift with swift-format, and leaves Xcode's files and builds alone", async () => {
    const root = tempProject({
      ...macosApp,
      ".build/checkouts/Lib/Lib.swift": badFormat,
      "App.xcodeproj/Template.swift": badFormat,
    });

    initGit(root);
    await configra(root, "init", "--project", "macos-app", "--install", "--install-hooks");
    expectScriptsPass(root);
    expectFailures(root, [
      ["format:check", "App/Widget.swift", badFormat, "DoNotUseSemicolons"],
      ["format:check", "App/Broken.swift", "struct {\n", "Broken.swift"],

      // swift-format accepts only LF, which is why .gitattributes keeps it with the CRLF setting.
      ["format:check", "App/Crlf.swift", "struct Crlf {\r\n    let size: Int = 1\r\n}\r\n", "Crlf.swift"],
    ]);

    expectPass(root, "git", "add", "--all");
    expectPass(root, "git", "commit", "-m", "Set up the checks");
    writeFiles(root, { "App/Widget.swift": badFormat, "App/Other.swift": badFormat });
    expectPass(root, "git", "add", "App/Widget.swift");

    const rejected = exec(root, "git", "commit", "-m", "Add a widget");

    expect(rejected.status, rejected.output).not.toBe(0);
    expect(rejected.output).toContain("App/Widget.swift");
    expect(rejected.output).not.toContain("App/Other.swift");

    expectPass(root, "npm", "run", "format");
    expect(readFileSync(join(root, "App/Widget.swift"), "utf8")).toBe("struct Widget {\n    let size: Int = 1\n}\n");
    expect(readFileSync(join(root, "App.xcodeproj/Template.swift"), "utf8")).toBe(badFormat);

    for (const path of ["App/Assets.xcassets/Contents.json", "App/Localizable.xcstrings"] as const) {
      expect(readFileSync(join(root, path), "utf8")).toBe(macosApp[path]);
    }

    expectPass(root, "git", "add", "--all");
    expectPass(root, "git", "commit", "-m", "Add a widget");
    await configra(root, "update", "--dry-run", "--exit-code");
  });
});

describe.skipIf(!hasSwiftLint)("SwiftLint consumer install", () => {
  it("lints without the rules swift-format has, and takes the project's own settings", async () => {
    const root = tempProject({
      ...macosApp,
      ".build/checkouts/Lib/Lib.swift": badLint,

      // swift-format writes the trailing comma that SwiftLint's default rules forbid.
      "App/List.swift": "// TODO: Add more.\nlet sizes = [\n    1,\n    2,\n]\n",
    });

    await configra(root, "init", "--project", "macos-app", "--add-tools", "swiftlint", "--install");
    expectScriptsPass(root);

    const clean = exec(root, "npm", "run", "lint:swift");

    // SwiftLint warns about a rule or a key in its configuration that it doesn't know.
    expect(clean.output).not.toMatch(/warning|not a valid rule|invalid/i);
    expectFailures(root, [["lint:swift", "App/Cast.swift", badLint, "force_cast"]]);

    const entry = readFileSync(join(root, ".swiftlint.yml"), "utf8");

    writeFiles(root, {
      ".swiftlint.yml": `${entry}disabled_rules:\n  - force_cast\nexcluded:\n  - App/Generated\n`,
      "App/Cast.swift": badLint,
      "App/Generated/Long.swift": "func f(_ value: String?) -> String {\n    try! String(value!.reversed())\n}\n",
    });
    expectPass(root, "npm", "run", "lint:swift");
  });
});

describe.skipIf(!hasXcode)("Xcode build consumer install", () => {
  it("builds the shared scheme without a signing certificate, and fails for code that doesn't compile", async () => {
    const root = tempProject(macosApp);

    initGit(root);
    await configra(root, "init", "--project", "macos-app", "--add-tools", "xcodebuild", "--install", "--install-hooks");
    expectScriptsPass(root);
    writeFiles(root, { "App/Broken.swift": 'let broken: Int = "one"\n' });

    const build = exec(root, "npm", "run", "lint");

    expect(build.status, build.output).not.toBe(0);
    expect(build.output).toContain("cannot convert value of type 'String'");

    // The hook checks the formatting alone.
    expectPass(root, "git", "add", "--all");
    expectPass(root, "git", "commit", "-m", "Add broken code");
  });
});
