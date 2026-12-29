import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const dir = process.argv[2];
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 2000 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('file://' + dir + '/visuels.html'); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(1500);
const names = { s1: 'statut-1-promesse', s2: 'statut-2-part-du-jour', s3: 'statut-3-entre-soeurs', s3b: 'statut-3-entre-freres', s4: 'statut-4-ramadan', c1: 'carre-1-presentation', c2: 'carre-2-defi-avant-ramadan', c3: 'carre-3-oustaz', c1s: 'story-1-presentation', c2s: 'story-2-defi-avant-ramadan', c3s: 'story-3-oustaz', m0: 'story-0-message-lancement' };
for (const [id, n] of Object.entries(names)) { const over = await p.locator('#' + id).evaluate((e) => [...e.querySelectorAll('*')].some((c) => { if (c.closest('.stars')) return false; const r = c.getBoundingClientRect(), R = e.getBoundingClientRect(); return r.height && (r.bottom > R.bottom + 1 || r.right > R.right + 1 || r.left < R.left - 1); }));
  const unsafe = await p.locator('#' + id).evaluate((e) => e.classList.contains('tall') && [...e.children].some((c) => { if (c.classList.contains('stars')) return false; const r = c.getBoundingClientRect(), R = e.getBoundingClientRect(); return r.height && (r.top < R.top + 240 || r.bottom > R.bottom - 320); }));
  await p.locator('#' + id).screenshot({ path: dir + '/' + n + '.png' }); console.log(n, over ? 'DÉBORDE' : 'ok', unsafe ? 'HORS ZONE' : ''); }
await b.close();
