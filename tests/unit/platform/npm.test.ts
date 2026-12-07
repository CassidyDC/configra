import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { enclosingWorkspaceRoot } from "../../../src/platform/package-managers/npm.js";
import { memoryReader } from "../../../src/platform/project.js";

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
