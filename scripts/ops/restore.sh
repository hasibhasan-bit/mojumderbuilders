#!/usr/bin/env bash
# Usage: TARGET_URL=postgres://…/mojumder_restore_test scripts/ops/restore.sh backups/mojumder-YYYYMMDD-HHMM.dump
# Restores into an EMPTY target database. Always rehearse on a scratch DB first, then compare totals.
set -euo pipefail
FILE="$1"; : "${TARGET_URL:?set TARGET_URL}"
[ -f "$FILE.sha256" ] && sha256sum -c "$FILE.sha256"
pg_restore --no-owner --no-privileges --exit-on-error -d "$TARGET_URL" "$FILE"
psql "$TARGET_URL" -At -c "select 'journal balanced: ' || (sum(debit)=sum(credit)) from journal_lines" \
                   -c "select 'migrations: ' || count(*) from schema_migrations" \
                   -c "select 'stock value: ' || coalesce(sum(stock_value),0) from stock_balances"
echo "restore ok"
