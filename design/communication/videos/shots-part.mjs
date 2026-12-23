// Vidéo « part du jour » (et écrans repris par « installer ») : jour 12 d'un khatm de 2 mois, mode Page.
import { browser, phone, base, iso, range, shot, tap, W } from './lib.mjs';
const st = { ...base, khatam: { id: 'k1', kind: 'personal', name: 'Khatm de 2 mois', start: iso(-11), days: 60 }, done: range(1, 11), sessions: {},
  readDays: range(1, 11).map((i) => iso(-12 + i)), reader: { layout: 'page', script: 'medine', size: 30, french: false } };
const p = await phone(st, { wait: 600 });
await shot(p, 'splash');
await W(3800); await p.evaluate(() => scrollTo(0, 0)); await W(300);
await shot(p, 'today'); await tap('today-lire', p.locator('.dc-cta'));
await p.locator('.dc-cta').click(); await W(3500);
await shot(p, 'reader-1');
const next = p.locator('.marr[aria-label="Page suivante"]');
await tap('reader-suivante', next);
await next.click(); await W(1500);
await shot(p, 'reader-2');
await p.locator('nav.tabs button', { hasText: "Aujourd'hui" }).click(); await W(1500);
await p.evaluate(() => scrollTo(0, 0)); await W(300);
const box = p.locator('main input[type=checkbox]').first();
await tap('today-coche', box);
await box.click(); await W(900);
await shot(p, 'today-checked');
await browser.close();
