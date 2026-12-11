<?php
/**
 * Plugin Name:       SEctOr Companion
 * Description:       Lets SEctOr (authenticated via WordPress Application Passwords) apply audit fixes. Renders JSON-LD server-side so non-JS AI crawlers can read it.
 * Version:           0.3.0
 * Requires at least: 6.4
 * Requires PHP:      7.4
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       sector-companion
 *
 * Tested with plugins/wordpress/test-kit (WordPress 6.4 and 7.2, PHP 8.3). Test on a
 * staging copy of the site before any client install: see the kit's README.
 */
if (!defined('ABSPATH')) { exit; }

define('SECTOR_COMPANION_VERSION', '0.3.0');
define('SECTOR_COMPANION_OPTION', 'sector_jsonld');
// One JSON-LD document for the site. Anything near this size is a mistake or an attack.
define('SECTOR_COMPANION_MAX_BYTES', 65536);

/**
 * Sorts object keys recursively so two documents compare equal regardless of key order.
 * SEctOr keeps the approved snapshot in Postgres jsonb, which does not preserve key order.
 * Lists (sequential arrays) keep their order: in JSON-LD, order inside a list can matter.
 */
function sector_companion_canonical($value) {
  if (!is_array($value)) { return $value; }
  $out = [];
  foreach ($value as $k => $v) { $out[$k] = sector_companion_canonical($v); }
  $is_list = $out === [] || array_keys($out) === range(0, count($out) - 1);
  if (!$is_list) { ksort($out, SORT_STRING); }
  return $out;
}

add_action('rest_api_init', function () {
  $can = function () { return current_user_can('manage_options'); };

  register_rest_route('sector/v1', '/status', [
    'methods' => 'GET', 'permission_callback' => $can,
    'callback' => function () { return ['ok' => true, 'version' => SECTOR_COMPANION_VERSION]; },
  ]);

  register_rest_route('sector/v1', '/schema', [
    [
      'methods' => 'GET', 'permission_callback' => $can,
      'callback' => function () {
        $value = get_option(SECTOR_COMPANION_OPTION, false);
        return ['jsonLd' => $value === false ? null : json_decode($value, true)];
      },
    ],
    [
      'methods' => 'POST', 'permission_callback' => $can,
      'callback' => function (WP_REST_Request $req) {
        global $wpdb;
        if (strlen($req->get_body()) > 2 * SECTOR_COMPANION_MAX_BYTES + 1024) {
          return new WP_Error('too_large', 'Request is too large.', ['status' => 413]);
        }
        $params = $req->get_json_params();
        if (!is_array($params) || !array_key_exists('expectedJsonLd', $params) || !array_key_exists('jsonLd', $params)) {
          return new WP_Error('snapshot_required', 'An approved previous value is required.', ['status' => 400]);
        }
        $doc = $params['jsonLd'];
        if ($doc !== null && (!is_array($doc) || empty($doc['@type']))) {
          return new WP_Error('invalid_schema', 'jsonLd must be an object with @type or null to restore an empty value.', ['status' => 400]);
        }
        $encoded = $doc === null ? null : wp_json_encode($doc);
        if ($doc !== null && ($encoded === false || strlen($encoded) > SECTOR_COMPANION_MAX_BYTES)) {
          return new WP_Error('too_large', 'jsonLd is larger than 64 KB.', ['status' => 413]);
        }
        // Read the database value directly. The conditional update below is atomic
        // even when two authenticated requests arrive together.
        $raw = $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", SECTOR_COMPANION_OPTION));
        $current = $raw === null ? null : json_decode($raw, true);
        if ($raw !== null && json_last_error() !== JSON_ERROR_NONE) {
          // Never overwrite a value nobody could have reviewed.
          return new WP_Error('stale_schema', 'The stored schema is not valid JSON. Fix or clear it in WordPress first.', ['status' => 409]);
        }
        // Strict, key-order-independent: "1" is not 1 and null is not [].
        if (sector_companion_canonical($current) !== sector_companion_canonical($params['expectedJsonLd'])) {
          return new WP_Error('stale_schema', 'The schema changed after review.', ['status' => 409]);
        }
        if ($encoded === null) {
          if ($raw !== null) {
            $deleted = $wpdb->delete($wpdb->options, ['option_name' => SECTOR_COMPANION_OPTION, 'option_value' => $raw]);
            if ($deleted !== 1) return new WP_Error('stale_schema', 'Review the new schema value.', ['status' => 409]);
            wp_cache_delete(SECTOR_COMPANION_OPTION, 'options');
            wp_cache_delete('alloptions', 'options');
            wp_cache_delete('notoptions', 'options');
          }
        } elseif ($raw === null) {
          if (!add_option(SECTOR_COMPANION_OPTION, $encoded, '', false)) return new WP_Error('stale_schema', 'Review the new schema value.', ['status' => 409]);
        } elseif ($raw !== $encoded) {
          $changed = $wpdb->update($wpdb->options, ['option_value' => $encoded], ['option_name' => SECTOR_COMPANION_OPTION, 'option_value' => $raw]);
          if ($changed !== 1) return new WP_Error('stale_schema', 'Review the new schema value.', ['status' => 409]);
          wp_cache_delete(SECTOR_COMPANION_OPTION, 'options');
          wp_cache_delete('alloptions', 'options');
        }
        return ['ok' => true];
      },
    ],
  ]);
});

add_action('wp_head', function () {
  $doc = json_decode((string) get_option(SECTOR_COMPANION_OPTION, ''), true);
  if (!is_array($doc)) { return; }
  // Re-encode on output: HEX_TAG and HEX_AMP turn < > & into \u escapes, so no value
  // (</script>, <!--, &) can end or alter the script block, whatever was stored.
  $json = wp_json_encode($doc, JSON_HEX_TAG | JSON_HEX_AMP | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
  if ($json) {
    echo '<script type="application/ld+json">' . $json . '</script>' . "\n";
  }
});
