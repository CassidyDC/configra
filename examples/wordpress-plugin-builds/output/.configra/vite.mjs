// Managed by Configra. Put your changes in vite.config.js.

/** @type {import("vite").UserConfig} */
export default {
  // The assets load from the plugin's or theme's own URL, so the paths in them stay relative.
  base: "./",
  // A plugin's public/ directory often holds PHP, so Vite doesn't copy it.
  publicDir: false,
  // vite-assets.php reads the manifest to enqueue the built files.
  build: { manifest: true },
  plugins: [],
};
