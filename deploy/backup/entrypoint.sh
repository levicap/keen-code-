#!/bin/sh
# Runs backup.sh every day at BACKUP_AT (HH:MM, UTC). Run a backup now with:
#   docker compose exec backup backup.sh
set -eu
at=${BACKUP_AT:-03:17}
echo "backups scheduled daily at ${at} UTC"
while true; do
	now=$(date -u +%s)
	next=$(date -u -d "$(date -u +%Y-%m-%d) ${at}:00" +%s)
	[ "$next" -gt "$now" ] || next=$((next + 86400))
	sleep $((next - now))
	backup.sh || echo "backup failed" >&2
done
