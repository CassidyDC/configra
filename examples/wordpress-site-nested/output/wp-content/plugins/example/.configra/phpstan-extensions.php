<?php
// Managed by Configra. Change the selected tools in .configra/config.json.
//
// Includes the PHPStan extensions, except the ones that phpstan/extension-installer already loads.

$extensions = array(
  'szepeviktor/phpstan-wordpress' => __DIR__ . '/../vendor/szepeviktor/phpstan-wordpress/extension.neon',
);

if ( class_exists( 'PHPStan\ExtensionInstaller\GeneratedConfig' ) ) {
  $extensions = array_diff_key( $extensions, PHPStan\ExtensionInstaller\GeneratedConfig::EXTENSIONS );
}

return array( 'includes' => array_values( $extensions ) );
