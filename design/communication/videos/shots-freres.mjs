// Visuel « entre frères » (statut) : même parcours que shots-groupe.mjs, groupe de frères. Pour le visuel seulement : émulateur Firebase lancé (jamais la vraie base).
import { browser, phone, base, iso, shot, tap, W } from './lib.mjs';
const who = (name) => ({ ...base, gender: 'm', name, khatam: null, done: [], sessions: {}, readDays: [] });
const btn = (p, t) => p.getByRole('button', { name: t, exact: true });
const tab = (p, t) => p.locator('nav.tabs button', { hasText: t }).click();
const A = await phone(who('Ibrahima'), { emu: true });
await tab(A, 'Groupe'); await W(900);

await btn(A, 'Créer un groupe').click(); await W(900);
await A.locator('input[type=text]').first().fill('Les frères du quartier'); await W(300);
await A.locator('input[type=text]').first().blur(); await W(300);
console.log('dates', await A.locator('input[type=date]').count());
await A.locator('input[type=date]').first().fill(iso(0)); await A.locator('input[type=date]').first().blur(); await W(400);
await A.evaluate(() => scrollTo(0, 0)); await W(300);

await btn(A, 'Créer le groupe').click(); await A.locator('.gr-ncode').waitFor({ timeout: 15000 }); await W(1200);

const code = (await A.locator('.gr-ncode').innerText()).trim();
console.log('code', code);
for (const n of ['Omar', 'Moussa', 'Youssouf']) {
  const P = await phone(who(n), { emu: true, dsf: 1 });
  await tab(P, 'Groupe'); await W(600); await btn(P, 'Rejoindre un groupe').click(); await W(600);
  await P.getByPlaceholder('Ex. K7M4QX').fill(code); await btn(P, 'Chercher le groupe').click();
  await btn(P, 'Demander à rejoindre').click(); await W(1500);
  await btn(A, 'Accepter').first().click(); await W(1500);
  await btn(P, 'Bismillah').waitFor({ timeout: 15000 }); await btn(P, 'Bismillah').click(); await W(1800);
    if (n !== 'Moussa') { await btn(P, 'Jour terminé').first().click(); await W(1500); }
  await P.context().close();
}
await btn(A, 'Jour terminé').first().click(); await W(2000);
await A.locator('nav.tabs button', { hasText: 'Lire' }).click(); await W(1200); await tab(A, 'Groupe'); await W(2000);
await A.evaluate(() => scrollTo(0, 0)); await W(500);
await shot(A, 'freres-vue');
await A.evaluate(() => { const m = [...document.querySelectorAll('main *')].filter((e) => e.children.length === 0 && e.textContent.trim() === 'Omar')[0]; const c = m?.closest('.card') || m; c?.scrollIntoView({ block: 'start' }); scrollBy(0, -80); }); await W(600);
await shot(A, 'freres-membres');

function writeCode(c) { import('fs').then((fs) => fs.writeFileSync(new URL('./shots/code.js', import.meta.url).pathname, 'window.CODE = ' + JSON.stringify(c) + ';\n')); }
await W(300);
await browser.close();
