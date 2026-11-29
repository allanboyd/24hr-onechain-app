# Shared by the server scripts. Variables come from the client (lib/ssh.mjs). Never prints .env or other secrets.
set -uo pipefail
export LC_ALL=C DOCKER_CLI_HINTS=false
STATE="$HOME/$STATE_DIR"
LOCK="$STATE/lock"
HISTORY="$STATE/history.jsonl"
fact() { printf '@@ %s=%s\n' "$1" "$2" 2>/dev/null || true; }
dc() { docker compose "$@"; }
sql() { dc exec -T "$DB_SVC" psql -U "$DB_USER" -d "${2:-$DB_NAME}" -v ON_ERROR_STOP=1 -Atqc "$1" </dev/null; }
migrations() { sql 'select count(*) from drizzle.__drizzle_migrations' 2>/dev/null || echo -1; }
app_container() { dc ps -q "$APP_SVC" 2>/dev/null | head -1; }
running_image() { local c; c=$(app_container); [ -n "$c" ] && docker inspect -f '{{.Image}}' "$c" 2>/dev/null; }
# The commit of the running image (set when this tool built it), else the checkout.
live_commit() {
  local c l=''; c=$(app_container)
  [ -n "$c" ] && l=$(docker inspect -f '{{index .Config.Labels "btw.commit"}}' "$c" 2>/dev/null)
  case "$l" in ''|'<no value>') git rev-parse HEAD ;; *) echo "$l" ;; esac
}
