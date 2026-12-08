// Pure helpers: no files, no network, no processes. Covered by test/unit.test.mjs.

export class LiveError extends Error {
  /** code: 1 failed, 2 set-up or usage, 3 not confirmed, 75 locked */
  constructor(message, { code = 1, help = [] } = {}) { super(message); this.code = code; this.help = help; }
}

const BOOL = new Set(['yes', 'json', 'dry-run', 'skip-checks', 'rebuild', 'push', 'force', 'follow', 'help', 'even-if-down', 'allow-loss', 'run', 'pull']);
const VALUE = new Set(['ssh', 'server-dir', 'backup-dir', 'remote', 'source-branch', 'live-branch', 'app-url', 'api-url', 'local-url', 'lines', 'allow-failing', 'offsite', 'pull-dir']);

/** `update --dry-run -y` → { command, args, flags }. Unknown flags are an error: a typo must never start a real update. */
export function parseArgs(argv) {
  const flags = {}, rest = [];
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    if (a === '--') continue;
    if (a === '-y') a = '--yes';
    if (a === '-h') a = '--help';
    if (!a.startsWith('--')) { if (a.startsWith('-') && a !== '-') throw new LiveError(`Unknown option ${a}`, { code: 2 }); rest.push(a); continue; }
    const [name, inline] = a.slice(2).split(/=(.*)/s);
    if (BOOL.has(name)) { if (inline !== undefined) throw new LiveError(`--${name} takes no value`, { code: 2 }); flags[name] = true; }
    else if (VALUE.has(name)) {
      const v = inline ?? argv[++i];
      if (v === undefined || v === '' || v.startsWith('--')) throw new LiveError(`--${name} needs a value`, { code: 2 });
      flags[name] = v;
    } else throw new LiveError(`Unknown option --${name}`, { code: 2 });
  }
  return { command: rest[0] ?? '', args: rest.slice(1), flags };
}

