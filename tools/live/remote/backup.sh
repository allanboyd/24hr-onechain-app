# One checked backup of the live database.
main() {
  cd "$SERVER_DIR" || exit 1
  take_lock
  say '▸ Database backup'
  if backup manual; then fact backup "$BACKUP_FILE"; fact result ok; else fact result failed; exit 1; fi
}
