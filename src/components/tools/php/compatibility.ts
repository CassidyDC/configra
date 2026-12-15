/**
 * PHPCompatibility, a PHP_CodeSniffer standard that reports code the project's minimum PHP version can't
 * run. WordPress projects use PHPCompatibilityWP, which leaves out what WordPress polyfills.
 */

import { composerInstallerPlugin } from "../../../constants.js";
import type { ManifestFieldContribution, ResolvedCheck, ResolvedSettings } from "../../../contracts.js";
import { composerDependency, emptyContribution, indentUnit, phpExclusionPatterns } from "../shared.js";
import type { ToolDefinition } from "../types.js";
import { fromConfigra, idleWithoutPackages, phpStandard, phpToolFile, phpToolScript, xml } from "./shared.js";

/** The project-owned ruleset the check runs, which references the one Configra manages. */
const entryFile = "php-compatibility.xml.dist";

/** The ruleset Configra manages. */
const managedFile = ".configra/php-compatibility.xml";

/**
 * Returns the standard to check with and the Composer package that holds it.
 */
function compatibilityStandard(settings: ResolvedSettings): { name: string; dependency: string } {
  return phpStandard(settings) === "wordpress"
    ? { name: "PHPCompatibilityWP", dependency: "phpcompatibility/phpcompatibility-wp" }
    : { name: "PHPCompatibility", dependency: "phpcompatibility/php-compatibility" };
}

/**
 * Renders the Configra-owned ruleset. Paths are relative to `.configra/`. `testVersion` names the minimum
 * PHP version and everything after it, such as `7.4-`.
 */
function renderRuleset(settings: ResolvedSettings): string {
  const unit = indentUnit(settings.formatting);
  const { name } = compatibilityStandard(settings);

  return [
    '<?xml version="1.0"?>',
    `<!-- Managed by Configra. Put your changes in ${entryFile}. -->`,
    '<ruleset name="Configra PHP compatibility">',
    `${unit}<description>PHP compatibility checks Configra manages for PHP ${xml(settings.phpTargetVersion)} and later.</description>`,
    "",
    ...settings.phpPaths.map((path) => `${unit}<file>${xml(fromConfigra(path))}</file>`),
    "",
    ...phpExclusionPatterns(settings).map((pattern) => `${unit}<exclude-pattern>${xml(pattern)}</exclude-pattern>`),
    "",
    `${unit}<arg name="extensions" value="php"/>`,
    `${unit}<arg value="s"/>`,
    "",
    `${unit}<config name="testVersion" value="${xml(settings.phpTargetVersion)}-"/>`,
    "",
    `${unit}<rule ref="${name}"/>`,
    "</ruleset>",
    "",
  ].join("\n");
}

/**
 * Renders the project-owned entry ruleset, created once.
 */
function renderEntry(settings: ResolvedSettings): string {
  const unit = indentUnit(settings.formatting);
  const { name } = compatibilityStandard(settings);

  return [
    '<?xml version="1.0"?>',
    "<!--",
    `${unit}PHP compatibility configuration.`,
    "",
    `${unit}Configra manages ${managedFile}, which checks against the project's minimum PHP`,
    `${unit}version. Add your own exclusions after its reference; they override Configra's.`,
    "",
    `${unit}See https://github.com/PHPCompatibility/PHPCompatibility#sniffing-your-code-for-compatibility-with-specific-php-versions`,
    "-->",
    '<ruleset name="Project PHP compatibility">',
    `${unit}<rule ref="./${managedFile}"/>`,
    "",
    `${unit}<!-- <rule ref="${name}">`,
    `${unit}${unit}<exclude-pattern>*/compat/*</exclude-pattern>`,
    `${unit}</rule> -->`,
    "</ruleset>",
    "",
  ].join("\n");
}

export const phpCompatibilityTool: ToolDefinition = {
  id: "php-compatibility",
  label: "PHPCompatibility",
  description: "Reports PHP code that the project's minimum PHP version can't run.",
  languages: ["php"],
  optIn: true,
  idle: idleWithoutPackages,
  checks: (): ResolvedCheck[] => {
    const args = [phpToolScript, "phpcs", `--standard=${entryFile}`];

    return [
      {
        id: "php-compatibility",
        tool: "php-compatibility",
        script: "lint:php-compatibility",
        command: { executable: "node", args },
        hook: "pre-commit",
        extensions: ["php"],
        stagedArgs: args,
        usesStagedFiles: true,
        direct: true,
        aggregate: "lint",
      },
    ];
  },
  render: (settings) => {
    const contribution = emptyContribution();
    const standard = phpStandard(settings);
    const { name, dependency } = compatibilityStandard(settings);

    contribution.files.push(
      {
        tool: "php-compatibility",
        path: managedFile,
        ownership: "file",
        content: renderRuleset(settings),
        reason: `${name} checks for PHP ${settings.phpTargetVersion} and later`,
      },
      {
        tool: "php-compatibility",
        path: entryFile,
        ownership: "entry",
        content: renderEntry(settings),
        reason: `Project PHP compatibility entry file that references ${managedFile}`,
        reference: `./${managedFile}`,
      },
      { ...phpToolFile(), tool: "php-compatibility" },
    );

    contribution.fields.push(
      ...["squizlabs/php_codesniffer", dependency, composerInstallerPlugin].map((name) =>
        composerDependency("php-compatibility", name, settings.composerRange(name, standard)),
      ),
    );

    const permission: ManifestFieldContribution = {
      tool: "php-compatibility",
      manifest: "composer.json",
      path: ["config", "allow-plugins", composerInstallerPlugin],
      value: true,
      reason: `Lets the installer register the ${name} standard with PHP_CodeSniffer`,
      kind: "permission",
    };

    contribution.fields.push(permission);

    return contribution;
  },
};
