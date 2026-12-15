import { describe, expect, it } from "vitest";
import { detectPackagePreset, discover } from "../../../src/generator/discover.js";
import { isSchemeName, withXcodeScheme, xcodeSettings } from "../../../src/generator/xcode.js";
import { memorySnapshot, selectionsFor } from "../../fixtures/memory.js";

const project = (settings: string) => ({ "App.xcodeproj/project.pbxproj": `buildSettings = {\n${settings}\n};\n` });
const scheme = (name: string, bundle = "App.xcodeproj") => ({
  [`${bundle}/xcshareddata/xcschemes/${name}.xcscheme`]: "<Scheme/>",
});

const build = selectionsFor({ project: "macos-app", addTools: ["xcodebuild"] });

describe("detecting a macOS app", () => {
  it("names the preset for an Xcode project that builds for macOS, and for no other platform", () => {
    const detected = (settings: string) => detectPackagePreset(memorySnapshot(project(settings)));

    expect(detected("SDKROOT = macosx;")).toBe("macos-app");
    expect(detected("MACOSX_DEPLOYMENT_TARGET = 26.0;")).toBe("macos-app");
    expect(detected('SUPPORTED_PLATFORMS = "iphoneos iphonesimulator macosx";')).toBe("macos-app");
    expect(detected("SDKROOT = iphoneos;")).toBeUndefined();
    expect(detectPackagePreset(memorySnapshot({ "Package.swift": "" }))).toBeUndefined();
  });

  it("finds Swift and nested Xcode projects, without what Xcode and Swift packages build", () => {
    const report = discover(
      memorySnapshot({
        "apps/mac/App.xcodeproj/project.pbxproj": "",
        "apps/mac/App/Main.swift": "",
        "apps/mac/.build/checkouts/Lib/package.json": "{}",
        "apps/mac/DerivedData/App/go.mod": "",
      }),
    );

    expect(report.languages).toEqual(["swift"]);
    expect(report.packages).toEqual(["apps/mac"]);
  });
});

describe("resolving the Xcode scheme", () => {
  it("lists the schemes the project and workspace share, and selects the only one", () => {
    const one = memorySnapshot({ ...project(""), ...scheme("My App"), ...scheme("My App", "App.xcworkspace") });
    const two = memorySnapshot({ ...project(""), ...scheme("App"), ...scheme("App Tests") });

    expect(withXcodeScheme(build, one).xcode).toEqual({ scheme: "My App" });
    expect(withXcodeScheme(build, two).xcode).toEqual({});
    expect(xcodeSettings(build, two)).toEqual({ shared: ["App", "App Tests"] });
  });

  it("leaves a saved scheme, and a setup without the build, alone", () => {
    const snapshot = memorySnapshot({ ...project(""), ...scheme("App") });
    const saved = { ...build, xcode: { scheme: "Other" } };

    expect(withXcodeScheme(saved, snapshot)).toBe(saved);
    expect(withXcodeScheme(selectionsFor({ project: "macos-app" }), snapshot).xcode).toEqual({});
  });

  it("takes only names that are safe in a script", () => {
    expect(["App", "My App (Beta)", "Überblick", "app-1.0+x"].filter((name) => !isSchemeName(name))).toEqual([]);
    expect(["", " App", "-scheme", "$(id)", 'a"b', "a`b", "a%b", "a;b"].filter(isSchemeName)).toEqual([]);
  });
});
