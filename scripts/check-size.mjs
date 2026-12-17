// Performance budget from docs/03-mvp-plan.md §2.2: initial JS (gzipped) per app. Run after `pnpm build`.
// PF-1: `pnpm build` makes the demo build (in-browser data, VITE_API=mock) in apps/<app>/dist. The live server ships the
// production build (VITE_API=http, Dockerfile). This measures both: the demo from dist, and production from a build made
// here into a temporary folder. Both must fit the budget. `--demo-only` skips the production build.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import path from 'node:path';

const BUDGET = { web: 130 }; // raised +10 KB on 25 Oct 2026 (user decision) — KB gzipped, entry chunk (lazy chunks such as the map are excluded). The phone app's budget went with the app (V3-71).

/** Gzipped KB of the entry chunk: the module script in index.html (several index-*.js chunks may exist). */
function entryKb(dist) {
  const html = readFileSync(path.join(dist, 'index.html'), 'utf8');
  const entry = html.match(/<script[^>]+type="module"[^>]+src="\.?\/?([^"]+\.js)"/)?.[1];
  if (!entry) throw new Error(`No module entry script in ${dist}/index.html`);
  return gzipSync(readFileSync(path.join(dist, entry))).length / 1024;
}

let failed = false;
const report = (build, app, kb, budget) => {
  const ok = kb <= budget;
  failed ||= !ok;
  console.log(`${ok ? '✓' : '✗'} ${build.padEnd(10)} ${app.padEnd(5)} ${kb.toFixed(1)} KB gzipped (budget ${budget} KB, ${(budget - kb).toFixed(1)} KB left)`);
};

for (const [app, kb] of Object.entries(BUDGET)) report('demo', app, entryKb(path.join('apps', app, 'dist')), kb);

if (!process.argv.includes('--demo-only')) {
  const tmp = mkdtempSync(path.join(tmpdir(), 'btw-size-'));
  try {
    for (const [app, kb] of Object.entries(BUDGET)) {
      const out = path.join(tmp, app);
      // Same settings as the Dockerfile's production build.
      execFileSync('pnpm', ['--filter', `@btw/${app}`, 'exec', 'vite', 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], {
        stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, VITE_API: 'http', VITE_API_URL: '/v1', VITE_DEMO: '0' },
      });
      report('production', app, entryKb(out), kb);
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
process.exit(failed ? 1 : 0);
