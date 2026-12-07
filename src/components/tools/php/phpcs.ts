/**
 * PHP_CodeSniffer, installed with Composer, with the WordPress or the community standard.
 */

import { composerInstallerPlugin } from "../../../constants.js";
import type { ManifestFieldContribution, ResolvedCheck, ResolvedSettings } from "../../../contracts.js";
import { composerDependency, emptyContribution, indentUnit, phpExclusionPatterns } from "../shared.js";
import type { ToolDefinition } from "../types.js";
import { fromConfigra, idleWithoutPackages, phpStandard, phpToolFile, phpToolScript } from "./shared.js";

/**
 * Escapes text for an XML attribute or element.
 */
function xml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

/**
 * Renders the Configra-owned PHP_CodeSniffer ruleset. Paths are relative to `.configra/`.
 */
function renderPhpcsRuleset(settings: ResolvedSettings): string {
  const unit = indentUnit(settings.formatting);
  const standard = phpStandard(settings);
  const { wordpress } = settings.selections;

  const lines = [
    '<?xml version="1.0"?>',
    "<!-- Managed by Configra. Put your changes in phpcs.xml.dist. -->",
    '<ruleset name="Configra">',
    `${unit}<description>PHP_CodeSniffer settings Configra manages for the ${standard} standard.</description>`,
    "",
    ...settings.phpPaths.map((path) => `${unit}<file>${xml(fromConfigra(path))}</file>`),
    "",
    ...phpExclusionPatterns(settings).map((pattern) => `${unit}<exclude-pattern>${xml(pattern)}</exclude-pattern>`),
    "",
    `${unit}<arg name="extensions" value="php"/>`,
    `${unit}<arg value="s"/>`,
    "",
  ];

  if (standard === "community") {
    lines.push(`${unit}<rule ref="PSR12"/>`);
  } else {
    const packages = Object.values(wordpress.packages);
    const textDomains = [...new Set(packages.flatMap((entry) => (entry.textDomain ? [entry.textDomain] : [])))];
    const prefixes = [...new Set(packages.flatMap((entry) => (entry.prefix ? [entry.prefix] : [])))];

    const arrayProperty = (rule: string, property: string, values: string[]) => [
      "",
      `${unit}<rule ref="${rule}">`,
      `${unit.repeat(2)}<properties>`,
      `${unit.repeat(3)}<property name="${property}" type="array">`,
      ...values.map((value) => `${unit.repeat(4)}<element value="${xml(value)}"/>`),
      `${unit.repeat(3)}</property>`,
      `${unit.repeat(2)}</properties>`,
      `${unit}</rule>`,
    ];

    if (wordpress.minimumVersion) {
      lines.push(`${unit}<config name="minimum_wp_version" value="${xml(wordpress.minimumVersion)}"/>`, "");
    }

    lines.push(`${unit}<rule ref="WordPress"/>`);

    if (textDomains.length > 0) {
      lines.push(...arrayProperty("WordPress.WP.I18n", "text_domain", textDomains));
    }

    if (prefixes.length > 0) {
      lines.push(...arrayProperty("WordPress.NamingConventions.PrefixAllGlobals", "prefixes", prefixes));
    }
  }

  // Both standards require LF, so a CRLF setting changes the line-ending sniff to match the checkout.
  // The sniff compares the property with the escaped form, such as `\r\n`.
  if (settings.formatting.endOfLine === "crlf") {
    lines.push(
      "",
      `${unit}<rule ref="Generic.Files.LineEndings">`,
      `${unit.repeat(2)}<properties>`,
      `${unit.repeat(3)}<property name="eolChar" value="\\r\\n"/>`,
      `${unit.repeat(2)}</properties>`,
      `${unit}</rule>`,
    );
  }

  lines.push("</ruleset>", "");

  return lines.join("\n");
}

/**
 * Renders the project-owned PHP_CodeSniffer entry file, created once.
 */
function renderPhpcsEntry(settings: ResolvedSettings): string {
  const unit = indentUnit(settings.formatting);

  return [
    '<?xml version="1.0"?>',
    "<!--",
    `${unit}PHP_CodeSniffer configuration.`,
    "",
    `${unit}Configra manages .configra/phpcs.xml. Add your own rules and properties after its reference;`,
    `${unit}they override Configra's. For personal settings, create a phpcs.xml that references this file.`,
    "",
    `${unit}See https://github.com/PHPCSStandards/PHP_CodeSniffer/wiki/Annotated-Ruleset`,
    "-->",
    '<ruleset name="Project">',
    `${unit}<rule ref="./.configra/phpcs.xml"/>`,
    "",
    `${unit}<!-- <rule ref="Generic.Files.LineLength">`,
    `${unit}${unit}<exclude-pattern>*/templates/*</exclude-pattern>`,
    `${unit}</rule> -->`,
    "</ruleset>",
    "",
  ].join("\n");
}

export const phpcsTool: ToolDefinition = {
  id: "phpcs",
  label: "PHP_CodeSniffer",
  description: "Checks and fixes PHP coding standards.",
  languages: ["php"],
  idle: idleWithoutPackages,
  checks: (): ResolvedCheck[] => [
    {
      id: "phpcs",
      tool: "phpcs",
      script: "lint:phpcs",
      command: { executable: "node", args: [phpToolScript, "phpcs"] },
      fixCommand: { executable: "node", args: [phpToolScript, "phpcbf"] },
      hook: "pre-commit",
      extensions: ["php"],
      stagedArgs: [phpToolScript, "phpcs"],
      usesStagedFiles: true,
      direct: true,
      aggregate: "lint",
    },
  ],
  render: (settings) => {
    const contribution = emptyContribution();
    const standard = phpStandard(settings);

    contribution.files.push(
      {
        tool: "phpcs",
        path: ".configra/phpcs.xml",
        ownership: "file",
        content: renderPhpcsRuleset(settings),
        reason: `PHP_CodeSniffer rules for the ${standard} standard`,
      },
      {
        tool: "phpcs",
        path: "phpcs.xml.dist",
        ownership: "entry",
        content: renderPhpcsEntry(settings),
        reason: "Project PHP_CodeSniffer entry file that references .configra/phpcs.xml",
        reference: "./.configra/phpcs.xml",
      },
      phpToolFile(),
    );

    const packages =
      standard === "wordpress"
        ? ["squizlabs/php_codesniffer", "wp-coding-standards/wpcs", composerInstallerPlugin]
        : ["squizlabs/php_codesniffer"];

    contribution.fields.push(
      ...packages.map((name) => composerDependency("phpcs", name, settings.composerRange(name, standard))),
    );

    if (standard === "wordpress") {
      const permission: ManifestFieldContribution = {
        tool: "phpcs",
        manifest: "composer.json",
        path: ["config", "allow-plugins", composerInstallerPlugin],
        value: true,
        reason: "Lets the installer register the WordPress coding standard with PHP_CodeSniffer",
        kind: "permission",
      };

      contribution.fields.push(permission);
    }

    contribution.competing.push({ tool: "phpcs", path: ".phpcs.xml" }, { tool: "phpcs", path: ".phpcs.xml.dist" });

    return contribution;
  },
};
