/**
 * The PHP tools: native `php -l`, PHP_CodeSniffer, and PHPStan. Composer installs PHP_CodeSniffer and
 * PHPStan, and a generated helper runs them the same way on every platform.
 */

import { composerInstallerPlugin, configPath } from "../../constants.js";
import type { ManifestFieldContribution, ResolvedCheck, ResolvedSettings, StandardId } from "../../contracts.js";
import {
  composerDependency,
  configraFile,
  emptyContribution,
  indentUnit,
  phpExclusionPatterns,
  scriptAsset,
} from "./shared.js";
import type { ToolDefinition } from "./types.js";

/**
 * The generated batched `php -l` helper.
 */
const phpLintScript = configraFile("scripts/php-lint");

/**
 * The generated helper that runs Composer-installed tools.
 */
const phpToolScript = configraFile("scripts/php-tool");

/**
 * The PHP coding standard.
 */
function phpStandard(settings: ResolvedSettings): StandardId {
  return settings.selections.standards.php ?? "wordpress";
}

/**
 * Converts a project path to one relative to `.configra/`, where the managed PHP configs live.
 */
function fromConfigra(path: string): string {
  return path === "." ? ".." : `../${path}`;
}

/**
 * Escapes text for an XML attribute or element.
 */
function xml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

/**
 * Converts a version such as `8.1` to PHPStan's version ID, such as 80100.
 */
function phpVersionId(version: string): number {
  const [major = 7, minor = 4] = version.split(".").map(Number);

  return major * 10_000 + minor * 100;
}

/** The lowest PHP version PHPStan 2 analyses for. A lower `phpVersion` stops it with a configuration error. */
export const phpstanMinimumVersion = "7.1";

/**
 * Returns the PHP version PHPStan targets: the checked code's target, raised to PHPStan's lowest version.
 */
export function phpstanTargetVersion(target: string): string {
  return phpVersionId(target) < phpVersionId(phpstanMinimumVersion) ? phpstanMinimumVersion : target;
}

/**
 * The generated helper that runs a Composer-installed tool.
 */
function phpToolFile(): ReturnType<typeof emptyContribution>["files"][number] {
  return {
    tool: "phpcs",
    path: phpToolScript,
    ownership: "file",
    content: scriptAsset("php-tool.mjs", phpToolScript),
    reason: "Runs Composer-installed PHP tools the same way on every platform",
    executable: true,
  };
}

/**
 * Renders the batched `php -l` helper with the selected paths and exclusions.
 */
