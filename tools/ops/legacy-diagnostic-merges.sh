#!/bin/sh
# Old diagnostic tables can keep merging after their writers are disabled.
# Nothing is deleted, and the keen database is deliberately never targeted.
# Run again after ClickHouse restarts. Roll back with: sh .../script.sh resume
set -eu
case "${1:-pause}" in
  pause) action=STOP ;;
  resume) action=START ;;
  *) echo 'Usage: legacy-diagnostic-merges.sh [pause|resume]' >&2; exit 2 ;;
esac
docker exec -e KEEN_MERGE_ACTION="$action" keen-clickhouse-1 sh -eu -c '
  query() {
    clickhouse-client --user "$CLICKHOUSE_USER" --password "$CLICKHOUSE_PASSWORD" --query "$1"
  }
  tables=$(query "SELECT name FROM system.tables WHERE database = '\''system'\'' AND engine LIKE '\''%MergeTree'\'' AND name IN ('\''metric_log'\'', '\''text_log'\'', '\''trace_log'\'', '\''asynchronous_metric_log'\'', '\''processors_profile_log'\'', '\''query_log'\'', '\''part_log'\'', '\''query_thread_log'\'', '\''query_views_log'\'') FORMAT TSV")
  for table in $tables; do
    query "SYSTEM $KEEN_MERGE_ACTION MERGES system.$table"
    printf "%s merges: system.%s\n" "$KEEN_MERGE_ACTION" "$table"
  done
'
