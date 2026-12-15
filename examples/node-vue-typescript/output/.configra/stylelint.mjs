// Managed by Configra. Put your changes in stylelint.config.js.

/** @type {import("stylelint").Config} */
export default {
  ignoreFiles: ["**/node_modules/**", "**/vendor/**", "**/build/**", "**/dist/**", "**/.configra/**", "**/.cache/**", "**/*.min.js", "**/*.min.css"],
  overrides: [
    {
      files: ["**/*.scss"],
      extends: ["stylelint-config-standard-scss"],
    },
  ],
  rules: {},
};
