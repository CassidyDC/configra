import { describe, expect, it } from "vitest";
import { defaultTools, normalizeSelections } from "../../src/generator/normalize.js";

describe("normalizeSelections", () => {
  it("fills preset defaults", () => {
    const { selections, diagnostics } = normalizeSelections({}, undefined, "node");

    expect(diagnostics).toEqual([]);
    expect(selections).toMatchObject({
      project: "node",
      languages: ["javascript"],
      ui: [],
      standards: { javascript: "community" },
      tools: ["editorconfig", "gitignore", "gitattributes", "prettier", "markdownlint", "eslint", "lefthook"],
      commitMessages: "plain",
    });
  });

  it("lets flags override saved values and saved values override defaults", () => {
    const { selections } = normalizeSelections(
      { languages: ["typescript"], commitMessages: "conventional" },
      { version: 1, project: "node", languages: ["javascript"], ui: ["react"], commitMessages: "off" },
      "node",
    );

    expect(selections?.languages).toEqual(["typescript"]);
    expect(selections?.ui).toEqual(["react"]);
    expect(selections?.commitMessages).toBe("conventional");
  });

  it("turns commit-message checks off by default when Lefthook isn't selected", () => {
    const tools = ["prettier", "editorconfig"];
    const unset = normalizeSelections({ tools }, undefined, "node");
    const flag = normalizeSelections({ tools, commitMessages: "plain" }, undefined, "node");
    const saved = normalizeSelections(
      { tools },
      { version: 1, project: "node", commitMessages: "conventional" },
      "node",
    );
    const codes = (result: typeof unset) => result.diagnostics.map((diagnostic) => diagnostic.code);

    expect(unset.selections?.commitMessages).toBe("off");
    expect(codes(unset)).toEqual([]);
    expect(flag.selections?.commitMessages).toBe("plain");
    expect(codes(flag)).toEqual(["SELECTION_COMMIT_MESSAGES_NEED_LEFTHOOK"]);
    expect(saved.selections?.commitMessages).toBe("conventional");
    expect(codes(saved)).toEqual(["SELECTION_COMMIT_MESSAGES_NEED_LEFTHOOK"]);
  });

  it("clears a list with an explicit empty value", () => {
    const { selections } = normalizeSelections({ ui: [] }, { version: 1, project: "node", ui: ["react"] }, "node");

    expect(selections?.ui).toEqual([]);
  });

  it("merges standards by language", () => {
    const { selections } = normalizeSelections(
      { languages: ["javascript", "typescript"], standards: ["javascript=wordpress", "typescript=wordpress"] },
      undefined,
      "node",
    );

    expect(selections?.standards).toEqual({ javascript: "wordpress", typescript: "wordpress" });
  });

  it("rejects JavaScript and TypeScript on different standards and lists the supported combinations", () => {
    const { selections, diagnostics } = normalizeSelections(
      { languages: ["javascript", "typescript"], standards: ["typescript=wordpress"] },
      undefined,
      "node",
    );

    expect(selections).toBeUndefined();
    expect(diagnostics[0]?.code).toBe("SELECTION_UNSUPPORTED_STANDARDS");
    expect(diagnostics[0]?.message).toContain("javascript=community with typescript=community");
  });

  it("rejects a tool whose language isn't selected", () => {
    const { diagnostics } = normalizeSelections({ languages: [], tools: ["eslint"] }, undefined, "node");

    expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain("SELECTION_TOOL_NEEDS_LANGUAGE");
  });

  it("rejects React without a script language", () => {
    const { diagnostics } = normalizeSelections({ languages: [], ui: ["react"], tools: [] }, undefined, "node");

    expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain("SELECTION_UI_NEEDS_LANGUAGE");
  });

  it.each([
    ["wp-content/plugins/my[plugin]", "["],
    ["wp-content/plugins/a{b}", "{"],
    ["wp-content/plugins/c$(id)d", "$"],
    ["wp-content/plugins/star*", "*"],
    ["wp-content/plugins/what?", "?"],
    ['wp-content/plugins/quote"d', '"'],
    ["wp-content/plugins/new\nline", "\n"],
  ])("rejects the package path %s and names the character", (path, character) => {
    const { diagnostics, selections } = normalizeSelections(
      { project: "wordpress-site", packages: [path] },
      undefined,
      "wordpress-site",
    );

    expect(selections).toBeUndefined();
    expect(diagnostics).toContainEqual(expect.objectContaining({ code: "SELECTION_INVALID_PACKAGE", path }));
    expect(diagnostics.find((diagnostic) => diagnostic.path === path)?.message).toContain(JSON.stringify(character));
  });

  it("rejects a package path that starts with a hyphen, which reads as an option", () => {
    const { diagnostics } = normalizeSelections(
      { project: "wordpress-site", packages: ["-x/plugin"] },
      undefined,
      "wordpress-site",
    );

    expect(diagnostics.map((diagnostic) => diagnostic.code)).toContain("SELECTION_INVALID_PACKAGE");
  });

  it("accepts letters, digits, spaces, dots, underscores, and hyphens in package paths", () => {
    const { selections } = normalizeSelections(
      { project: "wordpress-site", packages: ["wp-content/plugins/My Shop_2.0-beta", "wp-content/themes/thème"] },
      undefined,
      "wordpress-site",
    );

    expect(selections?.packages).toEqual(["wp-content/plugins/My Shop_2.0-beta", "wp-content/themes/thème"]);
  });

  it("rejects selected packages outside the WordPress preset and paths outside the project", () => {
    const node = normalizeSelections({ packages: ["plugins/a"] }, undefined, "node");
    const escaping = normalizeSelections({ packages: ["../elsewhere"] }, undefined, "node");

    expect(node.diagnostics.map((diagnostic) => diagnostic.code)).toContain("SELECTION_PACKAGES_UNSUPPORTED");
    expect(escaping.diagnostics.map((diagnostic) => diagnostic.code)).toContain("SELECTION_INVALID_PACKAGE");
  });

  it("derives default tools from the languages", () => {
    expect(defaultTools(["typescript"])).toContain("eslint");
    expect(defaultTools(["css", "php"])).toEqual([
      "editorconfig",
      "gitignore",
      "gitattributes",
      "prettier",
      "markdownlint",
      "stylelint",
      "php-lint",
      "phpcs",
      "phpstan",
      "lefthook",
    ]);
  });
});
