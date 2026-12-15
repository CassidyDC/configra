/**
 * The opt-in repository integrations, which set up the tools around the checks, such as the editor.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseJsonc } from "../../src/generator/jsonc.js";
import { mixedProject, mixedSelections } from "../fixtures/nested.js";
import { fullSite } from "../fixtures/wordpress.js";
import { runJson, tempProject } from "../helpers.js";

const settingsFile = ".vscode/settings.json";
const extensionsFile = ".vscode/extensions.json";

/**
 * Reads a project file.
 */
function read(root: string, path: string): string {
  return readFileSync(join(root, path), "utf8");
}

/**
 * Runs Configra and expects it to succeed.
 */
async function succeed(root: string, ...argv: string[]) {
  const { code, document } = await runJson(argv, root);

  expect(code, JSON.stringify([document.diagnostics, document.conflicts])).toBe(0);

  return document;
}

describe("VS Code", () => {
  const init = ["init", "--project", "node", "--languages", "typescript,scss", "--ui", "react"];

  it("formats each language with Prettier and recommends the selected tools' extensions", async () => {
    const root = tempProject();

    await succeed(root, ...init, "--add-tools", "vscode,stylelint-scss");

    const prettier = { "editor.defaultFormatter": "esbenp.prettier-vscode", "editor.formatOnSave": true };

    expect(parseJsonc(read(root, settingsFile))).toEqual({
      "[scss]": prettier,
      "[typescript]": prettier,
      "[typescriptreact]": prettier,
      "[json]": prettier,
      "[jsonc]": prettier,
      "[markdown]": prettier,
      "[yaml]": prettier,
      "stylelint.validate": ["scss"],
      "scss.validate": false,
    });
    expect(parseJsonc(read(root, extensionsFile))).toEqual({
      recommendations: [
        "EditorConfig.EditorConfig",
        "esbenp.prettier-vscode",
        "DavidAnson.vscode-markdownlint",
        "dbaeumer.vscode-eslint",
        "stylelint.vscode-stylelint",
      ],
    });
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("keeps the project's own settings and comments, and takes back only its own", async () => {
    const settings =
      '{\n  // Rulers for the team.\n  "editor.rulers": [100],\n  "[json]": {\n    "editor.tabSize": 4, // wide\n  },\n}\n';
    const extensions =
      '{\n  "recommendations": ["acme.own"],\n  "unwantedRecommendations": ["dbaeumer.vscode-eslint"]\n}\n';
    const root = tempProject({ [settingsFile]: settings, [extensionsFile]: extensions });

    await succeed(root, ...init, "--add-tools", "vscode");

    expect(read(root, settingsFile)).toContain("// Rulers for the team.");
    expect(read(root, settingsFile)).toContain('"editor.tabSize": 4, // wide\n    "editor.defaultFormatter"');
    expect(read(root, extensionsFile)).toContain("acme.own");
    expect((parseJsonc(read(root, extensionsFile)) as { recommendations: string[] }).recommendations).not.toContain(
      "dbaeumer.vscode-eslint",
    );

    // A tool that leaves takes its settings along.
    await succeed(root, "update", "--remove-tools", "prettier");
    expect(read(root, settingsFile)).toBe(settings);

    await succeed(root, "update", "--remove-tools", "vscode");
    expect(read(root, settingsFile)).toBe(settings);
    expect(read(root, extensionsFile)).toBe(extensions);
  });

  it("asks before it replaces the project's own formatter", async () => {
    const root = tempProject({ [settingsFile]: '{ "[scss]": { "editor.defaultFormatter": "acme.format" } }\n' });
    const blocked = await runJson([...init, "--add-tools", "vscode"], root);
    const id = `${settingsFile}#/[scss]/editor.defaultFormatter`;

    expect(blocked.code).toBe(2);
    expect(blocked.document.conflicts.map((conflict) => conflict.id)).toEqual([id]);

    await succeed(root, ...init, "--add-tools", "vscode", "--decision", `${id}=retain`);
    expect(read(root, settingsFile)).toContain("acme.format");
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("covers a WordPress site's PHP tools", async () => {
    const root = tempProject(fullSite());
    const tools = ["--add-tools", "vscode,php-compatibility"];

    await succeed(root, "init", "--project", "wordpress-site", "--package", "wp-content/plugins/shop", ...tools);

    const settings = parseJsonc(read(root, settingsFile));

    expect(settings).toMatchObject({
      "[php]": { "editor.defaultFormatter": "ValeryanM.vscode-phpsab" },
      "files.associations": { "phpcs.xml.dist": "xml", "php-compatibility.xml.dist": "xml" },
      "css.validate": false,
    });
    expect(settings).not.toHaveProperty(["[php]", "editor.formatOnSave"]);
    expect(read(root, extensionsFile)).toContain("SanderRonde.phpstan-vscode");
  });

  it("sets up one window for a nested layout from the root", async () => {
    const root = tempProject(mixedProject());
    const config = join(root, "..", "selections.json");

    writeFileSync(config, JSON.stringify(mixedSelections()));
    await succeed(root, "init", "--config", config, "--add-tools", "vscode");

    const settings = parseJsonc(read(root, settingsFile));

    expect(settings).toMatchObject({ "eslint.workingDirectories": [{ mode: "auto" }] });
    expect(settings).toHaveProperty(["[typescriptreact]"]);
    expect(existsSync(join(root, "packages/api/.vscode"))).toBe(false);
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });
});
