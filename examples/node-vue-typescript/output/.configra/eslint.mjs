// Managed by Configra. Put your changes in eslint.config.js.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import js from "@eslint/js";
import { defineConfig, globalIgnores, includeIgnoreFile } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";
import vue from "eslint-plugin-vue";

const gitignore = fileURLToPath(new URL("../.gitignore", import.meta.url));

export default defineConfig([
  globalIgnores(["**/node_modules/**", "**/vendor/**", "**/build/**", "**/dist/**", "**/.configra/**", "**/.cache/**", "**/*.min.js", "**/*.min.css"], "Configra exclusions"),
  ...(existsSync(gitignore) ? [includeIgnoreFile(gitignore, "Project .gitignore")] : []),
  {
    name: "configra/typescript",
    files: ["**/*.{ts,mts,cts}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    name: "configra/vue",
    files: ["**/*.vue"],
    extends: [js.configs.recommended, tseslint.configs.recommended, vue.configs["flat/essential"]],
    languageOptions: { globals: { ...globals.node }, parserOptions: { parser: tseslint.parser } },
    rules: { "no-undef": "off" },
  },
]);
