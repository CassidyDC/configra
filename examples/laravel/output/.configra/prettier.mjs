// Managed by Configra. Put your changes in prettier.config.js.

/** @type {import("prettier").Config} */
export default {
  printWidth: 80,
  tabWidth: 4,
  useTabs: false,
  endOfLine: "lf",
  singleQuote: true,
  semi: true,
  trailingComma: "all",
  bracketSpacing: true,
  overrides: [{ files: ["*.yml", "*.yaml"], options: { tabWidth: 2, useTabs: false } }],
};
