// Managed by Configra. Put your changes in eslint.config.js.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import wordpress from "@wordpress/eslint-plugin";
import { defineConfig, globalIgnores, includeIgnoreFile } from "eslint/config";

const gitignore = fileURLToPath(new URL("../.gitignore", import.meta.url));

export default defineConfig([
  globalIgnores(["**/node_modules/**", "**/vendor/**", "**/build/**", "**/dist/**", "**/.configra/**", "**/.cache/**", "**/*.min.js", "**/*.min.css", "wp-content/plugins/example/**", "wp-content/themes/example/**"], "Configra exclusions"),
  ...(existsSync(gitignore) ? [includeIgnoreFile(gitignore, "Project .gitignore")] : []),
  {
    name: "configra/wordpress",
    files: ["*.{js,mjs,cjs}"],
    extends: [wordpress.configs.recommended],
  },
  {
    // Prettier formats through `format` and `format:check`, so ESLint doesn't run it as a rule.
    name: "configra/prettier",
    files: ["*.{js,mjs,cjs}"],
    rules: { "prettier/prettier": "off" },
  },
]);
