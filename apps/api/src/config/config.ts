// Typed environment. Read once at boot; integrations decide real vs local stand-in from these values.
import { z } from 'zod';
import { existsSync, readFileSync } from 'node:fs';

if (existsSync('.env')) for (const line of readFileSync('.env', 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*(#.*)?$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
}

const Env = z.object({
  PORT: z.coerce.number().default(3101),
  DB_POOL: z.coerce.number().int().min(2).default(20),
  REF_TTL_MS: z.coerce.number().int().min(100).default(60_000),
  DATABASE_URL: z.string().default('postgres://btw:btw@localhost:55433/btw'),
  JWT_SECRET: z.string().default('dev-secret'),
  // SEC-3 sign-in limits per address (auth/login-limits.ts). LOGIN_IP_EXEMPT: addresses without the per-address limit;
  // outside production this machine itself (tests and local work sign in many times a minute).
  LOGIN_IP_PER_MIN: z.coerce.number().int().min(1).default(20),
  LOGIN_IP_FAILS: z.coerce.number().int().min(1).default(30),
  LOGIN_IP_EXEMPT: z.string().default(process.env.NODE_ENV === 'production' ? '' : '127.0.0.1,::1,::ffff:127.0.0.1'),
  // Proxies whose X-Forwarded-For is believed (Caddy on the same host or the docker network), for the address above.
  TRUST_PROXY: z.string().default('loopback,linklocal,uniquelocal'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:5174,capacitor://localhost,http://localhost'),
  FILES_DIR: z.string().default('./var/files'),
  SMTP_URL: z.string().default('smtp://localhost:11025'),
  MAIL_FROM: z.string().default('BTW Supply Chain <no-reply@btw.local>'),
  AT_USERNAME: z.string().default('sandbox'),
  AT_API_KEY: z.string().default(''),
  AT_SHORTCODE: z.string().default(''),
  FCM_SERVICE_ACCOUNT: z.string().default(''),
  OSRM_URL: z.string().default('https://router.project-osrm.org'),
  // ---- integrations (api-integrations agent) ----
  NODE_ENV: z.string().default('development'),
  PUBLIC_URL: z.string().default('http://localhost:3101'),     // absolute base for signed file links
  AT_SENDER_ID: z.string().default(''),                         // alphanumeric sender id (live only)
  WEBHOOK_SECRET: z.string().default(''),                       // when set, webhooks require ?key=<secret>
  FILES_DRIVER: z.enum(['local', 's3']).default('local'),
  MAX_UPLOAD_MB: z.coerce.number().default(10),
  S3_ENDPOINT: z.string().default(''),                          // e.g. https://<account>.r2.cloudflarestorage.com or MinIO
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().default(''),
  S3_ACCESS_KEY: z.string().default(''),
  S3_SECRET_KEY: z.string().default(''),
  TEST_LOGIN: z.string().default(''),                           // V3-27 test mode (auth/test-login.ts); empty = off
  TEST_LOGIN_KEY: z.string().default(''),
  TEST_LOGIN_UNTIL: z.string().default(''),
  TRUCK_TIME_FACTOR: z.coerce.number().default(1.4),            // OSRM car duration × factor ≈ loaded truck
  PDF_FONT_DIRS: z.string().default('/usr/share/fonts/truetype'),
});
export const config = Env.parse(process.env);
// SEC-5: never run in production with the public default secret: anyone could sign their own director tokens and file links.
export function secretProblem(c: Pick<Config, 'NODE_ENV' | 'JWT_SECRET'>): string | null {
  if (c.NODE_ENV !== 'production') return null;
  if (!c.JWT_SECRET || ['dev-secret', 'change-me-in-production'].includes(c.JWT_SECRET)) return 'JWT_SECRET is not set. Set a random value of 32 characters or more in the server settings.';
  if (c.JWT_SECRET.length < 32) return 'JWT_SECRET is too short. Use 32 characters or more.';
  return null;
}
export type Config = typeof config;
