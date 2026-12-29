/**
 * PHPStan, installed with Composer, with the WordPress extension for the WordPress standard and Larastan for
 * a Laravel application.
 */

import { configPath } from "../../../constants.js";
import type { ResolvedCheck, ResolvedSettings } from "../../../contracts.js";
import { composerDependency, emptyContribution, indentUnit } from "../shared.js";
import { phpstanPatterns } from "../../exclusions.js";
import type { ToolDefinition } from "../types.js";
import { fromConfigra, idleWithoutPackages, phpStandard, phpToolFiles, phpToolScript } from "./shared.js";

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

/** The directory for PHPStan's caches. */
const phpstanCache = ".cache/phpstan";

/** The generated PHP config that includes the PHPStan extensions the setup installs. */
const phpstanExtensionsFile = ".configra/phpstan-extensions.php";

/** The generated PHP config that lists the content directories PHPStan scans. */
const phpstanScanFile = ".configra/phpstan-scan.php";

/**
 * Lists the Composer packages of the PHPStan extensions the setup installs.
 */
function phpstanExtensions(settings: ResolvedSettings): string[] {
  return [
    ...(settings.selections.project === "laravel" ? ["larastan/larastan"] : []),
    ...(phpStandard(settings) === "wordpress" ? ["szepeviktor/phpstan-wordpress"] : []),
  ];
}

/**
 * Quotes a string for PHP.
 */
function quotePhp(value: string): string {
  return `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;
}

/**
 * Renders the Configra-owned PHPStan config. PHPStan resolves relative paths from this file.
 */
function renderPhpstanConfig(settings: ResolvedSettings): string {
  const unit = indentUnit(settings.formatting);
  const list = (values: string[], depth: number) => values.map((value) => `${unit.repeat(depth)}- ${value}`);
  const lines = ["# Managed by Configra. Put your changes in phpstan.neon.dist.", ""];

  const includes = [
    ...(phpstanExtensions(settings).length > 0 ? [phpstanExtensionsFile] : []),
    ...(settings.scanParents.length > 0 ? [phpstanScanFile] : []),
  ].map((path) => path.replace(".configra/", ""));

  if (includes.length > 0) {
    lines.push("includes:", ...list(includes, 1), "");
  }

  lines.push(
    "parameters:",
    `${unit}level: ${settings.selections.php.phpstanLevel ?? 5}`,
    `${unit}phpVersion: ${phpVersionId(phpstanTargetVersion(settings.phpTargetVersion))}`,
    ...(settings.scanParents.length > 0 ? [] : [`${unit}tmpDir: ${fromConfigra(phpstanCache)}`]),
    `${unit}paths:`,
    ...list(settings.phpPaths.map(fromConfigra), 2),
    `${unit}excludePaths:`,
    `${unit.repeat(2)}analyse:`,
    ...list(
      phpstanPatterns(settings.exclusions).map((pattern) => `'${pattern}'`),
      3,
    ),
  );

  // The other plugins and themes of a site hold installed npm packages, which have no symbols to scan.
  // `(?)` marks a path PHPStan skips when it doesn't exist on the machine that runs it.
  const unscanned = [
    ...(settings.scanSiblings ? settings.scanParents.map((path) => `'${fromConfigra(path)}/*/node_modules/*'`) : []),
    ...settings.scanExcluded.map((path) => `'${fromConfigra(path)} (?)'`),
  ];

  if (unscanned.length > 0) {
    lines.push(`${unit.repeat(2)}analyseAndScan:`, ...list(unscanned, 3));
  }

  lines.push("");

  return lines.join("\n");
}

/**
 * Renders the PHP config that includes the extensions phpstan/extension-installer doesn't load. PHPStan loads the
 * ones the installer found by itself and fails when one is included twice, and only the machine that runs it knows
 * whether the installer is there.
 */
function renderPhpstanExtensions(settings: ResolvedSettings): string {
  const unit = indentUnit(settings.formatting);
  const { vendor } = settings.composerDirectories;

  return [
    "<?php",
    `// Managed by Configra. Change the selected tools in ${configPath}.`,
    "//",
    "// Includes the PHPStan extensions, except the ones that phpstan/extension-installer already loads.",
    "",
    "$extensions = array(",
    ...phpstanExtensions(settings).map(
      (name) => `${unit}${quotePhp(name)} => __DIR__ . ${quotePhp(`/../${vendor}/${name}/extension.neon`)},`,
    ),
    ");",
    "",
    "if ( class_exists( 'PHPStan\\ExtensionInstaller\\GeneratedConfig' ) ) {",
    `${unit}$extensions = array_diff_key( $extensions, PHPStan\\ExtensionInstaller\\GeneratedConfig::EXTENSIONS );`,
    "}",
    "",
    "return array( 'includes' => array_values( $extensions ) );",
    "",
  ].join("\n");
}

