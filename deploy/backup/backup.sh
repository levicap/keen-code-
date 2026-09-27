#!/bin/sh
# Encrypted backups of Postgres and ClickHouse to S3-compatible storage, and
# deletion of backups older than BACKUP_RETENTION_DAYS.
#
# Postgres: pg_dump (custom format), encrypted with AES-256 (openssl, PBKDF2)
# before it leaves this container. ClickHouse: native BACKUP to a
# password-protected zip archive, written by ClickHouse directly to S3.
set -eu

: "${BACKUP_S3_ENDPOINT:?}" "${BACKUP_S3_BUCKET:?}" "${BACKUP_S3_ACCESS_KEY:?}" "${BACKUP_S3_SECRET_KEY:?}" "${BACKUP_PASSPHRASE:?}"
region=${BACKUP_S3_REGION:-us-east-1}
retention=${BACKUP_RETENTION_DAYS:-30}
bucket_url="${BACKUP_S3_ENDPOINT%/}/${BACKUP_S3_BUCKET}"
ts=$(date -u +%Y%m%dT%H%M%SZ)

s3() { # s3 METHOD PATH_AND_QUERY [curl args...]
	method=$1
	path=$2
	shift 2
	curl -fsS --aws-sigv4 "aws:amz:${region}:s3" --user "${BACKUP_S3_ACCESS_KEY}:${BACKUP_S3_SECRET_KEY}" \
		-X "$method" "$@" "${bucket_url}/${path}"
}

# SQL string literal: double backslashes and single quotes.
sql_quote() { printf "'%s'" "$(printf '%s' "$1" | sed -e 's/[\\]/&&/g' -e "s/'/''/g")"; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

echo "postgres: dumping"
pg_dump -Fc --no-owner --no-acl >"$tmp/pg.dump"
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -in "$tmp/pg.dump" -out "$tmp/pg.dump.enc"
s3 PUT "backups/postgres/${ts}.dump.enc" -T "$tmp/pg.dump.enc" -H "Content-Type: application/octet-stream" >/dev/null
echo "postgres: uploaded backups/postgres/${ts}.dump.enc ($(wc -c <"$tmp/pg.dump.enc") bytes)"

echo "clickhouse: backing up"
query="BACKUP DATABASE secrito TO S3($(sql_quote "${bucket_url}/backups/clickhouse/${ts}.zip"), \
$(sql_quote "$BACKUP_S3_ACCESS_KEY"), $(sql_quote "$BACKUP_S3_SECRET_KEY")) SETTINGS password = $(sql_quote "$BACKUP_PASSPHRASE")"
printf '%s' "$query" | curl -fsS --user "${CLICKHOUSE_USER}:${CLICKHOUSE_PASSWORD}" --data-binary @- "${CLICKHOUSE_URL%/}/" >/dev/null
echo "clickhouse: uploaded backups/clickhouse/${ts}.zip"

# Keys start with their UTC timestamp, so string comparison orders them.
cutoff=$(date -u -d "@$(($(date +%s) - retention * 86400))" +%Y%m%dT%H%M%SZ)
for prefix in backups/postgres/ backups/clickhouse/; do
	s3 GET "?list-type=2&prefix=${prefix}" | grep -o '<Key>[^<]*</Key>' | sed 's/<[^>]*>//g' | while read -r key; do
		stamp=$(basename "$key")
		stamp=${stamp%%.*}
		if [ "$stamp" \< "$cutoff" ]; then
			s3 DELETE "$key" >/dev/null && echo "pruned ${key}"
		fi
	done
done
echo "backup ${ts} complete"
