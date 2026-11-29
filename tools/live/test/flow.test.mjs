// The whole tool against a fake server (test/fake.mjs). node --test tools/live/test/
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { fake } from './fake.mjs';

const it = (name, fn) => test(name, async () => { const f = await fake(); try { await fn(f); } finally { f.close(); } });
const go = (f, ...a) => f.live('update', '--yes', '--skip-checks', ...a);

it('no settings: instructions, then setup --yes, then it is used', async (f) => {
  rmSync(f.cfgFile);
  // the detection uses the default folders, so give the fake ones
  const where = ['--server-dir', f.config.serverDir, '--backup-dir', f.config.backupDir, '--app-url', f.config.appUrl, '--api-url', f.config.apiUrl];
  let r = await f.live('status');
  assert.equal(r.code, 2); assert.match(r.all, /No settings yet/); assert.match(r.all, /pnpm live setup/);
  f.flag('no-ssh-host');
  r = await f.live('setup', '--yes', ...where);
  assert.equal(r.code, 2); assert.match(r.all, /not in ~\/\.ssh\/config/); assert.match(r.all, /ssh-keygen/); assert.ok(!existsSync(f.cfgFile));
  f.flag('no-ssh-host', false);
  r = await f.live('setup', ...where);
  assert.equal(r.code, 2); assert.match(r.all, /setup --yes/);
  r = await f.live('setup', '--yes', '--json', ...where);
  assert.equal(r.code, 0, r.all); assert.equal(JSON.parse(r.out).saved, true); assert.equal(statSync(f.cfgFile).mode & 0o777, 0o600);
  r = await f.live('status', '--json');
  assert.equal(r.code, 0, r.all); assert.equal(JSON.parse(r.out).live.commit, f.first);
  r = await f.live('setup', '--live-branch', 'main');
  assert.equal(r.code, 2); assert.match(r.all, /must not be main/);
});

it('broken settings are not replaced', async (f) => {
  writeFileSync(f.cfgFile, '{nope');
  const r = await f.live('status');
  assert.equal(r.code, 2); assert.match(r.all, /not valid JSON/); assert.equal(f.read('cfg/config.json'), '{nope');
});

it('ssh down: doctor and update say so, nothing changes', async (f) => {
  f.commit('a', '1', 'feat: a'); f.flag('ssh-down'); const before = f.snapshot();
  let r = await f.live('doctor'); assert.equal(r.code, 1); assert.match(r.all, /Cannot reach the server/);
  r = await go(f); assert.equal(r.code, 1); assert.match(r.all, /Connection refused/); assert.equal(f.snapshot(), before);
});

it('doctor and status', async (f) => {
  f.commit('apps/api/drizzle/0001_b.sql', 'x', 'feat: table b');
  let r = await f.live('doctor'); assert.equal(r.code, 0, r.all); assert.match(r.all, /Ready/);
  r = await f.live('status'); assert.match(r.all, /feat: table b/); assert.match(r.all, /0001_b\.sql/);
  assert.doesNotMatch(r.all, /never-show-me/);
  writeFileSync(f.p('server/apps/api/drizzle/0000_a.sql'), 'by hand');
  r = await f.live('doctor', '--json'); assert.equal(r.code, 1); assert.ok(JSON.parse(r.out).checks.some((c) => /by hand/.test(c.text)));
  r = await go(f); assert.equal(r.code, 1); assert.equal(f.history().length, 0);
});

it('dry runs change nothing', async (f) => {
  f.commit('a', '1', 'feat: a'); const before = f.snapshot();
  for (const a of [['update', '--dry-run'], ['copy', '--push', '--dry-run'], ['backup', '--dry-run'], ['rollback', f.git('rev-parse', 'HEAD'), '--dry-run'], ['restore', 'btw-old.dump', '--dry-run']]) {
    const r = await f.live(...a); assert.equal(r.code, 0, `${a}: ${r.all}`); assert.equal(f.snapshot(), before, a.join(' '));
  }
  assert.match((await f.live('update', '--dry-run')).out, /local checks on .*\n.*copy: live.*\n.*git push --atomic origin refs\/heads\/live:refs\/heads\/live refs\/tags\/live-/);
});

