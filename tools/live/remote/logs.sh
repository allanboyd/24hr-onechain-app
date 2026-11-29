# Read-only: app log, or the log of one update.
main() {
  cd "$SERVER_DIR" || exit 1
  if [ -n "$RUN" ]; then
    f="$STATE/runs/$RUN.log"
    if [ "$RUN" = last ]; then f=$(ls -t "$STATE"/runs/*.log 2>/dev/null | head -1); fi
    if [ -f "$f" ]; then tail -n "$LINES_N" "$f"; else echo "No update log found."; fi
  elif [ "$FOLLOW" = 1 ]; then dc logs --no-color --tail "$LINES_N" -f "$APP_SVC"
  else dc logs --no-color --tail "$LINES_N" "$APP_SVC"; fi
}
