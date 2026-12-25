import { describe, expect, it } from "vitest";
import { nodeEngineRange } from "../../../src/constants.js";
import { createPlan, type Plan } from "../../../src/generator/plan/index.js";
import { inputFor } from "../../fixtures/memory.js";

const files = { "src/index.js": "export {};\n" };

/**
 * Returns the planned `package.json` as an object.
 */
function packageJson(plan: Plan): Record<string, unknown> {
  return JSON.parse(plan.writes.find((write) => write.path === "package.json")?.content ?? "{}") as Record<
    string,
    unknown
  >;
}

describe("planning scripts and settings", () => {
  it("adds a script per check and the aggregate lint, fix, and format scripts", () => {
    const plan = createPlan(inputFor(files));
    const names = plan.scripts.map((script) => script.name);
    const checks = plan.checks.filter((check) => check.aggregate === "lint").map((check) => check.script);
    const lint = plan.scripts.find((script) => script.name === "lint");

    expect(names).toEqual([...checks, "lint", "lint:fix", "format:check", "format"]);
    expect(lint?.command).toBe(checks.map((script) => `npm run ${script}`).join(" && "));
    expect(plan.scripts.filter((script) => script.writes).map((script) => script.name)).toEqual([
      "lint:fix",
      "format",
    ]);
    expect(packageJson(plan).scripts).toEqual(
      Object.fromEntries(plan.scripts.map((script) => [script.name, script.command])),
    );
  });

  it("marks a manifest it creates private and sets the Node.js engine", () => {
    const manifest = packageJson(createPlan(inputFor(files)));

    expect(manifest.private).toBe(true);
    expect(manifest.engines).toEqual({ node: nodeEngineRange });
  });

  it("leaves an existing manifest's settings and warns about an engine below the minimum", () => {
    const existing = createPlan(inputFor({ ...files, "package.json": '{\n  "name": "example"\n}\n' }));
    const old = createPlan(inputFor({ ...files, "package.json": '{\n  "engines": { "node": ">=18" }\n}\n' }));

    expect(packageJson(existing).private).toBeUndefined();
    expect(packageJson(existing).engines).toBeUndefined();
    expect(old.diagnostics).toContainEqual(
      expect.objectContaining({ code: "PLAN_ENGINES_BELOW_MINIMUM", severity: "warning", path: "package.json" }),
    );
    expect(packageJson(old).engines).toEqual({ node: ">=18" });
  });
});
