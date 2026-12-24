// node pdf.mjs : fabrique les deux PDF à partir de out/*.html
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath } from 'url';
import path from 'path';
const dir = path.dirname(fileURLToPath(import.meta.url));
const b = await chromium.launch();
for (const [name, w] of [['planner-imprimer', 794], ['planner-tablette', 890]]) {
  const p = await b.newPage({ viewport: { width: w, height: 1123 } });
  await p.goto('file://' + path.join(dir, 'out', name + '.html'), { waitUntil: 'networkidle' });
  await p.evaluate(() => document.fonts.ready);
  const over = await p.evaluate(() => [...document.querySelectorAll('section.pg')].map((s, i) => {
    const r = s.getBoundingClientRect(); const bad = [];
    s.querySelectorAll('*').forEach(e => { const q = e.getBoundingClientRect(); if (q.width && (q.bottom > r.bottom + 1 || q.right > r.right + 1)) bad.push(e.tagName + ':' + (e.textContent || '').slice(0, 30)); });
    return bad.length ? `p${i + 1}: ${bad.slice(0, 3).join(' | ')}` : null; }).filter(Boolean));
  console.log(name, over.length ? over : 'rien ne dépasse');
  await p.pdf({ path: path.join(dir, name + '.pdf'), width: w + 'px', height: '1123px', printBackground: true, preferCSSPageSize: true });
  if (process.argv.includes('--shots')) {
    const n = await p.locator('section.pg').count();
    for (const i of process.argv.slice(3).map(Number)) await p.locator('section.pg').nth(i - 1).screenshot({ path: `/tmp/claude-0/s/181019647804/scratchpad/planner/shot-${name}-${i}.png` });
  }
}
await b.close();
