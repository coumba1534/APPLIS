// node pdf.mjs : fabrique les deux PDF à partir de out/*.html,
// et note la place de chaque case à cocher et de chaque ligne d'écriture (out/*-champs.json),
// que fields.py transforme ensuite en vrais champs du PDF.
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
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
  const fields = await p.evaluate(() => [...document.querySelectorAll('section.pg')].map(s => {
    const r = s.getBoundingClientRect(); const out = [];
    const rect = q => [q.left - r.left, q.top - r.top, q.width, q.height].map(v => Math.round(v * 10) / 10);
    s.querySelectorAll('*').forEach(e => {
      if (e.closest('nav')) return;
      const q = e.getBoundingClientRect(); if (!q.width) return;
      const c = getComputedStyle(e); const text = (e.textContent || '').trim();
      const bw = k => parseFloat(c['border' + k + 'Width']) || 0;
      const col = c.borderTopColor;
      if (e.dataset.cb) return out.push({ k: e.dataset.cb === 'drop' ? 'drop' : 'round', r: rect(q), col });
      if (e.dataset.line) { const b = q.bottom; return out.push({ k: 'text', r: rect({ left: q.left, top: b - 20, width: q.width, height: 20 }) }); }
      if (text || e.children.length) return;
      const all = bw('Top') > 0 && bw('Left') > 0 && bw('Right') > 0 && bw('Bottom') > 0;
      if (all && q.width <= 36 && Math.abs(q.width - q.height) < 2) {
        const round = parseFloat(c.borderTopLeftRadius) >= q.width / 2 - 1;
        return out.push({ k: round ? 'round' : 'box', r: rect(q), col });
      }
      if (!all && bw('Bottom') > 0 && bw('Top') === 0 && q.width >= 40 && q.height >= 16) out.push({ k: 'text', r: rect(q) });
    });
    return out;
  }));
  fs.writeFileSync(path.join(dir, 'out', name + '-champs.json'), JSON.stringify({ w, h: 1123, pages: fields }));
  console.log(name, 'cases', fields.flat().filter(f => f.k !== 'text').length, 'lignes', fields.flat().filter(f => f.k === 'text').length);
  await p.pdf({ path: path.join(dir, 'out', name + '-brut.pdf'), width: w + 'px', height: '1123px', printBackground: true, preferCSSPageSize: true });
  if (process.argv.includes('--shots'))
    for (const i of process.argv.slice(3).map(Number)) await p.locator('section.pg').nth(i - 1).screenshot({ path: `/tmp/claude-0/s/181019647804/scratchpad/planner/shot-${name}-${i}.png` });
}
await b.close();
