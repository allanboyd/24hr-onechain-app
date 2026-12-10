# Update or roll back: lock, backup, build while the old version serves, switch, health, go back when it fails, record.
STEP=start; BUILD_DIR=''; POLLER=''; POLL=''; START=$(date +%s)
PREV=''; PREV_IMAGE=''; PREV_BRANCH=''; M0=-1; M1=-1; DOWN=0

cleanup() {
  [ -n "$POLLER" ] && kill "$POLLER" 2>/dev/null
  [ -n "$BUILD_DIR" ] && rm -rf "$BUILD_DIR"
  [ -n "$POLL" ] && rm -f "$POLL"
  return 0
}
trap cleanup EXIT

record() { # record <result> <note>
  printf '{"id":"%s","type":"%s","at":"%s","from":"%s","to":"%s","version":"%s","result":"%s","backup":"%s","migrationsBefore":%s,"migrationsAfter":%s,"downtimeMs":%s,"seconds":%s,"by":"%s","checks":"%s","note":"%s"}\n' \
    "$RUN_ID" "$MODE" "$(date -u +%FT%TZ)" "$PREV" "$TARGET" "$VERSION" "$1" "$BACKUP_FILE" "$M0" "$M1" "$DOWN" "$(($(date +%s) - START))" "$BY" "$CHECKS" "$(printf %s "$2" | tr -d '"\\' | tr '\n' ' ')" >>"$HISTORY"
  fact result "$1"; fact note "$2"; fact backup "$BACKUP_FILE"; fact from "$PREV"; fact to "$TARGET"
  fact migrationsBefore "$M0"; fact migrationsAfter "$M1"; fact downtimeMs "$DOWN"
}
stop() { say "✗ $1"; record stopped "$STEP: $1"; say 'The live version was not changed.'; exit 1; }

poll_start() {
  POLL=$(mktemp)
  ( trap - EXIT; while :; do t=$(date +%s%3N); if curl -fsS -m 1 -o /dev/null "$LOCAL_URL/health" 2>/dev/null; then echo "$t 1"; else echo "$t 0"; fi; sleep 0.25; done ) >"$POLL" 9>&- &
  POLLER=$!
}
poll_stop() { # sets DOWN: time between the last good answer before and the first good answer after each gap
  sleep 0.5; kill "$POLLER" 2>/dev/null; wait "$POLLER" 2>/dev/null; POLLER=''
  DOWN=$(awk '$2==0&&!bad{bad=1;s=$1} $2==1&&bad{sum+=$1-s;bad=0} {last=$1} END{if(bad)sum+=last-s; print sum+0}' "$POLL")
}

# switch_to <commit> <image id> <branch>: code, image, container. The database service is not touched.
switch_to() {
  local now; now=$(git rev-parse HEAD)
  if [ "$now" != "$1" ] || [ "$(git symbolic-ref -q --short HEAD)" != "$3" ]; then
    if [ "$3" = "$LIVE_BRANCH" ] || [ "$(git rev-parse -q --verify "refs/heads/$3")" != "$1" ]; then quiet git checkout -q -B "$LIVE_BRANCH" "$1" || { WHY='git checkout failed on the server'; return 1; }
    else quiet git checkout -q "$3" || { WHY='git checkout failed on the server'; return 1; }; fi
  fi
  quiet docker tag "$2" "$IMAGE:latest" || { WHY='docker tag failed'; return 1; }
  start_app
}

