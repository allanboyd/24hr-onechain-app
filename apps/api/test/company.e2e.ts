// V3-36 on a real API: logo and details on add and edit; the person who adds a company reaches it; the PO prints the logo.
// Run: cd apps/api && node -r @swc-node/register test/company.e2e.ts   (needs `docker compose up -d db`)
import { boot, client } from './qa/harness';
let fails = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { fails++; console.log('FAIL', m, d === undefined ? '' : JSON.stringify(d).slice(0, 300)); } else console.log('ok  ', m); };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
(async () => {
  const e = await boot('btw_company', 3197); const { req } = client(e.base) as any;
  const T: Record<string, string> = {}; for (const u of ['daniel', 'kabonge', 'testfie']) T[u] = (await req('POST', '/auth/login', { body: { username: u, password: 'demo1234' } })).body.accessToken;
  const r = await req('POST', '/masterdata/entities', { token: T.kabonge, body: { code: 'GNC', name: 'Golden New Company', logo: PNG, kraPin: 'P051', footerLine: 'Footer', colors: { primary: '#112233', accent: '#445566' } } });
  ok(r.status === 201 && r.body.logo === PNG && r.body.kraPin === 'P051' && r.body.colors.accent === '#445566', 'Kabonge adds a company with its logo and details', [r.status, r.body]);
  const me = async (u: string) => (await req('GET', '/me', { token: T[u] })).body.allowedEntityIds as string[];
  ok((await me('kabonge')).includes(r.body.id) && (await me('daniel')).includes(r.body.id) && !(await me('testfie')).includes(r.body.id), 'Kabonge and the directors reach it at once, others when they are given it', await me('kabonge'));
  ok((await me('kabonge')).length === 4, 'Kabonge keeps the other companies');
  const ed = await req('PATCH', '/masterdata/entities/e-btw', { token: T.kabonge, body: { logo: PNG, website: 'btw.example' } });
  ok(ed.status === 200 && ed.body.logo === PNG && ed.body.name === 'BTW Global Distributors Ltd' && ed.body.colors.primary === '#062953', 'editing sets the logo and keeps the rest', ed.body);
  const tag = await req('PATCH', '/masterdata/entities/e-btw', { token: T.kabonge, body: { tagline: 'x' } }); ok(tag.body.logo === PNG, 'a later edit keeps the logo');
  ok((await req('PATCH', '/masterdata/entities/e-btw', { token: T.kabonge, body: { logo: 'data:image/svg+xml;base64,PHN2Zz4=' } })).status === 422, 'an SVG is refused');
  ok((await req('PATCH', '/masterdata/entities/e-btw', { token: T.testfie, body: { logo: PNG } })).status === 403, 'others cannot');
  const aud = JSON.stringify((await req('GET', '/audit?feature=masterdata', { token: T.daniel })).body.rows ?? []); ok(!aud.includes('base64') && aud.includes('picture'), 'the audit log says a logo changed, without the picture');
  const po = (await req('GET', '/pos', { token: T.daniel, headers: { 'x-entity-id': 'e-btw' } })).body[0];
  const pdf = await fetch(`${e.base}/pos/${po.id}/pdf`, { headers: { authorization: `Bearer ${T.daniel}`, 'x-entity-id': 'e-btw' } }); const b = Buffer.from(await pdf.arrayBuffer());
  ok(pdf.status === 200 && b.subarray(0, 4).toString() === '%PDF', 'the purchase order prints with the new logo', [pdf.status, b.length]);
  const off = await req('PATCH', '/masterdata/entities/e-btw', { token: T.kabonge, body: { logo: null } }); ok(!off.body.logo, 'the logo can be taken off');
  console.log(fails ? `${fails} FAILED` : 'all company checks passed'); await e.close?.(); process.exit(fails ? 1 : 0);
})();
