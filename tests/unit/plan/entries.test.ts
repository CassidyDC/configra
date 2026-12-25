import { describe, expect, it } from "vitest";
import { loadsReference } from "../../../src/generator/plan/entries.js";

describe("finding Configra's file in an entry file", () => {
  it.each([
    ["./.configra/eslint.mjs", '/** Loads ESLint. */\nimport configra from "./.configra/eslint.mjs"; // First\n'],
    [
      "./.configra/eslint.mjs",
      'const files = ["/*.js", "**/*.ts"];\nexport { default } from "./.configra/eslint.mjs";\n/**/',
    ],
    ["./.configra/phpcs.xml", '<ruleset><!-- Rules --><rule ref="./.configra/phpcs.xml"/></ruleset>\r\n'],
    [".configra/phpstan.neon", "# PHPStan\nincludes:\n    - .configra/phpstan.neon # First\n"],
    [".configra/pint.json", '\uFEFF{ "extend": "./.configra/pint.json" }\n'],
  ])("finds %s in %j", (reference, content) => {
    expect(loadsReference(content, reference)).toBe(true);
  });

  it.each([
    ["./.configra/eslint.mjs", '// import configra from "./.configra/eslint.mjs";\nexport default [];\n'],
    ["./.configra/eslint.mjs", "/*\n Don't load ./.configra/eslint.mjs here.\n*/\nexport default [];\n"],
    ["./.configra/eslint.mjs", "export default []; // Not ./.configra/eslint.mjs\r\n"],
    ["./.configra/phpcs.xml", '<ruleset>\n  <!-- Was:\n  <rule ref="./.configra/phpcs.xml"/>\n  -->\n</ruleset>\n'],
    [".configra/phpstan.neon", "# Configra manages .configra/phpstan.neon.\nparameters:\n    level: 5\n"],
  ])("doesn't find %s in %j", (reference, content) => {
    expect(loadsReference(content, reference)).toBe(false);
  });
});
