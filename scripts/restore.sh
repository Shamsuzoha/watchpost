#!/usr/bin/env bash
# Replace the database with the contents of a backup file.
#   ./scripts/restore.sh backups/watchpost-20270101-031500.sql.gz

set -euo pipefail
cd "$(dirname "$0")/.."

file="${1:?usage: restore.sh <backup.sql.gz>}"
[[ -f "$file" ]] || { echo "No such file: $file" >&2; exit 1; }
gzip -t "$file"

read -r -p "This overwrites the current database with $file. Type 'restore' to continue: " answer
[[ "$answer" == "restore" ]] || { echo "Cancelled."; exit 1; }

docker compose stop app
gzip -dc "$file" | docker compose exec -T db psql -U watchpost -d watchpost -v ON_ERROR_STOP=1 --quiet
docker compose start app
echo "Restored from $file"
