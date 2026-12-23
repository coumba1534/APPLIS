// Vidéo « rattrapage sur plusieurs jours » : 4 jours de retard, date du téléphone fixée.
import { browser, phone, base, iso, range, shot, tap } from './lib.mjs';
const T1 = iso(0) + 'T09:00:00', T2 = iso(1) + 'T09:00:00';
const st = { ...base, programmeId: 'p1', khatam: { id: 'k1', kind: 'personal', name: 'Khatm de 2 mois', start: iso(-18), days: 60 }, done: range(1, 14), sessions: {}, readDays: [] };
let p = await phone(st, { clock: T1 });
const R = (ms) => p.clock.runFor(ms);
await p.evaluate(() => scrollTo(0, 0)); await R(400);
const three = p.locator('.dc-seg button', { hasText: 'Sur 3 jours' });
await shot(p, 'rat-1-choix'); await tap('rat-3jours', three);
await three.click(); await R(3000);
await p.evaluate(() => scrollTo(0, 0)); await R(400);
await shot(p, 'rat-2-plan');
await p.screenshot({ path: '/tmp/claude-0/s/181019647804/scratchpad/kit/r2full.png', fullPage: true });
const more = p.locator('.dc-more');
if (await more.count()) { await more.first().click(); await R(500); }
const dem = p.locator('main li, main .dc-sess, main [class*=sess]', { hasText: 'demain' }).first();
if (await dem.count()) { await dem.evaluate((e) => e.scrollIntoView({ block: 'center' })); await R(400); }
await shot(p, 'rat-3-seances');
const saved = await p.evaluate(() => localStorage.getItem('khatam-entre-soeurs'));
await p.context().close();
p = await phone(JSON.parse(saved), { clock: T2 });
await p.clock.runFor(400); await p.evaluate(() => scrollTo(0, 0)); await p.clock.runFor(400);
await shot(p, 'rat-4-lendemain');
const sum = p.locator('.catch-sum, button', { hasText: 'Modifier' }).first();
await tap('rat-modifier', sum);
await sum.click(); await p.clock.runFor(500);
await shot(p, 'rat-5-modifier');
await browser.close();
