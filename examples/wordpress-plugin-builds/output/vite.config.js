/**
 * Vite configuration.
 *
 * Configra manages .configra/vite.mjs, which loads the plugins of the selected UI frameworks. Add your
 * own settings below; Vite merges them into Configra's.
 *
 * @see https://vite.dev/config/
 */

import { mergeConfig } from 'vite';
import configra from './.configra/vite.mjs';

export default mergeConfig(configra, {
	build: {
		// The files vite-assets.php enqueues. Use an object or an array for more than one.
		rolldownOptions: { input: 'frontend/main.js' },
	},
});
