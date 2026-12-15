/**
 * The web frontend preset and the opt-in Vite build: the files and scripts Vite gets, what the other tools
 * do with them, and how an existing Vite app is detected and left alone.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runJson, tempProject } from "../helpers.js";

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const manifest = { name: "app", private: true, type: "module" };

/** The files a Vite project template starts with that Configra reads. */
const viteApp = {
  "package.json": json({
    ...manifest,
    scripts: { dev: "vite", build: "tsc -b && vite build" },
    devDependencies: { vite: "^8.4.4" },
  }),
  "index.html": '<!doctype html>\n<script type="module" src="/src/main.ts"></script>\n',
  "vite.config.ts": 'import { defineConfig } from "vite";\n\nexport default defineConfig({});\n',
};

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

/**
 * Returns the project's npm scripts.
 */
function scripts(root: string): Record<string, string> {
  return (JSON.parse(read(root, "package.json")) as { scripts: Record<string, string> }).scripts;
}

describe("the web frontend preset", () => {
  it("lints JavaScript for the browser and CSS, without a build", async () => {
    const root = tempProject({ "package.json": json(manifest) });
    const document = await succeed(root, "init", "--project", "web-frontend");

    expect(document.selections).toMatchObject({ languages: ["javascript", "css"], ui: [] });
    expect(document.selections?.tools).toEqual(expect.arrayContaining(["eslint", "stylelint"]));
    expect(document.selections?.tools).not.toContain("vite");
    expect(read(root, ".configra/eslint.mjs")).toContain("globals.browser");
    expect(scripts(root)).not.toHaveProperty("build");
    expect(existsSync(join(root, "vite.config.js"))).toBe(false);
  });

  it("is suggested for an app Vite serves, and not for another project that has Vite", async () => {
    const stopped = await runJson(["init"], tempProject(viteApp));

    expect(stopped.code).toBe(1);
    expect(stopped.document.discovery?.project).toBe("web-frontend");
    expect(stopped.document.diagnostics[0]?.message).toContain("--project web-frontend");

    const library = tempProject({ "package.json": viteApp["package.json"] });

    expect((await succeed(library, "init", "--dry-run")).discovery?.project).toBe("node");
  });
});

