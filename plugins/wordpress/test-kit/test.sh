#!/bin/sh
# Exercises every route of the SEctOr Companion plugin the way SEctOr's connector calls it.
# Uses ?rest_route= so it works without pretty permalinks.
B=http://wordpress; AUTH="sector:$(cat /out/app-password.txt)"; ADMIN="admin:$(cat /out/admin-password.txt)"; PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then echo "PASS  $1"; PASS=$((PASS+1)); else echo "FAIL  $1 (expected $3, got $2)"; FAIL=$((FAIL+1)); fi; }
code() { curl -s -o /tmp/body -w '%{http_code}' -u "$AUTH" -H 'Content-Type: application/json' "$@"; }
SCHEMA='{"@context":"https://schema.org","@type":"NGO","name":"Test NGO </script><b>x</b>","url":"https://example.org"}'
check "status needs auth"                 "$(curl -s -o /dev/null -w '%{http_code}' $B/?rest_route=/sector/v1/status)" 401
check "status with app password"          "$(code $B/?rest_route=/sector/v1/status)" 200
check "status says not an administrator"  "$(grep -c '"admin":false' /tmp/body)" 1
check "plugin reports version 0.3.0"      "$(grep -c '"version":"0.3.0"' /tmp/body)" 1
check "an administrator is refused"       "$(curl -s -o /dev/null -w '%{http_code}' -u "$ADMIN" $B/?rest_route=/sector/v1/status)" 403
check "connector cannot read users list"  "$(curl -s -o /dev/null -w '%{http_code}' -u "$AUTH" "$B/?rest_route=/wp/v2/users&context=edit")" 403
check "connector cannot change settings"  "$(curl -s -o /dev/null -w '%{http_code}' -u "$AUTH" -X POST -H 'Content-Type: application/json' -d '{"title":"x"}' "$B/?rest_route=/wp/v2/settings")" 403
check "schema starts empty"               "$(code $B/?rest_route=/sector/v1/schema; grep -c '"jsonLd":null' /tmp/body)" "2001"
check "POST without snapshot -> 400"      "$(code -X POST -d "{\"jsonLd\":$SCHEMA}" $B/?rest_route=/sector/v1/schema)" 400
check "POST without @type -> 400"         "$(code -X POST -d '{"expectedJsonLd":null,"jsonLd":{"name":"x"}}' $B/?rest_route=/sector/v1/schema)" 400
check "POST first schema -> 200"          "$(code -X POST -d "{\"expectedJsonLd\":null,\"jsonLd\":$SCHEMA}" $B/?rest_route=/sector/v1/schema)" 200
check "GET returns saved schema"          "$(code $B/?rest_route=/sector/v1/schema; grep -c '"@type":"NGO"' /tmp/body)" "2001"
curl -s $B/ > /tmp/home
check "homepage <head> has JSON-LD"       "$(grep -c 'application/ld+json' /tmp/home)" 1
check "no raw < from the data in <head>"   "$(grep -c -e 'Test NGO </script>' -e 'Test NGO <\\/script>' /tmp/home)" 0
check "< in the data is \u003C-escaped"    "$(grep -c 'Test NGO \\u003C' /tmp/home)" 1
check "stale expected value -> 409"       "$(code -X POST -d "{\"expectedJsonLd\":null,\"jsonLd\":$SCHEMA}" $B/?rest_route=/sector/v1/schema)" 409
check "restore to empty -> 200"           "$(code -X POST -d "{\"expectedJsonLd\":$SCHEMA,\"jsonLd\":null}" $B/?rest_route=/sector/v1/schema)" 200
curl -s $B/ > /tmp/home
check "homepage JSON-LD gone after restore" "$(grep -c 'Test NGO' /tmp/home)" 0
echo; echo "$PASS passed, $FAIL failed"; [ $FAIL -eq 0 ]
