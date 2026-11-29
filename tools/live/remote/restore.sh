# Restore a backup next to the live database, then swap the names. The database that was live is kept.
main() {
  cd "$SERVER_DIR" || exit 1
  take_lock
  local f="$BACKUP_DIR/$FILE" ts new old img
  ts=$(date +%Y%m%d%H%M%S); new="${DB_NAME}_restore_$ts"; old="${DB_NAME}_before_$ts"; img=$(running_image)
  [ -f "$f" ] || { say "✗ $FILE is not in $BACKUP_DIR"; fact result stopped; exit 1; }
  say '▸ 1/4 Backup of the database as it is now'
  backup before-restore || { say '✗ The backup failed. Nothing was changed.'; fact result stopped; exit 1; }
  fact backup "$BACKUP_FILE"
  say "▸ 2/4 Restore $FILE into a new database"
  if ! sql "create database $new template template0" postgres >>"$RUNLOG" 2>&1 || ! dc exec -T "$DB_SVC" pg_restore -U "$DB_USER" -d "$new" --no-owner --exit-on-error <"$f" >>"$RUNLOG" 2>&1 || ! [ "$(sql 'select count(*) from users' "$new" 2>>"$RUNLOG" || echo 0)" -gt 0 ]; then
    tail -n 8 "$RUNLOG"; sql "drop database if exists $new with (force)" postgres >>"$RUNLOG" 2>&1
    say '✗ The backup could not be restored. The live database was not changed.'; fact result stopped; exit 1
  fi
  say '▸ 3/4 Swap (the app stops for a moment)'
  quiet dc stop "$APP_SVC"
  local swap="select pg_terminate_backend(pid) from pg_stat_activity where datname in ('$DB_NAME','$new') and pid<>pg_backend_pid()"
  sql "$swap" postgres >/dev/null 2>&1
  local swapped=0
  sql "alter database $DB_NAME rename to $old" postgres >>"$RUNLOG" 2>&1 && { if sql "alter database $new rename to $DB_NAME" postgres >>"$RUNLOG" 2>&1; then swapped=1; else sql "alter database $old rename to $DB_NAME" postgres >>"$RUNLOG" 2>&1; fi; }
  start_app
  if [ $swapped = 0 ]; then say '✗ The names could not be swapped. The live database was not changed.'; sql "drop database if exists $new with (force)" postgres >>"$RUNLOG" 2>&1; fact result stopped; exit 1; fi
  say '▸ 4/4 Health checks'
  local result=ok
  if ! health "$img"; then
    say '  going back to the database as it was'
    quiet dc stop "$APP_SVC"; sql "$swap" postgres >/dev/null 2>&1
    if sql "alter database $DB_NAME rename to $new" postgres >>"$RUNLOG" 2>&1 && sql "alter database $old rename to $DB_NAME" postgres >>"$RUNLOG" 2>&1; then result=rolled-back; else result=failed; fi
    start_app
  fi
  printf '{"id":"%s","type":"restore","at":"%s","from":"%s","to":"%s","version":"","result":"%s","backup":"%s","note":"restored %s"}\n' "$RUN_ID" "$(date -u +%FT%TZ)" "$(live_commit)" "$(live_commit)" "$result" "$BACKUP_FILE" "$FILE" >>"$HISTORY"
  fact result "$result"
  if [ $result = ok ]; then say "✓ Restored. The database before this is kept as $old in Postgres. Remove it by hand when you are sure."; else say '✗ The app was not healthy on the restored data.'; exit 1; fi
}