main() {
  cd "$SERVER_DIR" || { fact result failed; exit 1; }
  take_lock
  rm -rf "$STATE"/build.*  # left by a run that was killed
  PREV=$(live_commit); PREV_IMAGE=$(running_image); PREV_BRANCH=$(git symbolic-ref -q --short HEAD || echo "$LIVE_BRANCH")

  STEP=preflight; say '▸ 1/7 Server check'
  [ -n "$PREV_IMAGE" ] || stop 'the app container is not running'
  [ -n "$EXPECT" ] && [ "$EXPECT" != "$PREV" ] && stop "the live version changed since you looked (${PREV:0:7})"
  [ "$(git status --porcelain --untracked-files=no | wc -l)" = 0 ] || stop "files in $SERVER_DIR were changed on the server by hand"
  [ "$(df -Pk . | awk 'NR==2{print $4}')" -ge "$MIN_FREE_KB" ] || stop 'not enough free disk space'
  if [ "$MODE" = update ]; then
    GIT_TERMINAL_PROMPT=0 quiet timeout 120 git fetch -q "$REMOTE_NAME" "refs/heads/$LIVE_BRANCH:refs/remotes/$REMOTE_NAME/$LIVE_BRANCH" || stop "cannot get $LIVE_BRANCH from GitHub"
    git merge-base --is-ancestor "$TARGET" "refs/remotes/$REMOTE_NAME/$LIVE_BRANCH" 2>/dev/null || stop "${TARGET:0:7} is not on the $LIVE_BRANCH branch"
  fi
  git cat-file -e "$TARGET^{commit}" 2>/dev/null || stop "the server does not have commit $TARGET"
  TARGET=$(git rev-parse "$TARGET^{commit}")
  if ! health "$PREV_IMAGE" 2; then [ "$EVEN_IF_DOWN" = 1 ] || stop "the live version is not healthy now: $WHY (add --even-if-down to update anyway)"; fi
  M0=$(migrations); M1=$M0
  [ "$M0" -ge 0 ] 2>/dev/null || stop 'cannot read the migrations in the database'
  say "  live ${PREV:0:7}, new ${TARGET:0:7}, $M0 migrations"

  STEP=backup; say '▸ 2/7 Database backup'
  backup "before-${TARGET:0:7}" || stop 'the backup failed'

  STEP=build; say '▸ 3/7 Build (the live version keeps serving)'
  local tag="$IMAGE:${TARGET:0:12}" new
  docker image inspect "$IMAGE:${PREV:0:12}" >/dev/null 2>&1 || quiet docker tag "$PREV_IMAGE" "$IMAGE:${PREV:0:12}" || stop 'cannot keep the current image'
  if [ "$REBUILD" != 1 ] && docker image inspect "$tag" >/dev/null 2>&1; then say "  $tag is already built"
  else
    BUILD_DIR=$(mktemp -d "$STATE/build.XXXXXX") || stop 'cannot make a build folder'
    git archive "$TARGET" | tar -x -C "$BUILD_DIR" || stop 'cannot unpack the code'
    local -a args=(); local a; for a in "${BUILD_ARGS[@]}"; do args+=(--build-arg "$a"); done
    # V3-51: the Google Maps browser key stays on the server (.env), never in the repository or the live tool settings
    local gmk; gmk=$(grep -E '^VITE_GOOGLE_MAPS_KEY=' .env 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d "\"' \r")
    if [ -n "$gmk" ]; then args+=(--build-arg "VITE_GOOGLE_MAPS_KEY=$gmk"); fi
    quiet docker build --label "btw.commit=$TARGET" "${args[@]}" -t "$tag" "$BUILD_DIR" || { tail -n 25 "$RUNLOG"; stop 'the build failed'; }
    rm -rf "$BUILD_DIR"; BUILD_DIR=''
  fi
  new=$(docker image inspect -f '{{.Id}}' "$tag") || stop 'the new image is missing'

  STEP=switch; say '▸ 4/7 Switch (migrations run while the new version starts)'
  poll_start
  local ok=1
  switch_to "$TARGET" "$new" "$LIVE_BRANCH" || ok=0
  if [ $ok = 1 ]; then STEP=health; say '▸ 5/7 Health checks'; health "$new" || ok=0; else say "  ✗ $WHY"; fi
  M1=$(migrations); [ "$M1" -ge 0 ] 2>/dev/null || M1=$M0
  if [ $ok = 1 ]; then
    poll_stop
    STEP=record; say '▸ 6/7 Record'
    record ok ''
    say '▸ 7/7 Old images'
    local old; old=$(docker images "$IMAGE" --format '{{.Tag}}' | grep -E '^[0-9a-f]{12}$' | grep -vE "^(${TARGET:0:12}|${PREV:0:12})$" | tail -n +"$((KEEP - 1))")
    for a in $old; do quiet docker image rm "$IMAGE:$a" && say "  removed $IMAGE:$a"; done
    exit 0
  fi

  local why="$WHY"
  say '  last lines of the app log:'
  dc logs --no-color --tail 25 "$APP_SVC" 2>&1 | tee -a "$RUNLOG" | sed 's/^/    /' 2>/dev/null
  say "▸ Going back to ${PREV:0:7}"
  if switch_to "$PREV" "$PREV_IMAGE" "$PREV_BRANCH" && health "$PREV_IMAGE"; then
    poll_stop; record rolled-back "$why"; say "✗ The new version failed ($why). The previous version is live again."; exit 1
  fi
  poll_stop; record rollback-failed "$why, then going back: $WHY"
  say "✗ The new version failed ($why) and going back failed too ($WHY). The site may be down."
  exit 1
}
