#!/usr/bin/env bash
# Read-only deploy preflight. Run on the server from the repo root before a deploy:
#
#   infra/preflight.sh                 # plain host with SEctOr's own Caddy
#   infra/preflight.sh --coolify       # host where Coolify's Traefik owns 80/443
#
# It changes nothing: no containers are started or stopped, nothing is written.
# Exit code: 0 when every check passes, 1 when any FAIL. WARN does not fail.
set -uo pipefail
cd "$(dirname "$0")/.."

COOLIFY=0; [ "${1:-}" = "--coolify" ] && COOLIFY=1
FILES=(-f docker-compose.yml); [ $COOLIFY = 1 ] && FILES+=(-f infra/compose.coolify.yml)
FAILS=0
pass() { printf 'PASS  %s\n' "$1"; }
warn() { printf 'WARN  %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; FAILS=$((FAILS+1)); }

# Read one key from .env without sourcing it (values may hold shell characters).
envval() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

echo "== Secrets and config"
if [ -f .env ]; then pass ".env present"; else fail ".env missing (copy .env.example and fill it in)"; fi
for k in POSTGRES_PASSWORD DATABASE_URL REDIS_URL SESSION_SECRET JWT_SECRET CREDENTIAL_ENCRYPTION_KEY APP_URL NEXT_PUBLIC_API_URL; do
  v=$(envval "$k")
  if [ -z "$v" ]; then fail "$k is empty"
  elif printf '%s' "$v" | grep -qiE 'CHANGE_ME|example|localhost'; then fail "$k still has a placeholder or localhost value"
  else pass "$k set"; fi
done
[ "$(envval NODE_ENV)" = "production" ] || warn "NODE_ENV in .env is not production (the compose file forces production anyway)"
[ -n "$(envval ALLOW_PRIVATE_TARGETS)" ] && fail "ALLOW_PRIVATE_TARGETS is set: it disables the SSRF guard. Leave it empty in production."
case "$(envval APP_URL)" in https://*) pass "APP_URL is https (Secure cookies and HSTS on)";; *) fail "APP_URL must be https:// on a server";; esac
key=$(envval CREDENTIAL_ENCRYPTION_KEY)
if [ -n "$key" ] && [ "$(printf '%s' "$key" | base64 -d 2>/dev/null | wc -c)" -eq 32 ]; then pass "CREDENTIAL_ENCRYPTION_KEY is 32 bytes"; else fail "CREDENTIAL_ENCRYPTION_KEY must be 32 random bytes, base64 (openssl rand -base64 32)"; fi
perm=$(stat -c '%a' .env 2>/dev/null || stat -f '%Lp' .env 2>/dev/null)
case "$perm" in 600|400) pass ".env is readable only by its owner ($perm)";; *) warn ".env permissions are $perm; chmod 600 .env";; esac
if git ls-files --error-unmatch .env >/dev/null 2>&1; then fail ".env is tracked by git"; else pass ".env is not in git"; fi

echo "== Compose"
if docker compose "${FILES[@]}" config -q 2>/tmp/preflight-compose.err; then pass "compose config is valid"; else fail "compose config: $(head -1 /tmp/preflight-compose.err)"; fi

echo "== Domains and TLS"
if [ $COOLIFY = 1 ]; then
  DOMAINS="$(envval APP_DOMAIN) $(envval API_DOMAIN)"
  [ -n "$(envval APP_DOMAIN)" ] && [ -n "$(envval API_DOMAIN)" ] || fail "APP_DOMAIN and API_DOMAIN must be set for the Coolify variant"
  printf '%s' "$(envval DATABASE_URL)" | grep -q '@sector-postgres' || fail "DATABASE_URL must use host sector-postgres on a Coolify host"
  printf '%s' "$(envval REDIS_URL)" | grep -q 'sector-redis' || fail "REDIS_URL must use host sector-redis on a Coolify host"
  docker network inspect coolify >/dev/null 2>&1 && pass "coolify network exists" || fail "docker network 'coolify' not found"
else
  DOMAINS=$(grep -oE '^[a-z0-9.-]+\.[a-z]{2,}' infra/Caddyfile | tr '\n' ' ')
  grep -q 'example-sector' infra/Caddyfile && fail "infra/Caddyfile still has the example-sector.org placeholder domains"
fi
# Addresses on this host (no outside lookup). A VPS usually has its public IP on an interface.
MYIPS=" $(hostname -I 2>/dev/null) "
for d in $DOMAINS; do
  ip=$(getent hosts "$d" 2>/dev/null | awk '{print $1; exit}')
  if [ -z "$ip" ]; then fail "$d does not resolve"
  elif [ "$MYIPS" != "  " ] && [ "${MYIPS#* $ip }" = "$MYIPS" ]; then warn "$d resolves to $ip, which is not an address on this host (fine behind a CDN or NAT)"
  else pass "$d resolves to $ip"; fi
done

echo "== Capacity"
avail_gb=$(df -Pk . | awk 'NR==2{print int($4/1024/1024)}')
[ "${avail_gb:-0}" -ge 10 ] && pass "disk: ${avail_gb} GB free" || fail "disk: only ${avail_gb} GB free (need 10+ for images, backups and Postgres)"
if [ -r /proc/meminfo ]; then
  mem_gb=$(awk '/MemAvailable/{print int($2/1024/1024)}' /proc/meminfo)
  [ "$mem_gb" -ge 4 ] && pass "memory: ${mem_gb} GB available" || warn "memory: ${mem_gb} GB available; the stack reserves ~7 GB"
fi

echo "== Backups"
latest=$(ls -1t backups/sector-*.dump 2>/dev/null | head -1)
if [ -z "$latest" ]; then warn "no backup in ./backups yet (expected on a first deploy)"
else
  age_h=$(( ( $(date +%s) - $(stat -c %Y "$latest" 2>/dev/null || stat -f %m "$latest") ) / 3600 ))
  [ "$age_h" -le 26 ] && pass "latest backup $latest is ${age_h}h old" || fail "latest backup $latest is ${age_h}h old (nightly job not running?)"
fi

echo "== Running stack (if any)"
STATUS=$(docker compose "${FILES[@]}" ps --format '{{.Service}} {{.State}} {{.Health}}' 2>/dev/null)
if [ -z "$STATUS" ]; then echo "INFO  stack not running"; fi
while read -r s st h; do
  [ -z "$s" ] && continue
  if [ "$h" = "unhealthy" ]; then fail "$s is unhealthy"; else echo "INFO  $s $st $h"; fi
done <<< "$STATUS"

echo
if [ $FAILS -eq 0 ]; then echo "Preflight passed."; else echo "Preflight: $FAILS check(s) failed."; fi
[ $FAILS -eq 0 ]