it('update: whole flow, then again, history, rollback, rollback again', async (f) => {
  const a = f.commit('a', '1', 'feat: a'); mkdirSync(f.p('home/.btw-live/build.left'), { recursive: true });
  let r = await go(f); assert.equal(r.code, 0, r.all);
  assert.equal(f.running(), `sha256:${a}`); assert.equal(f.server('rev-parse', 'HEAD'), a); assert.equal(f.server('branch', '--show-current'), 'live');
  assert.equal(f.server('rev-parse', 'main'), f.first); assert.equal(f.origin('rev-parse', 'live'), a); assert.equal(f.origin('rev-parse', 'main'), f.first);
  assert.equal(f.read('server/docker-compose.override.yml'), 'mine\n'); assert.match(f.read('server/.env'), /never-show-me/); assert.ok(!existsSync(f.p('docker/env-leaked')));
  assert.doesNotMatch(r.all, /never-show-me/);
  const h = f.history().at(-1); assert.equal(h.result, 'ok'); assert.equal(h.from, f.first); assert.equal(h.checks, 'skipped'); assert.equal(h.by.split('@')[0], 'tester');
  assert.equal(statSync(f.p('backups', h.backup)).mode & 0o777, 0o600);
  assert.equal(readdirSync(f.p('backups')).filter((x) => x.endsWith('.part')).length, 0);
  assert.equal(readdirSync(f.p('home/.btw-live')).filter((x) => x.startsWith('build.')).length, 0);

  r = await go(f); assert.equal(r.code, 0); assert.match(r.all, /already live/);
  const b = f.commit('a', '2', 'feat: b');
  r = await go(f, '--json'); assert.equal(r.code, 0, r.all); assert.equal(JSON.parse(r.out).result, 'ok'); assert.equal(f.running(), `sha256:${b}`);
  r = await f.live('history'); assert.match(r.out, /checks skipped/);
  r = await f.live('rollback'); assert.equal(r.code, 3);
  r = await f.live('rollback', '--yes'); assert.equal(r.code, 0, r.all); assert.equal(f.running(), `sha256:${a}`); assert.equal(f.server('rev-parse', 'HEAD'), a);
  r = await f.live('rollback', '--yes'); assert.equal(r.code, 0, r.all); assert.equal(f.running(), 'sha256:old'); assert.equal(f.server('rev-parse', 'HEAD'), f.first);
  r = await go(f); assert.equal(r.code, 0, r.all); assert.equal(f.running(), `sha256:${b}`); assert.match(f.read('docker/calls'), /--label btw\.commit/);
  r = await f.live('rollback', f.history()[0].version, '--yes'); assert.equal(r.code, 0, r.all); assert.equal(f.running(), `sha256:${a}`);
});

it('needs a yes without a terminal', async (f) => {
  f.commit('a', '1', 'feat: a'); const before = f.snapshot();
  const r = await f.live('update', '--skip-checks'); assert.equal(r.code, 3); assert.equal(f.snapshot(), before);
});

