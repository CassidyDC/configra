import { describe, expect, it } from "vitest";
import { loadsReference } from "../../../src/generator/plan/entries.js";

const js = "./.configra/eslint.mjs";
const styl = "./.configra/stylelint.mjs";
const xml = "./.configra/phpcs.xml";
const neon = ".configra/phpstan.neon";

describe("finding Configra's file in an entry file", () => {
  it.each([
    ["eslint.config.js", js, `/** Loads ESLint. */\nimport configra from "${js}"; // First\n`],
    ["eslint.config.js", js, `const files = ["/*.js", "**/*.ts"];\nexport { default } from "${js}";\n/**/`],
    ["eslint.config.mjs", js, `const a = " /*", b = '// b', c = \`# \${a} /* \`;\nimport configra from "${js}";\n/**/`],
    ["webpack.config.js", js, `const slash = /[/*]/, link = /https?:\\/\\//; const c = require("${js}"); /**/\n`],
    ["phpcs.xml.dist", xml, `<ruleset><!-- Rules --><rule ref="${xml}"/></ruleset>\r\n`],
    [
      "phpcs.xml.dist",
      xml,
      `<ruleset name="Rule #1 // all">\n<exclude-pattern>/*/legacy/*</exclude-pattern>\n<rule ref="${xml}"/>\n<exclude-pattern>*/tests/*</exclude-pattern>\n</ruleset>\n`,
    ],
    [
      "phpstan.neon.dist",
      neon,
      `# PHPStan\nparameters:\n    excludePaths: ["a # b"]\nincludes:\n    - ${neon} # First\n`,
    ],
    [
      "phpstan.neon",
      neon,
      `parameters:\n    excludePaths:\n        - /*/cache/*\nincludes:\n    - ${neon}\n    - /*/a/*/b.neon\n`,
    ],
    [".stylelintrc", styl, `ignoreFiles:\n  - vendor/*\nextends: ${styl}\n# */\n`],
    [".stylelintrc", styl, `{ "ignoreFiles": ["# a", "//b"], "extends": "${styl}" }\n`],
    ["pint.json", ".configra/pint.json", '\uFEFF{ "name": "a # b // c", "extend": "./.configra/pint.json" }\n'],
  ])("finds what %s loads: %s in %j", (path, reference, content) => {
    expect(loadsReference(path, content, reference)).toBe(true);
  });

  it.each([
    ["eslint.config.js", js, `// import configra from "${js}";\nexport default [];\n`],
    ["eslint.config.js", js, `/*\n Don't load ${js} here.\n*/\nexport default [];\n`],
    ["eslint.config.js", js, `export default [];// Not ${js}\r\n`],
    ["eslint.config.js", js, `import a from "a";/* ${js} */\nconst b = a / 2; // or ${js} / 2\n`],
    ["phpcs.xml.dist", xml, `<ruleset>\n  <!-- Was:\n  <rule ref="${xml}"/>\n  -->\n</ruleset>\n`],
    ["phpstan.neon.dist", neon, `# Configra manages ${neon}.\nparameters:\n    level: 5 # as in ${neon}\n`],
    [".stylelintrc", styl, `# extends: ${styl}\nrules:\n  block-no-empty: true\n`],
    [".swiftlint.yml", ".configra/swiftlint.yml", "# parent_config: .configra/swiftlint.yml\n"],
  ])("ignores a comment in %s: %s in %j", (path, reference, content) => {
    expect(loadsReference(path, content, reference)).toBe(false);
  });
});
