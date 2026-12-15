/**
 * Clean consumer installs for the Next.js preset: the generated lint in JavaScript and TypeScript, and a
 * comparison of `eslint-config-next` on ESLint 9, which its bundled plugins declare, and on ESLint 10, which
 * Configra installs. These tests install from the npm registry, so they need network access. Run them with
 * `npm run test:consumer`.
 */

import { cpSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { tempProject, writeFiles } from "../helpers.js";
import { configra, exec, expectFailures, expectPass, expectScriptsPass } from "./commands.js";

const scripts = { dev: "next dev", build: "next build", start: "next start" };

const manifest = (devDependencies?: Record<string, string>) =>
  `${JSON.stringify(
    {
      name: "consumer",
      private: true,
      type: "module",
      scripts,
      dependencies: { next: "^16.0.0", react: "^19.0.0", "react-dom": "^19.0.0" },
      devDependencies,
    },
    null,
    2,
  )}\n`;

const page =
  'import Link from "next/link";\n\nexport default function Page() {\n  return <Link href="/about">About</Link>;\n}\n';

/** One problem for rules of each plugin `eslint-config-next` bundles, including those ESLint 10 affects. */
const problems = {
  "app/broken/page.tsx":
    'import { useEffect, useState } from "react";\nimport { missing } from "./nowhere";\n\nexport default function Page({ items }: { items: any }) {\n  const [count, setCount] = useState(0);\n  if (count) {\n    useEffect(() => { setCount(count + 1); }, []);\n  }\n  // @ts-ignore\n  return (\n    <div aria-labeledby="b">\n      <img src="/a.png" />\n      <p>Don\'t</p>\n      <script src="https://example.com/a.js"></script>\n      {items.map((item) => <li>{item}</li>)}\n      <p children="a" />\n      <Undefined />\n    </div>\n  );\n}\n',
  "components/legacy.jsx":
    'import React from "react";\n\nexport default { a: 1 };\n\nexport const List = React.forwardRef((props, ref) => <ul ref={ref} key="a" key="b">{props.items}</ul>);\n\nexport class Old extends React.Component {\n  componentWillMount() { this.state.a = 1; }\n  render() {\n    return <div ref="x" dangerouslySetInnerHTML={{ __html: "a" }}>{React.findDOMNode(this)}</div>;\n  }\n}\n',
};

/**
 * Lints the project with `eslint-config-next` alone and returns every problem as one line of text.
 */
function nextProblems(root: string): string[] {
  const { output } = exec(
    root,
    "npx",
    ...["--no", "--", "eslint", "--config", "next-only.config.mjs", "--format", "json", "app", "components"],
  );

  const results = JSON.parse(output.slice(output.indexOf("["), output.lastIndexOf("]") + 1)) as Array<{
    filePath: string;
    messages: Array<{ line: number; column: number; severity: number; ruleId: string; message: string }>;
  }>;

  return results
    .flatMap(({ filePath, messages }) =>
      messages.map(
        ({ line, column, severity, ruleId, message }) =>
          `${relative(realpathSync(root), realpathSync(filePath))}:${line}:${column} ${severity} ${ruleId} ${message.split("\n")[0]}`,
      ),
    )
    .sort();
}

describe.concurrent("Next.js consumer installs", () => {
  it("lints a JavaScript application and keeps its commands", async () => {
    const root = tempProject({ "package.json": manifest(), "app/page.jsx": page });

    await configra(root, "init", "--project", "nextjs", "--install");
    expectScriptsPass(root);
    expect(JSON.parse(readFileSync(join(root, "package.json"), "utf8"))).toMatchObject({ scripts });
    expectFailures(root, [
      [
        "lint:js",
        "app/list.jsx",
        "export function List({ items }) {\n  return items.map((item) => <li>{item}</li>);\n}\n",
        "react/jsx-key",
      ],
    ]);
  });

  it("lints a TypeScript application, and reports the same problems on ESLint 9 and 10", async () => {
    const types = { "@types/react": "^19.0.0", "@types/node": "^24.0.0" };
    const root = tempProject({ "package.json": manifest(types), "app/page.tsx": page });

    await configra(root, "init", "--project", "nextjs", "--languages", "typescript", "--add-tools", "tsc", "--install");
    expectScriptsPass(root);
    expectFailures(root, [
      ["lint:js", "app/any.ts", "export const value: any = 1;\n", "@typescript-eslint/no-explicit-any"],
      ["typecheck", "app/wrong.ts", 'export const size: number = "one";\n', "TS2322"],
    ]);

    // The peer ranges of these three plugins stop at ESLint 9, as the README's known issue says.
    const { output: listing } = exec(root, "npm", "ls", "eslint", "--json");
    const invalid = new Set(
      [...listing.matchAll(/from (?:node_modules\/)?\S*?(eslint-plugin-[\w-]+)/g)].map((match) => match[1]),
    );

    expect(invalid, listing).toEqual(
      new Set(["eslint-plugin-react", "eslint-plugin-import", "eslint-plugin-jsx-a11y"]),
    );

    writeFiles(root, {
      ...problems,
      "next-only.config.mjs":
        'import { defineConfig } from "eslint/config";\nimport vitals from "eslint-config-next/core-web-vitals";\nimport typescript from "eslint-config-next/typescript";\n\nexport default defineConfig([vitals, typescript]);\n',
    });

    const older = join(dirname(root), "eslint-9");

    cpSync(root, older, {
      recursive: true,
      filter: (path) => !["node_modules", ".cache", "package-lock.json"].includes(path.split(/[\\/]/).at(-1) as string),
    });

    const declared = JSON.parse(readFileSync(join(older, "package.json"), "utf8")) as {
      devDependencies: Record<string, string>;
    };

    declared.devDependencies = { ...declared.devDependencies, eslint: "^9.39.0" };
    writeFileSync(join(older, "package.json"), JSON.stringify(declared));
    expectPass(older, "npm", "install", "--ignore-scripts", "--no-audit", "--no-fund");
    expect(exec(older, "npx", "--no", "--", "eslint", "--version").output).toContain("v9.");
    expect(exec(root, "npx", "--no", "--", "eslint", "--version").output).toContain("v10.");

    const found = nextProblems(root);

    expect(found.length).toBeGreaterThan(15);
    expect(found).toEqual(nextProblems(older));
    rmSync(older, { recursive: true });
  });
});
