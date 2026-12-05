#!/bin/sh
# Relayer DB backup on the host. Keeps 14 days, owner-only files.
# The DB holds sessions (hashed), profiles and passkeys; no private keys.
#   cron: 17 3 * * * ~/apps/me-ticket-preview/backup.sh >> ~/apps/me-ticket-preview/backup.log 2>&1
set -eu
cd "$(dirname "$0")"
umask 077
mkdir -p backups
stamp=$(date +%Y%m%d-%H%M)
docker compose exec -T relayer sh -c "mkdir -p /data/backup && node --no-warnings scripts-backup.mjs /data/backup/relayer-$stamp.sqlite"
docker compose cp "relayer:/data/backup/relayer-$stamp.sqlite" "backups/relayer-$stamp.sqlite"
docker compose exec -T relayer rm -f "/data/backup/relayer-$stamp.sqlite"
gzip -9 "backups/relayer-$stamp.sqlite"
find backups -name 'relayer-*.sqlite.gz' -mtime +14 -delete
echo "$(date -Is) ok backups/relayer-$stamp.sqlite.gz"
