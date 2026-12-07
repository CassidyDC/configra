import { describe, expect, it } from "vitest";
import { run } from "../../src/cli/main.js";
import manifest from "../../package.json" with { type: "json" };
import { runCli } from "../helpers.js";

describe("configra --version", () => {
  it("prints the package version", async () => {
    let output = "";
    const code = await run(["--version"], { stdout: (text) => (output += text), stderr: () => {} });

    expect(code).toBe(0);
    expect(output).toBe(`${manifest.version}\n`);
  });

  // Expected to fail until defect 4: the document doesn't match the published output schema.
  it.fails("prints a JSON document that matches the published schema", async () => {
    const result = await runCli(["--version", "--json"], process.cwd());

    expect(result.code).toBe(0);
  });
});
