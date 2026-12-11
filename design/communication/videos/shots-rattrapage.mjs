// Vidéo « rattrapage sur plusieurs jours » : captures de la vraie appli (date fixée, 4 jours de retard).
import { chromium, devices } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const URL = 'http://localhost:4192/APPLIS/';
const OUT = process.cwd() + '/shots/';
const b = await chromium.launch({ args: ['--lang=fr-FR', '--accept-lang=fr-FR'], env: { ...process.env, LANG: 'fr_FR.UTF-8', LANGUAGE: 'fr' } });
const state = { version: 2, onboarded: true, name: 'Aïcha', gender: 'f', backupCode: 'K', backupNoted: true, focusHintSeen: true, programmeId: 'p1',
  khatam: { id: 'k1', kind: 'custom', name: 'Khatm de 2 mois', start: '2026-11-23', days: 57 }, done: Array.from({ length: 14 }, (_, i) => i + 1),
  sessions: {}, readDays: [], history: [], reminders: { sessions: true, lateEvening: true } };
async function open(st, date) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 3, locale: 'fr-FR', timezoneId: 'Africa/Dakar' });
  const p = await ctx.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.clock.install({ time: new Date(date) });
  await p.addInitScript((st) => { if (sessionStorage.getItem('i')) return; sessionStorage.setItem('i', '1'); localStorage.setItem('khatm-navigateur', '1'); localStorage.setItem('khatam-entre-soeurs', JSON.stringify(st)); }, st);
  await p.goto(URL); await p.clock.runFor(4500);
  return p;
}
const box = async (p, loc) => { const r = await loc.boundingBox(); return r ? [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)] : null; };
const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' }).then(() => console.log('✓', n));

let p = await open(state, '2026-12-11T09:00:00');
await p.evaluate(() => scrollTo(0, 0)); await p.clock.runFor(400);
console.log('tap 3 jours', await box(p, p.locator('.catchup .choice', { hasText: 'sur 3 jours' })));
await shot(p, 'rat-1-choix');
await p.locator('.catchup .choice', { hasText: 'sur 3 jours' }).click(); await p.clock.runFor(3500);
await p.evaluate(() => scrollTo(0, 0)); await p.clock.runFor(400);
await shot(p, 'rat-2-plan');
await p.locator('.sessions').first().evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.evaluate(() => scrollBy(0, -70)); await p.clock.runFor(400);
await p.locator('button.link', { hasText: /Voir les/ }).click().catch(() => {}); await p.clock.runFor(300);
const st = await p.evaluate(() => JSON.parse(localStorage.getItem('khatam-entre-soeurs')));
await p.locator('.sessions li', { hasText: 'demain' }).first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await p.clock.runFor(400);
await shot(p, 'rat-3-seances');
await p.context().close();
// Le lendemain : un jour plus léger (rien lu), le reste passe aux jours suivants.
p = await open(st, '2026-12-12T09:00:00');
await p.evaluate(() => scrollTo(0, 0)); await p.clock.runFor(400);
await shot(p, 'rat-4-lendemain');
console.log('tap Modifier', await box(p, p.locator('.catch-sum')));
await p.locator('.catch-sum').click(); await p.clock.runFor(400);
await shot(p, 'rat-5-modifier');
await b.close();
