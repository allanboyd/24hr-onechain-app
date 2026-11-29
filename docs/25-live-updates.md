# 25 · Live updates

`pnpm live` updates the live server (app.btwglobal.org and api.btwglobal.org) from this repo. It ships a copy of `design-v3`, called `live`. It never touches `main`: the human merges to `main`.

Run it from the main checkout. `pnpm live` alone shows the status and a menu. `pnpm live help` lists every command. For machine output use `pnpm -s live <command> --json`.

## First time
1. `pnpm live setup`. It looks for the ssh name `btwGlobal`, the code and docker on the server, the git remote and the branch. What is missing is listed with the commands to fix it. Without questions: `pnpm live setup --yes`.
2. `pnpm live doctor`. Fix every line marked ✗.

The settings are in `~/.config/btw-live/config.json`. There are no secrets in it. Change one value with, for example, `pnpm live setup --source-branch design-v4`. The server settings (`/opt/btw/.env`, `docker-compose.override.yml`) stay on the server: the tool never reads, changes or copies them.

## Everyday update
```bash
pnpm live status             # what is live, what is waiting, new database migrations
pnpm live update --dry-run   # every step, nothing is changed
pnpm live update             # asks once, then does it (--yes: does not ask)
pnpm live history
```
Commit first: only commits on `design-v3` are shipped. The update does this:

1. Looks at the server, GitHub and the public addresses.
2. Runs the checks of AGENTS.md section 7 on exactly the commit that ships, in its own folder.
3. Moves `live` forward, makes a tag `live-<date>-<time>`, pushes both. Never forced.
4. On the server: takes the lock, makes a database backup and checks that it can be read.
5. Builds the new image while the old version keeps serving.
6. Switches. Migrations run while the new version starts. The time without service is measured and printed.
7. Health checks: the container, `/health`, the database, demo sign-in hidden, both public addresses.
8. Writes the history on the server and removes old images (5 are kept).

When the connection drops, the server finishes by itself and the tool waits for its result.

A check that is known to fail: `--allow-failing test`. All other checks must pass. No checks at all: `--skip-checks`. Both are written in the history.

## Roll back
```bash
pnpm live rollback                      # to the version before this one
pnpm live rollback live-2026-11-29-160432   # to a tag, commit or run id from the history
```
This changes the code, not the database. Migrations that only add tables or columns work with the older version.

Back to deploying `main` the old way: `ssh btwGlobal 'bash ~/2-deploy.sh'`. It puts the server back on `main` and rebuilds, so it undoes what `pnpm live` shipped. It does not know the lock: do not run it during an update. The next `pnpm live update` moves the server to `live` again.

## When it fails
| What you see | What happened | What to do |
|---|---|---|
| Check failed: pnpm ... | Nothing was pushed or changed | Fix, commit, update again |
| Nothing was forced | `live` has commits that `design-v3` lacks | Merge them into `design-v3` |
| Live commits are not in design-v3 | Somebody shipped a fix another way | Merge it first. `--allow-loss` drops it |
| Another update is running | The lock is held | `pnpm live status` shows who. The lock ends with that update |
| Stopped before the switch | Backup or build failed. The old version serves | `pnpm live logs --run` |
| The previous version is live again | The new version was not healthy and was taken back | `pnpm live logs --run`, fix, update again |
| DATABASE, migrations 18 -> 19 | The code went back, the database did not | Check the app. Restore only when the older version cannot work with it |
| The site may be down | Going back failed too | `pnpm live logs`, then `pnpm live rollback --even-if-down`, then `~/2-deploy.sh` |

`pnpm live logs` is the app log. `pnpm live logs --run` is the log of the last update. Secrets are hidden in both.

## Backups
`pnpm live backup` makes one now, `pnpm live backups` lists them. Every update makes one first. They are in `/opt/btw-backups`; the nightly job deletes files older than 14 days there, also these.

`pnpm live restore <backup>` puts a database back. It only works at a terminal and you must type the name. `--yes` does not answer it. It makes a backup first, restores into a new database, then swaps the names. The old database stays in Postgres as `btw_before_<time>` until somebody removes it. Everything entered after the backup is gone from the app. When the backup is older than the last migrations, roll back the code first, or the newer code runs them again.

Not covered yet: backups are on the same server as the database, and uploaded photos and files (the `files` volume) are in no backup.

## Tests
`node --test tools/live/test/*.test.mjs` runs the tool against a fake server in a temporary folder (real git and bash; fake ssh, docker and curl).

## Test mode (one-tap accounts instead of the sign-in form)
Off unless the server's `.env` says otherwise. No rebuild. Whoever has the key can act as anyone, directors included, on real data, so keep it short and share the key only with testers.

On for 4 hours (run in your own terminal):
```
ssh btwGlobal 'cd /opt/btw && sed -i "/^TEST_LOGIN/d" .env && printf "\nTEST_LOGIN=1\nTEST_LOGIN_KEY=%s\nTEST_LOGIN_UNTIL=%s\n" "$(openssl rand -hex 12)" "$(date -u -d "+4 hours" +%FT%TZ)" >> .env && sg docker -c "docker compose up -d --no-build --no-deps app"'
ssh btwGlobal 'grep TEST_LOGIN_KEY /opt/btw/.env'
```
Off now (it also ends by itself):
```
ssh btwGlobal 'cd /opt/btw && sed -i "/^TEST_LOGIN/d" .env && sg docker -c "docker compose up -d --no-build --no-deps app"'
```
- Each change restarts the app: a few seconds without service.
- A link that signs in by itself: `https://app.btwglobal.org/?as=asie` (the key is asked once per device).
- When it ends, test sessions end too (15 minutes at most). Changes made while testing stay.
- Locally: `TEST_LOGIN=1` in `apps/api/.env`, no key needed.
- The server log says when it is on, or why it stays off: `pnpm live logs`.
