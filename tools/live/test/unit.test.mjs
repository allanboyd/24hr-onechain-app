// node --test tools/live/test/
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import * as P from '../lib/pure.mjs';
import { buildScript } from '../lib/proc.mjs';

test('arguments: flags, values, typos', () => {
  assert.deepEqual(P.parseArgs(['update', '--dry-run', '-y']), { command: 'update', args: [], flags: { 'dry-run': true, yes: true } });
  assert.deepEqual(P.parseArgs(['setup', '--ssh=x', '--source-branch', 'b']).flags, { ssh: 'x', 'source-branch': 'b' });
  assert.throws(() => P.parseArgs(['update', '--dryrun']), /Unknown option/);
  assert.throws(() => P.parseArgs(['update', '-n']), /Unknown option/);
  assert.throws(() => P.parseArgs(['setup', '--ssh']), /needs a value/);
  assert.throws(() => P.parseArgs(['update', '--dry-run=false']), /takes no value/);
});

test('shell quoting survives a real shell', () => {
  const nasty = `a'b"c $(id) \`id\` ; \\ \n x`;
  const got = execFileSync('bash', ['-s'], { input: `${P.shellVars({ A: nasty, L: ['one two', nasty] })}\nprintf '%s|%s|%s' "$A" "\${#L[@]}" "\${L[1]}"` }).toString();
  assert.equal(got, `${nasty}|2|${nasty}`);
  assert.throws(() => P.shellVars({ 'A;id': 1 }));
});

test('secrets are hidden', () => {
  const t = P.redact('DB_PASSWORD=abc postgres://btw:hunter2@db:5432/btw JWT_SECRET: "x y" Authorization: Bearer abcdefgh12345 eyJhbGciOiJI.eyJzdWIi.sig AT_API_KEY=k1 ok');
  for (const s of ['abc ', 'hunter2', 'x y', 'abcdefgh12345', 'eyJzdWIi', 'k1']) assert.ok(!t.includes(s), `${s} in ${t}`);
  assert.match(t, /ok$/);
  assert.equal(P.redact('▸ build 7/7 done http://127.0.0.1:3101/health'), '▸ build 7/7 done http://127.0.0.1:3101/health');
});

test('settings are checked', () => {
  assert.deepEqual(P.configProblems(P.DEFAULTS), []);
  const bad = (o) => P.configProblems({ ...P.DEFAULTS, ...o }).length;
  assert.ok(bad({ liveBranch: 'main' }));
  assert.ok(bad({ liveBranch: 'design-v3' }));
  assert.ok(bad({ ssh: '-oProxyCommand=id' }));
  assert.ok(bad({ serverDir: '/opt/../etc' }));
  assert.ok(bad({ appUrl: 'https://u:p@host' }));
  assert.ok(bad({ buildArgs: { JWT_SECRET: 'x' } }));
  assert.ok(bad({ dbName: 'a;drop' }));
  assert.ok(bad({ keepImages: 1 }));
});

test('only live and live tags are pushed', () => {
  P.assertPushable('refs/heads/live', 'live'); P.assertPushable(`refs/tags/${P.tagName()}`, 'live');
  for (const r of ['refs/heads/main', 'refs/heads/design-v3', 'refs/tags/v1', '+refs/heads/live']) assert.throws(() => P.assertPushable(r, 'live'));
  assert.throws(() => P.assertPushable('refs/heads/main', 'main'));
});

test('server output', () => {
  const r = P.parseRemote('hi\n@@ commit=abc\n@@ note=a=b\n@@H {"id":"1"}\n@@H broken\n@@B a.dump 10 100\n@@B b.dump 20 200\n');
  assert.deepEqual(r.kv, { commit: 'abc', note: 'a=b' });
  assert.equal(r.history.length, 1);
  assert.deepEqual(r.backups.map((b) => b.name), ['b.dump', 'a.dump']);
  assert.deepEqual(r.lines, ['hi']);
});

test('rollback target', () => {
  const h = [{ id: 'r1', type: 'update', result: 'ok', from: 'A', to: 'B', version: 'live-1' }, { id: 'r2', type: 'update', result: 'rolled-back', from: 'B', to: 'X', version: 'live-x' }, { id: 'r3', type: 'update', result: 'ok', from: 'B', to: 'C', version: 'live-2' }];
  assert.equal(P.rollbackTarget(h, 'C'), 'B');
  assert.equal(P.rollbackTarget([...h, { id: 'r4', type: 'rollback', result: 'ok', from: 'C', to: 'B' }], 'B'), 'A');
  assert.equal(P.rollbackTarget(h, 'A'), null);
  assert.equal(P.rollbackTarget(h, 'C', 'live-1'), 'B');
  assert.equal(P.rollbackTarget(h, 'C', 'r3'), 'C');
  assert.equal(P.rollbackTarget(h, 'C', 'abcdef1'), 'abcdef1');
  assert.equal(P.rollbackTarget(h, 'C', 'nope'), null);
});

test('migrations, numbers, advice', () => {
  assert.deepEqual(P.migrationsIn(['apps/api/drizzle/0018_x.sql', 'apps/api/drizzle/meta/_journal.json', 'docs/a.sql']), ['apps/api/drizzle/0018_x.sql']);
  assert.equal(P.fmtSecs(1500), '1.5 s'); assert.equal(P.fmtSecs(90_000), '1 min 30 s'); assert.equal(P.fmtBytes(481430), '481 KB');
  assert.match(P.migrationAdvice({ backup: 'b.dump', before: 18, after: 19 }).join(' '), /1 new migration .*not restored.*restore b\.dump/s);
});

test('server scripts: valid bash, no secrets read, no force, a cut-off script starts nothing', () => {
  for (const name of ['inspect', 'logs', 'backup', 'deploy', 'restore']) {
    const s = buildScript(P.DEFAULTS, name, { BUILD_ARGS: ['A=1'], FILE: 'a.dump' });
    execFileSync('bash', ['-n'], { input: s });
    assert.match(s, /\nmain <\/dev\/null; exit \$\?\n$/);
    const code = s.replace(/(^|\s)#.*$/gm, '');
    for (const bad of [/(cat|source|\.)\s+\S*\.env\b/, /reset --hard/, /--force\b|push\b/, /\bsudo\b/, /accounts/, /compose (down|config)/, /volume/]) assert.doesNotMatch(code, bad, `${name}: ${bad}`);
    assert.doesNotMatch(s, /—/);
  }
});
