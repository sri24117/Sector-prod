<?php
// Runs when the plugin is deleted from Plugins → Installed Plugins. Leaves nothing behind.
if (!defined('WP_UNINSTALL_PLUGIN')) { exit; }
delete_option('sector_jsonld');
