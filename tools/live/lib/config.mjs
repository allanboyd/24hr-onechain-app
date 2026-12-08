// Settings: ~/.config/btw-live/config.json (or $BTW_LIVE_CONFIG). Outside the repo, no secrets.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { configProblems, DEFAULTS, FLAG_KEYS, LiveError } from './pure.mjs';
import { git, ROOT, run } from './proc.mjs';

export const configPath = () => process.env.BTW_LIVE_CONFIG || path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), '.config'), 'btw-live', 'config.json');
export const localDir = () => path.dirname(configPath());

/** The saved settings, or null. A broken file is an error, never silently replaced. */
export function loadConfig() {
  const file = configPath();
  if (!existsSync(file)) return null;
  let c;
  try { c = { ...DEFAULTS, ...JSON.parse(readFileSync(file, 'utf8')) }; } catch { throw new LiveError(`${file} is not valid JSON.`, { code: 2, help: ['Fix the file, or write it again:  pnpm live setup --force --yes'] }); }
  const bad = configProblems(c);
  if (bad.length) throw new LiveError(`Settings in ${file} need a fix:\n  - ${bad.join('\n  - ')}`, { code: 2, help: ['Change a value:  pnpm live setup --<name> <value>   (pnpm live help setup lists them)'] });
  return c;
}

export function saveConfig(c) {
  const bad = configProblems(c);
  if (bad.length) throw new LiveError(`These settings cannot be saved:\n  - ${bad.join('\n  - ')}`, { code: 2 });
  const file = configPath();
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(`${file}.new`, `${JSON.stringify(c, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.new`, file);
  return file;
}

export const withFlags = (c, flags) => {
  const out = { ...c };
  for (const [flag, key] of Object.entries(FLAG_KEYS)) if (flags[flag] !== undefined) out[key] = ['offsite', 'pullDir'].includes(key) && flags[flag] === 'none' ? '' : flags[flag].replace(/(?<=.)\/$/, '');
  return out;
};

/** Look at this machine and the server (read-only) and say what is there and what is missing, with the fix. */
export async function detect(flags = {}) {
  const c = withFlags(DEFAULTS, flags);
  const found = [], missing = [];
  const bad = configProblems(c);
  for (const b of bad) missing.push({ what: b, fix: ['Give another value for this option.'] });
  if (bad.length) return { config: c, found, missing };

  const G = await run('ssh', ['-G', c.ssh]);
  const host = /^hostname (.+)$/m.exec(G.out)?.[1];
  const known = G.code === 0 && host && host !== c.ssh.toLowerCase() && host !== c.ssh;
  if (G.code !== 0 && G.spawnError) missing.push({ what: 'ssh is not installed', fix: ['sudo apt-get install -y openssh-client'] });
  else if (!known) {
    missing.push({ what: `ssh name "${c.ssh}" is not in ~/.ssh/config`, fix: [
      'ssh-keygen -t ed25519 -f ~/.ssh/btwglobal_ed25519',
      `printf '\\nHost ${c.ssh}\\n  HostName <server address>\\n  User <your user on the server>\\n  IdentityFile ~/.ssh/btwglobal_ed25519\\n  IdentitiesOnly yes\\n' >> ~/.ssh/config`,
      'Add ~/.ssh/btwglobal_ed25519.pub to ~/.ssh/authorized_keys on the server (or the VM metadata in Google Cloud).',
      'Another name?  pnpm live setup --ssh <name>',
    ] });
  } else {
    found.push(`ssh name ${c.ssh}`);
    const t = await run('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-T', c.ssh, 'bash -s'], { input: `test -e ${c.serverDir}/.git && echo code; test -d ${c.backupDir} && echo backups; docker version >/dev/null 2>&1 && echo docker; exit 0\n` });
    if (t.code !== 0) missing.push({ what: `ssh ${c.ssh} does not answer (${t.err.trim().split('\n').pop() || `code ${t.code}`})`, fix: [`ssh ${c.ssh} true`, 'Check the key, the address and that the server is on.'] });
    else {
      const has = (w) => t.out.split('\n').includes(w);
      if (has('code')) found.push(`code in ${c.serverDir}`); else missing.push({ what: `no git checkout in ${c.serverDir} on the server`, fix: ['pnpm live setup --server-dir <folder>'] });
      if (has('backups')) found.push(`backups in ${c.backupDir}`); else missing.push({ what: `no folder ${c.backupDir} on the server`, fix: [`ssh -t ${c.ssh} 'sudo install -d -o $(id -un) ${c.backupDir}'`, 'Another folder?  pnpm live setup --backup-dir <folder>'] });
      if (has('docker')) found.push('docker on the server'); else missing.push({ what: 'docker cannot be used on the server', fix: [`ssh -t ${c.ssh} 'sudo usermod -aG docker $(id -un)'`, 'Then connect again.'] });
    }
  }
  const url = await git(['remote', 'get-url', c.remote]);
  if (url.code === 0) found.push(`git remote ${c.remote}`);
  else missing.push({ what: `this repo has no git remote "${c.remote}"`, fix: [`git -C ${ROOT} remote add ${c.remote} <address>`] });
  const br = await git(['rev-parse', '-q', '--verify', `refs/heads/${c.sourceBranch}`]);
  if (br.code === 0) found.push(`branch ${c.sourceBranch}`);
  else missing.push({ what: `branch ${c.sourceBranch} is not in this repo`, fix: ['pnpm live setup --source-branch <branch>'] });
  return { config: c, found, missing };
}
