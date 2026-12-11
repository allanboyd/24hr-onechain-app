// V3-52 (MD-1): a place pick fills city and country only when empty or filled by an earlier pick.
// Run: npx tsx apps/web/test/place-fill.test.ts
import { fillFromPlace } from '../src/lib/place-fill';

let fails = 0; const ok = (c: unknown, m: string, x?: unknown) => { console.log(`${c ? 'ok  ' : 'FAIL'} ${m}${!c && x !== undefined ? ' ' + JSON.stringify(x) : ''}`); if (!c) fails++; };
const none = { city: '', country: '' };

let r = fillFromPlace(none, none, { name: 'Busia', city: 'Busia', country: 'Uganda' });
ok(r.fields.city === 'Busia' && r.fields.country === 'Uganda', 'empty fields are filled', r);
ok(r.auto.city === 'Busia' && r.auto.country === 'Uganda', 'what was filled is remembered', r);

r = fillFromPlace(r.fields, r.auto, { name: 'Malaba', city: 'Malaba', country: 'Kenya' });
ok(r.fields.city === 'Malaba' && r.fields.country === 'Kenya', 'a second pick replaces what the first pick filled', r);

r = fillFromPlace({ city: 'Kampala', country: '' }, none, { name: 'Busia', city: 'Busia', country: 'Uganda' });
ok(r.fields.city === 'Kampala' && r.fields.country === 'Uganda', 'a typed city stays, the empty country is filled', r);

const first = fillFromPlace(none, none, { name: 'Busia', city: 'Busia', country: 'Uganda' });
r = fillFromPlace({ city: 'Busia town', country: 'Uganda' }, first.auto, { name: 'Malaba', city: 'Malaba', country: 'Kenya' });
ok(r.fields.city === 'Busia town' && r.fields.country === 'Kenya', 'a city changed by hand after a pick stays', r);

r = fillFromPlace(none, none, { name: 'Malaba border post', country: 'Kenya' });
ok(r.fields.city === 'Malaba border post', 'no city in the place: its name is used', r);

r = fillFromPlace({ city: 'Busia', country: 'Uganda' }, none, { name: 'Malaba', city: 'Malaba', country: 'Kenya' });
ok(r.fields.city === 'Busia' && r.fields.country === 'Uganda', 'an edited supplier keeps its saved city and country', r);

r = fillFromPlace(none, none, { name: '', city: '  ', country: undefined });
ok(r.fields.city === '' && r.fields.country === '', 'a pick without words fills nothing', r);

if (fails) { console.error(`${fails} failed`); process.exit(1); }
console.log('place-fill: all passed');
