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
