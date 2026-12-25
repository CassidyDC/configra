<?php
// Managed by Configra. Change the selected and scanned directories in .configra/config.json.
//
// PHPStan scans the plugins and themes in these directories for symbols without analysing them.

$directories = array();

foreach ( array( 'wp-content/mu-plugins', 'wp-content/plugins', 'wp-content/themes' ) as $directory ) {
	if ( is_dir( __DIR__ . '/../' . $directory ) ) {
		$directories[] = __DIR__ . '/../' . $directory;
	}
}

return array(
	'parameters' => array(
		'scanDirectories' => $directories,

		// PHPStan caches this list, so each set of directories needs its own cache.
		'tmpDir'          => __DIR__ . '/../.cache/phpstan/' . md5( implode( ':', $directories ) ),
	),
);
