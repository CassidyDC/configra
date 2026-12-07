import { describe, expect, it } from "vitest";
import { createPlan, type Plan } from "../../../src/generator/plan/index.js";
import type { OwnershipState } from "../../../src/schemas/state.js";
import { applied, inputFor, selectionsFor } from "../../fixtures/memory.js";

const manifest = (fields: Record<string, unknown>) => `${JSON.stringify({ name: "example", ...fields }, null, 2)}\n`;
const files = { "src/index.js": "export {};\n", "package.json": manifest({}) };

/**
 * Applies a first plan and returns the project and the state it wrote.
 */
function firstRun(start: Record<string, string>): { after: Record<string, string>; state: OwnershipState } {
  const after = applied(start, createPlan(inputFor(start)));

  return { after, state: JSON.parse(after[".configra/state.json"] ?? "{}") as OwnershipState };
}

/**
 * Returns the planned `package.json` as an object.
 */
function packageJson(plan: Plan): Record<string, Record<string, string>> {
  return JSON.parse(plan.writes.find((write) => write.path === "package.json")?.content ?? "{}") as Record<
    string,
    Record<string, string>
  >;
}

describe("planning a manifest", () => {
  it("adds dependencies and scripts beside the project's fields and records the dependency changes", () => {
    const plan = createPlan(inputFor(files));
    const written = packageJson(plan);
    const change = plan.changes.find((item) => item.path === "package.json");

    expect(written.name).toBe("example");
    expect(written.devDependencies).toEqual(plan.dependencies.npm.add);
    expect(Object.keys(plan.dependencies.npm.add)).toContain("@eslint/js");
    expect(written.scripts?.lint).toBe(plan.scripts.find((script) => script.name === "lint")?.command);
    expect(change?.reason).toMatch(/^Update \d+ dependency declarations and \d+ scripts$/);
    expect(plan.state.files["package.json"]?.kind).toBe("fields");
  });

  it("says it adds the fields to a manifest it creates", () => {
    const plan = createPlan(inputFor({ "src/index.js": "export {};\n" }));
    const change = plan.changes.find((item) => item.path === "package.json");

    expect(change?.action).toBe("create");
    expect(change?.reason).toMatch(/^Add \d+ dependency declarations and \d+ scripts$/);
  });

  it("keeps a compatible range and raises a conflict for one outside the tested range", () => {
    const range = createPlan(inputFor(files)).dependencies.npm.add.prettier ?? "";
    const compatible = createPlan(
      inputFor({ ...files, "package.json": manifest({ devDependencies: { prettier: range.slice(1) } }) }),
    );
    const outside = createPlan(
      inputFor({ ...files, "package.json": manifest({ devDependencies: { prettier: "^1.0.0" } }) }),
    );

    expect(compatible.dependencies.npm.add.prettier).toBeUndefined();
    expect(compatible.conflicts).toEqual([]);
    expect(outside.conflicts.map((conflict) => [conflict.id, conflict.kind])).toEqual([
      ["package.json#/devDependencies/prettier", "unowned-content"],
    ]);
  });

  it("says why a TypeScript newer than the tested range breaks the ESLint setup", () => {
    const typescript = selectionsFor({ languages: ["typescript"] });
    const conflictFor = (range: string) =>
      createPlan(
        inputFor({ ...files, "package.json": manifest({ devDependencies: { typescript: range } }) }, typescript),
      ).conflicts.find((conflict) => conflict.id === "package.json#/devDependencies/typescript")?.message;

    expect(conflictFor("^7.0.2")).toMatch(
      /^devDependencies\.typescript in package\.json is already "\^7\.0\.2"; Configra would set "~\d+\.\d+\.\d+"\. ESLint reads TypeScript through typescript-eslint, which supports TypeScript only up to the tested range\. With a newer TypeScript, the npm install fails, or ESLint stops with an error\.$/,
    );
    expect(conflictFor("^5.0.0")).not.toContain("typescript-eslint");
  });

  it("checks a production dependency's range instead of adding a development one", () => {
    const plan = createPlan(inputFor({ ...files, "package.json": manifest({ dependencies: { prettier: "^1.0.0" } }) }));
    const replaced = createPlan(
      inputFor({ ...files, "package.json": manifest({ dependencies: { prettier: "^1.0.0" } }) }, selectionsFor(), {
        onConflict: "replace",
      }),
    );

    expect(plan.conflicts.map((conflict) => conflict.id)).toEqual(["package.json#/dependencies/prettier"]);
    expect(packageJson(plan).devDependencies?.prettier).toBeUndefined();
    expect(packageJson(replaced).dependencies?.prettier).toBe(replaced.dependencies.npm.add.prettier);
  });

  it("removes a competing field in the same write and reports it alone when nothing else changes", () => {
    const { after, state } = firstRun(files);
    const settled = JSON.parse(after["package.json"] ?? "{}") as Record<string, unknown>;

    after["package.json"] = `${JSON.stringify({ ...settled, prettier: { semi: false } }, null, 2)}\n`;

    const kept = createPlan(inputFor(after, selectionsFor(), { state, onConflict: "retain" }));
    const replaced = createPlan(inputFor(after, selectionsFor(), { state, onConflict: "replace" }));
    const change = replaced.changes.find((item) => item.path === "package.json");

    expect(kept.conflicts.map((conflict) => [conflict.id, conflict.kind])).toEqual([
      ["package.json#/prettier", "competing-config"],
    ]);
    expect(kept.diagnostics.map((diagnostic) => diagnostic.code)).toContain("PLAN_RETAINED_CONFIG_INCOMPATIBLE");
    expect(change?.reason).toBe("Remove competing configuration");
    expect(change?.details).toEqual([{ kind: "remove-field", target: "/prettier", previous: { semi: false } }]);
    expect(replaced.writes.filter((write) => write.path === "package.json")).toHaveLength(1);
    expect(packageJson(replaced)).toEqual(settled);
  });

  it("removes the dependencies of a removed tool and records them", () => {
    const { after, state } = firstRun(files);
    const tools = selectionsFor().tools.filter((tool) => tool !== "markdownlint");
    const plan = createPlan(inputFor(after, selectionsFor({ tools }), { state }));

    expect(plan.dependencies.npm.remove).toEqual(["markdownlint-cli2"]);
    expect(packageJson(plan).devDependencies?.["markdownlint-cli2"]).toBeUndefined();
  });

  it("decodes Composer package names that hold a slash", () => {
    const plan = createPlan(inputFor({ ...files, "index.php": "<?php\n" }, selectionsFor({ languages: ["php"] })));

    expect(Object.keys(plan.dependencies.composer.add)).toContain("phpstan/phpstan");
  });

  it("reports a manifest that isn't a JSON object and leaves it unchanged", () => {
    const plan = createPlan(inputFor({ ...files, "package.json": "[]\n" }));

    expect(plan.diagnostics.map((diagnostic) => diagnostic.code)).toContain("PLAN_MANIFEST_INVALID");
    expect(plan.writes.find((write) => write.path === "package.json")).toBeUndefined();
  });
});
