import { describe, expect, it } from "vitest";
import { deleteAt, editLines, fromPointer, serializeJson, setAt, toPointer } from "../../src/generator/edits.js";

describe("JSON edits", () => {
  it("round-trips JSON Pointers for scoped package names", () => {
    const pointer = toPointer(["devDependencies", "@eslint/js"]);

    expect(pointer).toBe("/devDependencies/@eslint~1js");
    expect(fromPointer(pointer)).toEqual(["devDependencies", "@eslint/js"]);
  });

  it("inserts dependencies in sorted position and keeps other key order", () => {
    const updated = setAt(
      { name: "x", devDependencies: { a: "1", c: "1" }, scripts: {} },
      ["devDependencies", "b"],
      "2",
    );

    expect(Object.keys(updated)).toEqual(["name", "devDependencies", "scripts"]);
    expect(Object.keys(updated.devDependencies as object)).toEqual(["a", "b", "c"]);
  });

  it("drops parent objects a removal leaves empty", () => {
    expect(deleteAt({ scripts: { lint: "x" }, name: "y" }, ["scripts", "lint"])).toEqual({ name: "y" });
  });

  it("keeps the original indentation and line endings", () => {
    expect(serializeJson({ a: 1 }, '{\r\n\t"b": 2\r\n}\r\n')).toBe('{\r\n\t"a": 1\r\n}\r\n');
  });

  it("uses the given indentation when the original shows none", () => {
    expect(serializeJson({ a: 1 }, "{}\n", "\t")).toBe('{\n\t"a": 1\n}\n');
    expect(serializeJson({ a: 1 }, '{"b":2}', "\t")).toBe('{\n\t"a": 1\n}\n');
    expect(serializeJson({ a: 1 }, '{\n  "b": 2\n}\n', "\t")).toBe('{\n  "a": 1\n}\n');
  });
});

describe("line edits", () => {
  it("appends new lines in one group and removes only the listed lines", () => {
    expect(editLines("dist/\n# mine\n", ["node_modules/"], ["dist/"])).toBe("# mine\n\nnode_modules/\n");
  });

  it("preserves CRLF line endings", () => {
    expect(editLines("a\r\n", ["b"], [])).toBe("a\r\n\r\nb\r\n");
  });

  it("puts lines first when they have to come before the project's own", () => {
    expect(editLines("# mine\na\n", ["b"], [], "start")).toBe("b\n\n# mine\na\n");
    expect(editLines("\uFEFFa\r\n", ["b"], [], "start")).toBe("\uFEFFb\r\n\r\na\r\n");
    expect(editLines(undefined, ["b"], [], "start")).toBe("b\n");
  });

  it("puts a line after the last one it has to override, and otherwise first", () => {
    const follows = (line: string, other: string) => line !== "all" && other.startsWith("all");
    const edit = (original: string, add: string[]) => editLines(original, add, [], "start", follows);

    expect(edit("all\n\n# mine\na\n", ["go"])).toBe("all\ngo\n\n# mine\na\n");
    expect(edit("all\ngo\nsub\n", ["php"])).toBe("all\nphp\ngo\nsub\n");
    expect(edit("a\nall too\nb\n", ["all", "go", "php"])).toBe("all\n\na\nall too\ngo\nphp\nb\n");
    expect(edit("a\ngo\n", ["all", "php"])).toBe("all\nphp\n\na\ngo\n");
  });

  it("leaves no blank line behind when it removes the first line", () => {
    expect(editLines("b\n\n# mine\na\n", [], ["b"])).toBe("# mine\na\n");
    expect(editLines("\uFEFFb\n\na\n", [], ["b"])).toBe("\uFEFFa\n");
    expect(editLines("\na\nb\n", [], ["b"])).toBe("\na\n");
  });
});