function renderPhpLintScript(settings: ResolvedSettings): string {
  const template = scriptAsset("php-lint.mjs", phpLintScript);
  const values = `const settings = { paths: ${JSON.stringify(settings.phpPaths)}, excluded: ${JSON.stringify(settings.exclusions)} };`;

  return template.replace(/(\/\/ configra:settings\n)[^\n]*\n/, `$1${values}\n`);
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

/**
 * Renders the Configra-owned PHPStan config. PHPStan resolves relative paths from this file.
 */
function renderPhpstanConfig(settings: ResolvedSettings): string {
  const unit = indentUnit(settings.formatting);
  const list = (values: string[], depth: number) => values.map((value) => `${unit.repeat(depth)}- ${value}`);
  const lines = ["# Managed by Configra. Put your changes in phpstan.neon.dist.", ""];

  const includes = [
    ...(phpStandard(settings) === "wordpress"
      ? [fromConfigra(`${settings.composerDirectories.vendor}/szepeviktor/phpstan-wordpress/extension.neon`)]
      : []),
    ...(settings.scanParents.length > 0 ? [phpstanScanFile.replace(".configra/", "")] : []),
  ];

  if (includes.length > 0) {
    lines.push("includes:", ...list(includes, 1), "");
  }

  lines.push(
    "parameters:",
    `${unit}level: ${settings.selections.php.phpstanLevel ?? 5}`,
    `${unit}phpVersion: ${phpVersionId(phpstanTargetVersion(settings.phpTargetVersion))}`,
    `${unit}tmpDir: ../.cache/phpstan`,
    `${unit}paths:`,
    ...list(settings.phpPaths.map(fromConfigra), 2),
    `${unit}excludePaths:`,
    `${unit.repeat(2)}analyse:`,
    ...list(
      phpExclusionPatterns(settings).map((pattern) => `'${pattern}'`),
      3,
    ),
  );

  // `(?)` marks a path PHPStan skips when it doesn't exist on the machine that runs it.
  if (settings.scanExcluded.length > 0) {
    lines.push(
      `${unit.repeat(2)}analyseAndScan:`,
      ...list(
        settings.scanExcluded.map((path) => `'${fromConfigra(path)} (?)'`),
        3,
      ),
    );
  }

  lines.push("");

  return lines.join("\n");
}

/** The generated PHP config that lists the content directories PHPStan scans. */
const phpstanScanFile = ".configra/phpstan-scan.php";

/**
 * Renders the PHP config PHPStan includes to scan whichever content directories exist when it runs, so the
 * committed files are the same on every checkout, and a missing directory is skipped instead of failing.
 */
function renderPhpstanScan(settings: ResolvedSettings): string {
  const unit = indentUnit(settings.formatting);
  const quoted = settings.scanParents.map((path) => `'${path.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`);

  return [
    "<?php",
    `// Managed by Configra. Change the selected and scanned directories in ${configPath}.`,
    "//",
    "// PHPStan scans the plugins and themes in these directories for symbols without analysing them.",
    "",
    "$directories = array();",
    "",
    `foreach ( array( ${quoted.join(", ")} ) as $directory ) {`,
    `${unit}if ( is_dir( __DIR__ . '/../' . $directory ) ) {`,
    `${unit.repeat(2)}$directories[] = __DIR__ . '/../' . $directory;`,
    `${unit}}`,
    "}",
    "",
    "return array( 'parameters' => array( 'scanDirectories' => $directories ) );",
    "",
  ].join("\n");
}

/**
 * Renders the project-owned PHPStan entry file, created once.
 */
function renderPhpstanEntry(settings: ResolvedSettings): string {
  const unit = indentUnit(settings.formatting);

  return [
    "# PHPStan configuration.",
    "#",
    "# Configra manages .configra/phpstan.neon. Settings here override its single values, such as the",
    "# level, and add to its lists, such as paths. For personal settings, create a phpstan.neon that",
    "# includes this file. See https://phpstan.org/config-reference",
    "",
    "includes:",
    `${unit}- .configra/phpstan.neon`,
    "",
    "# parameters:",
    `#${unit}level: 6`,
    "",
  ].join("\n");
}

export const phpLintTool: ToolDefinition = {
  id: "php-lint",
  label: "php -l",
  description: "Checks PHP syntax with the native linter.",
  languages: ["php"],
  available: true,
  checks: (): ResolvedCheck[] => [
    {
      id: "php-lint",
      tool: "php-lint",
      script: "lint:php-syntax",
      command: { executable: "node", args: [phpLintScript] },
      hook: "pre-commit",
      extensions: ["php"],
      stagedArgs: [phpLintScript],
      usesStagedFiles: true,
      direct: true,
      aggregate: "lint",
    },
  ],
  render: (settings) => {
    const contribution = emptyContribution();

    contribution.files.push({
      tool: "php-lint",
      path: phpLintScript,
      ownership: "file",
      content: renderPhpLintScript(settings),
      reason: "Batched PHP syntax check for the selected paths",
      executable: true,
    });

    return contribution;
  },
};

export const phpcsTool: ToolDefinition = {
  id: "phpcs",
  label: "PHP_CodeSniffer",
  description: "Checks and fixes PHP coding standards.",
  languages: ["php"],
  available: true,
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

export const phpstanTool: ToolDefinition = {
  id: "phpstan",
  label: "PHPStan",
  description: "Analyses PHP code statically.",
  languages: ["php"],
  available: true,
  checks: (): ResolvedCheck[] => [
    {
      id: "phpstan",
      tool: "phpstan",
      script: "lint:phpstan",
      command: {
        executable: "node",
        args: [phpToolScript, "phpstan", "analyse", "--memory-limit=1G", "--no-progress"],
      },
      hook: "pre-push",
      extensions: ["php"],
      usesStagedFiles: false,
      direct: true,
      aggregate: "lint",
    },
  ],
  render: (settings) => {
    const contribution = emptyContribution();
    const standard = phpStandard(settings);

    contribution.files.push(
      {
        tool: "phpstan",
        path: ".configra/phpstan.neon",
        ownership: "file",
        content: renderPhpstanConfig(settings),
        reason: `PHPStan level ${settings.selections.php.phpstanLevel ?? 5} analysis of the selected paths`,
      },
      {
        tool: "phpstan",
        path: "phpstan.neon.dist",
        ownership: "entry",
        content: renderPhpstanEntry(settings),
        reason: "Project PHPStan entry file that includes .configra/phpstan.neon",
        reference: ".configra/phpstan.neon",
      },
      { ...phpToolFile(), tool: "phpstan" },
    );

    if (settings.scanParents.length > 0) {
      contribution.files.push({
        tool: "phpstan",
        path: phpstanScanFile,
        ownership: "file",
        content: renderPhpstanScan(settings),
        reason: "The content directories PHPStan scans for symbols when they exist",
      });
    }

    const packages =
      standard === "wordpress" ? ["phpstan/phpstan", "szepeviktor/phpstan-wordpress"] : ["phpstan/phpstan"];

    contribution.fields.push(
      ...packages.map((name) => composerDependency("phpstan", name, settings.composerRange(name, standard))),
    );

    return contribution;
  },
};
