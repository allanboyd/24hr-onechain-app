// HTTP headers for every answer (SEC-4) and cache rules for the built apps (PF-6). Used by main.ts; checked by the QA suite.
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

// PF-6: hashed build files never change, so browsers keep them a year; pages, the service worker and the manifest are
// checked on every visit so a new version shows at once.
export function cacheControlFor(file: string): string {
  const name = file.split(/[\\/]/).pop() ?? '';
  if (/[\\/]assets[\\/]/.test(file) && /-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(name)) return 'public, max-age=31536000, immutable';
  if (/\.html$|^sw\.js$|^registerSW\.js$|\.webmanifest$/i.test(name)) return 'no-cache';
  return 'public, max-age=3600';
}

/** sha256 sources of the inline scripts in the served pages (the theme script that runs before the first paint). */
export function inlineScriptHashes(roots: string[]): string[] {
  const out = new Set<string>();
  for (const r of roots) {
    const f = path.join(r, 'index.html');
    if (!existsSync(f)) continue;
    for (const m of readFileSync(f, 'utf8').matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)) if (m[1].trim()) out.add(`'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  }
  return [...out];
}

/** SEC-4: headers on every answer. The pages get a CSP that allows only this server (and the API address of signed file
 *  links), the map tiles and the inline theme script by its hash; the management report page (its own inline script,
 *  driven from the parent page) may only be framed by this site. API answers may not be framed or run anything. */
export function securityHeaders(o: { production: boolean; scriptHashes: string[]; publicUrl: string }) {
  let api = ''; try { api = new URL(o.publicUrl).origin; } catch { /* not a URL */ }
  const self = ["'self'", api].filter(Boolean).join(' ');
  // V3-51 (LP-3): Google Maps (location picker), the origins of Google's CSP guide for the Maps JavaScript API. No
  // 'unsafe-inline' (ignored next to the hashes anyway) and no 'unsafe-eval'.
  const G = { script: 'https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.ggpht.com https://*.googleusercontent.com', img: 'https://*.googleapis.com https://*.gstatic.com https://*.google.com https://*.googleusercontent.com', connect: 'https://*.googleapis.com https://*.google.com https://*.gstatic.com' };
  // V3-52 (MD-1): the free place search (Photon, OpenStreetMap data) when there is no Google key
  const PHOTON = 'https://photon.komoot.io';
  const page = [
    "default-src 'self'", `script-src 'self' ${o.scriptHashes.join(' ')} ${G.script} blob:`.replace(/ +/g, ' '), "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    `img-src ${self} data: blob: https://*.tile.openstreetmap.org ${G.img}`, "font-src 'self' data: https://fonts.gstatic.com", `connect-src ${self} ${G.connect} ${PHOTON} data: blob:`, `frame-src 'self' ${api} blob: https://*.google.com`.replace(/ +/g, ' '),
    "worker-src 'self' blob:", "manifest-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; ');
  const report = ["default-src 'self'", "script-src 'self' 'unsafe-inline' 'unsafe-eval'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:", "object-src 'none'", "frame-ancestors 'self'"].join('; ');
  return (url: string, contentType: string): Record<string, string> => {
    const h: Record<string, string> = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
    if (o.production) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
    const isReport = /^\/management\//.test(url);
    h['X-Frame-Options'] = isReport ? 'SAMEORIGIN' : 'DENY';
    if (/text\/html/.test(contentType)) h['Content-Security-Policy'] = isReport ? report : page;
    else if (/json/.test(contentType)) h['Content-Security-Policy'] = "default-src 'none'; frame-ancestors 'none'";
    return h;
  };
}