it('checks run on the shipped commit in their own folder; a failing check stops before the copy', async (f) => {
  const a = f.commit('a', '1', 'feat: a');
  f.flag('fail-test'); let r = await f.live('update', '--yes');
  assert.equal(r.code, 1); assert.match(r.all, /Check failed: pnpm test/); assert.equal(f.git('tag'), ''); assert.equal(f.history().length, 0); assert.equal(f.git('worktree', 'list').split('\n').length, 1);
  f.flag('fail-size'); r = await f.live('update', '--yes', '--allow-failing', 'test'); assert.equal(r.code, 1); assert.match(r.all, /Check failed: pnpm size/); f.flag('fail-size', false);
  r = await f.live('update', '--yes', '--allow-failing', 'build'); assert.equal(r.code, 2);
  r = await f.live('update', '--yes', '--allow-failing', 'test'); assert.equal(r.code, 0, r.all); assert.equal(f.history().at(-1).checks, 'failed:test'); f.commit('a', '2', 'feat: a2');
  f.flag('fail-test', false); r = await f.live('update', '--yes'); assert.equal(r.code, 0, r.all);
  assert.equal(f.history().at(-1).checks, 'passed'); assert.ok(f.read('pnpm.calls').includes(`at ${a}`));
  const calls = f.read('pnpm.calls'); for (const c of ['install', 'check:text', 'check in', 'test', 'build', 'size']) assert.ok(calls.includes(c), c);
  assert.ok(calls.split('\n').filter(Boolean).every((l) => /at [0-9a-f]{40}$/.test(l) && !l.includes(`${f.repo} `)));
});

for (const [name, file] of [['container does not become healthy', 'nostart'], ['/health fails', 'sick'], ['app cannot read the database', 'nodb'], ['demo sign-in visible', 'demo']]) {
  it(`failing health (${name}) goes back by itself`, async (f) => {
    const a = f.commit('a', '1', 'feat: a'); f.flag(`docker/${file}-${a}`);
    const r = await go(f);
    assert.equal(r.code, 1); assert.match(r.all, /previous version is live again/);
    assert.equal(f.running(), 'sha256:old'); assert.equal(f.read('docker/tag/btw-platform:latest').trim(), 'sha256:old');
    assert.equal(f.server('rev-parse', 'HEAD'), f.first); assert.equal(f.server('branch', '--show-current'), 'main');
    assert.equal(f.history().at(-1).result, 'rolled-back');
    assert.doesNotMatch(r.all, /topsecret|pw123/);
    assert.doesNotMatch(r.all, /DATABASE\n/);
  });
}

it('failing health after a migration: code back, database left alone, steps printed', async (f) => {
  const a = f.commit('apps/api/drizzle/0001_b.sql', 'x', 'feat: b'); f.flag(`docker/sick-${a}`);
  const r = await go(f);
  assert.equal(r.code, 1); assert.equal(f.running(), 'sha256:old'); assert.equal(f.read('docker/migrations').trim(), '2');
  assert.match(r.all, /not restored, on purpose/); assert.match(r.all, /pnpm live restore btw-.*\.dump/);
  assert.doesNotMatch(f.read('docker/calls'), /pg_restore -U/);
});

it('wrong answer from outside after the update goes back', async (f) => {
  f.commit('a', '1', 'feat: a'); f.state.wrong = true;
  const r = await go(f);
  assert.equal(r.code, 1); assert.match(r.all, /not healthy from outside/); assert.equal(f.running(), 'sha256:old');
  assert.deepEqual(f.history().map((h) => h.type), ['update', 'rollback']);
});

it('lock held: nothing changes', async (f) => {
  f.commit('a', '1', 'feat: a'); mkdirSync(f.p('home/.btw-live'), { recursive: true }); writeFileSync(f.p('home/.btw-live/lock.info'), 'run-1 by someone\n');
  const c = spawn('flock', [f.p('home/.btw-live/lock'), 'sleep', '30'], { detached: true }); await new Promise((r) => setTimeout(r, 300));
  try {
    let r = await go(f); assert.equal(r.code, 1); assert.match(r.all, /run-1 by someone/);
    r = await f.live('backup'); assert.equal(r.code, 75);
    r = await f.live('rollback', f.git('rev-parse', 'HEAD'), '--yes'); assert.equal(r.code, 75); assert.equal(f.running(), 'sha256:old');
  } finally { process.kill(-c.pid); }
});

