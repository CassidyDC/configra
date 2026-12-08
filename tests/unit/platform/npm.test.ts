import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { enclosingWorkspaceRoot, workspaceName } from "../../../src/platform/package-managers/npm.js";
import { memoryReader } from "../../../src/platform/project.js";
import { duplicateWorkspaces, matchWorkspaces, scopedName } from "../../../src/generator/workspaces.js";

const workspace = resolve("/repo");

/**
 * Returns where npm would install for a project inside a workspace with the given patterns.
 */
function installRoot(member: string, workspaces: unknown): string | undefined {
  const reader = memoryReader(
    { "package.json": JSON.stringify({ workspaces }), [`${member}/package.json`]: "{}" },
    workspace,
  );

  return enclosingWorkspaceRoot(resolve(workspace, member), reader);
}

describe("enclosing npm workspaces", () => {
  it("finds the workspace root that lists the project, in the array or the object form", () => {
    expect(installRoot("packages/app", ["packages/*"])).toBe(workspace);
    expect(installRoot("packages/app", { packages: ["./packages/*/"] })).toBe(workspace);
    expect(installRoot("tools/app", ["packages/*"])).toBeUndefined();
  });

  it("leaves out a project that a negated pattern excludes", () => {
    expect(installRoot("packages/legacy", ["packages/*", "!packages/legacy"])).toBeUndefined();
    expect(installRoot("packages/app", ["packages/*", "!packages/legacy"])).toBe(workspace);
  });

  it("applies the patterns in order, so a later pattern can add a project back", () => {
    expect(installRoot("packages/legacy", ["packages/*", "!packages/legacy", "packages/legacy"])).toBe(workspace);
  });
});

describe("registered npm workspaces", () => {
  const manifests: Record<string, unknown> = {
    "packages/app": { name: "@acme/app" },
    "packages/legacy": { name: "legacy" },
    "packages/@acme/unnamed": {},
    "tools/cli": {},
    "build/pkg": { name: "built" },
  };

  const found = (workspaces: unknown, directories = Object.keys(manifests)) =>
    matchWorkspaces({ workspaces }, directories, (path) => manifests[path]);

  it("names a workspace after its manifest, or after its folder and scope folder as npm does", () => {
    expect(workspaceName({ name: "@acme/app" }, "packages/app")).toBe("@acme/app");
    expect(workspaceName({}, "tools/cli")).toBe("cli");
    expect(workspaceName({ name: "" }, "packages/@acme/unnamed")).toBe("@acme/unnamed");
  });

  it("lists the directories that match the patterns and hold a manifest", () => {
    expect(found(["packages/*", "!packages/legacy"])).toEqual([{ name: "@acme/app", path: "packages/app" }]);
    expect(found({ packages: ["./tools/*/"] })).toEqual([{ name: "cli", path: "tools/cli" }]);
    expect(found(["packages/**"]).map((workspace) => workspace.name)).toEqual(["@acme/unnamed", "@acme/app", "legacy"]);
    expect(found(undefined)).toEqual([]);
  });

  it("finds a directory a pattern names outright, wherever it is, and skips one without a manifest", () => {
    expect(found(["build/pkg", "missing"], [])).toEqual([{ name: "built", path: "build/pkg" }]);
  });

  it("reports each name that more than one workspace registers", () => {
    const duplicates = duplicateWorkspaces([
      { name: "a", path: "packages/a" },
      { name: "b", path: "packages/b" },
      { name: "a", path: "libs/a" },
    ]);

    expect(duplicates.map((diagnostic) => diagnostic.code)).toEqual(["SELECTION_WORKSPACE_DUPLICATE"]);
    expect(duplicates[0]?.message).toContain("packages/a and libs/a");
  });

  it("recognizes a scoped name, which can't be a path", () => {
    expect(scopedName.test("@acme/app")).toBe(true);
    expect(scopedName.test("packages/app")).toBe(false);
    expect(scopedName.test("@acme")).toBe(false);
  });
});
