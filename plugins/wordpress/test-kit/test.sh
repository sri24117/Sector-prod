#!/bin/sh
# Exercises every route of the SEctOr Companion plugin the way SEctOr's connector calls it.
# Uses ?rest_route= so it works without pretty permalinks.
B=http://wordpress; AUTH="admin:$(cat /out/app-password.txt)"; PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then echo "PASS  $1"; PASS=$((PASS+1)); else echo "FAIL  $1 (expected $3, got $2)"; FAIL=$((FAIL+1)); fi; }
code() { curl -s -o /tmp/body -w '%{http_code}' -u "$AUTH" -H 'Content-Type: application/json' "$@"; }
SCHEMA='{"@context":"https://schema.org","@type":"NGO","name":"Test NGO </script><b>x</b>","url":"https://example.org"}'
check "status needs auth"                 "$(curl -s -o /dev/null -w '%{http_code}' $B/?rest_route=/sector/v1/status)" 401
check "status with app password"          "$(code $B/?rest_route=/sector/v1/status)" 200
check "schema starts empty"               "$(code $B/?rest_route=/sector/v1/schema; grep -c '"jsonLd":null' /tmp/body)" "2001"
check "POST without snapshot -> 400"      "$(code -X POST -d "{\"jsonLd\":$SCHEMA}" $B/?rest_route=/sector/v1/schema)" 400
check "POST without @type -> 400"         "$(code -X POST -d '{"expectedJsonLd":null,"jsonLd":{"name":"x"}}' $B/?rest_route=/sector/v1/schema)" 400
check "POST first schema -> 200"          "$(code -X POST -d "{\"expectedJsonLd\":null,\"jsonLd\":$SCHEMA}" $B/?rest_route=/sector/v1/schema)" 200
check "GET returns saved schema"          "$(code $B/?rest_route=/sector/v1/schema; grep -c '"@type":"NGO"' /tmp/body)" "2001"
curl -s $B/ > /tmp/home
check "homepage <head> has JSON-LD"       "$(grep -c 'application/ld+json' /tmp/home)" 1
check "</script> in data is escaped"      "$(grep -c '<\\/script><b>' /tmp/home)" 1
check "stale expected value -> 409"       "$(code -X POST -d "{\"expectedJsonLd\":null,\"jsonLd\":$SCHEMA}" $B/?rest_route=/sector/v1/schema)" 409
check "restore to empty -> 200"           "$(code -X POST -d "{\"expectedJsonLd\":$SCHEMA,\"jsonLd\":null}" $B/?rest_route=/sector/v1/schema)" 200
curl -s $B/ > /tmp/home
check "homepage JSON-LD gone after restore" "$(grep -c 'Test NGO' /tmp/home)" 0
echo; echo "$PASS passed, $FAIL failed"; [ $FAIL -eq 0 ]
