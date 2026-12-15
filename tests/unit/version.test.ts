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

  it("prints a JSON document that matches the published version schema", async () => {
    const result = await runCli(["--version", "--json"], process.cwd());

    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      version: 1,
      configra: manifest.version,
      minimums: {
        node: "24.15.0",
        npm: "11.0.0",
        php: "7.4.0",
        composer: "2.7.0",
        git: "2.0.0",
        python: "3.11.0",
        uv: "0.8.0",
      },
    });
  });
});
