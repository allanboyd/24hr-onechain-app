#!/usr/bin/env node
// Updates the live BTW server. Guide: docs/25-live-updates.md
//   pnpm live                  status screen and menu
//   pnpm live update           check, copy, push, back up, build, switch, health check, record
//   pnpm live help             every command
import { createInterface } from 'node:readline/promises';
import { configPath, detect, loadConfig, saveConfig, withFlags } from './lib/config.mjs';
import { assertPushable, fmtAge, fmtBytes, fmtSecs, LiveError, migrationAdvice, parseArgs, redact, rollbackTarget, short } from './lib/pure.mjs';
import { download, git, newRunId, ssh, sshDown, who } from './lib/proc.mjs';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { between, CHECKS, copyPlan, localChanges, makeCopy, pushArgs, pushCopy, runChecks, sha } from './lib/repo.mjs';

const HELP = `pnpm live <command>

  (none)               status and a menu
  setup                save the settings (${configPath()})
  doctor               is everything ready? ssh, docker, disk, git, health, backups
  status               what is live and what is waiting
  copy [--push]        fast-forward the live branch and make a dated tag
  update               the whole update
  rollback [version]   back to the version before, or to a tag, commit or run id
  history              updates so far
  logs [--run] [--follow] [--lines 100]   app log, or with --run the log of the last update (logs --run <id> for another)
  backup [--pull]      back up the database and the uploaded files now, copy them off the server when a target is set;
                       --pull also copies both to this computer (pull-dir, default ~/btw-backups)
  backups              list the backups on the server
  restore <backup>     put a database backup back (asks you to type the name, never automatic)

Options
  --yes  -y            do not ask (never answers the restore question)
  --json               machine output. Use: pnpm -s live status --json
  --dry-run            update, rollback, copy, backup, restore: show every step, change nothing
  --skip-checks        update without the local checks (written in the history)
  --allow-failing <check>  go on when that check fails, the others must pass (written in the history). Example: --allow-failing test
  --rebuild            build again even when the image is there
  --force              update even when that version is already live; setup: write the settings again
  --even-if-down       update although the live version is not healthy now
  --allow-loss         update although the server has commits that the new version does not have

setup values: --ssh --server-dir --backup-dir --remote --source-branch --live-branch --app-url --api-url --local-url
              --offsite gs://bucket/path | s3://bucket/path | rclone:<remote>:<path> | none   --pull-dir <folder> | none`;

const { command, args, flags } = (() => { try { return parseArgs(process.argv.slice(2)); } catch (e) { console.error(`✗ ${e.message}\n\npnpm live help`); process.exit(2); } })();
const TTY = Boolean(process.stdin.isTTY && process.stdout.isTTY) && !flags.json;
const say = (s = '') => (flags.json ? console.error(s) : console.log(s));
const out = (o) => console.log(JSON.stringify(o, null, 2));
const step = (s) => say(`\n▸ ${s}`);
const row = (k, v) => say(`  ${k.padEnd(12)} ${v}`);
const MARK = { ok: '✓', warn: '!', bad: '✗' };

async function ask(q) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(q)).trim(); } finally { rl.close(); }
}
async function confirm(q) {
  if (flags.yes) return;
  if (!TTY) throw new LiveError('This needs a yes. Run it in a terminal, or add --yes.', { code: 3 });
  if (!/^y(es)?$/i.test(await ask(`\n${q} [y/N] `))) throw new LiveError('Stopped. Nothing was changed.', { code: 3 });
}

