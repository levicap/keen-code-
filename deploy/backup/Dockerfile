# Nightly encrypted backups of Postgres and ClickHouse to S3-compatible storage.
FROM postgres:17-alpine
RUN apk add --no-cache curl openssl
COPY backup.sh restore.sh entrypoint.sh /usr/local/bin/
RUN chmod 0755 /usr/local/bin/backup.sh /usr/local/bin/restore.sh /usr/local/bin/entrypoint.sh
USER postgres
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
