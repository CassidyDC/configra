import { describe, expect, it } from "vitest";
import { settleConflicts } from "../../src/cli/prompts/approval.js";
import type { Choice, Prompter } from "../../src/cli/prompts/prompter.js";
import type { Conflict } from "../../src/contracts.js";
import type { PlannedWorkflow } from "../../src/generator/workflow.js";

/**
 * Returns a planned workflow that raises the given conflicts.
 */
function plannedWith(conflicts: Conflict[]): PlannedWorkflow {
  return {
    command: "init",
    dryRun: false,
    configra: "0.1.0",
    target: ".",
    report: { status: "conflicts" },
    plan: { conflicts },
  } as unknown as PlannedWorkflow;
}

describe("conflict prompts", () => {
  it("says that replacing competing configuration deletes the file or removes the field", async () => {
    const offered: Array<Array<Choice<string>>> = [];
    const prompter = {
      select: ({ choices }: { choices: Array<Choice<string>> }) => {
        offered.push(choices);

        return Promise.resolve("retain");
      },
    } as unknown as Prompter;

    const conflict = (id: string, path: string, kind: Conflict["kind"]): Conflict => ({
      id,
      path,
      kind,
      message: `${id} conflicts.`,
      options: ["retain", "replace"],
    });

    await settleConflicts(
      prompter,
      plannedWith([
        conflict(".prettierrc", ".prettierrc", "competing-config"),
        conflict("package.json#/prettier", "package.json", "competing-config"),
        conflict(".editorconfig", ".editorconfig", "unowned-content"),
      ]),
      () => plannedWith([]),
    );

    const hints = offered.map((choices) => choices.find((choice) => choice.value === "replace")?.hint);

    expect(hints).toEqual([
      "Configra deletes the file and keeps no copy",
      "Configra removes the field and keeps no copy",
      "Configra overwrites it and takes ownership",
    ]);
  });
});