// ---------------------------------------------------------------- settings
function showDetected(d) {
  d.found.forEach((f) => say(`  ✓ ${f}`));
  for (const m of d.missing) { say(`  ✗ ${m.what}`); m.fix.forEach((x) => say(`      ${x}`)); }
}
async function needConfig() {
  const c = loadConfig();
  if (c) return c;
  say(`No settings yet (${configPath()}). Looking at what is here.`);
  const d = await detect(flags);
  showDetected(d);
  if (d.missing.length) throw new LiveError('Fix the lines marked ✗, then run:  pnpm live setup', { code: 2 });
  if (!flags.yes && !TTY) throw new LiveError('Everything needed is here. Save the settings with:  pnpm live setup --yes', { code: 2 });
  if (!flags.yes && !/^(y(es)?)?$/i.test(await ask('\nSave these settings and go on? [Y/n] '))) throw new LiveError('Stopped. Nothing was saved.', { code: 3 });
  say(`✓ Saved ${saveConfig(d.config)}`);
  return d.config;
}
async function setup() {
  const now = flags.force ? null : loadConfig();
  if (now) {
    const next = withFlags(now, flags);
    const changed = JSON.stringify(next) !== JSON.stringify(now);
    if (changed) saveConfig(next);
    if (flags.json) return out({ file: configPath(), saved: changed, config: next });
    say(changed ? `✓ Saved ${configPath()}` : `Settings are set (${configPath()})`);
    Object.entries(next).forEach(([k, v]) => k !== 'version' && row(k, typeof v === 'object' ? JSON.stringify(v) : v));
    return;
  }
  say('Looking at what is here.');
  const d = await detect(flags);
  showDetected(d);
  if (d.missing.length) {
    if (flags.json) out({ file: configPath(), saved: false, missing: d.missing });
    throw new LiveError('Not saved. Fix the lines marked ✗, then run:  pnpm live setup', { code: 2 });
  }
  if (!flags.yes && !flags.json) {
    if (!TTY) throw new LiveError('Everything needed is here. Save with:  pnpm live setup --yes', { code: 2 });
    for (const k of ['ssh', 'serverDir', 'backupDir', 'sourceBranch', 'liveBranch', 'appUrl', 'apiUrl']) { const a = await ask(`  ${k} [${d.config[k]}] `); if (a) d.config[k] = a; }
  }
  const file = saveConfig(d.config);
  if (flags.json) return out({ file, saved: true, config: d.config });
  say(`✓ Saved ${file}\n  Next:  pnpm live doctor`);
}

// ---------------------------------------------------------------- looking
async function probe(url, ok) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    const body = await r.text();
    return { url, answered: true, ok: r.ok && ok(body), status: r.status, ms: Date.now() - t0 };
  } catch (e) { return { url, answered: false, ok: false, error: String(e.cause?.code ?? e.cause?.message ?? e.message), ms: Date.now() - t0 }; }
}
const probes = (cfg) => Promise.all([probe(`${cfg.appUrl}/`, (b) => /<!doctype html/i.test(b)), probe(`${cfg.apiUrl}/health`, (b) => b.includes('"ok":true'))]);

async function inspect(cfg, deep = false) {
  const r = await ssh(cfg, 'inspect', { DEEP: deep ? '1' : '' });
  if (r.down) throw sshDown(cfg, r);
  if (r.kv.error === 'no-dir' || r.kv.error === 'no-git') throw new LiveError(`There is no code in ${cfg.serverDir} on the server.`, { code: 2, help: ['pnpm live setup --server-dir <folder>'] });
  if (!r.kv.commit) throw new LiveError(`The server did not answer as expected.\n  ${redact(r.err.trim()).split('\n').slice(-3).join('\n  ')}`);
  return r;
}
async function look(cfg, deep) {
  const s = await inspect(cfg, deep);
  const target = await sha(`refs/heads/${cfg.sourceBranch}`);
  return { s, k: s.kv, target, diff: target ? await between(s.kv.commit, target) : null };
}

function showStatus(cfg, { s, k, target, diff }) {
  const last = [...s.history].reverse().find((h) => h.result === 'ok' && h.to === k.commit);
  say('\nLIVE');
  row('version', `${short(k.commit)}${last?.version ? ` (${last.version})` : ''} ${k.commit === k.head ? k.subject : ''}`.trim());
  row('since', k.started ? `${new Date(k.started).toLocaleString('en-GB')} (${fmtAge(Date.parse(k.started))})` : '-');
  row('app', `${k.appHealth || '-'} · server branch ${k.branch} · ${k.migrations ?? '-'} migrations`);
  row('last backup', s.backups[0] ? `${s.backups[0].name} · ${fmtBytes(s.backups[0].size)} · ${fmtAge(s.backups[0].at)}` : 'none');
  if (k.lock) row('busy', k.lock);
  say(`\nWAITING on ${cfg.sourceBranch} (${short(target)})`);
  if (!target) return say(`  branch ${cfg.sourceBranch} is not in this repo`);
  if (!diff) return say(`  the live commit ${short(k.commit)} is not in this repo. Run:  git fetch ${cfg.remote}`);
  if (target === k.commit) return say('  nothing, this version is live');
  row('commits', diff.commits.length);
  diff.commits.slice(0, 10).forEach((c) => say(`    ${c}`));
  if (diff.commits.length > 10) say(`    and ${diff.commits.length - 10} more`);
  row('files', diff.files.length);
  row('migrations', diff.migrations.length ? diff.migrations.map((m) => m.split('/').pop()).join(', ') : 'none');
  if (diff.infra.length) row('server setup', `changed: ${diff.infra.join(', ')}`);
  if (diff.lost.length) { row('!', `${diff.lost.length} commits are live but not in ${cfg.sourceBranch}`); diff.lost.slice(0, 5).forEach((c) => say(`    ${c}`)); }
}
async function status() {
  const cfg = await needConfig();
  const L = await look(cfg);
  if (flags.json) return out({ live: L.k, waiting: L.diff && { target: L.target, ...L.diff }, lastBackup: L.s.backups[0] ?? null, lastRun: L.s.history.at(-1) ?? null });
  showStatus(cfg, L);
}

