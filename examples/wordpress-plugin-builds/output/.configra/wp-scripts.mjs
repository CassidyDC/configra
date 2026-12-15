// Managed by Configra. Put your changes in webpack.config.js.

import wordpress from "@wordpress/scripts/config/webpack.config.js";
import { merge } from "webpack-merge";

/**
 * Returns an entry setting's entry points by name, whichever form the setting takes.
 */
async function entryPoints(entry) {
  const value = typeof entry === "function" ? await entry() : entry;

  return typeof value === "string" || Array.isArray(value) ? { main: value } : value;
}

/**
 * Adds Webpack settings to the configs of @wordpress/scripts. It exports one config, for scripts, and with
 * --experimental-modules a second one, for script modules. Entry points are added to the ones WordPress
 * finds in `src/`.
 */
export function extendWordPress({ scripts = {}, modules = {} } = {}) {
  const extend = (config) => {
    const { entry, ...settings } = config.output?.module === true ? modules : scripts;
    const merged = merge(config, settings);

    return entry === undefined
      ? merged
      : {
          ...merged,
          entry: async () => ({ ...(await entryPoints(config.entry)), ...(await entryPoints(entry)) }),
        };
  };

  return Array.isArray(wordpress) ? wordpress.map(extend) : extend(wordpress);
}
