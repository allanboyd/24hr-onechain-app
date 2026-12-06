// V3-42: the phone app loads its images as files (not inlined); none may fail.
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://localhost:5276/';
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 } });
const bad = []; p.on('requestfailed', (r) => bad.push(r.url())); p.on('response', (r) => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url()); });
await p.goto(url); await p.waitForTimeout(2500);
const imgs = await p.$$eval('img', (xs) => xs.map((i) => [i.src.split('/').pop(), i.naturalWidth]));
await p.screenshot({ path: process.argv[3] ?? '/tmp/field.png' }); await b.close();
console.log('images', JSON.stringify(imgs)); console.log(bad.length ? 'FAILED ' + bad.join(' | ') : 'no failed requests');
