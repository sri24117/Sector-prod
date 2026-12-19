<?php
/**
 * Plugin Name: SEctOr Companion
 * Description: Lets SEctOr (authenticated via WordPress Application Passwords) apply audit fixes. Renders JSON-LD server-side so non-JS AI crawlers can read it.
 * Version: 0.3.0
 *
 * Access: SEctOr connects as a dedicated user with the "SEctOr Connector" role, which this plugin
 * creates. That role can sign in and manage the SEctOr schema block, nothing else, so a leaked
 * SEctOr credential cannot take over the site. Administrators do NOT get this capability.
 *
 * test-kit/ checks it on a throwaway WordPress in CI. Before the first client install, also
 * try it on a staging copy with the client's page cache and SEO plugins active.
 */
if (!defined('ABSPATH')) { exit; }

const SECTOR_COMPANION_VERSION = '0.3.0';
const SECTOR_COMPANION_CAP = 'sector_manage_schema';
const SECTOR_COMPANION_ROLE = 'sector_connector';

function sector_companion_ensure_role() {
  if (!get_role(SECTOR_COMPANION_ROLE)) {
    add_role(SECTOR_COMPANION_ROLE, 'SEctOr Connector', ['read' => true, SECTOR_COMPANION_CAP => true]);
  }
}
register_activation_hook(__FILE__, 'sector_companion_ensure_role');
// Plugin updates skip the activation hook, so make sure the role exists on every load too.
add_action('init', 'sector_companion_ensure_role');

add_action('rest_api_init', function () {
  $can = function () { return current_user_can(SECTOR_COMPANION_CAP); };

  register_rest_route('sector/v1', '/status', [
    'methods' => 'GET', 'permission_callback' => $can,
    // `admin` lets SEctOr refuse a connection made with an administrator account.
    'callback' => function () { return ['ok' => true, 'version' => SECTOR_COMPANION_VERSION, 'admin' => current_user_can('manage_options')]; },
  ]);

  register_rest_route('sector/v1', '/schema', [
    [
      'methods' => 'GET', 'permission_callback' => $can,
      'callback' => function () {
        $value = get_option('sector_jsonld', false);
        return ['jsonLd' => $value === false ? null : json_decode($value, true)];
      },
    ],
    [
      'methods' => 'POST', 'permission_callback' => $can,
      'callback' => function (WP_REST_Request $req) {
        global $wpdb;
        $params = $req->get_json_params();
        if (!is_array($params) || !array_key_exists('expectedJsonLd', $params) || !array_key_exists('jsonLd', $params)) {
          return new WP_Error('snapshot_required', 'An approved previous value is required.', ['status' => 400]);
        }
        $doc = $params['jsonLd'];
        if ($doc !== null && (!is_array($doc) || empty($doc['@type']))) {
          return new WP_Error('invalid_schema', 'jsonLd must be an object with @type or null to restore an empty value.', ['status' => 400]);
        }
        // Read the database value directly. The conditional update below is atomic
        // even when two authenticated requests arrive together.
        $raw = $wpdb->get_var($wpdb->prepare("SELECT option_value FROM {$wpdb->options} WHERE option_name = %s", 'sector_jsonld'));
        $current = $raw === null ? null : json_decode($raw, true);
        if ($current != $params['expectedJsonLd']) {
          return new WP_Error('stale_schema', 'The schema changed after review.', ['status' => 409]);
        }
        $encoded = wp_json_encode($doc);
        if ($raw === null) {
          if (!add_option('sector_jsonld', $encoded, '', false)) return new WP_Error('stale_schema', 'Review the new schema value.', ['status' => 409]);
        } elseif ($raw !== $encoded) {
          $changed = $wpdb->update($wpdb->options, ['option_value' => $encoded], ['option_name' => 'sector_jsonld', 'option_value' => $raw]);
          if ($changed !== 1) return new WP_Error('stale_schema', 'Review the new schema value.', ['status' => 409]);
          wp_cache_delete('sector_jsonld', 'options');
          wp_cache_delete('alloptions', 'options');
        }
        return ['ok' => true];
      },
    ],
  ]);
});

add_action('wp_head', function () {
  $data = json_decode((string) get_option('sector_jsonld'), true);
  if (is_array($data)) {
    // JSON_HEX_TAG/AMP: no "<", ">" or "&" reaches the page, so the data can never close the
    // script element or open an HTML comment, whatever the organization name contains.
    echo '<script type="application/ld+json">' . wp_json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP) . '</script>' . "\n";
  }
});
