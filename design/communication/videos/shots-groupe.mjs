import { chromium, devices } from 'playwright';
const URL = 'http://localhost:4192/APPLIS/';
const OUT = process.cwd() + '/shots/';
const b = await chromium.launch();
const iso = (d) => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
const W = (ms) => new Promise((r) => setTimeout(r, ms));
async function mk(name, dsf = 1) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: dsf, locale: 'fr-FR', timezoneId: 'Africa/Dakar' });
  await ctx.addInitScript((n) => { if (!localStorage.getItem('khatam-entre-soeurs')) { localStorage.setItem('khatm-emulateur', '1'); localStorage.setItem('khatm-navigateur', '1');
    localStorage.setItem('khatam-entre-soeurs', JSON.stringify({ version: 2, onboarded: true, name: n, gender: 'f', backupNoted: true, khatam: null, done: [], sessions: {}, catchPlan: null, readDays: [] })); } }, name);
  const p = await ctx.newPage(); p.on('pageerror', (e) => console.log(name, 'ERR', e.message));
  await p.goto(URL); await W(3800); return p;
}
const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' }).then(() => console.log('✓', n));
const tab = (p, t) => p.locator('nav button', { hasText: t }).click();
const click = async (p, txt, exact = false) => { await p.getByRole('button', { name: txt, exact }).first().click(); await W(700); };
const A = await mk('Aïcha', 3);
await tab(A, 'Groupe'); await W(800); await shot(A, 'groupe-accueil');
await click(A, 'Créer un groupe', true);
await A.locator('.card input[type=text]').last().fill('Les sœurs du quartier');
await A.locator('input[type=date]').fill(iso(0)); await W(400); await shot(A, 'groupe-creer');
await click(A, 'Créer le groupe', true); await W(2500); await shot(A, 'groupe-bienvenue');
await click(A, 'Bismillah'); await W(1800);
const code = (await A.locator('.invite-card .code').innerText()).trim();
for (const n of ['Mariam', 'Fatou', 'Khadija']) {
  const P = await mk(n);
  await tab(P, 'Groupe'); await click(P, 'Rejoindre un groupe', true);
  await P.locator('.card input[type=text]').last().fill(code); await click(P, 'Chercher le groupe'); await W(1200);
  await click(P, 'Demander à rejoindre'); await W(1200);
  await A.waitForSelector('.requests-card', { timeout: 15000 }); await click(A, 'Accepter'); await W(800);
  await P.waitForSelector('text=Bismillah', { timeout: 15000 }); await click(P, 'Bismillah'); await W(1600);
  if (n !== 'Fatou') { await tab(P, "Aujourd'hui"); await W(800); await P.getByRole('button', { name: 'Jour terminé' }).last().click(); await W(1500); }
}
await tab(A, "Aujourd'hui"); await W(800); await A.getByRole('button', { name: 'Jour terminé' }).last().click(); await W(1500);
await tab(A, 'Groupe'); await W(3000); await shot(A, 'groupe-vue');
await b.close();
