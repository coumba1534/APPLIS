import { chromium, devices } from 'playwright';
const URL = 'http://localhost:4192/APPLIS/';
const OUT = process.cwd() + '/shots/';
const b = await chromium.launch();
const iso = (d) => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
const range = (a, z) => Array.from({ length: z - a + 1 }, (_, i) => a + i);
const W = (ms) => new Promise((r) => setTimeout(r, ms));
async function ctxFor(state, extra = {}) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 3, locale: 'fr-FR', timezoneId: 'Africa/Dakar' });
  await ctx.addInitScript(([s, ex]) => { if (!localStorage.getItem('khatam-entre-soeurs')) {
    localStorage.setItem('khatm-navigateur', '1');
    for (const [k, v] of Object.entries(ex)) localStorage.setItem(k, v);
    if (s) localStorage.setItem('khatam-entre-soeurs', JSON.stringify(s)); } }, [state, extra]);
  const p = await ctx.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message)); return p;
}
const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' }).then(() => console.log('✓', n));
const base = { version: 2, onboarded: true, name: 'Aïcha', gender: 'f', backupNoted: true, genderAsked: true, catchPlan: null };
const days11 = Array.from({ length: 11 }, (_, i) => iso(-11 + i));

// --- Personnel : jour 12 d'un khatm de 2 mois, mode Page ---
{
  const p = await ctxFor({ ...base, khatam: { id: 'k1', kind: 'personal', name: 'Khatm de 2 mois', start: iso(-11), days: 60 }, done: range(1, 11), sessions: {}, readDays: days11, reader: { layout: 'page', script: 'medine', size: 30, french: false, paper: true } });
  await p.goto(URL); await W(500); await shot(p, 'splash');
  await W(3800); await shot(p, 'today');
  await p.locator('.read-btn').first().click(); await W(3600); await shot(p, 'reader-1');
  await p.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Suivante')).click()); await W(1500); await shot(p, 'reader-2');
  await p.locator('nav button', { hasText: "Aujourd'hui" }).click(); await W(1500);
  await p.locator('.sess.next input').click(); await W(500); await shot(p, 'today-checked');
  await p.context().close();
}
// --- Install : page d'installation ---
{
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 3, locale: 'fr-FR', timezoneId: 'Africa/Dakar' });
  const p = await ctx.newPage(); await p.goto(URL); await W(2500); await shot(p, 'install-1');
  await p.evaluate(() => document.getElementById('installer').scrollIntoView()); await W(800); await shot(p, 'install-2');
  await ctx.close();
}
await b.close();
