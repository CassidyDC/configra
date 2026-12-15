import { format } from "prettier";
import { describe, expect, it } from "vitest";
import { addJsoncItem, parseJsonc, removeJsoncItem, removeJsoncKey, setJsoncKey } from "../../src/generator/jsonc.js";

const style = { indentStyle: "space", indentSize: 2, lineWidth: 80 } as const;

const settings = `{
  // The team's own settings.
  "editor.rulers": [80], // keep
  /* Excluded from search */
  "search.exclude": { "dist": true },
  "recommendations": [
    "acme.one", // first
    "acme.two",
  ],
}
`;

describe("editing JSON with comments", () => {
  it("parses comments, trailing commas, a byte-order mark, and a blank file, and rejects the rest", () => {
    expect(parseJsonc(`\uFEFF${settings}`)).toEqual({
      "editor.rulers": [80],
      "search.exclude": { dist: true },
      recommendations: ["acme.one", "acme.two"],
    });
    expect(parseJsonc(" \n")).toEqual({});
    expect(parseJsonc("[]")).toBeUndefined();
    expect(parseJsonc('{ "a": }')).toBeUndefined();
  });

  it("adds a key and an item and leaves every other character alone", () => {
    const keyed = setJsoncKey(settings, ["editor.formatOnSave"], true, style);
    const listed = addJsoncItem(keyed, ["recommendations"], "acme.three", style);

    expect(keyed).toBe(settings.replace("  ],\n}", '  ],\n  "editor.formatOnSave": true,\n}'));
    expect(listed).toBe(keyed.replace('    "acme.two",\n', '    "acme.two",\n    "acme.three",\n'));
  });

  it("puts a comment's line before the new key when the last key has no comma", () => {
    expect(setJsoncKey('{\n  "a": 1 // one\n}\n', ["b"], 2, style)).toBe('{\n  "a": 1, // one\n  "b": 2\n}\n');
    expect(setJsoncKey("{\n  // Nothing yet.\n}\n", ["b"], 2, style)).toBe('{\n  // Nothing yet.\n  "b": 2\n}\n');
  });

  it("removes what it added and gets the original back", () => {
    const changed = addJsoncItem(
      setJsoncKey(setJsoncKey(settings, ["[css]", "a"], "x", style), ["search.exclude", "build"], true, style),
      ["recommendations"],
      "acme.three",
      style,
    );

    const restored = removeJsoncItem(
      removeJsoncKey(removeJsoncKey(changed, ["[css]", "a"]), ["search.exclude", "build"]),
      ["recommendations"],
      "acme.three",
      style,
    );

    expect(changed).toContain('"search.exclude": { "dist": true, "build": true }');
    expect(restored).toBe(settings);
  });

  it("keeps the comments around a removed key and item", () => {
    expect(removeJsoncKey(settings, ["editor.rulers"])).toBe(settings.replace('"editor.rulers": [80], ', ""));
    expect(removeJsoncItem(settings, ["recommendations"], "acme.one", style)).toBe(
      settings.replace('"acme.one", ', ""),
    );
    expect(removeJsoncKey('{\n  "a": 1, // one\n  "b": 2\n}\n', ["b"])).toBe('{\n  "a": 1 // one\n}\n');
  });

  it("drops a parent the removal leaves empty, unless it holds a comment", () => {
    expect(removeJsoncKey('{\n  "a": {\n    "b": 1\n  }\n}\n', ["a", "b"])).toBe("{}\n");
    expect(removeJsoncItem('{ "a": ["b"], "c": 1 }\n', ["a"], "b", style)).toBe('{ "c": 1 }\n');
    expect(removeJsoncKey('{\n  "a": {\n    // why\n    "b": 1\n  }\n}\n', ["a", "b"])).toBe(
      '{\n  "a": {\n    // why\n  }\n}\n',
    );
  });

  it("keeps Windows line endings and a byte-order mark", () => {
    const text = '\uFEFF{\r\n  "a": 1\r\n}\r\n';
    const changed = setJsoncKey(text, ["b", "c"], true, style);

    expect(changed).toBe('\uFEFF{\r\n  "a": 1,\r\n  "b": {\r\n    "c": true\r\n  }\r\n}\r\n');
    expect(removeJsoncKey(changed, ["b", "c"])).toBe(text);
  });

  it.each([
    ["2 spaces", style],
    ["tabs and a narrow line", { indentStyle: "tab", indentSize: 4, lineWidth: 60 } as const],
  ])("writes what Prettier would write with %s", async (_name, current) => {
    const check = async (text: string) => {
      const options = { parser: "json", useTabs: current.indentStyle === "tab", tabWidth: current.indentSize };

      expect(text).toBe(await format(text, { ...options, printWidth: current.lineWidth }));
    };

    let text = "";

    for (const name of [
      "prettier-vscode",
      "vscode-eslint",
      "vscode-stylelint",
      "editorconfig",
      "vscode-markdownlint",
    ]) {
      text = addJsoncItem(text, ["recommendations"], `publisher.${name}`, current);
      await check(text);
    }

    text = setJsoncKey(text, ["[javascript]", "editor.defaultFormatter"], "publisher.prettier-vscode", current);
    text = setJsoncKey(text, ["eslint.validate"], ["javascript", "typescript"], current);
    await check(text);

    for (const name of ["prettier-vscode", "vscode-eslint", "vscode-stylelint", "editorconfig"]) {
      text = removeJsoncItem(text, ["recommendations"], `publisher.${name}`, current);
      await check(text);
    }
  });
});
