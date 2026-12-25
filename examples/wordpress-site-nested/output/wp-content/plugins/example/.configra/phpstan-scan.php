<?php
// Managed by Configra. Change the selected and scanned directories in .configra/config.json.
//
// PHPStan scans the site's other plugins and themes for symbols without analysing them.

$self        = realpath( __DIR__ . '/..' );
$directories = array();
$files       = array();

foreach ( array( '../../mu-plugins', '..', '../../themes' ) as $parent ) {
  $entries = glob( __DIR__ . '/../' . $parent . '/*' );

  foreach ( false === $entries ? array() : $entries as $entry ) {
    if ( realpath( $entry ) === $self ) {
      continue;
    }

    if ( is_dir( $entry ) ) {
      $directories[] = $entry;
    } elseif ( '.php' === substr( $entry, -4 ) ) {
      $files[] = $entry;
    }
  }
}

return array(
  'parameters' => array(
    'scanDirectories' => $directories,
    'scanFiles'       => $files,

    // PHPStan caches these lists, so each set of plugins and themes needs its own cache.
    'tmpDir'          => __DIR__ . '/../.cache/phpstan/' . md5( implode( ':', array_merge( $directories, $files ) ) ),
  ),
);
