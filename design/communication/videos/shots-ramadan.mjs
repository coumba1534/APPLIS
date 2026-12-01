import { chromium, devices } from 'playwright';
const URL = 'http://localhost:4192/APPLIS/';
const OUT = process.cwd() + '/shots/';
const b = await chromium.launch();
const iso = (d) => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
const range = (a, z) => Array.from({ length: z - a + 1 }, (_, i) => a + i);
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' }).then(() => console.log('✓', n));
async function mk(start, ram) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 3, locale: 'fr-FR', timezoneId: 'Africa/Dakar' });
  await ctx.addInitScript(([s, st]) => { if (!localStorage.getItem('khatam-entre-soeurs')) { localStorage.setItem('khatm-navigateur', '1'); localStorage.setItem('khatam-config', JSON.stringify({ ramadan: { start: st, days: null, name: 'Ramadan 1448', showDaysBefore: 10, enabled: null }, testMode: false })); localStorage.setItem('khatam-entre-soeurs', JSON.stringify(s)); } },
    [{ version: 2, onboarded: true, name: 'Aïcha', gender: 'f', backupNoted: true, khatam: null, done: [], sessions: {}, catchPlan: null, readDays: [], ramadan: ram }, start]);
  // Vraie date du Ramadan dans les réglages à distance (pas les outils de test) : l'appli affiche « Ramadan 1448 ».
  await ctx.route('**/config.json*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ ramadan: { start, days: null, name: 'Ramadan 1448', showDaysBefore: 10, enabled: null }, testMode: false }) }));
  const p = await ctx.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto(URL); await W(4000); return p;
}
const K = (start) => ({ id: 'ramadan-1448', kind: 'ramadan', name: 'Ramadan 1448', start, days: 29, followsConfig: true });
// Accueil du Ramadan, 1er jour
let p = await mk(iso(0), { khatam: K(iso(0)), done: [], sessions: {}, catchPlan: null, joinedOn: iso(0), welcomed: false });
await shot(p, 'ram-1-accueil');
await p.getByRole('button', { name: 'Préparer mon Ramadan' }).click(); await W(900); await shot(p, 'ram-2-defi');
const visibleBtn = (label) => p.evaluate((label) => { const b = [...document.querySelectorAll('.rw button')].find((x) => { const r = x.getBoundingClientRect(); return x.textContent.includes(label) && r.width > 0 && r.left >= 0 && r.right <= innerWidth + 1; }); if (b) { b.click(); return true; } return false; }, label);
for (let i = 0; i < 6; i++) { if (await visibleBtn('Bismillah, je commence')) { break; } await visibleBtn('Continuer'); await W(900); if (i === 1) await shot(p, 'ram-2b-rythme'); }
await W(500); await shot(p, 'ram-4-etoiles');
await W(3000); await shot(p, 'ram-5-carte');
await p.context().close();
// Jour 12 du Ramadan : la carte nuit et or avec la lune
p = await mk(iso(-11), { khatam: K(iso(-11)), done: range(1, 11), sessions: {}, catchPlan: null, joinedOn: iso(-11), welcomed: true });
await shot(p, 'ram-6-nuit12');
await p.context().close();
// Dernière nuit : on termine → écran Machallah
p = await mk(iso(-28), { khatam: K(iso(-28)), done: range(1, 28), sessions: {}, catchPlan: null, joinedOn: iso(-28), welcomed: true });
await p.getByRole('button', { name: 'Jour terminé' }).first().click(); await W(2500); await shot(p, 'ram-7-machallah');
await b.close();
