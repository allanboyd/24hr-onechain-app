# Parts shared by deploy.sh, backup.sh and restore.sh: output that survives a dropped connection, lock, backup, health.
trap '' HUP PIPE INT
mkdir -p "$STATE/runs" && chmod 700 "$STATE"
RUNLOG="$STATE/runs/$RUN_ID.log"
say() { echo "$*" >>"$RUNLOG"; echo "$*" 2>/dev/null || true; }
quiet() { "$@" >>"$RUNLOG" 2>&1; }

take_lock() {
  exec 9>>"$LOCK"
  if ! flock -n 9; then
    say "✗ Another update is running: $(head -1 "$STATE/lock.info" 2>/dev/null)"
    fact result locked; exit 75
  fi
  echo "$RUN_ID by $BY since $(date -u +%FT%TZ)" >"$STATE/lock.info"
}

# backup <label>: sets BACKUP_FILE. Fails unless the dump is not small and pg_restore can list tables with data in it.
BACKUP_FILE=''
backup() {
  local f="$BACKUP_DIR/btw-$(date +%F-%H%M%S)-$1.dump" size n
  # 600: a dump holds customer data
  ( umask 077; : >"$f.part" ) || { say "  cannot write to $BACKUP_DIR"; return 1; }
  if ! dc exec -T "$DB_SVC" pg_dump -U "$DB_USER" -Fc "$DB_NAME" </dev/null 2>>"$RUNLOG" >"$f.part"; then rm -f "$f.part"; say "  pg_dump failed"; return 1; fi
  size=$(stat -c %s "$f.part")
  if [ "$size" -lt "${MIN_BACKUP_BYTES:-10000}" ]; then say "  the backup is only $size bytes"; rm -f "$f.part"; return 1; fi
  n=$(dc exec -T "$DB_SVC" pg_restore --list <"$f.part" 2>>"$RUNLOG" | grep -c 'TABLE DATA')
  if [ "${n:-0}" -lt 1 ]; then say "  pg_restore cannot read the backup"; rm -f "$f.part"; return 1; fi
  if ! mv "$f.part" "$f"; then return 1; fi
  BACKUP_FILE=$(basename "$f")
  say "  $BACKUP_FILE, $size bytes, $n tables with data"
}

# http_public <url>: the public address asked on this machine, through the HTTPS server.
http_public() {
  local host; host=$(echo "$1" | sed -E 's#^[a-z]+://([^/:]+).*#\1#')
  case "$1" in https:*) curl -fsS -m 10 --resolve "$host:443:127.0.0.1" "$1" 2>>"$RUNLOG" ;; *) curl -fsS -m 10 "$1" 2>>"$RUNLOG" ;; esac
}
# One round of health checks; sets WHY on failure. $1 = image id that must be running ('' = any).
WHY=''
health_once() {
  local c code; c=$(app_container)
  [ -n "$c" ] || { WHY='the app container is not running'; return 1; }
  if [ -n "$1" ] && [ "$(docker inspect -f '{{.Image}}' "$c")" != "$1" ]; then WHY='another image is running'; return 1; fi
  [ "$(docker inspect -f '{{.State.Running}} {{.State.Restarting}}' "$c")" = 'true false' ] || { WHY='the app container keeps restarting'; return 1; }
  grep -q '"ok":true' <<<"$(curl -fsS -m 5 "$LOCAL_URL/health" 2>>"$RUNLOG")" || { WHY='/health does not answer ok'; return 1; }
  # A sign-in that cannot succeed: 401 means the app reached the database.
  code=$(curl -sS -m 10 -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d "{\"username\":\"live-check-$RANDOM$RANDOM\",\"password\":\"x\"}" "$LOCAL_URL/v1/auth/login" 2>>"$RUNLOG")
  [ "$code" = 401 ] || { WHY="the app cannot read the database (sign-in check answered $code, 401 expected)"; return 1; }
  code=$(curl -sS -m 10 -o /dev/null -w '%{http_code}' "$LOCAL_URL/v1/auth/demo-users" 2>>"$RUNLOG")
  [ "$code" = 404 ] || { WHY="demo sign-in is not hidden (answered $code, 404 expected)"; return 1; }
  grep -qi '<!doctype html' <<<"$(http_public "$APP_URL/")" || { WHY="$APP_URL does not show the app"; return 1; }
  grep -q '"ok":true' <<<"$(http_public "$API_URL/health")" || { WHY="$API_URL/health does not answer ok"; return 1; }
}
# Retry for a while, then look again after a pause so a crash right after the start is seen.
health() {
  local i tries="${2:-10}"
  for ((i = 1; i <= tries; i++)); do
    if health_once "$1"; then sleep "${SETTLE:-5}"; if health_once "$1"; then return 0; fi; fi
    [ "$i" -lt "$tries" ] && sleep "${RETRY:-3}"
  done
  say "  ✗ $WHY"
  return 1
}

# start_app: recreate only the app and wait until it is healthy. A container that restarts has failed: no need to wait longer.
start_app() {
  local c s end=$(($(date +%s) + WAIT_SECS))
  quiet dc up -d --no-build --no-deps "$APP_SVC" || { WHY='the container could not be started'; return 1; }
  while [ "$(date +%s)" -lt "$end" ]; do
    c=$(app_container)
    s=$([ -n "$c" ] && docker inspect -f '{{.RestartCount}} {{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$c" 2>/dev/null)
    case "$s" in
      '0 healthy'|'0 running') return 0 ;;
      '0 starting'|'0 created'|'') sleep 0.5 ;;
      *) WHY='the app stopped while starting'; return 1 ;;
    esac
  done
  WHY="the app was not healthy after $WAIT_SECS seconds"; return 1
}
