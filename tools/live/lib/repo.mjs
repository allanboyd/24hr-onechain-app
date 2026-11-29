// What is in this repo: the version to ship, what it changes, the live copy (branch + tag), and the local checks.
import { mkdirSync, rmSync, appendFileSync, mkdtempSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { assertPushable, LiveError, migrationsIn, tagName } from './pure.mjs';
import { localDir } from './config.mjs';
import { git, gitOk, run } from './proc.mjs';

export const sha = async (ref) => { const r = await git(['rev-parse', '-q', '--verify', `${ref}^{commit}`]); return r.code === 0 ? r.out.trim() : null; };
export const isAncestor = async (a, b) => (await git(['merge-base', '--is-ancestor', a, b])).code === 0;
const lines = (s) => s.split('\n').filter(Boolean);

/** Commits, files and migrations between two commits. Null when this repo does not have the first one. */
export async function between(from, to) {
  if (!from || !(await sha(from)) || !(await sha(to))) return null;
  const log = async (...a) => lines(await gitOk(['log', '--format=%h %s', ...a], 'git log failed'));
  const files = lines(await gitOk(['diff', '--name-only', from, to], 'git diff failed'));
  return {
    commits: await log('--no-merges', `${from}..${to}`),
    lost: await log('--no-merges', `${to}..${from}`), // on the server, not in the new version
    files, migrations: migrationsIn(lines(await gitOk(['diff', '--name-only', '--diff-filter=A', from, to], 'git diff failed'))),
    infra: files.filter((f) => /^(docker-compose\.yml|Dockerfile|docker\/)/.test(f)),
  };
}

export async function localChanges() {
  const r = await git(['status', '--porcelain', '--untracked-files=no']);
  return lines(r.out).length;
}

/** Plan of the live copy. Throws when it is not a plain fast-forward. */
export async function copyPlan(cfg, { remoteToo = false } = {}) {
  const target = await sha(`refs/heads/${cfg.sourceBranch}`);
  if (!target) throw new LiveError(`Branch ${cfg.sourceBranch} is not in this repo.`, { code: 2 });
  const old = await sha(`refs/heads/${cfg.liveBranch}`);
  const diverged = (where) => new LiveError(`${where} has commits that ${cfg.sourceBranch} does not have. Nothing was forced.`, { help: [`git log --oneline ${cfg.sourceBranch}..${cfg.liveBranch}`, `Merge them into ${cfg.sourceBranch} first, then run this again.`] });
  if (old && !(await isAncestor(old, target))) throw diverged(`Branch ${cfg.liveBranch}`);
  let remoteSha = null;
  if (remoteToo) {
    const r = await git(['ls-remote', cfg.remote, `refs/heads/${cfg.liveBranch}`]);
    if (r.code !== 0) throw new LiveError(`Cannot reach the git remote ${cfg.remote}.`, { help: [`git ls-remote ${cfg.remote}`] });
    remoteSha = r.out.split(/\s/)[0] || null;
    if (remoteSha && !(await isAncestor(remoteSha, target))) throw diverged(`${cfg.remote}/${cfg.liveBranch}`);
  }
  const tags = lines((await git(['tag', '--points-at', target, '--list', 'live-*'])).out);
  return { target, old, remoteSha, tag: tags.at(-1) ?? tagName(), newTag: tags.length === 0 };
}

export async function makeCopy(cfg, p) {
  if (p.old !== p.target) await gitOk(['branch', '--no-track', '-f', cfg.liveBranch, p.target], `Cannot move branch ${cfg.liveBranch} (is it checked out in a worktree?)`);
  if (p.newTag) await gitOk(['tag', '-a', '-m', `Live copy of ${cfg.sourceBranch}`, p.tag, p.target], `Cannot make tag ${p.tag}`);
}

export const pushArgs = (cfg, p, dry = false) => {
  const refs = [`refs/heads/${cfg.liveBranch}`, `refs/tags/${p.tag}`].map((r) => assertPushable(r, cfg.liveBranch));
  return ['push', ...(dry ? ['--dry-run'] : []), '--atomic', cfg.remote, ...refs.map((r) => `${r}:${r}`)];
};
export const pushCopy = (cfg, p) => gitOk(pushArgs(cfg, p), `Cannot push ${cfg.liveBranch} to ${cfg.remote}`);

export const CHECKS = [['check:text'], ['check'], ['test'], ['build'], ['size']];

/** AGENTS.md §7 checks on exactly the commit that ships, in a throwaway worktree. */
export async function runChecks(target, runId, say, allow = []) {
  const failed = [];
  const base = path.join(process.env.XDG_CACHE_HOME || path.join(homedir(), '.cache'), 'btw-live');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(path.join(base, 'check-'));
  mkdirSync(path.join(localDir(), 'logs'), { recursive: true });
  const log = path.join(localDir(), 'logs', `checks-${runId}.log`);
  const stay = () => say('  Stopping the checks.'); // Ctrl+C ends the running check; then the folder is removed below
  process.on('SIGINT', stay);
  try {
    await gitOk(['worktree', 'add', '-q', '--detach', dir, target], 'Cannot make a folder for the checks');
    for (const args of [['install', '--frozen-lockfile', '--prefer-offline'], ...CHECKS]) {
      const t0 = Date.now();
      const r = await run('pnpm', args, { cwd: dir, env: { ...process.env, CI: 'true' }, onOutput: (d) => appendFileSync(log, d) });
      if (r.code !== 0 && allow.includes(args[0])) { failed.push(args[0]); say(`  ! pnpm ${args[0]} FAILED, allowed by --allow-failing (written in the history). Output: ${log}`); continue; }
      if (r.code !== 0) {
        throw new LiveError(`Check failed: pnpm ${args.join(' ')}\n${(r.out + r.err).trim().split('\n').slice(-15).map((l) => `    ${l}`).join('\n')}`, { help: [`Full output: ${log}`, 'Fix it on the branch, commit, and run update again. Nothing was pushed or changed.'] });
      }
      say(`  ✓ pnpm ${args[0]} (${Math.round((Date.now() - t0) / 1000)} s)`);
    }
  } finally {
    process.off('SIGINT', stay);
    await git(['worktree', 'remove', '--force', dir]);
    rmSync(dir, { recursive: true, force: true });
  }
  return failed.length ? `failed:${failed.join('+')}` : 'passed';
}
