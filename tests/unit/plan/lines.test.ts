import { describe, expect, it } from "vitest";
import { createPlan } from "../../../src/generator/plan/index.js";
import type { OwnershipState } from "../../../src/schemas/state.js";
import { applied, inputFor, selectionsFor } from "../../fixtures/memory.js";

const files = { "src/index.js": "export {};\n" };

/**
 * Applies a first plan and returns the project and the state it wrote.
 */
function firstRun(start: Record<string, string>): { after: Record<string, string>; state: OwnershipState } {
  const after = applied(start, createPlan(inputFor(start)));

  return { after, state: JSON.parse(after[".configra/state.json"] ?? "{}") as OwnershipState };
}

describe("planning owned lines", () => {
  it("adds Configra's lines after the project's own and owns only its lines", () => {
    const start = { ...files, ".gitignore": "secret.txt\n" };
    const plan = createPlan(inputFor(start));
    const gitignore = plan.writes.find((write) => write.path === ".gitignore")?.content ?? "";
    const owned = plan.state.files[".gitignore"];

    expect(gitignore.startsWith("secret.txt\n")).toBe(true);
    expect(gitignore).toContain("node_modules/\n");
    expect(owned?.kind === "lines" && owned.lines).not.toContain("secret.txt");
    expect(plan.changes.find((change) => change.path === ".gitignore")?.action).toBe("update");
  });

  it("raises a conflict for an owned line the project deleted", () => {
    const { after, state } = firstRun(files);

    after[".gitignore"] = (after[".gitignore"] ?? "").replace("node_modules/\n", "");

    const plan = createPlan(inputFor(after, selectionsFor(), { state }));

    expect(plan.conflicts.map((conflict) => [conflict.id, conflict.kind])).toContainEqual([
      ".gitignore#node_modules/",
      "deleted-owned",
    ]);
  });

  it("removes only its own lines when the tool is removed, and deletes a file left empty", () => {
    const start = { ...files, ".gitignore": "secret.txt\n" };
    const { after, state } = firstRun(start);
    const tools = selectionsFor().tools.filter((tool) => tool !== "gitignore");
    const plan = createPlan(inputFor(after, selectionsFor({ tools }), { state }));
    const write = plan.writes.find((item) => item.path === ".gitignore");

    expect(write?.content).toBe("secret.txt\n");
    expect(plan.state.files[".gitignore"]).toBeUndefined();

    const bare = firstRun(files);
    const emptied = createPlan(inputFor(bare.after, selectionsFor({ tools }), { state: bare.state }));

    expect(emptied.changes.find((change) => change.path === ".gitignore")?.action).toBe("delete");
  });

  it("recognizes its first line in a file that starts with a byte-order mark", () => {
    const start = { ...files, ".gitattributes": "\uFEFF*.bat text eol=crlf\n" };
    const { after, state } = firstRun(start);

    expect(after[".gitattributes"]).toBe("\uFEFF* text=auto eol=lf\n\n*.bat text eol=crlf\n");

    const again = createPlan(inputFor(after, selectionsFor(), { state }));

    expect(again.conflicts).toEqual([]);
    expect(again.changes).toEqual([]);

    const tools = selectionsFor().tools.filter((tool) => tool !== "gitattributes");
    const removed = createPlan(inputFor(after, selectionsFor({ tools }), { state }));

    expect(removed.writes.find((write) => write.path === ".gitattributes")?.content).toBe(start[".gitattributes"]);
  });

  it("keeps a contradicting project rule out until it's replaced", () => {
    const start = { ...files, ".gitattributes": "* text eol=crlf\n" };
    const plan = createPlan(inputFor(start));

    expect(plan.conflicts.some((conflict) => conflict.path === ".gitattributes")).toBe(true);
    expect(plan.writes.find((write) => write.path === ".gitattributes")).toBeUndefined();

    const replaced = createPlan(inputFor(start, selectionsFor(), { onConflict: "replace" }));

    expect(replaced.writes.find((write) => write.path === ".gitattributes")?.content).not.toContain("eol=crlf");
  });
});
