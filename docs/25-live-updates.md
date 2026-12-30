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

### Versions
Every update gets a date tag (`live-YYYY-MM-DD-HHMMSS`). Releases the client should know by name also get a version tag:

| Tag | Live since | What it is |
|---|---|---|
| `v2.0` | 22 Dec 2026 | Goods transfer steps, stock panel landing cost (up to V3-86) |
| `v3.0` | 28 Dec 2026 | Stock control (stock card, running average, months, returns), Truck desk goods transfers tab, Transport manager, role reports (V3-87 to V3-89) |
| `v3.1` | 30 Dec 2026 | Review fixes (V3-90) and report decisions: Repay by on bank credit, plan year January to December, planner sees brand profit (V3-91) |
| `v3.2` | 30 Dec 2026 | Transport manager and Warehouse manager reports (V3-92), warehouses as loading points (V3-93), transfer price from the sending landing and shipment type filter (V3-94), report look and All my warehouses (V3-95), bank account link (V3-96) |

After an update that is a release: `git tag -a vX.Y <live tag> -m "Version X.Y: …" && git push origin vX.Y`. A big change is the next major
(v4.0), a fix or small change the next minor (v3.1). Go back to a version with `pnpm live rollback v2.0`; restore the database backup
taken before that update only if the data must go back too.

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
What is backed up: the database (`pg_dump`, checked with `pg_restore --list`) and the uploaded files (photos, signatures, driver papers and PDFs in the app's files volume, mounted at `/app/apps/api/var`; a `tar.gz` that is read back before it counts). Both go to `/opt/btw-backups` on the server, readable only by the owner.

| Command | What it does |
|---|---|
| `pnpm live backup` | Backs up the database and the files now, and copies both off the server when a target is set |
| `pnpm live backup --pull` | The same, then copies both to this computer over ssh (`~/btw-backups`, or `pnpm live setup --pull-dir <folder>`). Needs no other account |
| `pnpm live backups` | Lists the backups on the server (`.dump` = database, `.tar.gz` = files) |
| `pnpm live doctor` | Warns when the last database or files backup is older than 36 hours, and when nothing leaves the server |

Every update also makes a database backup first (files do not change with an update).

**Off the server (not decided yet).** Copies leave the server only when a target is set. Until then, run `pnpm live backup --pull` from a computer at least once a week. Choose one target:
- A Google Cloud Storage bucket in another region: `pnpm live setup --offsite gs://<bucket>/btw`. The VM needs write access to the bucket (its service account with the Storage Object Creator role, or `gcloud auth login` on the server). Put a lifecycle rule on the bucket (delete after 90 days).
- An S3 bucket (`s3://<bucket>/btw`, needs `aws` on the server) or any rclone remote (`rclone:<remote>:<path>`).
- `pnpm live setup --offsite none` turns it off again.

**Nightly job.** It replaces the old database-only line in `/etc/cron.d/btw-backup` (installed once, by hand):
```
30 2 * * * <user> /opt/btw/tools/live/nightly-backup.sh >>/opt/btw-backups/nightly.log 2>&1
```
It backs up the database and the files, copies both off when `OFFSITE` is set in `/etc/btw-backup.env` (same values as above, for example `OFFSITE=gs://<bucket>/btw`), then removes backups older than 14 days (`KEEP_DAYS`). It removes nothing when that night's backup failed. Each night writes one line in the history.

### Restore the database
`pnpm live restore <backup>.dump` puts a database back. It only works at a terminal and you must type the name. `--yes` does not answer it. It makes a backup first, restores into a new database, then swaps the names. The old database stays in Postgres as `btw_before_<time>` until somebody removes it. Everything entered after the backup is gone from the app. When the backup is older than the last migrations, roll back the code first, or the newer code runs them again.

A backup that is only on your computer or in the bucket: copy it to the server first, then restore it as above.
```
scp ~/btw-backups/btw-<date>.dump btwGlobal:/opt/btw-backups/      # or: gcloud storage cp gs://<bucket>/btw/btw-<date>.dump /opt/btw-backups/ (on the server)
pnpm live restore btw-<date>.dump
```

### Restore the uploaded files
By hand, on the server, after a database restore from the same night (file links in the database point to these files). Files added after the backup are kept: the archive only adds and replaces.
```
ssh btwGlobal
cd /opt/btw
f=/opt/btw-backups/btw-files-<date>.tar.gz
tar -tzf "$f" | head                                    # the archive can be read
vol=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/apps/api/var"}}{{.Name}}{{end}}{{end}}' $(docker compose ps -q app))
docker run --rm -v "$vol":/data -v "$f":/backup.tar.gz:ro --entrypoint tar postgis/postgis:17-3.5 -C /data -xzf /backup.tar.gz
```
Then open a photo or a driver paper in the app. On a new server: create the stack first (`docker compose up -d`), restore the database, then the files.

Test a restore once after the first off-server copy: restore into a scratch stack on another machine (`docker compose up -d db`, `pg_restore -d btw --no-owner` the dump, untar the files into the volume) and sign in.

### Server settings to tidy (SEC-7)
`TEST_LOGIN`, `TEST_LOGIN_KEY` and `TEST_LOGIN_UNTIL` are still in `/opt/btw/.env`. Test mode is off only because the date has passed. Remove the three lines (the "Off now" command below does it) so a later edit of the date cannot turn it back on.

### Before the next update (V3-50)
- `JWT_SECRET` must be 32 characters or more: in production the server now refuses to start without one (SEC-5). Live has a 64-character secret.
- The server now sends security headers (HSTS, CSP, no framing) and caches `/assets/*` for a year. If Caddy also sets these headers, keep one place: remove them from Caddy or from the app (`apps/api/src/common/http-headers.ts`).
- Sign-in limits use the address Caddy forwards (`X-Forwarded-For`). The app trusts it from loopback and private networks (`TRUST_PROXY`). Check after the update that two wrong sign-ins from your computer do not lock out a colleague.

## Google Maps key (location picker, V3-51)

Checkpoints, suppliers (loading point) and warehouses take their location from one picker. Without a key it uses the free
map: tap to pin, type the latitude and longitude, or paste a Google Maps link. With a key it adds Google search and a
draggable pin. The key is a **browser key**: it ends up in the page, so it is protected by its restrictions, not by secrecy.
It is still never committed.

1. Google Cloud console, the project with billing: enable **Maps JavaScript API** and **Places API (New)**.
2. Credentials, Create credentials, API key. Restrictions: Application = Websites, referrers `https://app.btwglobal.org/*`
   and, for local work, `http://localhost:5173/*`. API restrictions: the two APIs above only.
3. Live: add one line to the server's `.env`, then build again (the key is read at build time):
   ```bash
   ssh btwGlobal 'cd /opt/btw && sed -i "/^VITE_GOOGLE_MAPS_KEY=/d" .env && echo "VITE_GOOGLE_MAPS_KEY=<the key>" >> .env'
   pnpm live update --rebuild
   ```
   `pnpm live update` passes it to `docker build` as a build argument (`tools/live/remote/deploy.sh`). `--rebuild` is needed
   when the code has not changed since the last build. To turn it off, delete the line and run the same update.
4. Local: put `VITE_GOOGLE_MAPS_KEY=<the key>` in `apps/web/.env.local` (git-ignored, see `apps/web/.env.example`) and restart
   the web app. Docker on this machine: `VITE_GOOGLE_MAPS_KEY=<the key> docker compose up -d --build`.
5. Check: Master data, Routes & checkpoints, New checkpoint, Add the location: a search box shows above the map. A wrong
   key or referrer shows "Google Maps refused the key for this address. Using the free map."

The page Content-Security-Policy (`apps/api/src/common/http-headers.ts`) allows Google's Maps origins (`*.googleapis.com`,
`*.gstatic.com`, `*.google.com`, `*.ggpht.com`, `*.googleusercontent.com`, Google fonts). It does not allow `unsafe-eval`. If
the browser console shows a CSP error for `eval` once the key is set, that one word is the change to make there.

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
