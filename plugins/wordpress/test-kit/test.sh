#!/bin/sh
# Exercises every route of the SEctOr Companion plugin the way SEctOr's connector calls it.
# Uses ?rest_route= so it works without pretty permalinks.
B=http://wordpress; R="$B/?rest_route=/sector/v1"
AUTH="admin:$(cat /out/app-password.txt)"; EDITOR="editor:$(cat /out/editor-password.txt)"; PASS=0; FAIL=0
check() { if [ "$2" = "$3" ]; then echo "PASS  $1"; PASS=$((PASS+1)); else echo "FAIL  $1 (expected $3, got $2)"; FAIL=$((FAIL+1)); fi; }
code() { curl -s -o /tmp/body -w '%{http_code}' -u "$AUTH" -H 'Content-Type: application/json' "$@"; }
post() { code -X POST --data-binary "$1" "$R/schema"; }

SCHEMA='{"@context":"https://schema.org","@type":"NGO","name":"Test NGO </script><b>x</b> <!-- & co","url":"https://example.org","foundingDate":"1977"}'
# The same document with keys in another order, as Postgres jsonb returns it: must count as equal.
REORDERED='{"url":"https://example.org","name":"Test NGO </script><b>x</b> <!-- & co","@type":"NGO","foundingDate":"1977","@context":"https://schema.org"}'
# The same document with "1977" as a number: must NOT count as equal.
JUGGLED='{"@context":"https://schema.org","@type":"NGO","name":"Test NGO </script><b>x</b> <!-- & co","url":"https://example.org","foundingDate":1977}'
SCHEMA2='{"@context":"https://schema.org","@type":"NGO","name":"Test NGO 2"}'
BIG=$(head -c 70000 /dev/zero | tr '\0' 'a')

check "status needs auth"                   "$(curl -s -o /dev/null -w '%{http_code}' "$R/status")" 401
check "status with app password"            "$(code "$R/status"; grep -c '"version":"0.3.0"' /tmp/body)" "2001"
check "editor (no manage_options) GET -> 403" "$(curl -s -o /dev/null -w '%{http_code}' -u "$EDITOR" "$R/schema")" 403
check "editor POST -> 403"                  "$(curl -s -o /dev/null -w '%{http_code}' -u "$EDITOR" -H 'Content-Type: application/json' -X POST -d '{"expectedJsonLd":null,"jsonLd":{"@type":"NGO"}}' "$R/schema")" 403
check "schema starts empty"                 "$(code "$R/schema"; grep -c '"jsonLd":null' /tmp/body)" "2001"
check "POST without snapshot -> 400"        "$(post "{\"jsonLd\":$SCHEMA}")" 400
check "POST without @type -> 400"           "$(post '{"expectedJsonLd":null,"jsonLd":{"name":"x"}}')" 400
check "POST over 64 KB -> 413"              "$(post "{\"expectedJsonLd\":null,\"jsonLd\":{\"@type\":\"NGO\",\"name\":\"$BIG\"}}")" 413
check "POST first schema -> 200"            "$(post "{\"expectedJsonLd\":null,\"jsonLd\":$SCHEMA}")" 200
check "GET returns saved schema"            "$(code "$R/schema"; grep -c '"@type":"NGO"' /tmp/body)" "2001"
curl -s $B/ > /tmp/home
check "homepage <head> has JSON-LD"         "$(grep -c 'application/ld+json' /tmp/home)" 1
check "</script> in data is escaped"        "$(grep -c '\\u003C/script\\u003E' /tmp/home)" 1
check "raw </script><b> never in page"      "$(grep -c '</script><b>' /tmp/home)" 0
check "<!-- in data is escaped"             "$(grep -c '\\u003C!--' /tmp/home)" 1
check "& in data is escaped"                "$(grep -c '\\u0026 co' /tmp/home)" 1
check "stale expected value -> 409"         "$(post "{\"expectedJsonLd\":null,\"jsonLd\":$SCHEMA}")" 409
check "type-juggled snapshot -> 409"        "$(post "{\"expectedJsonLd\":$JUGGLED,\"jsonLd\":$SCHEMA2}")" 409
check "reordered-key snapshot -> 200"       "$(post "{\"expectedJsonLd\":$REORDERED,\"jsonLd\":$SCHEMA2}")" 200
check "GET returns the update"              "$(code "$R/schema"; grep -c 'Test NGO 2' /tmp/body)" "2001"
check "restore to empty -> 200"             "$(post "{\"expectedJsonLd\":$SCHEMA2,\"jsonLd\":null}")" 200
check "schema empty after restore"          "$(code "$R/schema"; grep -c '"jsonLd":null' /tmp/body)" "2001"
curl -s $B/ > /tmp/home
check "homepage JSON-LD gone after restore" "$(grep -c 'application/ld+json' /tmp/home)" 0
check "restore again with null -> 200"      "$(post '{"expectedJsonLd":null,"jsonLd":null}')" 200
echo; echo "$PASS passed, $FAIL failed"; [ $FAIL -eq 0 ]
