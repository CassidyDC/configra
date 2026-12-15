import type { ProjectDefinition } from "./types.js";

export const laravelProject: ProjectDefinition = {
  id: "laravel",
  label: "Laravel",
  description: "A Laravel application, with Pint for PHP style and Larastan when PHPStan is selected.",
  languages: ["php"],
  ui: [],
  standard: "community",
  globals: "browser",
  usesPackages: false,

  // Laravel's own application skeleton uses these, so its Vite config already passes Prettier.
  formatting: { indentSize: 4, quoteStyle: "single" },

  // The files Laravel writes at run time. Naming them by path keeps a "storage" directory elsewhere checked.
  exclusions: ["storage/app/", "storage/framework/", "storage/logs/", "bootstrap/cache/", "_ide_helper*.php"],
  tools: { add: ["pint"], remove: ["phpcs", "phpstan"] },

  // The lowest version Laravel 13 and the shipped Pint support.
  minimumPhp: "8.3",
};
