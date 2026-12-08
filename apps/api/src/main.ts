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
//   /        office web app      (apps/web/dist)
//   /app/    field app           (apps/field/dist, built with base './')
//   /brand/  logo variants sheet (docs/brand + packages/ui/src/assets/brand)
//   /v1      API, /health
const REPO = path.resolve(__dirname, '../../..');
const STATIC: { prefix: string; dir: string }[] = [
  // WEB_DIST / FIELD_DIST let a second instance (e.g. the e2e suite) serve its own builds without touching dist/.
  { prefix: '/app/', dir: process.env.FIELD_DIST ?? 'apps/field/dist' },
  { prefix: '/brand/', dir: 'docs/brand' },
  { prefix: '/packages/ui/src/assets/brand/', dir: 'packages/ui/src/assets/brand' },
  { prefix: '/', dir: process.env.WEB_DIST ?? 'apps/web/dist' },
];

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