/** Quote one value for a POSIX shell. */
export const shq = (v) => `'${String(v).replaceAll("'", `'\\''`)}'`;

/** Shell assignments put in front of a server script. */
export function shellVars(vars) {
  return Object.entries(vars).map(([k, v]) => {
    if (!/^[A-Z_][A-Z0-9_]*$/.test(k)) throw new Error(`bad variable ${k}`);
    if (Array.isArray(v)) return `${k}=(${v.map(shq).join(' ')})`;
    return `${k}=${shq(v ?? '')}`;
  }).join('\n');
}

/** Hide anything that looks like a secret before it is shown or logged. */
export function redact(s) {
  return String(s)
    .replace(/([a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)[^\s@]+@/gi, '$1***@')
    .replace(/\b([A-Z0-9_]*(?:SECRET|PASSWORD|PASSWD|TOKEN|API_KEY|PRIVATE_KEY|SERVICE_ACCOUNT))(\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi, '$1$2***')
    .replace(/\b(authorization:?\s+)?(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1$2 ***')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '***');
}

export const DEFAULTS = {
  version: 1, ssh: 'btwGlobal', serverDir: '/opt/btw', backupDir: '/opt/btw-backups', stateDir: '.btw-live',
  remote: 'origin', sourceBranch: 'design-v3', liveBranch: 'live',
  appUrl: 'https://app.btwglobal.org', apiUrl: 'https://api.btwglobal.org', localUrl: 'http://127.0.0.1:3101',
  image: 'btw-platform', appService: 'app', dbService: 'db', dbUser: 'btw', dbName: 'btw',
  buildArgs: { VITE_DEMO: '0' }, keepImages: 5, minFreeGb: 5, backupMaxAgeHours: 36, waitSeconds: 180,
  // LH-2: where the app keeps uploaded files (the files volume), a copy target off the server ('' = none; gs://…, s3://…,
  // rclone:<remote>:<path>) and where `pnpm live backup --pull` puts the copies on this computer ('' = ~/btw-backups).
  filesPath: '/app/apps/api/var', offsite: '', pullDir: '',
};
export const FLAG_KEYS = { ssh: 'ssh', 'server-dir': 'serverDir', 'backup-dir': 'backupDir', remote: 'remote', 'source-branch': 'sourceBranch', 'live-branch': 'liveBranch', 'app-url': 'appUrl', 'api-url': 'apiUrl', 'local-url': 'localUrl', offsite: 'offsite', 'pull-dir': 'pullDir' };
const PROTECTED = new Set(['main', 'master', 'HEAD']);
const REF = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

/** Problems in the settings, as sentences. Empty = usable. */
export function configProblems(c) {
  const p = [];
  const need = (k, ok, what) => { if (!ok(c?.[k])) p.push(`${k}: ${what}`); };
  const word = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._@-]*$/.test(v);
  const abs = (v) => typeof v === 'string' && /^\/[A-Za-z0-9._/-]+$/.test(v) && !v.split('/').includes('..');
  const url = (v) => { try { const u = new URL(v); return /^https?:$/.test(u.protocol) && !u.username && !u.password; } catch { return false; } };
  const ref = (v) => typeof v === 'string' && REF.test(v) && !v.includes('..') && !v.endsWith('/') && !v.endsWith('.lock');
  need('ssh', word, 'an ssh name from ~/.ssh/config, for example btwGlobal');
  need('serverDir', abs, 'the full path of the code on the server');
  need('backupDir', abs, 'the full path of the backups on the server');
  need('stateDir', (v) => typeof v === 'string' && /^\.?[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v), 'a folder name in the server home folder');
  for (const k of ['remote', 'image', 'appService', 'dbService']) need(k, word, 'a plain name');
  for (const k of ['dbUser', 'dbName']) need(k, (v) => typeof v === 'string' && /^[a-z_][a-z0-9_]*$/.test(v), 'a plain database name');
  for (const k of ['sourceBranch', 'liveBranch']) need(k, ref, 'a branch name');
  for (const k of ['appUrl', 'apiUrl', 'localUrl']) need(k, url, 'an http(s) address without a user or password');
  for (const k of ['keepImages', 'minFreeGb', 'backupMaxAgeHours', 'waitSeconds']) need(k, (v) => Number.isFinite(v) && v > 0, 'a number above 0');
  need('keepImages', (v) => v >= 2, '2 or more, so going back is possible');
  need('filesPath', abs, 'the full path of the uploaded files inside the app container');
  need('offsite', (v) => v === '' || (typeof v === 'string' && /^(gs:\/\/|s3:\/\/|rclone:)[A-Za-z0-9._:/-]+$/.test(v) && !v.includes('..')), 'empty, or gs://bucket/path, s3://bucket/path or rclone:<remote>:<path>');
  need('pullDir', (v) => v === '' || abs(v), 'empty (~/btw-backups) or a full path on this computer');
  need('buildArgs', (v) => v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v).every(([k, x]) => /^[A-Z_][A-Z0-9_]*$/.test(k) && !/SECRET|PASSWORD|TOKEN|KEY/.test(k) && typeof x === 'string'), 'plain build settings (no secrets)');
  if (PROTECTED.has(c?.liveBranch)) p.push('liveBranch: must not be main, the human merges to main');
  if (c?.liveBranch && c.liveBranch === c?.sourceBranch) p.push('liveBranch: must differ from sourceBranch');
  return p;
}

/** The only refs this tool may push. */
export function assertPushable(ref, liveBranch) {
  const ok = (ref === `refs/heads/${liveBranch}` && !PROTECTED.has(liveBranch)) || /^refs\/tags\/live-\d{4}-\d{2}-\d{2}-\d{6}$/.test(ref);
  if (!ok) throw new LiveError(`Refusing to push ${ref}: only ${liveBranch} and live-* tags are pushed.`);
  return ref;
}

const pad = (n) => String(n).padStart(2, '0');
export const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
export const tagName = (d) => `live-${stamp(d)}`;

/** Server output: `@@ key=value` facts, `@@H {json}` history, `@@B name size time` backups, the rest is text. */
export function parseRemote(text) {
  const kv = {}, history = [], backups = [], lines = [];
  for (const l of text.split('\n')) {
    let m;
    if ((m = /^@@ ([a-zA-Z0-9]+)=(.*)$/.exec(l))) kv[m[1]] = m[2];
    else if (l.startsWith('@@H ')) { try { history.push(JSON.parse(l.slice(4))); } catch { /* a broken line is skipped */ } }
    else if ((m = /^@@B (\S+) (\d+) (\d+)$/.exec(l))) backups.push({ name: m[1], size: Number(m[2]), at: Number(m[3]) * 1000 });
    else if (l) lines.push(l);
  }
  backups.sort((a, b) => b.at - a.at);
  return { kv, history, backups, lines };
}

/** New database migrations in a list of changed files. */
export const migrationsIn = (files) => files.filter((f) => /^apps\/api\/drizzle\/[^/]+\.sql$/.test(f)).sort();

/** Where `rollback` goes. `version` can be a tag, a commit, or a run id from the history; empty = before the current version. */
export function rollbackTarget(history, current, version) {
  if (version) {
    const hit = [...history].reverse().find((h) => h.version === version || h.id === version);
    if (hit) return hit.to;
    return /^[0-9a-f]{7,40}$/.test(version) ? version : null;
  }
  const up = [...history].reverse().find((h) => h.type === 'update' && h.result === 'ok' && h.to === current && h.from !== current);
  return up?.from ?? null;
}

export const fmtBytes = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`);
export const fmtSecs = (ms) => (ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
export function fmtAge(at, now = Date.now()) {
  const m = Math.max(0, Math.round((now - at) / 60_000));
  return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}
export const short = (sha) => (sha ? sha.slice(0, 7) : '-');

/** What to tell a person when migrations ran and the new version was taken back (or is being rolled back). */
export function migrationAdvice({ backup, before, after }) {
  const n = after - before;
  return [
    `The database kept ${n} new migration${n === 1 ? '' : 's'} (${before} -> ${after}). It was not restored, on purpose.`,
    '1. Check the app now. Migrations that only add tables or columns work with the older version: then do nothing, fix the code and update again.',
    `2. Only if the older version fails because of the database: pnpm live restore ${backup || '<backup name>'}`,
    '   That asks you to type the name. Everything entered after that backup is set aside (the current database is kept under another name).',
  ];
}
