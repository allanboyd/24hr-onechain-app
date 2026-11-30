// V3-36 (FX-7, FX-8): a company's logo and details.
import { LOGO_MAX, entityExtras, validateEntity } from '../src/static-data';
let failed = 0; const ok = (c: unknown, m: string, d?: unknown) => { if (!c) { failed++; console.log('FAIL', m, d ?? ''); } else console.log('ok  ', m); };
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const err = (o: object) => validateEntity({ code: 'GNC', name: 'Golden New Company', ...o }, []);
ok(err({ logo: PNG }).length === 0 && err({ logo: null }).length === 0, 'a picture, or none');
ok(/PNG, JPG or WebP/.test(err({ logo: 'data:image/svg+xml;base64,PHN2Zz4=' })[0]) && /PNG/.test(err({ logo: 'https://x.example/a.png' })[0]), 'no SVG, no outside address');
ok(/too large/.test(err({ logo: `data:image/png;base64,${'A'.repeat(LOGO_MAX)}` })[0]), 'not too large');
ok(/colours/.test(err({ colors: { primary: 'red', accent: '#123456' } })[0]) && err({ colors: { primary: '#112233', accent: '#445566' } }).length === 0, 'both colours');
const cur = { colors: { primary: '#062953', accent: '#FE7514', ink: '#B83A00' } };
ok(entityExtras({ colors: { primary: '#062953', accent: '#FE7514' } }, cur).colors.ink === '#B83A00', 'unchanged colours keep their text colour');
ok(entityExtras({ kraPin: ' ' }, cur).kraPin === 'to confirm' && entityExtras({ kraPin: 'P051' }, cur).kraPin === 'P051', 'an empty identifier stays to confirm');
console.log(failed ? `${failed} FAILED` : 'all company checks passed'); process.exit(failed ? 1 : 0);
