// Vidéo « Ramadan » : vraie date du Ramadan dans les réglages à distance (l'appli affiche « Ramadan 1448 »).
import { browser, phone, base, iso, range, shot, tap, W } from './lib.mjs';
const K = (start) => ({ id: 'ramadan-1448', kind: 'ramadan', name: 'Ramadan 1448', start, days: 29, followsConfig: true });
const st = (start, done, welcomed) => ({ ...base, khatam: null, done: [], sessions: {}, readDays: [], ramadan: { khatam: K(start), done, sessions: {}, catchPlan: null, joinedOn: start, welcomed } });
// 1er jour : accueil du Ramadan
const R = '2027-02-08', day = (n) => { const d = new Date(R + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n - 1); return d.toISOString().slice(0, 10); };
let p = await phone(st(R, [], false), { ramadanStart: R, clock: day(1) + 'T08:00:00' });
await shot(p, 'ram-1-accueil'); await tap('ram-preparer', p.getByRole('button', { name: 'Préparer mon Ramadan' }));
await p.getByRole('button', { name: 'Préparer mon Ramadan' }).click(); await p.clock.runFor(900); await shot(p, 'ram-2-defi');
const visibleBtn = (label) => p.evaluate((label) => { const b = [...document.querySelectorAll('.rw button')].find((x) => { const r = x.getBoundingClientRect(); return x.textContent.includes(label) && r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1; }); if (b) { b.click(); return true; } return false; }, label);
for (let i = 0; i < 8; i++) { if (await visibleBtn('Bismillah, je commence')) break; await visibleBtn('Continuer'); await p.clock.runFor(900); }
await p.clock.runFor(500); await shot(p, 'ram-4-etoiles');
await p.context().close();
// Nuit 12 : la carte nuit et or
p = await phone(st(R, range(1, 11), true), { ramadanStart: R, clock: day(12) + 'T08:00:00' });
await p.evaluate(() => scrollTo(0, 0)); await p.clock.runFor(300); await shot(p, 'ram-6-nuit12');
await p.context().close();
// Dernière nuit : on termine → Machallah
p = await phone(st(R, range(1, 28), true), { ramadanStart: R, clock: day(29) + 'T21:00:00' });
await p.getByRole('button', { name: 'Jour terminé' }).first().click(); await p.clock.runFor(2500); await shot(p, 'ram-7-machallah');
await browser.close();