describe("the Next.js preset", () => {
  const scriptsOf = { dev: "next dev", build: "next build", start: "next start" };
  const nextApp = (scripts: Record<string, string>) => ({
    "package.json": json({ name: "shop", private: true, scripts, dependencies: { next: "16.1.0" } }),
  });

  it.each([
    ["javascript", false],
    ["typescript", true],
  ])("lints %s with Next.js's own config, and keeps the project's commands", async (language, typescript) => {
    const root = tempProject(nextApp(scriptsOf));

    const document = await succeed(
      root,
      ...["init", "--project", "nextjs", "--languages", language, "--add-tools", "github-actions,agents-md"],
    );
    const managed = read(root, ".configra/eslint.mjs");
    const { devDependencies } = JSON.parse(read(root, "package.json")) as { devDependencies: Record<string, string> };

    expect(document.selections?.ui).toEqual(["react"]);
    expect(managed).toContain('import nextVitals from "eslint-config-next/core-web-vitals";');
    expect(managed.includes("nextTypescript,")).toBe(typescript);
    expect(devDependencies).toHaveProperty("eslint-config-next");
    expect(devDependencies).not.toHaveProperty("@eslint-react/eslint-plugin");
    expect(scripts(root)).toMatchObject(scriptsOf);
    expect(read(root, ".prettierignore")).toContain(".next/\nnext-env.d.ts\n");
    expect(read(root, ".gitignore")).toContain("/.next/\n/out/\nnext-env.d.ts\n");

    // The build is the project's own, so the guide lists it and the workflow leaves it to the project.
    expect(read(root, "AGENTS.md")).toContain("`npm run build`");
    expect(read(root, ".github/workflows/quality.yml")).not.toContain("npm run build");
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("accepts the exact config version a new application declares", async () => {
    const app = { name: "shop", dependencies: { next: "16.1.0" }, devDependencies: { "eslint-config-next": "16.1.0" } };
    const root = tempProject({ "package.json": json(app) });

    await succeed(root, "init", "--project", "nextjs");
    expect(read(root, "package.json")).toContain('"eslint-config-next": "16.1.0"');
  });

  it("is suggested for a project that depends on Next.js, and works with React alone", async () => {
    const stopped = await runJson(["init"], tempProject(nextApp(scriptsOf)));

    expect(stopped.document.diagnostics[0]?.message).toContain("--project nextjs");

    const vue = await runJson(["init", "--project", "nextjs", "--ui", "vue"], tempProject());

    expect(vue.code).toBe(1);
    expect(vue.document.diagnostics).toContainEqual(
      expect.objectContaining({ code: "SELECTION_UI_PRESET_UNSUPPORTED" }),
    );
  });
});

describe("the Vite build", () => {
  const init = ["init", "--project", "web-frontend"];
  const vite = ["--add-tools", "vite"];

  it.each([
    ["no UI framework", [], [], "plugins: [],"],
    ["React", ["--ui", "react"], ["@vitejs/plugin-react"], "plugins: [react()],"],
    ["Vue", ["--ui", "vue"], ["@vitejs/plugin-vue"], "plugins: [vue()],"],
  ])("loads the plugin for %s", async (_name, flags, plugins, rendered) => {
    const root = tempProject({ "package.json": json(manifest) });

    await succeed(root, ...init, ...vite, ...flags);

    const { devDependencies } = JSON.parse(read(root, "package.json")) as { devDependencies: Record<string, string> };

    expect(read(root, ".configra/vite.mjs")).toContain(rendered);
    expect(Object.keys(devDependencies).filter((name) => name.includes("vite"))).toEqual([...plugins, "vite"]);
    expect(read(root, "vite.config.js")).toContain("mergeConfig(configra, {");
    expect(scripts(root)).toMatchObject({ dev: "vite", build: "vite build", preview: "vite preview" });
    expect(read(root, ".gitignore")).toContain("/dist/\n");
  });

  it("adds Sass for SCSS, and Vite's types to the starter tsconfig.json", async () => {
    const root = tempProject({ "package.json": json(manifest) });

    await succeed(root, ...init, "--languages", "typescript,scss", "--add-tools", "vite,tsc");
    expect(read(root, "package.json")).toContain('"sass-embedded"');
    expect(read(root, "tsconfig.json")).toContain('"types": ["vite/client"]');
  });

  it("runs in the workflow and is listed in AGENTS.md until it's removed", async () => {
    const root = tempProject({ "package.json": json(manifest) });

    await succeed(root, ...init, "--add-tools", "vite,github-actions,agents-md");
    expect(read(root, ".github/workflows/quality.yml")).toContain("- run: npm run build\n");
    expect(read(root, "AGENTS.md")).toContain("`npm run dev`: start the development server.");

    await succeed(root, "update", "--remove-tools", "vite");
    expect(scripts(root)).not.toHaveProperty("build");
    expect(existsSync(join(root, ".configra/vite.mjs"))).toBe(false);
    expect(read(root, ".github/workflows/quality.yml")).not.toContain("npm run build");
    expect(read(root, "AGENTS.md")).not.toContain("npm run build");
    expect((await runJson(["update", "--dry-run", "--exit-code"], root)).code).toBe(0);
  });

  it("builds a nested frontend in its own directory", async () => {
    const root = tempProject({
      "package.json": json(manifest),
      "apps/web/package.json": json(manifest),
    });
    const config = join(root, "..", "selections.json");
    const overrides = {
      "apps/web": { project: "web-frontend", tools: ["editorconfig", "prettier", "eslint", "vite"] },
    };

    writeFileSync(config, json({ version: 1, project: "node", layout: "nested", packages: ["apps/web"], overrides }));
    await succeed(root, "init", "--config", config, "--add-tools", "github-actions");
    expect(scripts(join(root, "apps/web")).build).toBe("vite build");
    expect(scripts(root)).not.toHaveProperty("build");
    expect(read(root, ".github/workflows/quality.yml")).toContain(
      '        run: npm run build\n        working-directory: "apps/web"\n',
    );
  });

  it("asks before it replaces an existing Vite config or build script", async () => {
    const { code, document } = await runJson([...init, ...vite], tempProject(viteApp));

    expect(code).toBe(2);
    expect(document.conflicts.map((conflict) => conflict.id)).toEqual(
      expect.arrayContaining(["vite.config.ts", "package.json#/scripts/build"]),
    );
  });

  it("works only in the web frontend preset", async () => {
    const { code, document } = await runJson(["init", "--project", "node", "--add-tools", "vite"], tempProject());

    expect(code).toBe(1);
    expect(document.diagnostics).toContainEqual(expect.objectContaining({ code: "SELECTION_TOOL_PRESET_UNSUPPORTED" }));
  });
});