/**
 * Renders the PHP config PHPStan includes to scan whichever content directories exist when it runs, so the
 * committed files are the same on every checkout, and a missing directory is skipped instead of failing. A
 * nested plugin or theme sits in one of those directories itself, so it scans each of their other entries.
 *
 * PHPStan caches the resolved configuration by the content of the config files, which doesn't show that a scanned
 * plugin was added or deleted, and it fails on a deleted one. A cache directory for each set of paths prevents that.
 */
function renderPhpstanScan(settings: ResolvedSettings): string {
  const unit = indentUnit(settings.formatting);
  const quoted = settings.scanParents.map(quotePhp);
  const cache = (paths: string) => `__DIR__ . '/../${phpstanCache}/' . md5( implode( ':', ${paths} ) )`;

  const header = [
    "<?php",
    `// Managed by Configra. Change the selected and scanned directories in ${configPath}.`,
    "//",
  ];

  if (settings.scanSiblings) {
    return [
      ...header,
      "// PHPStan scans the site's other plugins and themes for symbols without analysing them.",
      "",
      "$self        = realpath( __DIR__ . '/..' );",
      "$directories = array();",
      "$files       = array();",
      "",
      `foreach ( array( ${quoted.join(", ")} ) as $parent ) {`,
      `${unit}$entries = glob( __DIR__ . '/../' . $parent . '/*' );`,
      "",
      `${unit}foreach ( false === $entries ? array() : $entries as $entry ) {`,
      `${unit.repeat(2)}if ( realpath( $entry ) === $self ) {`,
      `${unit.repeat(3)}continue;`,
      `${unit.repeat(2)}}`,
      "",
      `${unit.repeat(2)}if ( is_dir( $entry ) ) {`,
      `${unit.repeat(3)}$directories[] = $entry;`,
      `${unit.repeat(2)}} elseif ( '.php' === substr( $entry, -4 ) ) {`,
      `${unit.repeat(3)}$files[] = $entry;`,
      `${unit.repeat(2)}}`,
      `${unit}}`,
      "}",
      "",
      "return array(",
      `${unit}'parameters' => array(`,
      `${unit.repeat(2)}'scanDirectories' => $directories,`,
      `${unit.repeat(2)}'scanFiles'       => $files,`,
      "",
      `${unit.repeat(2)}// PHPStan caches these lists, so each set of plugins and themes needs its own cache.`,
      `${unit.repeat(2)}'tmpDir'          => ${cache("array_merge( $directories, $files )")},`,
      `${unit}),`,
      ");",
      "",
    ].join("\n");
  }

  return [
    ...header,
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
    "return array(",
    `${unit}'parameters' => array(`,
    `${unit.repeat(2)}'scanDirectories' => $directories,`,
    "",
    `${unit.repeat(2)}// PHPStan caches this list, so each set of directories needs its own cache.`,
    `${unit.repeat(2)}'tmpDir'          => ${cache("$directories")},`,
    `${unit}),`,
    ");",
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

export const phpstanTool: ToolDefinition = {
  id: "phpstan",
  label: "PHPStan",
  description: "Analyses PHP code statically.",
  languages: ["php"],
  idle: idleWithoutPackages,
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
      ...phpToolFiles("phpstan", settings),
    );

    if (phpstanExtensions(settings).length > 0) {
      contribution.files.push({
        tool: "phpstan",
        path: phpstanExtensionsFile,
        ownership: "file",
        content: renderPhpstanExtensions(settings),
        reason: "The PHPStan extensions that phpstan/extension-installer doesn't load",
      });
    }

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
      ...(settings.selections.project === "laravel"
        ? [composerDependency("phpstan", "larastan/larastan", settings.composerRange("larastan/larastan", "laravel"))]
        : []),
    );

    return contribution;
  },
};
