/**
 * Clean consumer installs for the web frontend preset, with React and with Vue, first without a build and
 * then with Vite. These tests install from the npm registry, so they need network access. Run them with
 * `npm run test:consumer`.
 */

import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tempProject, writeFiles } from "../helpers.js";
import { configra, exec, expectFailures, expectScriptsPass } from "./commands.js";

/**
 * Returns the text of every built asset with the extension.
 */
function built(root: string, extension: string): string {
  const assets = join(root, "dist/assets");

  return readdirSync(assets)
    .filter((name) => name.endsWith(extension))
    .map((name) => readFileSync(join(assets, name), "utf8"))
    .join("\n");
}

const manifest = (dependencies: Record<string, string>, devDependencies?: Record<string, string>) =>
  `${JSON.stringify({ name: "consumer", private: true, type: "module", dependencies, devDependencies }, null, 2)}\n`;

const page = (entry: string) =>
  `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <title>Consumer</title>\n  </head>\n  <body>\n    <div id="app"></div>\n    <script type="module" src="${entry}"></script>\n  </body>\n</html>\n`;

describe.concurrent("web frontend consumer installs", () => {
  it("checks and builds a React app in TypeScript, with and without Vite", async () => {
    const root = tempProject({
      "package.json": manifest(
        { react: "^19.0.0", "react-dom": "^19.0.0" },
        { "@types/react": "^19.0.0", "@types/react-dom": "^19.0.0" },
      ),
      "index.html": page("/src/main.tsx"),
      "src/main.tsx":
        'import { createRoot } from "react-dom/client";\nimport { Greeting } from "./Greeting";\n\nconst container = document.getElementById("app");\n\nif (container) {\n  createRoot(container).render(<Greeting name="React consumer" />);\n}\n',
      "src/Greeting.tsx":
        "interface GreetingProps {\n  name: string;\n}\n\nexport function Greeting({ name }: GreetingProps) {\n  return <h1>{name}</h1>;\n}\n",
      "src/style.css": "h1 {\n  color: #123456;\n}\n",
    });

    const flags = ["--project", "web-frontend", "--languages", "typescript,css", "--ui", "react"];

    await configra(root, "init", ...flags, "--add-tools", "tsc", "--install");
    expectScriptsPass(root);
    expect(exec(root, "npm", "run", "build").output).toContain("Missing script");
    expectFailures(root, [
      [
        "lint:js",
        "src/List.tsx",
        "export function List({ items }: { items: string[] }) {\n  return (\n    <ul>\n      {items.map((item) => (\n        <li>{item}</li>\n      ))}\n    </ul>\n  );\n}\n",
        "missing-key",
      ],
    ]);

    // The starter tsconfig.json is the project's from the first run on, so the project adds Vite's types.
    rmSync(join(root, "tsconfig.json"));
    await configra(root, "update", "--add-tools", "vite", "--install");

    const entry = readFileSync(join(root, "src/main.tsx"), "utf8");

    writeFiles(root, { "src/main.tsx": entry.replace("\n\n", '\nimport "./style.css";\n\n') });
    expectScriptsPass(root, ["lint", "format:check", "build"]);
    expect(built(root, ".js")).toContain("React consumer");
    expect(built(root, ".css")).toContain("#123456");

    // The build's output stays out of every check.
    expectScriptsPass(root);
    await configra(root, "update", "--dry-run", "--exit-code");
  });

  it("checks and builds a Vue app in JavaScript with SCSS, with and without Vite", async () => {
    const root = tempProject({
      "package.json": manifest({ vue: "^3.5.0" }),
      "index.html": page("/src/main.js"),
      "src/main.js":
        'import { createApp } from "vue";\nimport App from "./App.vue";\nimport "./style.scss";\n\ncreateApp(App).mount("#app");\n',
      "src/App.vue":
        '<script setup>\nconst title = "Vue consumer";\n</script>\n\n<template>\n  <h1>{{ title }}</h1>\n</template>\n\n<style lang="scss" scoped>\n$accent: #654321;\n\nh1 {\n  color: $accent;\n}\n</style>\n',
      "src/style.scss": "$accent: #123456;\n\nbody {\n  color: $accent;\n}\n",
    });

    const flags = ["--project", "web-frontend", "--languages", "javascript,css,scss", "--ui", "vue"];

    await configra(root, "init", ...flags, "--add-tools", "stylelint-scss", "--install");
    expectScriptsPass(root);
    expectFailures(root, [
      [
        "lint:js",
        "src/List.vue",
        '<script setup>\nconst items = ["a"];\n</script>\n\n<template>\n  <ul>\n    <li v-for="item in items">{{ item }}</li>\n  </ul>\n</template>\n',
        "vue/require-v-for-key",
      ],
    ]);

    await configra(root, "update", "--add-tools", "vite", "--install");
    expectScriptsPass(root, ["lint", "format:check", "build"]);
    expect(built(root, ".js")).toContain("Vue consumer");
    expect(built(root, ".css")).toContain("#654321");
    expect(built(root, ".css")).toContain("#123456");

    // A setting in the project's own entry file reaches Vite.
    const entry = readFileSync(join(root, "vite.config.js"), "utf8");

    writeFiles(root, {
      "vite.config.js": entry.replace("  // build: { sourcemap: true },", '  build: { outDir: "dist/site" },'),
    });
    expectScriptsPass(root, ["format:check", "build"]);
    expect(readdirSync(join(root, "dist/site"))).toContain("index.html");
  });
});
