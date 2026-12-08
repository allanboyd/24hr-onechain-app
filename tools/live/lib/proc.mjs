// Processes: always argument arrays, never a shell string on this machine. Server scripts go over ssh on stdin.
import { spawn } from 'node:child_process';
import { createWriteStream, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { userInfo, hostname } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LiveError, parseRemote, redact, shellVars, shq, stamp } from './pure.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = process.env.BTW_LIVE_REPO || path.resolve(HERE, '../../..');
const REMOTE = path.resolve(HERE, '../remote');

/** Run a program. Never throws for a non-zero exit. */
export function run(cmd, args, { cwd = ROOT, input, onLine, env = process.env, onOutput } = {}) {
  return new Promise((resolve) => {
    let out = '', err = '', buf = '', done = false;
    const c = spawn(cmd, args, { cwd, env, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    const end = (r) => { if (!done) { done = true; if (buf) onLine?.(buf); resolve({ out, err, ...r }); } };
    c.on('error', (e) => end({ code: 127, spawnError: e.message, err: e.message }));
    c.stdout.setEncoding('utf8').on('data', (d) => {
      out += d; onOutput?.(d);
      if (onLine) { buf += d; const lines = buf.split('\n'); buf = lines.pop(); lines.forEach((l) => onLine(l)); }
    });
    c.stderr.setEncoding('utf8').on('data', (d) => { err += d; onOutput?.(d); });
    c.on('close', (code, signal) => end({ code: code ?? (signal ? 130 : 1) }));
    if (input !== undefined) { c.stdin.on('error', () => {}); c.stdin.end(input); }
  });
}

export const git = (args, opts = {}) => run('git', args, { ...opts, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...opts.env } });
export async function gitOk(args, why) {
  const r = await git(args);
  if (r.code !== 0) throw new LiveError(`${why}\n  ${redact((r.err || r.out).trim()).split('\n').slice(-4).join('\n  ')}`);
  return r.out.trim();
}

const safe = (s) => s.replace(/[^A-Za-z0-9._@-]/g, '_');
export const who = () => safe(`${process.env.BTW_LIVE_BY || userInfo().username}@${hostname()}`);
export const newRunId = () => `${stamp()}-${Math.random().toString(36).slice(2, 6)}`;

/** The full text sent to `bash -s`: settings, shared parts, the script, and one last line that starts it (a cut-off script starts nothing). */
export function buildScript(cfg, name, vars = {}) {
  const all = {
    SERVER_DIR: cfg.serverDir, BACKUP_DIR: cfg.backupDir, STATE_DIR: cfg.stateDir, REMOTE_NAME: cfg.remote, LIVE_BRANCH: cfg.liveBranch,
    IMAGE: cfg.image, APP_SVC: cfg.appService, DB_SVC: cfg.dbService, DB_USER: cfg.dbUser, DB_NAME: cfg.dbName,
    APP_URL: cfg.appUrl, API_URL: cfg.apiUrl, LOCAL_URL: cfg.localUrl, WAIT_SECS: String(cfg.waitSeconds),
    FILES_PATH: cfg.filesPath, OFFSITE: cfg.offsite ?? '', ...vars,
  };
  const files = ['lib', ...(['deploy', 'backup', 'restore'].includes(name) ? ['common'] : []), name];
  return `${[shellVars(all), ...files.map((f) => readFileSync(path.join(REMOTE, `${f}.sh`), 'utf8'))].join('\n')}\nmain </dev/null; exit $?\n`;
}

export async function ssh(cfg, name, vars, { onLine } = {}) {
  const r = await run('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', '-T', cfg.ssh, 'bash -s'], {
    input: buildScript(cfg, name, vars),
    onLine: onLine && ((l) => { if (!l.startsWith('@@')) onLine(redact(l)); }),
  });
  return { ...r, ...parseRemote(r.out), down: r.code === 255 || Boolean(r.spawnError) };
}

export const sshDown = (cfg, r) => new LiveError(`Cannot reach the server: ${redact(r.err.trim().split('\n').pop() || `ssh code ${r.code}`)}`, { help: [`ssh ${cfg.ssh} true`, 'pnpm live doctor'] });

/** LH-2: copy one backup from the server to this computer over ssh (no other account needed). Checks the size. */
export function download(cfg, name, size, dir) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.(dump|tar\.gz)$/.test(name)) throw new LiveError(`Not a backup name: ${name}`, { code: 2 });
  const dest = path.join(dir, name), part = `${dest}.part`;
  return new Promise((resolve, reject) => {
    const out = createWriteStream(part, { mode: 0o600 });
    const c = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-T', cfg.ssh, `cat -- ${shq(`${cfg.backupDir}/${name}`)}`], { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    c.stderr.setEncoding('utf8').on('data', (d) => { err += d; });
    c.stdout.pipe(out);
    c.on('error', (e) => { rmSync(part, { force: true }); reject(new LiveError(`ssh: ${e.message}`)); });
    c.on('close', (code) => out.on('close', () => {
      const got = (() => { try { return statSync(part).size; } catch { return -1; } })();
      if (code !== 0 || got !== size) { rmSync(part, { force: true }); return reject(new LiveError(`Copying ${name} failed (${code !== 0 ? redact(err.trim().split('\n').pop() || `ssh code ${code}`) : `${got} of ${size} bytes`}).`)); }
      renameSync(part, dest); resolve(dest);
    }));
  });
}
