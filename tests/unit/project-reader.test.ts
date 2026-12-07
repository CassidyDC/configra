import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCliArgs, type ParsedArgs } from "../../src/cli/args.js";
import { planWorkflow } from "../../src/cli/commands/workflow.js";
import { readVersion } from "../../src/cli/version.js";
import { memoryReader } from "../../src/platform/project.js";
import { fakeRunner } from "../helpers.js";

const root = resolve("/memory/site");

describe("the memory project reader", () => {
  const reader = memoryReader(
    {
      "package.json": '{ "name": "app" }\n',
      "src/index.js": "export {};\n",
      "empty/": "",
      "../package.json": '{ "type": "commonjs" }\n',
    },
    root,
  );

  it("reads files, directories, and missing paths", () => {
    expect(reader.entry(resolve(root, "package.json"))).toMatchObject({ kind: "file", content: '{ "name": "app" }\n' });
    expect(reader.entry(resolve(root, "src")).kind).toBe("directory");
    expect(reader.entry(resolve(root, "empty")).kind).toBe("directory");
    expect(reader.entry(resolve(root, "missing.txt")).kind).toBe("missing");
    expect(reader.readFile(resolve(root, "src/index.js"))).toBe("export {};\n");
    expect(reader.isDirectory(root)).toBe(true);
  });

  it("lists a directory's entries in name order", () => {
    expect(reader.list(root)).toEqual([
      { name: "empty", directory: true, symlink: false },
      { name: "package.json", directory: false, symlink: false },
      { name: "src", directory: true, symlink: false },
    ]);
    expect(reader.list(resolve(root, "missing"))).toEqual([]);
  });

  it("finds the nearest ancestor that holds a name", () => {
    expect(reader.findUp(resolve(root, "src"), "package.json")).toBe(root);
    expect(reader.findUp(resolve(root, "src"), ".git")).toBeUndefined();
  });

  it("plans a project without touching the disk", () => {
    const parsed = parseCliArgs(["init", "--dry-run", "--languages", "javascript", "--json"]);
    const memory = memoryReader(
      { "src/index.js": "export {};\n", "../package.json": '{ "type": "commonjs" }\n' },
      root,
    );

    const result = planWorkflow("init", parsed.args as ParsedArgs, {
      cwd: root,
      version: readVersion(),
      runner: fakeRunner,
      interactive: false,
      reader: memory,
    });

    expect(result.document.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(result.document.discovery?.languages ?? result.plan?.selections.languages).toContain("javascript");

    // The enclosing manifest above the project sets the module type of the new package.json.
    const manifest = result.plan?.writes.find((write) => write.path === "package.json")?.content ?? "";

    expect(JSON.parse(manifest)).toMatchObject({ type: "commonjs" });
  });
});
