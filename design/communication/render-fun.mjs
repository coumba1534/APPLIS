// Posts plus légers (fun.html) : node render-fun.mjs "$PWD"  (logo.png à côté)
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
const dir = process.argv[2];
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 2000 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('file://' + dir + '/fun.html'); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(1500);
const names = { f2fc: 'fun-2-groupe-soeurs-carre', f2fs: 'fun-2-groupe-soeurs-statut', f2mc: 'fun-2-groupe-freres-carre', f2ms: 'fun-2-groupe-freres-statut', f6fc: 'fun-6-duo-soeurs-carre', f6fs: 'fun-6-duo-soeurs-statut', f6mc: 'fun-6-duo-freres-carre', f6ms: 'fun-6-duo-freres-statut', f1c: 'fun-1-lundi-carre', f1s: 'fun-1-lundi-statut', f3c: 'fun-3-page-carre', f3s: 'fun-3-page-statut', f4c: 'fun-4-ecran-carre', f4s: 'fun-4-ecran-statut', f5c: 'fun-5-2358-carre', f5s: 'fun-5-2358-statut' };
for (const [id, n] of Object.entries(names)) {
  const over = await p.locator('#' + id).evaluate((e) => [...e.querySelectorAll('*')].some((c) => { const r = c.getBoundingClientRect(), R = e.getBoundingClientRect(); return r.bottom > R.bottom + 1 || r.right > R.right + 1 || r.left < R.left - 1; }));
  await p.locator('#' + id).screenshot({ path: dir + '/' + n + '.png' }); console.log(n, over ? 'DÉBORDE' : 'ok');
}
await b.close();
