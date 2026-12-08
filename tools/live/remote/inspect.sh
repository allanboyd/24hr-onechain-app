# Read-only look at the server: facts for status, doctor, history and backups.
main() {
  fact user "$(id -un)"
  cd "$SERVER_DIR" 2>/dev/null || { fact error "no-dir"; return 0; }
  [ -e .git ] || { fact error "no-git"; return 0; }
  fact head "$(git rev-parse HEAD)"
  fact branch "$(git symbolic-ref -q --short HEAD || echo detached)"
  fact dirty "$(git status --porcelain --untracked-files=no | wc -l)"
  if docker version --format '{{.Server.Version}}' >/dev/null 2>&1; then
    fact docker "$(docker version --format '{{.Server.Version}}')"
    fact compose "$(docker compose version --short 2>/dev/null)"
    local c; c=$(app_container)
    if [ -n "$c" ]; then
      fact started "$(docker inspect -f '{{.State.StartedAt}}' "$c")"
      fact appHealth "$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$c")"
      fact restarts "$(docker inspect -f '{{.RestartCount}}' "$c")"
      fact image "$(docker inspect -f '{{.Image}}' "$c")"
      local l; l=$(docker inspect -f '{{index .Config.Labels "btw.commit"}}' "$c"); [ "$l" = '<no value>' ] && l=''
      fact imageCommit "$l"
    else fact appHealth "not-running"; fi
    fact commit "$(live_commit)"
    fact migrations "$(migrations)"
    fact images "$(docker images "$IMAGE" --format '{{.Tag}}' | grep -v '^latest$' | tr '\n' ' ')"
  else fact docker ''; fact commit "$(git rev-parse HEAD)"; fi
  local short; short=$(git rev-parse --short=12 HEAD)
  fact subject "$(git log -1 --format=%s HEAD)"
  fact committed "$(git log -1 --format=%cI HEAD)"
  fact short "$short"
  fact freeKb "$(df -Pk "$SERVER_DIR" | awk 'NR==2{print $4}')"
  fact usedPct "$(df -Pk "$SERVER_DIR" | awk 'NR==2{print $5}')"
  fact localHealth "$(curl -fsS -m 5 "$LOCAL_URL/health" 2>/dev/null | grep -c '"ok":true')"
  fact now "$(date +%s)"
  [ -e /var/run/reboot-required ] && fact reboot yes
  for t in flock curl tar awk; do command -v $t >/dev/null || fact missing "$t"; done
  [ -w "$BACKUP_DIR" ] && fact backupWritable yes
  [ -f .env ] && fact env yes
  if [ -e "$LOCK" ] && ! flock -n "$LOCK" true; then fact lock "$(head -c 200 "$STATE/lock.info" 2>/dev/null | head -1)"; [ -s "$STATE/lock.info" ] || fact lock held; fi
  if [ "${DEEP:-}" = 1 ]; then
    if GIT_TERMINAL_PROMPT=0 timeout 20 git ls-remote "$REMOTE_NAME" >/dev/null 2>&1; then fact deployKey ok; else fact deployKey failed; fi
  fi
  [ -f "$HISTORY" ] && tail -n 50 "$HISTORY" | sed 's/^/@@H /'
  find "$BACKUP_DIR" -maxdepth 1 -type f \( -name '*.dump' -o -name '*.tar.gz' \) -printf '@@B %f %s %T@\n' 2>/dev/null | sed -E 's/\.[0-9]+$//' 
  return 0
}
