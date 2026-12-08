#!/usr/bin/env bash
# Nightly backup on the live server (LH-2): the database (pg_dump, checked with pg_restore --list), the uploaded files
# (tar of the files volume, read back), a copy off the server when OFFSITE is set, and old backups removed here.
# Installed once by hand (docs/25 "Backups"), it replaces the old database-only cron line:
#   /etc/cron.d/btw-backup:  30 2 * * * <user> /opt/btw/tools/live/nightly-backup.sh >>/opt/btw-backups/nightly.log 2>&1
# Settings (all optional) in /etc/btw-backup.env, never in the repo:
#   OFFSITE=gs://<bucket>/btw   (or s3://…, rclone:<remote>:<path>; empty = stays on this server)
#   KEEP_DAYS=14  SERVER_DIR=/opt/btw  BACKUP_DIR=/opt/btw-backups
HERE=$(cd "$(dirname "$0")" && pwd)
SERVER_DIR=/opt/btw BACKUP_DIR=/opt/btw-backups STATE_DIR=.btw-live APP_SVC=app DB_SVC=db DB_USER=btw DB_NAME=btw
FILES_PATH=/app/apps/api/var OFFSITE='' KEEP_DAYS=14
[ -r "${BTW_BACKUP_ENV:-/etc/btw-backup.env}" ] && . "${BTW_BACKUP_ENV:-/etc/btw-backup.env}"
RUN_ID="nightly-$(date +%Y%m%d-%H%M%S)" BY=nightly
. "$HERE/remote/lib.sh"
. "$HERE/remote/common.sh"

main() {
  cd "$SERVER_DIR" || exit 1
  say "$(date -u +%FT%TZ) nightly backup"
  take_lock
  local ok=1
  say '▸ Database backup'; backup nightly || ok=0
  say '▸ Uploaded files backup'; files_backup nightly || ok=0
  say '▸ Copy off the server'; offsite_copy "$BACKUP_FILE" "$FILES_FILE" || ok=0
  # Only after a good backup: never delete the last good copies when tonight's failed.
  if [ $ok = 1 ] && [ "${KEEP_DAYS:-0}" -gt 0 ]; then
    find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'btw-*.dump' -o -name 'btw-files-*.tar.gz' \) -mtime +"$KEEP_DAYS" -print -delete >>"$RUNLOG" 2>&1
  fi
  printf '{"id":"%s","type":"backup","at":"%s","from":"","to":"","version":"","result":"%s","backup":"%s","note":"nightly, files %s, offsite %s"}\n' "$RUN_ID" "$(date -u +%FT%TZ)" "$([ $ok = 1 ] && echo ok || echo failed)" "$BACKUP_FILE" "$FILES_FILE" "$OFFSITE_RESULT" >>"$HISTORY"
  [ $ok = 1 ] && say '✓ nightly backup done' || { say '✗ nightly backup had a problem, see above'; exit 1; }
}
main </dev/null
