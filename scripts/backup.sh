#!/usr/bin/env bash
# Dump the database to backups/ as a compressed SQL file and delete old dumps.
# Run it from cron, for example every night at 03:15:
#   15 3 * * * /home/pi/watchpost/scripts/backup.sh >> /home/pi/watchpost/backups/backup.log 2>&1

set -euo pipefail
cd "$(dirname "$0")/.."

KEEP_DAYS="${KEEP_DAYS:-14}"
mkdir -p backups
file="backups/watchpost-$(date +%Y%m%d-%H%M%S).sql.gz"

docker compose exec -T db pg_dump -U watchpost --clean --if-exists watchpost | gzip > "$file.part"

# A dump that is empty or cut short is worse than no dump, because it looks like a backup.
gzip -t "$file.part"
if [[ "$(gzip -dc "$file.part" | grep -c 'CREATE TABLE')" -lt 4 ]]; then
  echo "!! Dump looks incomplete, keeping old backups untouched." >&2
  rm -f "$file.part"
  exit 1
fi
mv "$file.part" "$file"

find backups -name 'watchpost-*.sql.gz' -mtime "+${KEEP_DAYS}" -delete
echo "$(date -Is) saved $file ($(du -h "$file" | cut -f1))"
