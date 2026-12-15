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
 * `wp-content/`, `wp-config.php`, and `index.php` at the root, the site's own plugin and theme starters
 * beside a third-party plugin, the marked `.gitignore` block Devella maintains, and its root files in their
 * formatted state. The starters, the `.gitignore` block, and the manifests follow Devella's templates at its
 * commit `d1e3c72`, in the function-prefix naming style. `indent` is the indentation the site's Prettier
 * config formats JSON with, a tab for the WordPress config.
 */
export function devellaSite(indent = "\t"): Record<string, string> {
  const json = (value: unknown) => `${JSON.stringify(value, null, indent)}\n`;
  const { plugin, theme } = devellaPackages;

  return {
    "index.php": "<?php\n\nrequire_once __DIR__ . '/wordpress/index.php';\n",
    "wp-config.php": "<?php\nrequire_once __DIR__ . '/wordpress/wp-settings.php';\n",
    "wordpress/index.php": "<?php\n",
    "wordpress/wp-settings.php": "<?php\n",
    "wordpress/wp-includes/version.php": "<?php\n$wp_version = '6.9';\n",
    "wordpress/wp-admin/index.php": "<?php\n",
    "wordpress/readme.html": "<p>core\n",
    "wp-content/plugins/akismet/akismet.php": "<?php\n/**\n * Plugin Name: Akismet\n */\nfunction (\n",
    "wp-content/plugins/akismet/akismet.js": "var   x=1;;\n",
    [`${plugin}/acme-shop.php`]: [
      "<?php",
      "/**",
      " * Plugin Name:       Acme Shop",
      " * Version:           0.1.0",
      " * Requires at least: 6.9",
      " * Requires PHP:      8.4",
      " * Text Domain:       acme-shop",
      " *",
      " * @package Acme_Shop",
      " */",
      "",
      "defined( 'ABSPATH' ) || exit;",
      "",
      "/**",
      " * Set up the plugin once WordPress has loaded.",
      " *",
      " * @return void",
      " */",
      "function acme_shop_init() {",
      "\t// Add the plugin's features here.",
      "}",
      "add_action( 'init', 'acme_shop_init' );",
      "",
    ].join("\n"),
    [`${theme}/style.css`]: [
      "/*",
      "Theme Name: Acme Theme",
      "Text Domain: acme-theme",
      "Version: 0.1.0",
      "Requires at least: 6.9",
      "Requires PHP: 8.4",
      "*/",
      "",
    ].join("\n"),
    [`${theme}/index.php`]: [
      "<?php",
      "/**",
      " * The main template file.",
      " *",
      " * @package Acme_Theme",
      " */",
      "",
      "?>",
      "<!DOCTYPE html>",
      "<html <?php language_attributes(); ?>>",
      "<head>",
      "\t<meta charset=\"<?php bloginfo( 'charset' ); ?>\">",
      '\t<meta name="viewport" content="width=device-width, initial-scale=1">',
      "\t<?php wp_head(); ?>",
      "</head>",
      "<body <?php body_class(); ?>>",
      "<?php wp_body_open(); ?>",
      "<main>",
      "\t<?php",
      "\tif ( have_posts() ) {",
      "\t\twhile ( have_posts() ) {",
      "\t\t\tthe_post();",
      "\t\t\tthe_title( '<h1>', '</h1>' );",
      "\t\t\tthe_content();",
      "\t\t}",
      "\t} else {",
      "\t\techo '<p>' . esc_html__( 'Nothing found.', 'acme-theme' ) . '</p>';",
      "\t}",
      "\t?>",
      "</main>",
      "<?php wp_footer(); ?>",
      "</body>",
      "</html>",
      "",
    ].join("\n"),
    [`${theme}/functions.php`]: [
      "<?php",
      "/**",
      " * Theme functions and definitions.",
      " *",
      " * @package Acme_Theme",
      " */",
      "",
      "defined( 'ABSPATH' ) || exit;",
      "",
      "/**",
      " * Enqueue the theme stylesheet.",
      " *",
      " * @return void",
      " */",
      "function acme_theme_enqueue_assets() {",
      "\twp_enqueue_style( 'acme-theme', get_stylesheet_uri(), array(), wp_get_theme()->get( 'Version' ) );",
      "}",
      "add_action( 'wp_enqueue_scripts', 'acme_theme_enqueue_assets' );",
      "",
    ].join("\n"),
    ".gitignore": [
      "# Devella: site entries",
      "/wordpress/",
      "/vendor/",
      "/wp-content/uploads/",
      "/wp-content/logs/",
      "/wp-content/themes/*",
      `!/${theme}/`,
      "/wp-content/plugins/*",
      `!/${plugin}/`,
      "/wp-config.php",
      "/wp-config-ddev.php",
      "/devella-config_*.bak",
      "# End of Devella's site entries",
      "",
    ].join("\n"),
    "composer.json": json({
      name: "cassidydc/devella",
      description: "Local WordPress development server with DDEV.",
      license: "MIT",
      require: { php: ">=8.4" },
      "require-dev": { "roots/wordpress": "^6.9" },
      extra: { "wordpress-install-dir": "wordpress" },
      config: { "allow-plugins": { "roots/wordpress-core-installer": true } },
    }),

    // Devella saves the wizard's answers without the administrator's username, password, and email, and
    // records what its Configra run applied, here for the Site scope.
    "devella-config.json": json({
      ddev: { projectName: "acme", localhost: true, spatieRay: false },
      wordpress: { siteTitle: "Acme", coreDir: "/wordpress", projectType: "Both" },
      plugin: {
        custom: true,
        useNamespace: false,
        customName: "Acme Shop",
        customSlug: "acme-shop",
        customFunctionPrefix: "acme_shop_",
      },
      theme: {
        custom: true,
        useNamespace: false,
        customName: "Acme Theme",
        customSlug: "acme-theme",
        customFunctionPrefix: "acme_theme_",
      },
      git: { enabled: true },
      tooling: {
        enabled: true,
        scope: "Site",
        hooks: true,
        commitMessages: "Conventional",
        applied: {
          ".": {
            scope: "Site",
            commitMessages: "conventional",
            children: {
              [theme]: { prefix: "acme_theme_", textDomain: "acme-theme" },
              [plugin]: { prefix: "acme_shop_", textDomain: "acme-shop" },
            },
          },
        },
      },
      devConfig: { docs: false },
    }),
    "wp-cli.yml": "path: wordpress\n",
  };
}

/**
 * The selections Devella passes with `init --config` for the site above: each child's function prefix as
 * the package's prefix and its slug as the text domain. With `layout`, they select its child-local tooling.
 */
export function devellaSelections(packages = true, layout?: "nested"): Record<string, unknown> {
  const { plugin, theme } = devellaPackages;

  return {
    version: 1,
    project: "wordpress-site",
    ...(layout ? { layout } : {}),
    packages: packages ? [plugin, theme] : [],
    commitMessages: "conventional",
    ...(packages
      ? {
          wordpress: {
            packages: {
              [plugin]: { prefix: "acme_shop_", textDomain: "acme-shop" },
              [theme]: { prefix: "acme_theme_", textDomain: "acme-theme" },
            },
          },
        }
      : {}),
  };
}
