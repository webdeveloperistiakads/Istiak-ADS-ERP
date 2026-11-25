#!/usr/bin/env bash
# Nightly PostgreSQL backup script for cPanel cron.
# Usage:
#   DATABASE_URL="postgres://user:pass@127.0.0.1:5432/dbname" BACKUP_DIR="$HOME/backups/istiak-ads" ./backup_db.sh

set -euo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-$HOME/backups/istiak-ads}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
ENV_FILE="${ENV_FILE:-$HOME/istiak-ads-erp/backend/.env}"

if [[ -z "${DATABASE_URL:-}" && -f "$ENV_FILE" ]]; then
  DATABASE_URL=$(grep -E '^DATABASE_URL=' "$ENV_FILE" | head -n1 | cut -d= -f2- || true)
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL is not set and could not be read from $ENV_FILE" >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
STAMP=$(date -u +"%Y%m%dT%H%M%SZ")
OUT_FILE="$BACKUP_DIR/istiak_ads_${STAMP}.sql.gz"

pg_dump "$DATABASE_URL" --no-owner --no-privileges | gzip -9 > "$OUT_FILE"
find "$BACKUP_DIR" -type f -name "istiak_ads_*.sql.gz" -mtime +"$RETENTION_DAYS" -delete

echo "Backup written: $OUT_FILE"
