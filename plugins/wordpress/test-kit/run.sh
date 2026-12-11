#!/bin/sh
# Runs the whole kit against a fresh WordPress and always deletes it afterwards.
# Usage (any folder):  plugins/wordpress/test-kit/run.sh
#                      WP_VERSION=6.4 plugins/wordpress/test-kit/run.sh
set -e
cd "$(dirname "$0")"
COMPOSE_PROJECT_NAME="sector-wp-kit-$(echo "${WP_VERSION:-current}" | tr -c 'a-z0-9\n' '-')"
export COMPOSE_PROJECT_NAME
cleanup() { docker compose down --volumes >/dev/null 2>&1; }
trap cleanup EXIT
docker compose up -d --wait db wordpress
docker compose run --rm setup
docker compose run --rm test
docker compose run --rm uninstall
