/**
 * WordPress projects the tests share: a full site checkout, a `wp-content` project, and the site Devella
 * creates, with the selections Devella passes for it.
 */

/**
 * Returns a plugin's main file with its header.
 */
export function pluginFile(name: string, headers = ""): string {
  return `<?php\n/**\n * Plugin Name: ${name}\n${headers} */\n`;
}

/**
 * Returns a site root marked by `wp-config.php`, with the given files.
 */
export function siteWith(files: Record<string, string> = {}): Record<string, string> {
  return { "wp-config.php": "<?php\n", ...files };
}

/**
 * Returns a full site checkout with core, two plugins, a single-file must-use plugin, and a theme.
 */
export function fullSite(): Record<string, string> {
  return siteWith({
    "wp-includes/version.php": "<?php\n",
    "wp-includes/js/core.js": "var x = 1\n",
    "readme.html": "<html></html>\n",
    "wp-content/plugins/shop/shop.php": pluginFile(
      "Shop",
      " * Requires PHP: 8.1\n * Requires at least: 6.5\n * Text Domain: shop-text\n",
    ),
    "wp-content/plugins/other/other.php": pluginFile("Other"),
    "wp-content/mu-plugins/loader.php": pluginFile("Loader"),
    "wp-content/themes/brand/style.css": "/*\nTheme Name: Brand\nRequires PHP: 7.4\n*/\n",
    "wp-content/themes/brand/functions.php": "<?php\n",
  });
}

/**
 * Returns a `wp-content` project without core.
 */
export function contentProject(): Record<string, string> {
  return {
    "plugins/shop/shop.php": pluginFile("Shop"),
    "plugins/other/other.php": pluginFile("Other"),
    "themes/brand/style.css": "/*\nTheme Name: Brand\n*/\n",
  };
}

/** The plugin and theme a Devella site holds as its own packages. */
export const devellaPackages = {
  plugin: "wp-content/plugins/acme-shop",
  theme: "wp-content/themes/acme-theme",
};

/**
 * Returns the files of a site Devella creates: WordPress core installed by Composer in `wordpress/`,
 * `wp-content/` and `wp-config.php` at the root, the site's own plugin and theme beside a third-party
 * plugin, the `.gitignore` Devella writes, and its root files in their formatted state. `indent` is the
 * indentation the site's Prettier config formats JSON with, a tab for the WordPress config.
 */
export function devellaSite(indent = "\t"): Record<string, string> {
  const json = (value: unknown) => `${JSON.stringify(value, null, indent)}\n`;
  const { plugin, theme } = devellaPackages;

  return {
    "wp-config.php": "<?php\nrequire_once __DIR__ . '/wordpress/wp-settings.php';\n",
    "wordpress/wp-settings.php": "<?php\n",
    "wordpress/wp-includes/version.php": "<?php\n$wp_version = '6.9';\n",
    "wordpress/wp-admin/index.php": "<?php\n",
    "wordpress/readme.html": "<p>core\n",
    "wp-content/plugins/akismet/akismet.php": "<?php\n/**\n * Plugin Name: Akismet\n */\nfunction (\n",
    "wp-content/plugins/akismet/akismet.js": "var   x=1;;\n",
    [`${plugin}/acme-shop.php`]: [
      "<?php",
      "/**",
      " * Plugin Name: Acme Shop",
      " * Requires PHP: 8.4",
      " * Requires at least: 6.9",
      " * Text Domain: acme-shop",
      " *",
      " * @package AcmeShop",
      " */",
      "",
    ].join("\n"),
    [`${theme}/style.css`]: "/*\nTheme Name: Acme Theme\nRequires PHP: 8.4\nText Domain: acme-theme\n*/\n",
    [`${theme}/index.php`]: "<?php\n",
    [`${theme}/functions.php`]: "<?php\n",
    ".gitignore": [
      "/wordpress/",
      "/vendor/",
      "/wp-content/uploads/",
      "/logs/",
      "/wp-config-ddev.php",
      "/devella-config_*.bak",
      "/wp-content/plugins/*",
      `!/${plugin}/`,
      "/wp-content/themes/*",
      `!/${theme}/`,
      "",
    ].join("\n"),
    "composer.json": json({
      name: "acme/site",
      require: { "roots/wordpress": "^6.9" },
      extra: { "wordpress-install-dir": "wordpress" },
      config: { "allow-plugins": { "roots/wordpress-core-installer": true } },
    }),
    "devella-config.json": json({ version: 1, site: { name: "acme", php: "8.4" } }),
    "wp-cli.yml": "path: wordpress\n",
  };
}

/**
 * The selections Devella passes with `init --config` for the site above.
 */
export function devellaSelections(packages = true): Record<string, unknown> {
  const { plugin, theme } = devellaPackages;

  return {
    version: 1,
    project: "wordpress-site",
    packages: packages ? [plugin, theme] : [],
    commitMessages: "conventional",
    ...(packages
      ? {
          wordpress: {
            packages: {
              [plugin]: { prefix: "acme_shop", textDomain: "acme-shop" },
              [theme]: { prefix: "acme_theme", textDomain: "acme-theme" },
            },
          },
        }
      : {}),
  };
}