for (const [name, file] of [['pg_dump fails', 'dump-fails'], ['empty backup', 'dump-empty'], ['unreadable backup', 'dump-bad'], ['build fails', 'build-fails']]) {
  it(`${name}: stops before the switch`, async (f) => {
    f.commit('a', '1', 'feat: a'); f.flag(`docker/${file}`);
    const r = await go(f);
    assert.equal(r.code, 1); assert.match(r.all, /Stopped before the switch/); assert.equal(f.running(), 'sha256:old'); assert.equal(f.server('rev-parse', 'HEAD'), f.first);
    assert.equal(f.history().at(-1).result, 'stopped'); assert.doesNotMatch(f.read('docker/calls'), /compose up/);
    assert.equal(readdirSync(f.p('backups')).filter((x) => x.endsWith('.part')).length, 0);
  });
}

it('connection lost during the update: the server finishes and the result is found', async (f) => {
  const a = f.commit('a', '1', 'feat: a'); f.flag('ssh-drop');
  const r = await go(f);
  assert.equal(r.code, 0, r.all); assert.match(r.all, /Lost the connection/); assert.equal(f.running(), `sha256:${a}`);
});

it('copy: forward only, never main, never forced', async (f) => {
  const a = f.commit('a', '1', 'feat: a');
  let r = await f.live('copy'); assert.equal(r.code, 0, r.all); assert.equal(f.git('rev-parse', 'live'), a); assert.match(f.git('tag'), /^live-\d{4}-\d\d-\d\d-\d{6}$/); assert.equal(f.origin('branch', '--list', 'live'), '');
  r = await f.live('copy', '--push'); assert.equal(r.code, 0, r.all); assert.equal(f.origin('rev-parse', 'live'), a); assert.equal(f.git('tag').split('\n').length, 1);
  f.git('checkout', '-q', 'live'); f.commit('x', 'x', 'hotfix on live'); f.git('checkout', '-q', 'design-v3'); f.commit('a', '2', 'feat: b');
  r = await f.live('copy'); assert.equal(r.code, 1); assert.match(r.all, /Nothing was forced/);
  f.writeConfig({ liveBranch: 'main' }); r = await f.live('copy', '--push'); assert.equal(r.code, 2); assert.match(r.all, /must not be main/);
});

it('live commits that the new version lacks stop the update', async (f) => {
  f.git('checkout', '-q', 'main'); const m = f.commit('m', '1', 'hotfix on main'); f.git('push', '-q', 'origin', 'main'); f.server('pull', '-q');
  f.git('checkout', '-q', 'design-v3'); f.commit('a', '1', 'feat: a');
  let r = await go(f); assert.equal(r.code, 1); assert.match(r.all, /1 live commits are not in design-v3/); assert.equal(f.server('rev-parse', 'HEAD'), m);
  r = await go(f, '--allow-loss'); assert.equal(r.code, 0, r.all);
});

it('restore needs a person: --yes is not enough', async (f) => {
  let r = await f.live('restore', 'btw-old.dump', '--yes'); assert.equal(r.code, 3); assert.match(r.all, /person at a terminal/);
  r = await f.live('restore', '../../etc/passwd', '--yes'); assert.equal(r.code, 2);
  assert.doesNotMatch(f.read('docker/calls'), /pg_restore|compose stop/);
});

it('logs are redacted; unknown options and commands are refused', async (f) => {
  let r = await f.live('logs'); assert.equal(r.code, 0, r.all); assert.match(r.out, /JWT_SECRET=\*\*\*/); assert.doesNotMatch(r.all, /topsecret|pw123/);
  r = await f.live('update', '--dryrun'); assert.equal(r.code, 2);
  r = await f.live('deploy'); assert.equal(r.code, 2);
  r = await f.live('logs', '$(id)'); assert.equal(r.code, 2);
});

it('backup and backups', async (f) => {
  let r = await f.live('backup', '--json'); assert.equal(r.code, 0, r.all); const { backup } = JSON.parse(r.out);
  r = await f.live('backups', '--json'); assert.ok(JSON.parse(r.out).some((b) => b.name === backup && b.size === 20000));
});