/** Checks shared by doctor and update: [level, text, fix]. */
async function checks(cfg, L, deep) {
  const { s, k, target, diff } = L, c = [];
  const add = (level, text, fix) => c.push({ level, text, fix });
  add('ok', `ssh ${cfg.ssh} as ${k.user}`);
  k.docker ? add('ok', `docker ${k.docker}, compose ${k.compose}`) : add('bad', 'docker cannot be used on the server', `ssh -t ${cfg.ssh} 'sudo usermod -aG docker $(id -un)'`);
  if (k.missing) add('bad', `missing on the server: ${k.missing}`, `ssh -t ${cfg.ssh} 'sudo apt-get install -y util-linux curl tar gawk'`);
  const gb = Number(k.freeKb) / 1048576;
  add(gb >= cfg.minFreeGb ? 'ok' : 'bad', `disk: ${gb.toFixed(0)} GB free (${k.usedPct} used)`, gb >= cfg.minFreeGb ? '' : `ssh ${cfg.ssh} 'docker system df'`);
  add(k.appHealth === 'healthy' ? 'ok' : 'bad', `app container ${k.appHealth}`, k.appHealth === 'healthy' ? '' : 'pnpm live logs   (to update anyway: --even-if-down)');
  add(Number(k.localHealth) ? 'ok' : 'bad', Number(k.localHealth) ? 'app answers on the server' : `${cfg.localUrl}/health does not answer on the server`);
  add(k.env ? 'ok' : 'bad', k.env ? 'server settings file is there (not read)' : `${cfg.serverDir}/.env is missing`);
  add(Number(k.dirty) === 0 ? 'ok' : 'bad', Number(k.dirty) === 0 ? `server checkout clean, on ${k.branch}` : `${k.dirty} files were changed by hand on the server`, Number(k.dirty) ? `ssh ${cfg.ssh} 'git -C ${cfg.serverDir} status -s'` : '');
  if (k.imageCommit && k.imageCommit !== k.head) add('warn', `the running version ${short(k.imageCommit)} is not the checkout ${short(k.head)}`);
  if (k.lock) add('bad', `another update is running: ${k.lock}`);
  if (k.deployKey) add(k.deployKey === 'ok' ? 'ok' : 'bad', k.deployKey === 'ok' ? 'server can read GitHub (deploy key)' : 'the server cannot read GitHub', k.deployKey === 'ok' ? '' : `ssh ${cfg.ssh} 'git -C ${cfg.serverDir} ls-remote ${cfg.remote}'`);
  add(k.backupWritable ? 'ok' : 'bad', k.backupWritable ? `backups in ${cfg.backupDir}` : `cannot write to ${cfg.backupDir}`);
  const b = s.backups.find((x) => x.name.endsWith('.dump')), fresh = b && Number(k.now) * 1000 - b.at < cfg.backupMaxAgeHours * 3.6e6 && b.size > 10_000;
  add(fresh ? 'ok' : 'warn', b ? `last backup ${b.name}, ${fmtBytes(b.size)}, ${fmtAge(b.at)}` : 'no backups', fresh ? '' : 'pnpm live backup');
  // LH-2: the uploaded files are backed up too, and a copy leaves the server
  const fb = s.backups.find((x) => x.name.endsWith('.tar.gz')), ffresh = fb && Number(k.now) * 1000 - fb.at < cfg.backupMaxAgeHours * 3.6e6;
  add(ffresh ? 'ok' : 'warn', fb ? `last files backup ${fb.name}, ${fmtBytes(fb.size)}, ${fmtAge(fb.at)}` : 'no backup of the uploaded files', ffresh ? '' : 'pnpm live backup   (and the nightly job, docs/25)');
  add(cfg.offsite ? 'ok' : 'warn', cfg.offsite ? `backups copied to ${cfg.offsite}` : 'backups stay on the server only', cfg.offsite ? '' : 'pnpm live backup --pull   or   pnpm live setup --offsite gs://<bucket>/btw');
  if (k.reboot) add('warn', 'the server waits for a reboot (system updates)', 'Plan a quiet moment: the site is down while it restarts.');
  for (const p of await probes(cfg)) add(p.ok ? 'ok' : 'bad', p.ok ? `${p.url} ok (${p.ms} ms)` : `${p.url}: ${p.answered ? `answered ${p.status}` : p.error}`);
  if (!target) add('bad', `branch ${cfg.sourceBranch} is not in this repo`, 'pnpm live setup --source-branch <branch>');
  else add('ok', `${cfg.sourceBranch} is at ${short(target)}, live is ${short(k.commit)}`);
  const n = await localChanges();
  add(n ? 'warn' : 'ok', n ? `${n} changed files here are not committed and are not part of an update` : 'no uncommitted changes here');
  if (target && !diff) add('bad', `the live commit ${short(k.commit)} is not in this repo`, `git fetch ${cfg.remote}`);
  if (diff?.lost.length) add(flags['allow-loss'] ? 'warn' : 'bad', `${diff.lost.length} live commits are not in ${cfg.sourceBranch}`, 'Merge them first, or add --allow-loss.');
  if (diff?.infra.includes('docker-compose.yml')) add('warn', 'docker-compose.yml changes: only the app service is recreated, changes to db or mail need a person');
  if (target) {
    try {
      const p = await copyPlan(cfg, { remoteToo: true });
      add('ok', `${cfg.liveBranch} can move forward to ${short(p.target)}`);
      if (deep) {
        const r = await git(['push', '--dry-run', cfg.remote, `${p.target}:${assertPushable(`refs/heads/${cfg.liveBranch}`, cfg.liveBranch)}`]);
        add(r.code === 0 ? 'ok' : 'bad', r.code === 0 ? `can push to ${cfg.remote} (tried with --dry-run)` : `cannot push to ${cfg.remote}`, r.code === 0 ? '' : 'gh auth login');
      }
    } catch (e) { add('bad', e.message, e.help?.join('\n      ')); }
  }
  return c;
}
const showChecks = (c) => c.forEach((x) => { say(`  ${MARK[x.level]} ${x.text}`); if (x.fix) say(`      ${x.fix}`); });

