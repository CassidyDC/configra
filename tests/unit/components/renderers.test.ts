import { describe, expect, it } from "vitest";
import type { Contribution, ResolvedSettings, Selections, ToolId } from "../../../src/contracts.js";
import { tools } from "../../../src/components/registry.js";
import { resolveSettings } from "../../../src/generator/resolve.js";
import { toolIds } from "../../../src/ids.js";
import { memorySnapshot, selectionsFor } from "../../fixtures/memory.js";

const shop = "wp-content/plugins/shop";

/** A site that selects every tool, so each renderer runs. */
const everything = (): Selections =>
  selectionsFor({
    project: "wordpress-site",
    packages: [shop],
    languages: ["javascript", "typescript", "css", "php"],
    ui: ["react"],
    tools: [...toolIds],
  });

/**
 * Resolves settings for a memory project.
 */
function settingsFor(selections: Selections, files: Record<string, string> = {}): ResolvedSettings {
  return resolveSettings(selections, memorySnapshot({ "wp-config.php": "<?php\n", ...files }));
}

/**
 * Renders one tool with every selected tool's checks, as the planner does.
 */
function render(tool: ToolId, settings: ResolvedSettings): Contribution {
  const checks = settings.selections.tools.flatMap((id) => tools[id].checks(settings));

  return tools[tool].render(settings, checks);
}

/**
 * Returns the content of the file a contribution writes at a path.
 */
function content(contribution: Contribution, path: string): string {
  const file = contribution.files.find((item) => item.path === path);

  if (!file) {
    throw new Error(`${path} isn't rendered; rendered ${contribution.files.map((item) => item.path).join(", ")}`);
  }

  return file.content;
}

describe("tool renderers", () => {
  it.each(toolIds)("%s contributes only its own items, and its entry files load Configra's", (id) => {
    const contribution = render(id, settingsFor(everything()));
    const items = [...contribution.files, ...contribution.lines, ...contribution.fields, ...contribution.competing];

    expect(items.every((item) => item.tool === id)).toBe(true);

    for (const entry of contribution.files.filter((file) => file.ownership === "entry")) {
      expect(entry.content).toContain(entry.reference ?? "");
    }
  });

  it("names the entry files for the package's module type", () => {
    const esm = render("prettier", settingsFor(everything(), { "package.json": '{ "type": "module" }' }));
    const commonjs = render("prettier", settingsFor(everything(), { "package.json": '{ "type": "commonjs" }' }));

    expect(esm.files.map((file) => file.path)).toContain("prettier.config.js");
    expect(commonjs.files.map((file) => file.path)).toContain("prettier.config.mjs");
    expect(commonjs.competing.map((item) => item.path)).toContain("prettier.config.js");
  });

  it("extends the Stylelint preset and declares the packages of the CSS standard", () => {
    const community = render("stylelint", settingsFor({ ...everything(), standards: { css: "community" } }));
    const wordpress = render("stylelint", settingsFor({ ...everything(), standards: { css: "wordpress" } }));
    const names = (contribution: Contribution) => contribution.fields.map((field) => field.path.at(-1));

    expect(content(community, ".configra/stylelint.mjs")).toMatch(/extends: \[(["'])stylelint-config-standard\1\]/);
    expect(content(wordpress, ".configra/stylelint.mjs")).toMatch(/extends: \[(["'])@wordpress\/stylelint-config\1\]/);
    expect(names(wordpress)).toEqual(["stylelint", "@wordpress/stylelint-config", "stylelint-scss"]);
  });

  it("turns off the markdownlint rules Prettier overlaps only when Prettier is selected", () => {
    const withPrettier = render("markdownlint", settingsFor(everything()));
    const alone = everything();
    const without = render(
      "markdownlint",
      settingsFor({ ...alone, tools: alone.tools.filter((tool) => tool !== "prettier") }),
    );

    expect(content(withPrettier, ".configra/markdownlint-cli2.mjs")).toContain("Prettier formats Markdown");
    expect(content(without, ".configra/markdownlint-cli2.mjs")).not.toContain("Prettier formats Markdown");
  });

  it("adds the commit-msg helper unless commit messages aren't checked", () => {
    const checked = render("lefthook", settingsFor(everything()));
    const off = render("lefthook", settingsFor({ ...everything(), commitMessages: "off" }));

    expect(checked.files.map((file) => file.path)).toContain(".configra/scripts/commit-msg.mjs");
    expect(off.files.map((file) => file.path)).not.toContain(".configra/scripts/commit-msg.mjs");
  });

  it("writes the selected paths and exclusions into the php -l helper", () => {
    const script = content(render("php-lint", settingsFor(everything())), ".configra/scripts/php-lint.mjs");

    expect(script).toContain(`const settings = { paths: ["${shop}"], excluded: [`);
    expect(script).toContain('"node_modules/"');
  });

  it("configures PHP_CodeSniffer for the WordPress packages, or for PSR-12", () => {
    const site: Selections = {
      ...everything(),
      wordpress: { minimumVersion: "6.6", packages: { [shop]: { textDomain: "shop", prefix: "shop_" } } },
    };

    const wordpress = render("phpcs", settingsFor(site));
    const community = render("phpcs", settingsFor({ ...everything(), standards: { php: "community" } }));
    const ruleset = content(wordpress, ".configra/phpcs.xml");

    expect(ruleset).toContain(`<file>../${shop}</file>`);
    expect(ruleset).toContain('<config name="minimum_wp_version" value="6.6"/>');
    expect(ruleset).toContain('<element value="shop"/>');
    expect(ruleset).toContain('<element value="shop_"/>');
    expect(wordpress.fields.map((field) => field.kind)).toContain("permission");
    expect(content(community, ".configra/phpcs.xml")).toContain('<rule ref="PSR12"/>');
    expect(community.fields.map((field) => field.kind)).not.toContain("permission");
  });

  it("matches PHP_CodeSniffer's line-ending sniff to a CRLF setting", () => {
    const crlf = render("phpcs", settingsFor({ ...everything(), formatting: { endOfLine: "crlf" } }));

    expect(content(crlf, ".configra/phpcs.xml")).toContain('<property name="eolChar" value="\\r\\n"/>');
    expect(content(render("phpcs", settingsFor(everything())), ".configra/phpcs.xml")).not.toContain("eolChar");
  });

  it("raises PHPStan's PHP version to its lowest and scans the content directories", () => {
    const old = render(
      "phpstan",
      settingsFor({ ...everything(), php: { targetVersion: "5.6", scanDirectories: { remove: [] } } }),
    );
    const config = content(old, ".configra/phpstan.neon");

    expect(config).toContain("phpVersion: 70100");
    expect(config).toContain("- phpstan-scan.php");
    expect(content(old, ".configra/phpstan-scan.php")).toContain("'wp-content/plugins'");
  });

  it("reports only wildcard .gitattributes rules that set other line endings", () => {
    const lines = render("gitattributes", settingsFor(everything())).lines[0];
    const contradicts = (line: string) => lines?.contradicts?.(line);

    expect(lines?.lines).toEqual(["* text=auto eol=lf"]);
    expect(contradicts("* text eol=crlf")).toMatch(/sets line endings differently/);
    expect(contradicts("* -text")).toBeDefined();
    expect(contradicts("* text=auto")).toBeUndefined();
    expect(contradicts("*.png binary")).toBeUndefined();
  });
});
