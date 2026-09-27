#!/bin/sh
# Restore a backup made by backup.sh. Stop the api, collector and worker first.
#
#   restore.sh postgres   20260926T031700Z [database]   # default $PGDATABASE; existing objects are replaced
#   restore.sh clickhouse 20260926T031700Z [database]   # default "secrito", which must not exist
set -eu
kind=${1:?usage: restore.sh postgres|clickhouse TIMESTAMP}
ts=${2:?usage: restore.sh postgres|clickhouse TIMESTAMP}
target=${3:-}
region=${BACKUP_S3_REGION:-us-east-1}
bucket_url="${BACKUP_S3_ENDPOINT%/}/${BACKUP_S3_BUCKET}"
# SQL string literal: double backslashes and single quotes.
sql_quote() { printf "'%s'" "$(printf '%s' "$1" | sed -e 's/[\\]/&&/g' -e "s/'/''/g")"; }

case "$kind" in
postgres)
	tmp=$(mktemp -d)
	trap 'rm -rf "$tmp"' EXIT
	curl -fsS --aws-sigv4 "aws:amz:${region}:s3" --user "${BACKUP_S3_ACCESS_KEY}:${BACKUP_S3_SECRET_KEY}" \
		-o "$tmp/pg.dump.enc" "${bucket_url}/backups/postgres/${ts}.dump.enc"
	openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in "$tmp/pg.dump.enc" -out "$tmp/pg.dump"
	pg_restore --clean --if-exists --no-owner --no-acl -d "${target:-$PGDATABASE}" "$tmp/pg.dump"
	;;
clickhouse)
	query="RESTORE DATABASE secrito AS ${target:-secrito} FROM S3($(sql_quote "${bucket_url}/backups/clickhouse/${ts}.zip"), \
$(sql_quote "$BACKUP_S3_ACCESS_KEY"), $(sql_quote "$BACKUP_S3_SECRET_KEY")) SETTINGS password = $(sql_quote "$BACKUP_PASSPHRASE")"
	printf '%s' "$query" | curl -fsS --user "${CLICKHOUSE_USER}:${CLICKHOUSE_PASSWORD}" --data-binary @- "${CLICKHOUSE_URL%/}/"
	;;
*)
	echo "unknown backup kind: $kind" >&2
	exit 2
	;;
esac
echo "restored ${kind} backup ${ts}"
