// A fake server in a temp folder: real git, real bash, fake ssh / docker / curl / pnpm. Never touches a network.
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LIVE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../live.mjs');

const SSH = `#!/usr/bin/env bash
for a in "$@"; do last="$a"; done
echo "$*" >>"$FAKE/ssh.calls"
if [ "$1" = -G ]; then [ -e "$FAKE/no-ssh-host" ] && echo "hostname $2" || echo "hostname 10.0.0.9"; exit 0; fi
[ -e "$FAKE/ssh-down" ] && { echo "ssh: connect to host: Connection refused" >&2; exit 255; }
export HOME="$FAKE/home"
if [ -e "$FAKE/ssh-drop" ] && s=$(cat) && grep -q 'STEP=switch' <<<"$s"; then
  rm "$FAKE/ssh-drop"; setsid bash -c "$last" <<<"$s" >/dev/null 2>&1 & sleep 0.3; echo "Connection reset" >&2; exit 255
fi
[ -n "\${s:-}" ] && exec bash -c "$last" <<<"$s"
exec bash -c "$last"
`;
const DOCKER = `#!/usr/bin/env bash
S="$FAKE/docker"; echo "$*" >>"$S/calls"
label() { cat "$S/label/$1" 2>/dev/null; }
case "$1 $2" in
  "version --format") echo 29.1; exit;;  "version ") echo 29.1; exit;;
  "compose version") echo 5.8; exit;;
  "compose ps") echo c1; exit;;
  "compose up")
    id=$(cat "$S/tag/btw-platform:latest"); echo "$id" >"$S/running"; c=$(label "$id")
    n=$(cat "$S/migs/$id" 2>/dev/null); [ -n "$n" ] && [ "$n" -gt "$(cat "$S/migrations")" ] && echo "$n" >"$S/migrations"
    exit 0;;
  "compose logs") echo "app log JWT_SECRET=topsecret postgres://btw:pw123@db/btw"; exit;;
  "compose exec") shift 4
    case "$1" in
      psql) cat "$S/migrations";;
      pg_dump) [ -e "$S/dump-fails" ] && exit 1; [ -e "$S/dump-empty" ] && exit 0; head -c 20000 /dev/zero;;
      pg_restore) cat >/dev/null; [ -e "$S/dump-bad" ] && exit 1; echo "1; TABLE DATA public users";;
    esac; exit;;
  "image inspect")
    ref="\${@: -1}"; [ -e "$S/tag/$ref" ] || exit 1; cat "$S/tag/$ref"; exit;;
  "image rm") rm "$S/tag/$3"; exit;;
esac
case "$1" in
  tag) case "$2" in sha256:*) id=$2;; *) id=$(cat "$S/tag/$2");; esac; echo "$id" >"$S/tag/$3";;
  images) ls -t "$S/tag" | sed 's/.*://';;
  inspect) id=$(cat "$S/running")
    case "$3" in
      *Mounts*) [ -e "$S/no-files-volume" ] || echo btw_files;; *Config.Image*) echo postgis/postgis:17-3.5;;
      *RestartCount*Health*) if [ -e "$S/nostart-$(label "$id")" ]; then echo "1 starting"; else echo "0 healthy"; fi;;
      *btw.commit*) label "$id";; *Restarting*) echo "true false";; *Health*) echo healthy;; *StartedAt*) echo 2026-11-26T20:12:16.444580967Z;;
      *RestartCount*) echo 0;; *Image*) echo "$id";;
    esac;;
  run) [ -e "$S/tar-fails" ] && exit 1; tar -C "$S/files" -czf - .;;
  build) [ -e "$S/build-fails" ] && { echo "ERROR: build exploded"; exit 1; }
    for a in "$@"; do case "$p" in -t) t=$a;; --label) l=\${a#btw.commit=};; esac; p=$a; done; dir=$a
    [ -e "$dir/.env" ] && echo leaked >"$S/env-leaked"
    id="sha256:\${l}"; echo "$id" >"$S/tag/$t"; echo "$l" >"$S/label/$id"; ls "$dir"/apps/api/drizzle/*.sql | wc -l >"$S/migs/$id";;
esac
exit 0
`;
const CURL = `#!/usr/bin/env bash
S="$FAKE/docker"; url="\${@: -1}"; c=$(cat "$S/label/$(cat "$S/running")" 2>/dev/null)
case "$url" in
  */v1/auth/login) [ -e "$S/nodb-$c" ] && printf 500 || printf 401;;
  */demo-users) [ -e "$S/demo-$c" ] && printf 200 || printf 404;;
  */health) [ -e "$S/sick-$c" ] && exit 22; echo '{"ok":true}';;
  *) echo '<!doctype html>';;
esac
`;
const PNPM = `#!/usr/bin/env bash
echo "$* in $(pwd) at $(git rev-parse HEAD)" >>"$FAKE/pnpm.calls"; [ -e "$FAKE/fail-$1" ] && { echo "broken $1"; exit 1; }; exit 0
`;