async function doctor() {
  const cfg = await needConfig();
  let c;
  try { c = await checks(cfg, await look(cfg, true), true); } catch (e) {
    if (!(e instanceof LiveError)) throw e;
    c = [{ level: 'bad', text: e.message, fix: e.help.join('\n      ') }];
    for (const p of await probes(cfg)) c.push({ level: p.ok ? 'ok' : 'bad', text: p.ok ? `${p.url} ok (${p.ms} ms)` : `${p.url}: ${p.answered ? `answered ${p.status}` : p.error}` });
  }
  const bad = c.filter((x) => x.level === 'bad').length;
  if (flags.json) out({ ok: bad === 0, checks: c }); else showChecks(c);
  if (bad) throw new LiveError(`${bad} ${bad === 1 ? 'thing needs' : 'things need'} a fix.`);
  say('\n✓ Ready');
}

// ---------------------------------------------------------------- changing
async function copy() {
  const cfg = await needConfig();
  const p = await copyPlan(cfg, { remoteToo: Boolean(flags.push) });
  say(`${cfg.liveBranch}: ${short(p.old)} -> ${short(p.target)}   tag ${p.tag}${p.newTag ? '' : ' (there already)'}${flags.push ? `   push to ${cfg.remote}` : ''}`);
  if (flags['dry-run']) { say(flags.push ? `Would run: git ${pushArgs(cfg, p).join(' ')}` : 'Dry run: nothing was changed.'); return flags.json && out({ dryRun: true, ...p }); }
  await makeCopy(cfg, p);
  if (flags.push) await pushCopy(cfg, p);
  if (flags.json) return out(p);
  say(`✓ Copied${flags.push ? ' and pushed' : ' (not pushed)'}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Run a server script. When the connection drops, wait for what the server wrote in its history. */
async function act(cfg, name, vars) {
  const onInt = () => say('\nThe server finishes this step by itself. See:  pnpm live history');
  process.on('SIGINT', onInt);
  let r;
  try { r = await ssh(cfg, name, vars, { onLine: say }); } finally { process.off('SIGINT', onInt); }
  if (r.kv.result) return r;
  say(`! Lost the connection (${redact(r.err.trim().split('\n').pop() || `code ${r.code}`)}). The server goes on by itself. Waiting for its result.`);
  const wait = Number(process.env.BTW_LIVE_WAIT_MS || 15_000);
  for (let i = 0; i < 80; i++) {
    await sleep(wait);
    let s;
    try { s = await inspect(cfg); } catch { continue; }
    const h = s.history.find((x) => x.id === vars.RUN_ID);
    if (h) return { ...r, kv: { ...h, result: h.result, downtimeMs: String(h.downtimeMs ?? 0), migrationsBefore: String(h.migrationsBefore ?? ''), migrationsAfter: String(h.migrationsAfter ?? '') } };
    if (!s.kv.lock && i >= 1) throw new LiveError('The server is not running an update and has no result for this one.', { help: ['pnpm live status', 'pnpm live logs --run', 'Then run the command again.'] });
  }
  throw new LiveError('No result from the server yet.', { help: ['pnpm live status', 'pnpm live history'] });
}

const deployVars = (cfg, o) => ({
  RUN_ID: o.runId, MODE: o.mode, TARGET: o.target, EXPECT: o.expect, VERSION: o.version ?? '', BY: who(), CHECKS: o.checks, EVEN_IF_DOWN: flags['even-if-down'] ? '1' : '', REBUILD: flags.rebuild ? '1' : '',
  MIN_FREE_KB: String(Math.round(cfg.minFreeGb * 1048576)), KEEP: String(cfg.keepImages), BUILD_ARGS: Object.entries(cfg.buildArgs).map(([k, v]) => `${k}=${v}`),
});
const serverSteps = (cfg, target) => [
  `lock ${cfg.stateDir}/lock on the server, look at the live version once more`,
  `pg_dump to ${cfg.backupDir}, check the size and pg_restore --list`,
  `docker build ${cfg.image}:${target.slice(0, 12)} from git archive (${Object.entries(cfg.buildArgs).map((x) => x.join('=')).join(' ')}), the live version keeps serving`,
  `git checkout -B ${cfg.liveBranch} ${short(target)}, docker tag ${cfg.image}:latest, docker compose up -d --no-build --no-deps ${cfg.appService}, wait until healthy (migrations run here)`,
  `health: container, /health, database sign-in check, demo sign-in hidden, ${cfg.appUrl}, ${cfg.apiUrl}/health`,
  'when a check fails: previous commit and image back, database left alone',
  'write the history, remove old images',
];

function showResult(cfg, kv, runId) {
  const before = Number(kv.migrationsBefore), after = Number(kv.migrationsAfter), migrated = after > before;
  if (kv.backup) row('backup', kv.backup);
  if (kv.downtimeMs && kv.result !== 'stopped') row('not serving', `${fmtSecs(Number(kv.downtimeMs))} (measured on the server)`);
  if (migrated) row('migrations', `${before} -> ${after}`);
  if (kv.result === 'ok') return;
  if (migrated) { say('\nDATABASE'); migrationAdvice({ backup: kv.backup, before, after }).forEach((l) => say(`  ${l}`)); }
  const why = kv.note ? `: ${kv.note}` : '';
  if (kv.result === 'locked') throw new LiveError('Another update is running. Nothing was changed.', { code: 75, help: ['pnpm live status'] });
  if (kv.result === 'stopped') throw new LiveError(`Stopped before the switch${why}. The live version was not changed.`, { help: [`pnpm live logs --run ${runId}`] });
  if (kv.result === 'rolled-back') throw new LiveError(`The new version was not healthy${why}. The previous version is live again.`, { help: [`pnpm live logs --run ${runId}`, 'Fix the cause on the branch and run update again.'] });
  throw new LiveError(`The update failed and the previous version is not healthy${why}. The site may be down.`, { help: [`pnpm live logs --run ${runId}`, 'pnpm live logs', 'pnpm live rollback --even-if-down', 'docs/25-live-updates.md, "When it fails"'] });
}

/** After the server says ok: ask the public addresses from here. Only a wrong answer counts, not our own network. */
async function publicCheck(cfg, before, prev, runId, kv) {
  step('Public check from here');
  let last = [];
  for (let i = 0; i < 6; i++) {
    last = await probes(cfg);
    if (last.every((p) => p.ok)) { last.forEach((p) => say(`  ✓ ${p.url} (${p.ms} ms)`)); return; }
    await sleep(Number(process.env.BTW_LIVE_PROBE_MS || 5_000));
  }
  last.forEach((p) => say(`  ${p.ok ? '✓' : '✗'} ${p.url}: ${p.ok ? 'ok' : p.answered ? `answered ${p.status}` : p.error}`));
  const wrong = last.some((p, i) => p.answered && !p.ok && before[i]?.ok);
  if (!wrong) return say('  ! Could not be reached from here. The checks on the server passed. Open the app once to be sure.');
  say('  The public address was fine before and is wrong now: going back.');
  const r = await act(cfg, 'deploy', deployVars(cfg, { runId: `${runId}-back`, mode: 'rollback', target: prev, expect: '', checks: 'none' }));
  showResult(cfg, r.kv, `${runId}-back`);
  const m0 = Number(kv.migrationsBefore), m1 = Number(kv.migrationsAfter);
  if (m1 > m0) { say('\nDATABASE'); migrationAdvice({ backup: kv.backup, before: m0, after: m1 }).forEach((l) => say(`  ${l}`)); }
  throw new LiveError('The new version was not healthy from outside. The previous version is live again.', { help: [`pnpm live logs --run ${runId}`] });
}

async function update() {
  const cfg = await needConfig();
  const allow = flags['allow-failing']?.split(',') ?? [];
  const unknown = allow.filter((a) => a === 'build' || !CHECKS.some((c) => c[0] === a));
  if (unknown.length) throw new LiveError(`--allow-failing: not possible for ${unknown.join(', ')}`, { code: 2 });
  const runId = newRunId(), t0 = Date.now(), dry = flags['dry-run'];
  if (dry) say('Dry run: nothing will be changed.');
  step('Ready?');
  const L = await look(cfg, true);
  const before = await probes(cfg);
  const list = await checks(cfg, L, false);
  showChecks(list);
  const down = /^(app container|app answers|https?:|.*\/health does not)/;
  const bad = list.filter((x) => x.level === 'bad' && !(flags['even-if-down'] && down.test(x.text)));
  showStatus(cfg, L);
  if (bad.length && !dry) throw new LiveError(`Not started: ${bad.map((x) => x.text).join('; ')}`);
  const plan = await copyPlan(cfg, { remoteToo: true });
  if (plan.target === L.k.commit && !flags.force) {
    if (flags.json) out({ result: 'nothing', commit: plan.target });
    return say('\n✓ This version is already live. Nothing to do. (--force updates anyway)');
  }
  if (dry) {
    const steps = [
      flags['skip-checks'] ? 'local checks SKIPPED (written in the history)' : `local checks on ${short(plan.target)} in a throwaway worktree: pnpm install, ${CHECKS.map((c) => `pnpm ${c[0]}${allow.includes(c[0]) ? ' (may fail)' : ''}`).join(', ')}`,
      `copy: ${cfg.liveBranch} ${short(plan.old)} -> ${short(plan.target)}, tag ${plan.tag}`, `git ${pushArgs(cfg, plan).join(' ')}`,
      ...serverSteps(cfg, plan.target).map((x) => `server: ${x}`), 'public check from here',
    ];
    if (flags.json) return out({ dryRun: true, ready: bad.length === 0, problems: bad.map((x) => x.text), plan, steps });
    say('\nSTEPS'); steps.forEach((x, i) => say(`  ${i + 1}. ${x}`));
    if (bad.length) throw new LiveError(`An update would not start: ${bad.map((x) => x.text).join('; ')}`);
    return say('\n✓ Dry run done. Nothing was changed.');
  }
  if (flags['skip-checks']) say('\n! Local checks are skipped. This is written in the history.');
  await confirm(`Update the live server from ${short(L.k.commit)} to ${short(plan.target)}?`);

  step(flags['skip-checks'] ? 'Local checks: skipped' : `Local checks on ${short(plan.target)}`);
  const checked = flags['skip-checks'] ? 'skipped' : await runChecks(plan.target, runId, say, allow);

  step('Live copy');
  if (await sha(`refs/heads/${cfg.sourceBranch}`) !== plan.target) say(`  ! ${cfg.sourceBranch} moved meanwhile. Going on with ${short(plan.target)}, the version that was checked.`);
  await makeCopy(cfg, plan);
  await pushCopy(cfg, plan);
  say(`  ${cfg.liveBranch} and ${plan.tag} at ${short(plan.target)}, pushed to ${cfg.remote}`);

  step('Server');
  const r = await act(cfg, 'deploy', deployVars(cfg, { runId, mode: 'update', target: plan.target, expect: L.k.commit, version: plan.tag, checks: checked }));
  if (flags.json) out({ runId, version: plan.tag, ...r.kv });
  showResult(cfg, r.kv, runId);
  await publicCheck(cfg, before, L.k.commit, runId, r.kv);
  say(`\n✓ Live: ${short(plan.target)} (${plan.tag}) in ${fmtSecs(Date.now() - t0)}. Go back with:  pnpm live rollback`);
}

async function rollback() {
  const cfg = await needConfig();
  const s = await inspect(cfg);
  const to = rollbackTarget(s.history, s.kv.commit, args[0]) ?? (args[0] ? await sha(`refs/tags/${args[0]}`) : null);
  if (!to) throw new LiveError(args[0] ? `Unknown version ${args[0]}.` : 'No earlier version in the history. Give a tag or commit.', { code: 2, help: ['pnpm live history', 'pnpm live rollback <version>'] });
  const full = (await sha(to)) ?? to;
  if (full === s.kv.commit) return say(`✓ ${short(full)} is already live.`);
  const d = await between(full, s.kv.commit);
  say(`Live ${short(s.kv.commit)} -> ${short(full)}`);
  say('A backup is made first. The database is not changed back.');
  if (d?.migrations.length) {
    say(`! The live version added ${d.migrations.length} migrations that stay in the database: ${d.migrations.map((m) => m.split('/').pop()).join(', ')}`);
    say('  Migrations that only add tables or columns are fine. If the older version fails because of them, see docs/25-live-updates.md.');
  }
  if (flags['dry-run']) {
    serverSteps(cfg, full).forEach((x, i) => say(`  ${i + 1}. ${x}`));
    if (flags.json) out({ dryRun: true, from: s.kv.commit, to: full });
    return say('\n✓ Dry run done. Nothing was changed.');
  }
  await confirm('Roll back?');
  const runId = newRunId();
  const r = await act(cfg, 'deploy', deployVars(cfg, { runId, mode: 'rollback', target: full, expect: s.kv.commit, version: args[0] && /^live-/.test(args[0]) ? args[0] : '', checks: 'none' }));
  if (flags.json) out({ runId, ...r.kv });
  showResult(cfg, r.kv, runId);
  say(`\n✓ Live: ${short(full)}`);
}

async function history() {
  const cfg = await needConfig();
  const s = await inspect(cfg);
  if (flags.json) return out(s.history);
  if (!s.history.length) return say('No updates yet with this tool.');
  say(`  ${'run'.padEnd(23)} ${'what'.padEnd(9)} ${'result'.padEnd(15)} ${'from -> to'.padEnd(18)} ${'not serving'.padEnd(12)} by`);
  for (const h of [...s.history].reverse()) {
    say(`  ${h.id.padEnd(23)} ${h.type.padEnd(9)} ${h.result.padEnd(15)} ${`${short(h.from)} -> ${short(h.to)}`.padEnd(18)} ${(h.downtimeMs ? fmtSecs(h.downtimeMs) : '-').padEnd(12)} ${h.by ?? '-'}${/^(skipped|failed)/.test(h.checks ?? '') ? `  (checks ${h.checks})` : ''}`);
    if (h.version || h.note) say(`    ${[h.version, h.note].filter(Boolean).join('  ')}`);
  }
}

async function logs() {
  const cfg = await needConfig();
  const n = flags.lines ?? '100';
  if (!/^\d{1,5}$/.test(n)) throw new LiveError('--lines needs a number', { code: 2 });
  if (args[0] && !/^[A-Za-z0-9-]+$/.test(args[0])) throw new LiveError('That is not a run id.', { code: 2, help: ['pnpm live history'] });
  const r = await ssh(cfg, 'logs', { RUN: flags.run || args[0] ? args[0] ?? 'last' : '', LINES_N: n, FOLLOW: flags.follow ? '1' : '' }, { onLine: say });
  if (r.down) throw sshDown(cfg, r);
  if (r.code && r.err) throw new LiveError(redact(r.err.trim()));
}

async function backup() {
  const cfg = await needConfig();
  const dir = cfg.pullDir || path.join(homedir(), 'btw-backups');
  if (flags['dry-run']) return say(`Would lock, run pg_dump into ${cfg.backupDir} and check it with pg_restore --list, tar the uploaded files and read them back, ${cfg.offsite ? `copy both to ${cfg.offsite}` : 'not copy them off the server (no target set)'}${flags.pull ? `, then copy both to ${dir}` : ''}. Nothing was changed.`);
  const r = await ssh(cfg, 'backup', { RUN_ID: newRunId(), BY: who() }, { onLine: say });
  if (r.down) throw sshDown(cfg, r);
  if (r.kv.result === 'locked') throw new LiveError('An update is running. It makes its own backup.', { code: 75 });
  if (r.kv.result !== 'ok') throw new LiveError('The backup failed.', { help: ['pnpm live logs --run'] });
  const pulled = [];
  if (flags.pull) {
    const s = await inspect(cfg);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    for (const name of [r.kv.backup, r.kv.files]) {
      const b = s.backups.find((x) => x.name === name);
      if (!b) throw new LiveError(`${name} is not in ${cfg.backupDir}.`);
      say(`▸ Copy ${name} (${fmtBytes(b.size)}) to ${dir}`);
      pulled.push(await download(cfg, name, b.size, dir));
    }
  }
  if (flags.json) return out({ backup: r.kv.backup, files: r.kv.files, offsite: r.kv.offsite, pulled });
  say(`✓ ${r.kv.backup}\n✓ ${r.kv.files}`);
  if (r.kv.offsite === 'failed') say(`! The copy to ${cfg.offsite} failed. The backups on the server are fine.`);
  pulled.forEach((p) => say(`✓ on this computer: ${p}`));
  if (r.kv.offsite !== 'copied' && !pulled.length) say('! The backups are only on the server. Copy them off: pnpm live backup --pull, or set a target: pnpm live setup --offsite gs://<bucket>/btw');
}
async function backups() {
  const cfg = await needConfig();
  const s = await inspect(cfg);
  if (flags.json) return out(s.backups);
  if (!s.backups.length) return say(`No backups in ${cfg.backupDir}.`);
  s.backups.forEach((b) => say(`  ${b.name.padEnd(46)} ${fmtBytes(b.size).padStart(9)}  ${fmtAge(b.at)}`));
}
async function restore() {
  const cfg = await needConfig();
  const name = args[0];
  if (!name || !/^[A-Za-z0-9][A-Za-z0-9._-]*\.dump$/.test(name)) throw new LiveError('Which backup?', { code: 2, help: ['pnpm live backups', 'pnpm live restore <backup>'] });
  const s = await inspect(cfg);
  const b = s.backups.find((x) => x.name === name);
  if (!b) throw new LiveError(`${name} is not in ${cfg.backupDir}.`, { code: 2, help: ['pnpm live backups'] });
  say(`Restore ${name} (${fmtBytes(b.size)}, ${fmtAge(b.at)}) over the live database.`);
  say('Everything entered after that backup disappears from the app. The database of now is backed up, and kept in Postgres under another name.');
  say('Uploaded photos and files are not part of it (docs/25 "Restore the uploaded files"). The app code stays as it is: roll back first if the backup is older than the last migrations.');
  if (flags['dry-run']) return say('\n✓ Dry run done. Nothing was changed.');
  if (!TTY) throw new LiveError('A restore needs a person at a terminal. --yes does not work here.', { code: 3 });
  if (await ask(`\nType  restore ${name}  to go on: `) !== `restore ${name}`) throw new LiveError('Not the same. Nothing was changed.', { code: 3 });
  const runId = newRunId();
  const r = await act(cfg, 'restore', { RUN_ID: runId, BY: who(), FILE: name });
  if (r.kv.result !== 'ok') throw new LiveError(`The restore did not complete (${r.kv.result}).`, { help: [`pnpm live logs --run ${runId}`] });
}

async function menu() {
  if (!TTY) {
    if (!flags.json) { if (!loadConfig()) say('No settings yet. Start with:  pnpm live setup\n'); return say(HELP); }
    return status();
  }
  const cfg = await needConfig();
  for (;;) {
    try { showStatus(cfg, await look(cfg)); } catch (e) { fail(e); }
    const items = [['Update', update], ['Dry run of the update', async () => { flags['dry-run'] = true; try { await update(); } finally { delete flags['dry-run']; } }], ['Check everything', doctor], ['History', history], ['Backups', backups], ['Back up now', backup], ['App log', logs], ['Roll back to the version before', rollback]];
    say(); items.forEach(([t], i) => say(`  ${i + 1}  ${t}`)); say('  q  Quit');
    const a = await ask('\n> ');
    if (a === 'q' || a === '') return;
    try { await items[Number(a) - 1]?.[1](); } catch (e) { fail(e); }
  }
}

function fail(e) {
  if (!(e instanceof LiveError)) { console.error(redact(e.stack ?? e)); return 1; }
  console.error(`\n✗ ${e.message}`);
  e.help.forEach((h) => console.error(`    ${h}`));
  return e.code;
}

const COMMANDS = { '': menu, setup, doctor, status, copy, update, rollback, history, logs, backup, backups, restore, help: () => say(HELP) };
try {
  if (flags.help) say(HELP);
  else if (!Object.hasOwn(COMMANDS, command)) throw new LiveError(`Unknown command ${command}`, { code: 2, help: ['pnpm live help'] });
  else await COMMANDS[command]();
} catch (e) { process.exitCode = fail(e); }
