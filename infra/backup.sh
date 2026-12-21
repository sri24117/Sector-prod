#!/bin/sh
# Nightly Postgres backup for the single-VPS deploy (docs/runbooks/uptime-and-backups.md).
# Runs inside the `backup` service (postgres:16-alpine, so pg_dump matches the server).
#   default: loop forever, one dump per day at BACKUP_HOUR_UTC:30
#   --once:  take one dump now and exit (manual backup, or before a risky deploy)
#   --verify: restore the newest dump into a scratch database, count what came back, drop it
#   --fresh: succeed only if the newest dump is under 26 hours old (container health check)
# Dumps are pg_dump custom format (compressed, restorable with pg_restore), written
# to a temp name first so a half-written file never looks like a good backup.
set -eu

DIR=/backups
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
HOUR_UTC="${BACKUP_HOUR_UTC:-21}"   # 21:30 UTC = 03:00 IST

dump() {
  stamp=$(date -u +%Y-%m-%dT%H%MZ)
  file="$DIR/sector-$stamp.dump"
  pg_dump --format=custom --no-owner --file="$file.tmp"
  mv "$file.tmp" "$file"
  echo "$(date -u +%FT%TZ) backup ok: $(basename "$file") ($(du -h "$file" | cut -f1))"
  find "$DIR" -name 'sector-*.dump' -mtime +"$KEEP_DAYS" -print -delete | sed 's/^/pruned: /'
}

newest() { ls -1t "$DIR"/sector-*.dump 2>/dev/null | head -n 1; }

verify() {
  file=$(newest); [ -n "$file" ] || { echo "no backup to verify" >&2; return 1; }
  scratch=sector_restore_check
  psql -q -d postgres -c "DROP DATABASE IF EXISTS $scratch" -c "CREATE DATABASE $scratch"
  ok=0
  # The worker's login is not part of a dump, so its rights are left out here too.
  if pg_restore --no-owner --no-privileges --exit-on-error -d "$scratch" "$file"; then
    counts="SELECT (SELECT count(*) FROM drizzle.__drizzle_migrations) || ' migrations, ' || (SELECT count(*) FROM organizations) || ' organizations, ' || (SELECT count(*) FROM content_assets) || ' drafts'"
    echo "$(date -u +%FT%TZ) restore ok: $(basename "$file"): $(psql -At -d "$scratch" -c "$counts")" && ok=1
  fi
  psql -q -d postgres -c "DROP DATABASE $scratch"
  [ "$ok" = 1 ] || { echo "$(date -u +%FT%TZ) RESTORE FAILED: $file" >&2; return 1; }
}

mkdir -p "$DIR"
if [ "${1:-}" = "--fresh" ]; then [ -n "$(find "$DIR" -name 'sector-*.dump' -mmin -1560 | head -n 1)" ]; exit $?; fi
if [ "${1:-}" = "--verify" ]; then verify; exit $?; fi
if [ "${1:-}" = "--once" ]; then dump; exit 0; fi

echo "backup service: daily at ${HOUR_UTC}:30 UTC, keeping ${KEEP_DAYS} days in $DIR"
while true; do
  now=$(date -u +%s)
  next=$(date -u -d "$(date -u +%F) ${HOUR_UTC}:30:00" +%s 2>/dev/null || echo 0)
  [ "$next" -le "$now" ] && next=$((next + 86400))
  sleep $((next - now))
  dump || echo "$(date -u +%FT%TZ) BACKUP FAILED" >&2
done
