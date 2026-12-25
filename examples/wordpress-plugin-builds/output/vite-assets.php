<?php
/**
 * Enqueues the frontend assets that Vite builds.
 *
 * Load this file from the plugin's main file:
 * require_once __DIR__ . '/vite-assets.php';
 *
 * @package acme
 */

defined( 'ABSPATH' ) || exit;

add_action(
	'wp_enqueue_scripts',
	static function (): void {
		$manifest_file = __DIR__ . '/dist/.vite/manifest.json';

		// The manifest is there once `npm run vite:build` has run.
		$manifest = is_readable( $manifest_file )
			? wp_json_file_decode( $manifest_file, array( 'associative' => true ) )
			: null;

		if ( ! is_array( $manifest ) ) {
			return;
		}

		$base_url = plugins_url( 'dist/', __FILE__ );
		$prefix   = basename( __DIR__ ) . '-';
		$pending  = array();
		$styles   = array();

		foreach ( $manifest as $source => $chunk ) {
			if ( empty( $chunk['isEntry'] ) ) {
				continue;
			}

			if ( '.css' === substr( $chunk['file'], -4 ) ) {
				$styles[ $chunk['file'] ] = true;
				continue;
			}

			// Each file name holds a hash of its content, so it needs no version.
			wp_enqueue_script_module( $prefix . sanitize_title( $source ), $base_url . $chunk['file'], array(), null );
			$pending[] = $source;
		}

		// The styles of the files an entry point imports are listed under those files.
		$seen = array();

		while ( array() !== $pending ) {
			$source = array_pop( $pending );

			if ( isset( $seen[ $source ] ) ) {
				continue;
			}

			$seen[ $source ] = true;
			$styles         += array_fill_keys( $manifest[ $source ]['css'] ?? array(), true );
			$pending         = array_merge( $pending, $manifest[ $source ]['imports'] ?? array() );
		}

		foreach ( array_keys( $styles ) as $file ) {
			// phpcs:ignore WordPress.WP.EnqueuedResourceParameters.MissingVersion -- The file name holds a hash.
			wp_enqueue_style( $prefix . sanitize_title( $file ), $base_url . $file, array(), null );
		}
	}
);
