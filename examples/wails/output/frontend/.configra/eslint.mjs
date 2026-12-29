// Managed by Configra. Put your changes in eslint.config.js.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import js from "@eslint/js";
import { defineConfig, globalIgnores, includeIgnoreFile } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";
import eslintReact from "@eslint-react/eslint-plugin";
import reactHooks from "eslint-plugin-react-hooks";

const gitignore = fileURLToPath(new URL("../.gitignore", import.meta.url));

export default defineConfig([
  globalIgnores(["**/node_modules/**", "**/vendor/**", "**/build/**", "**/dist/**", "**/.configra/**", "**/.cache/**", "**/*.min.js", "**/*.min.css", "wailsjs/**"], "Configra exclusions"),
  ...(existsSync(gitignore) ? [includeIgnoreFile(gitignore, "Project .gitignore")] : []),
  {
    name: "configra/javascript",
    files: ["**/*.{js,mjs,cjs,jsx}"],
    extends: [js.configs.recommended],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    name: "configra/typescript",
    files: ["**/*.{ts,mts,cts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    languageOptions: { globals: { ...globals.browser } },
  },
  {
    name: "configra/react-javascript",
    files: ["**/*.{js,mjs,cjs,jsx}"],
    extends: [
      eslintReact.configs["recommended"],
      eslintReact.configs["disable-conflict-eslint-plugin-react-hooks"],
      reactHooks.configs.flat.recommended,
    ],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  },
  {
    name: "configra/react-typescript",
    files: ["**/*.{ts,mts,cts,tsx}"],
    extends: [
      eslintReact.configs["recommended-typescript"],
      eslintReact.configs["disable-conflict-eslint-plugin-react-hooks"],
      reactHooks.configs.flat.recommended,
    ],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  },
]);
