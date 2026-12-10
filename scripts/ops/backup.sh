#!/usr/bin/env bash
# Usage: DATABASE_URL=postgres://… scripts/ops/backup.sh [backup-dir]
# Custom-format dump (compressed, restorable table-by-table). Keep 30 days locally; copy offsite.
set -euo pipefail
DIR="${1:-./backups}"; mkdir -p "$DIR"
FILE="$DIR/mojumder-$(TZ=Asia/Dhaka date +%Y%m%d-%H%M).dump"
pg_dump --format=custom --no-owner --no-privileges "$DATABASE_URL" -f "$FILE"
pg_restore --list "$FILE" > /dev/null   # verify the archive is readable
sha256sum "$FILE" > "$FILE.sha256"
find "$DIR" -name 'mojumder-*.dump*' -mtime +30 -delete
echo "backup ok: $FILE"
