# One checked backup of the live database and of the uploaded files, copied off the server when a target is set (LH-2).
main() {
  cd "$SERVER_DIR" || exit 1
  take_lock
  say '▸ Database backup'
  if ! backup manual; then fact result failed; exit 1; fi
  fact backup "$BACKUP_FILE"
  say '▸ Uploaded files backup'
  if ! files_backup manual; then fact result failed; exit 1; fi
  fact files "$FILES_FILE"
  say '▸ Copy off the server'
  offsite_copy "$BACKUP_FILE" "$FILES_FILE"
  fact offsite "$OFFSITE_RESULT"
  fact result ok
}
