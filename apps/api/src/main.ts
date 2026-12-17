import { testLoginState } from './auth/test-login';
import 'reflect-metadata';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import { auditStore } from './common/audit-context';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import { config, secretProblem } from './config/config';
import { cacheControlFor, inlineScriptHashes, securityHeaders } from './common/http-headers';

// Single point: when the apps are built (`pnpm start`), this server also serves them on the same origin:
//   /        web app             (apps/web/dist; drivers use it too)
//   /app/    the old phone app's address (removed in V3-71): its worker is retired and the address goes to /
//   /brand/  logo variants sheet (docs/brand + packages/ui/src/assets/brand)
//   /v1      API, /health
const REPO = path.resolve(__dirname, '../../..');
const STATIC: { prefix: string; dir: string }[] = [
  // WEB_DIST lets a second instance (e.g. the e2e suite) serve its own build without touching dist/.
  { prefix: '/brand/', dir: 'docs/brand' },
  { prefix: '/packages/ui/src/assets/brand/', dir: 'packages/ui/src/assets/brand' },
  { prefix: '/', dir: process.env.WEB_DIST ?? 'apps/web/dist' },
];

/** Service worker for the retired /app/ scope: takes over, unregisters, sends open pages to the web app. */
const RETIRE_SW = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('btw-shell-') || k === 'btw-api' || k === 'btw-runtime') await caches.delete(k); // the phone app's caches only
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate('/');
})()));`;

async function bootstrap() {
  const bad = secretProblem(config);
  if (bad) { console.error(`Refusing to start in production: ${bad}`); process.exit(1); }
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter({ bodyLimit: 15 * 1024 * 1024, trustProxy: config.TRUST_PROXY.split(',').map((x) => x.trim()).filter(Boolean) }));
  const roots = process.env.SERVE_APPS !== '0' ? STATIC.map((s) => path.resolve(REPO, s.dir)).filter((r) => existsSync(r)) : [];
  const headersFor = securityHeaders({ production: config.NODE_ENV === 'production', scriptHashes: inlineScriptHashes(roots), publicUrl: config.PUBLIC_URL });
  app.getHttpAdapter().getInstance().addHook('onSend', (req: { url: string }, reply: { getHeader(k: string): unknown; header(k: string, v: string): unknown }, payload: unknown, done: (e: null, p: unknown) => void) => {
    for (const [k, v] of Object.entries(headersFor(req.url, String(reply.getHeader('content-type') ?? '')))) reply.header(k, v);
    done(null, payload);
  });
  // docs/12 A-07: one audit note per request (services add before / after; the audit interceptor writes it)
  app.getHttpAdapter().getInstance().addHook('onRequest', (_req: unknown, _res: unknown, done: () => void) => auditStore.run({}, done));
  app.setGlobalPrefix('v1', { exclude: ['health'] });
  app.enableCors({ origin: config.CORS_ORIGINS.split(','), credentials: true });
  // V3-71: phones that installed the old phone app (/app/) are moved to the web app: its service worker is replaced by one
  // that removes itself and reopens the page at /, and any other /app/ address redirects to /.
  const fy = app.getHttpAdapter().getInstance();
  fy.get('/app/sw.js', (_req: unknown, reply: { header(k: string, v: string): typeof reply; send(b: string): void }) => {
    reply.header('Content-Type', 'text/javascript; charset=utf-8').header('Cache-Control', 'no-cache').send(RETIRE_SW);
  });
  for (const u of ['/app', '/app/', '/app/*']) fy.get(u, (_req: unknown, reply: { redirect(url: string, code?: number): void }) => reply.redirect('/', 302));
  const served: string[] = [];
  if (process.env.SERVE_APPS !== '0') {
    let first = true;
    for (const s of STATIC) {
      const root = path.resolve(REPO, s.dir); // relative to the repo, or absolute
      if (!existsSync(root)) continue;
      app.useStaticAssets({ root, prefix: s.prefix, decorateReply: first, index: ['index.html'], cacheControl: false, setHeaders: (res: { setHeader(k: string, v: string): void }, file: string) => res.setHeader('Cache-Control', cacheControlFor(file)) });
      first = false; served.push(`${s.prefix} → ${s.dir}`);
    }
  }
  await app.listen(config.PORT, '0.0.0.0');
  const tm = testLoginState(config);
  if (tm.on) console.warn(`TEST MODE IS ON${tm.until ? ` until ${tm.until}` : ''}: the sign-in page lists the accounts${tm.needsKey ? ', with the test key' : ''}.`);
  else if (tm.reason) console.warn(`Test mode stays off: ${tm.reason}.`);
  console.log(`BTW API on http://localhost:${config.PORT}${served.length ? `\n  serving ${served.join(', ')}` : ''}`);
}
bootstrap();
