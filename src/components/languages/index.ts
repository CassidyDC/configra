import type { LanguageId, StandardId, UiId } from "../../contracts.js";

/**
 * A language's base file scope and the standards it supports.
 */
export interface LanguageDefinition {
  id: LanguageId;
  label: string;
  extensions: string[];

  /** Extra extensions a UI selection adds to this language's scope. */
  uiExtensions: Partial<Record<UiId, string[]>>;

  /** The standards the language has, each with the rules it stands for. Every language has the community one. */
  standards: { community: string } & Partial<Record<StandardId, string>>;
}

export const languages: Record<LanguageId, LanguageDefinition> = {
  javascript: {
    id: "javascript",
    label: "JavaScript",
    extensions: ["js", "mjs", "cjs"],
    uiExtensions: { react: ["jsx"], vue: ["vue"] },
    standards: {
      community: "@eslint/js recommended rules",
      wordpress: "@wordpress/eslint-plugin recommended rules",
    },
  },
  typescript: {
    id: "typescript",
    label: "TypeScript",
    extensions: ["ts", "mts", "cts"],
    uiExtensions: { react: ["tsx"], vue: ["vue"] },
    standards: {
      community: "@eslint/js and typescript-eslint recommended rules",
      wordpress: "@wordpress/eslint-plugin recommended rules with TypeScript support",
    },
  },
  css: {
    id: "css",
    label: "CSS",
    extensions: ["css"],
    uiExtensions: {},
    standards: {
      community: "stylelint-config-standard",
      wordpress: "@wordpress/stylelint-config",
    },
  },
  scss: {
    id: "scss",
    label: "SCSS",
    extensions: ["scss"],
    uiExtensions: {},
    standards: {
      community: "stylelint-config-standard-scss",
      wordpress: "@wordpress/stylelint-config for SCSS",
    },
  },
  php: {
    id: "php",
    label: "PHP",
    extensions: ["php"],
    uiExtensions: {},
    standards: {
      community: "PSR-12 through PHP_CodeSniffer",
      wordpress: "WordPress Coding Standards",
    },
  },
  python: {
    id: "python",
    label: "Python",
    extensions: ["py", "pyi"],
    uiExtensions: {},
    standards: {
      community: "Ruff's default rules with sorted imports",
    },
  },
  go: {
    id: "go",
    label: "Go",
    extensions: ["go"],
    uiExtensions: {},
    standards: {
      community: "gofmt",
    },
  },
  rust: {
    id: "rust",
    label: "Rust",
    extensions: ["rs"],
    uiExtensions: {},
    standards: {
      community: "rustfmt's default style",
    },
  },
  swift: {
    id: "swift",
    label: "Swift",
    extensions: ["swift"],
    uiExtensions: {},
    standards: {
      community: "swift-format's default rules",
    },
  },
};

/**
 * Returns the standard a language starts with: the preset's, or the community one when the language doesn't
 * have it.
 */
export function defaultStandard(language: LanguageId, preset: StandardId): StandardId {
  return languages[language].standards[preset] === undefined ? "community" : preset;
}
