// Managed by Configra. Put your changes in eslint.config.js.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import js from "@eslint/js";
import { defineConfig, globalIgnores, includeIgnoreFile } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

const gitignore = fileURLToPath(new URL("../.gitignore", import.meta.url));

export default defineConfig([
  globalIgnores(["**/node_modules/**", "**/vendor/**", "**/build/**", "**/dist/**", "**/.configra/**", "**/.cache/**", "**/*.min.js", "**/*.min.css", "**/examples/**", "tests/scenarios/**", "**/coverage/**"], "Configra exclusions"),
  ...(existsSync(gitignore) ? [includeIgnoreFile(gitignore, "Project .gitignore")] : []),
  {
    name: "configra/javascript",
    files: ["**/*.{js,mjs,cjs}"],
    extends: [js.configs.recommended],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    name: "configra/typescript",
    files: ["**/*.{ts,mts,cts}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { globals: { ...globals.node } },
  },
]);
