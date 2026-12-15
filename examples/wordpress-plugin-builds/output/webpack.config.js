/**
 * Webpack configuration for the WordPress build.
 *
 * Configra manages .configra/wp-scripts.mjs, which starts from WordPress's own configuration and
 * keeps its block entry points, dependency extraction, and asset files. Add your own settings
 * below.
 *
 * @see https://webpack.js.org/configuration/
 */

import { extendWordPress } from './.configra/wp-scripts.mjs';

export default extendWordPress({
	// Settings for the scripts, which every build has.
	scripts: {
		// entry: { admin: "./src/admin.js" },
	},
	// Settings for the script modules, which a build with --experimental-modules has.
	modules: {},
});