export async function fake() {
  const dir = mkdtempSync(path.join(tmpdir(), 'btw-live-test-'));
  const p = (...a) => path.join(dir, ...a);
  for (const d of ['bin', 'home', 'docker/tag', 'docker/label', 'docker/migs', 'docker/files/photos', 'backups']) mkdirSync(p(d), { recursive: true });
  writeFileSync(p('docker/files/photos/a.jpg'), 'photo'); writeFileSync(p('docker/files/papers.pdf'), 'pdf');
  for (const [n, s] of Object.entries({ ssh: SSH, docker: DOCKER, curl: CURL, pnpm: PNPM })) { writeFileSync(p('bin', n), s); chmodSync(p('bin', n), 0o755); }
  const g = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', p('origin.git')]);
  execFileSync('git', ['clone', '-q', p('origin.git'), p('repo')], { stdio: 'ignore' });
  const repo = p('repo');
  g(repo, 'config', 'user.name', 't'); g(repo, 'config', 'user.email', 't@t');
  g(repo, 'checkout', '-q', '-b', 'main');
  const commit = (file, text, msg) => { mkdirSync(path.dirname(path.join(repo, file)), { recursive: true }); writeFileSync(path.join(repo, file), text); g(repo, 'add', '-A'); g(repo, 'commit', '-q', '-m', msg); return g(repo, 'rev-parse', 'HEAD'); };
  const first = commit('apps/api/drizzle/0000_a.sql', 'x', 'first');
  g(repo, 'push', '-q', 'origin', 'main');
  execFileSync('git', ['clone', '-q', p('origin.git'), p('server')], { stdio: 'ignore' });
  writeFileSync(p('server', '.env'), 'JWT_SECRET=never-show-me\n'); writeFileSync(p('server', 'docker-compose.override.yml'), 'mine\n');
  g(repo, 'checkout', '-q', '-b', 'design-v3');
  writeFileSync(p('docker/tag/btw-platform:latest'), 'sha256:old\n'); writeFileSync(p('docker/running'), 'sha256:old\n'); writeFileSync(p('docker/migrations'), '1\n');
  writeFileSync(p('backups/btw-old.dump'), 'x'.repeat(20000));

  const state = { wrong: false };
  const web = createServer((q, r) => { const run = readFileSync(p('docker/running'), 'utf8').trim(); if (state.wrong && run !== 'sha256:old') { r.statusCode = 502; return r.end('bad'); } r.end(q.url === '/health' ? '{"ok":true}' : '<!doctype html>'); });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${web.address().port}`;
  const cfgFile = p('cfg/config.json');
  const config = { ssh: 'btwGlobal', serverDir: p('server'), backupDir: p('backups'), appUrl: url, apiUrl: url, localUrl: 'http://127.0.0.1:1', waitSeconds: 5 };
  const writeConfig = (o = {}) => { mkdirSync(p('cfg'), { recursive: true }); writeFileSync(cfgFile, JSON.stringify({ ...config, ...o })); };
  writeConfig();
  const env = { ...process.env, PATH: `${p('bin')}:${process.env.PATH}`, FAKE: dir, HOME: p('userhome'), XDG_CACHE_HOME: p('cache'), BTW_LIVE_CONFIG: cfgFile, BTW_LIVE_REPO: repo, BTW_LIVE_WAIT_MS: '300', BTW_LIVE_PROBE_MS: '20', SETTLE: '0', RETRY: '0', BTW_LIVE_BY: 'tester' };
  const live = (...args) => new Promise((resolve) => {
    const c = spawn(process.execPath, [LIVE, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] }); let out = '', err = '';
    c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; });
    c.on('close', (code) => resolve({ code, out, err, all: out + err }));
  });
  const read = (f) => (existsSync(p(f)) ? readFileSync(p(f), 'utf8') : '');
  const snapshot = () => JSON.stringify([g(p('server'), 'rev-parse', 'HEAD'), g(p('server'), 'branch', '-a'), g(p('origin.git'), 'for-each-ref'), g(repo, 'for-each-ref'), g(repo, 'worktree', 'list'), readdirSync(p('backups')), readdirSync(p('home')), read('docker/running'), read('docker/tag/btw-platform:latest')]);
  return {
    dir, p, repo, first, commit, live, read, writeConfig, snapshot, state, cfgFile, config,
    git: (...a) => g(repo, ...a), server: (...a) => g(p('server'), ...a), origin: (...a) => g(p('origin.git'), ...a),
    flag: (f, on = true) => (on ? writeFileSync(p(f), '') : rmSync(p(f), { force: true })),
    history: () => read('home/.btw-live/history.jsonl').split('\n').filter(Boolean).map((l) => JSON.parse(l)),
    running: () => read('docker/running').trim(),
    close: () => { web.close(); web.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); },
  };
}
