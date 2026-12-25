import { describe, expect, it } from "vitest";
import type { LanguageId } from "../../src/contracts.js";
import { defaultTools, normalizeSelections, type SelectionInput } from "../../src/generator/normalize.js";
import type { SavedConfig } from "../../src/schemas/config.js";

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

  it("names the default tools of an added language that the saved tool list leaves out", () => {
    const saved: SavedConfig = {
      version: 1,
      project: "node",
      languages: ["javascript"],
      tools: ["prettier", "eslint", "lefthook"],
    };
    const added = (input: SelectionInput) => {
      const { selections, diagnostics } = normalizeSelections(input, saved, "node");

      return { tools: selections?.tools, warnings: diagnostics };
    };
    const languages: LanguageId[] = ["javascript", "css", "php"];

    expect(added({ languages })).toEqual({
      tools: saved.tools,
      warnings: [
        {
          code: "SELECTION_LANGUAGE_WITHOUT_TOOLS",
          severity: "warning",
          message:
            "The saved tool list stays as it is when a language is added, so css and php don't get their default tools. Pass --add-tools stylelint,php-lint,phpcs,phpstan to set them up.",
        },
      ],
    });

    // Passing the tools answers the warning, and so does leaving some out on purpose.
    expect(added({ languages, addTools: ["stylelint", "php-lint", "phpcs", "phpstan"] }).warnings).toEqual([]);
    expect(
      added({ languages, addTools: ["stylelint", "php-lint", "phpcs"], removeTools: ["phpstan"] }).warnings,
    ).toEqual([]);
    expect(added({ languages, tools: ["prettier"] }).warnings).toEqual([]);

    // ESLint checks TypeScript too, and a language that's already saved adds nothing.
    expect(added({ languages: ["javascript", "typescript"] }).warnings).toEqual([]);
    expect(normalizeSelections({ languages }, { ...saved, languages }, "node").diagnostics).toEqual([]);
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

  it("rejects CSS and SCSS on different standards, which share one Stylelint installation", () => {
    const { selections, diagnostics } = normalizeSelections(
      { languages: ["css", "scss"], standards: ["css=wordpress"] },
      undefined,
      "node",
    );

    expect(selections).toBeUndefined();
    expect(diagnostics[0]?.code).toBe("SELECTION_UNSUPPORTED_STANDARDS");
    expect(diagnostics[0]?.message).toContain("css and scss share one Stylelint installation");
    expect(diagnostics[0]?.message).toContain("css=wordpress with scss=wordpress");
  });

  it("accepts Vue with the community JavaScript standard only", () => {
    const community = normalizeSelections({ languages: ["typescript"], ui: ["vue"] }, undefined, "node");
    const wordpress = normalizeSelections(
      {
        languages: ["javascript", "typescript"],
        ui: ["vue", "react"],
        standards: ["javascript=wordpress", "typescript=wordpress"],
      },
      undefined,
      "node",
    );
    const none = normalizeSelections({ languages: ["css"], ui: ["vue"] }, undefined, "node");

    expect(community.selections?.ui).toEqual(["vue"]);
    expect(wordpress.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["SELECTION_UI_STANDARD_UNSUPPORTED"]);
    expect(wordpress.diagnostics[0]?.message).toContain(
      "--standard javascript=community --standard typescript=community",
    );
    expect(none.diagnostics[0]?.message).toBe("Vue needs javascript or typescript in the language list.");
  });

  it("adds tools to and takes tools from the list the flags, the saved config, or the defaults give", () => {
    const saved = { version: 1 as const, project: "node" as const, tools: ["prettier", "eslint", "lefthook"] as const };
    const tools = (
      input: Parameters<typeof normalizeSelections>[0],
      config?: Parameters<typeof normalizeSelections>[1],
    ) => normalizeSelections({ languages: ["javascript", "typescript"], ...input }, config, "node").selections?.tools;

    expect(tools({ addTools: ["tsc"], removeTools: ["markdownlint", "gitattributes"] })).toEqual([
      "editorconfig",
      "gitignore",
      "prettier",
      "eslint",
      "tsc",
      "lefthook",
    ]);
    expect(tools({ addTools: ["tsc"] }, { ...saved, tools: [...saved.tools] })).toEqual([
      "prettier",
      "eslint",
      "tsc",
      "lefthook",
    ]);
    expect(tools({ tools: ["eslint"], addTools: ["eslint", "prettier"], removeTools: ["eslint"] })).toEqual([
      "prettier",
    ]);
    expect(
      normalizeSelections({ addTools: ["tslint"], removeTools: ["jshint"] }, undefined, "node").diagnostics.map(
        (diagnostic) => diagnostic.message,
      ),
    ).toEqual([expect.stringContaining('Unknown tool "jshint"'), expect.stringContaining('Unknown tool "tslint"')]);
  });

  it("selects Conventional Commits with commitlint and rejects it with another mode", () => {
    const fresh = normalizeSelections({ addTools: ["commitlint"] }, undefined, "node");
    const saved = normalizeSelections(
      { addTools: ["commitlint"] },
      { version: 1, project: "node", commitMessages: "plain" },
      "node",
    );
    const off = normalizeSelections({ addTools: ["commitlint"], commitMessages: "off" }, undefined, "node");
    const unhooked = normalizeSelections({ tools: ["prettier", "commitlint"] }, undefined, "node");

    expect(fresh.diagnostics).toEqual([]);
    expect(fresh.selections?.commitMessages).toBe("conventional");
    expect(saved.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["SELECTION_COMMITLINT_NEEDS_CONVENTIONAL"]);
    expect(off.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["SELECTION_COMMITLINT_NEEDS_CONVENTIONAL"]);
    expect(unhooked.selections?.commitMessages).toBe("conventional");
    expect(unhooked.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      "SELECTION_COMMIT_MESSAGES_NEED_LEFTHOOK",
    ]);
  });

  it("leaves the opt-in tools out of the defaults", () => {
    expect(defaultTools(["javascript", "typescript", "css", "scss", "php"], "node")).toEqual([
      "editorconfig",
      "gitignore",
      "gitattributes",
      "prettier",
      "markdownlint",
      "eslint",
      "stylelint",
      "php-lint",
      "phpcs",
      "phpstan",
      "lefthook",
    ]);
    expect(defaultTools(["scss"], "node")).not.toContain("stylelint");
  });

  it("derives default tools from the languages", () => {
    expect(defaultTools(["typescript"], "node")).toContain("eslint");
    expect(defaultTools(["css", "php"], "node")).toEqual([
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
