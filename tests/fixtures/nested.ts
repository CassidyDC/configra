/**
 * A Node.js project whose directories each carry their own setup in the nested layout: an app with
 * TypeScript, React, and CSS, a library with a wider line and a tool directory inside it, and a PHP
 * service. Every file passes the checks of the directory that holds it.
 */

/** The directories the project selects, with the app's path holding a space. */
export const mixedPackages = {
  web: "apps/web app",
  api: "packages/api",
  gen: "packages/api/tools/gen",
  billing: "services/billing",
};

/**
 * Returns the project's files.
 */
export function mixedProject(): Record<string, string> {
  const { web, api, gen, billing } = mixedPackages;
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

  // Prettier keeps this line whole at a width of 100 and breaks it at the default of 80.
  const wide = (name: string) =>
    `export const ${name} = [1000000, 2000000, 3000000, 4000000, 5000000, 6000000, 7000000, 8000000];\n`;

  return {
    "package.json": json({ name: "mixed", private: true, type: "module" }),
    "README.md": "# Mixed\n\nA project with nested packages.\n",
    "index.js": "export const root = 1;\n",
    [`${web}/package.json`]: json({ name: "web", private: true, type: "module" }),
    [`${web}/src/title.tsx`]: "export function Title() {\n  return <h1>Hello</h1>;\n}\n",
    [`${web}/src/count.ts`]: "export function count(items: string[]): number {\n  return items.length;\n}\n",
    [`${web}/src/title.css`]: ".title {\n  color: red;\n}\n",
    [`${api}/src/index.js`]: wide("totals"),
    [`${gen}/index.js`]: wide("steps"),
    [`${billing}/src/Invoice.php`]: [
      "<?php",
      "",
      "declare(strict_types=1);",
      "",
      "namespace Billing;",
      "",
      "final class Invoice",
      "{",
      "    public function total(int $amount): int",
      "    {",
      "        return $amount * 2;",
      "    }",
      "}",
      "",
    ].join("\n"),
  };
}

/**
 * Returns the selections a caller passes with `--config`: the root checks JavaScript, and each directory
 * inherits that unless its overrides say otherwise.
 */
export function mixedSelections(): Record<string, unknown> {
  const { web, api, gen, billing } = mixedPackages;

  return {
    version: 1,
    project: "node",
    layout: "nested",
    packages: [web, api, gen, billing],
    overrides: {
      [web]: { languages: ["typescript", "css"], ui: ["react"] },
      [api]: { formatting: { lineWidth: 100 } },
      [billing]: { languages: ["php"], php: { targetVersion: "8.3" } },
    },
  };
}

/** What the workspace project selects: two workspaces by name and an independent directory by path. */
export const workspacePackages = {
  api: { name: "@acme/api", path: "packages/api" },
  web: { name: "@acme/web", path: "packages/web" },
  billing: "services/billing",
};

/**
 * Returns the files of an npm workspace root: two workspaces the project selects, one it leaves to the
 * root's checks, and a PHP service outside the workspace. Every file passes the checks that cover it.
 */
export function workspaceProject(): Record<string, string> {
  const { api, web, billing } = workspacePackages;
  const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  const manifest = (name: string) => json({ name, version: "1.0.0", private: true, type: "module" });

  return {
    "package.json": json({ name: "acme", private: true, type: "module", workspaces: ["packages/*"] }),
    "README.md": "# Acme\n\nAn npm workspace.\n",
    "index.js": "export const root = 1;\n",
    [`${api.path}/package.json`]: manifest(api.name),
    [`${api.path}/src/index.js`]: "export const api = 1;\n",
    [`${web.path}/package.json`]: manifest(web.name),
    [`${web.path}/src/title.tsx`]: "export function Title() {\n  return <h1>Hello</h1>;\n}\n",
    [`${web.path}/src/count.ts`]: "export function count(items: string[]): number {\n  return items.length;\n}\n",
    "packages/shared/package.json": manifest("@acme/shared"),
    "packages/shared/index.js": "export const shared = 1;\n",
    [`${billing}/src/Invoice.php`]: [
      "<?php",
      "",
      "declare(strict_types=1);",
      "",
      "namespace Billing;",
      "",
      "final class Invoice",
      "{",
      "    public function total(int $amount): int",
      "    {",
      "        return $amount * 2;",
      "    }",
      "}",
      "",
    ].join("\n"),
  };
}

/**
 * Returns the selections a caller passes with `--config` for the workspace project.
 */
export function workspaceSelections(): Record<string, unknown> {
  const { api, web, billing } = workspacePackages;

  return {
    version: 1,
    project: "node",
    layout: "nested",
    packages: [api.name, web.name, billing],
    overrides: {
      [web.name]: { languages: ["typescript"], ui: ["react"] },
      [billing]: { languages: ["php"] },
    },
  };
}
