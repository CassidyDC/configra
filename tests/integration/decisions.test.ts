import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decisionDiagnostics } from "../../src/generator/workflow.js";
import { runJson, tempProject } from "../helpers.js";

/** An existing project with two conflicts: its own `.editorconfig` and its own `lint` script. */
const existing = {
  ".editorconfig": "root = true\n\n[*]\nindent_size = 8\n",
  "package.json": `${JSON.stringify({ name: "app", scripts: { lint: "eslint ." } }, null, 2)}\n`,
};

const editorconfig = ".editorconfig";
const lintScript = "package.json#/scripts/lint";

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

describe("a decision for each conflict", () => {
  it("applies a mix of retain and replace and saves only the retained decision", async () => {
    const root = tempProject(existing);
    const preview = await runJson(["init", "--dry-run"], root);

    expect(preview.document.conflicts.map((conflict) => conflict.id)).toEqual([editorconfig, lintScript]);

    const { code, document } = await runJson(
      ["init", "--decision", `${editorconfig}=replace`, "--decision", `${lintScript}=retain`],
      root,
    );

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(document.conflicts.map((conflict) => [conflict.id, conflict.decision])).toEqual([
      [editorconfig, "replace"],
      [lintScript, "retain"],
    ]);
    expect(read(root, ".editorconfig")).not.toContain("indent_size = 8");
    expect((JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> }).scripts.lint).toBe(
      "eslint .",
    );
    expect((JSON.parse(read(root, ".configra/config.json")) as { decisions?: unknown }).decisions).toEqual({
      [lintScript]: "retain",
    });
  });

  it("outranks --on-conflict, which settles the rest", async () => {
    const root = tempProject(existing);
    const { code, document } = await runJson(
      ["init", "--decision", `${editorconfig}=retain`, "--on-conflict", "replace"],
      root,
    );

    expect(code, JSON.stringify(document.diagnostics)).toBe(0);
    expect(read(root, ".editorconfig")).toBe(existing[".editorconfig"]);
    expect((JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> }).scripts.lint).not.toBe(
      "eslint .",
    );
  });

  it("leaves the conflicts it doesn't name undecided", async () => {
    const root = tempProject(existing);
    const { code, document } = await runJson(["init", "--decision", `${editorconfig}=replace`], root);

    expect(code).toBe(2);
    expect(document.status).toBe("conflicts");
    expect(existsSync(join(root, ".configra"))).toBe(false);
  });

  it("stops before writing when a decision names a conflict the run doesn't raise", async () => {
    const root = tempProject(existing);
    const { code, document } = await runJson(
      ["init", "--on-conflict", "replace", "--decision", "prettier.config.js=replace"],
      root,
    );

    expect(code).toBe(1);
    expect(document.status).toBe("error");
    expect(document.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([
      expect.objectContaining({ code: "PLAN_DECISION_UNKNOWN" }),
    ]);
    expect(existsSync(join(root, ".configra"))).toBe(false);
    expect(read(root, ".editorconfig")).toBe(existing[".editorconfig"]);
  });

  it("reports an action the conflict doesn't offer", () => {
    const conflict = {
      id: editorconfig,
      path: editorconfig,
      kind: "unowned-content" as const,
      message: "Exists.",
      options: ["retain" as const],
    };

    expect(decisionDiagnostics({ [editorconfig]: "retain" }, [conflict])).toEqual([]);
    expect(decisionDiagnostics({ [editorconfig]: "replace" }, [conflict])).toEqual([
      expect.objectContaining({ code: "PLAN_DECISION_NOT_OFFERED", severity: "error", path: editorconfig }),
    ]);
  });
});
