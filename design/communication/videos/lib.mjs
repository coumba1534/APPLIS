// Outils communs aux captures des vidéos (22/12/2026) : iPhone 13, réglages à distance sans mode test,
// positions des touches enregistrées dans shots/taps.js (lues par compose.html).
import { chromium, devices } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
export const URL = 'http://localhost:4192/APPLIS/';
export const OUT = new globalThis.URL('./shots/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
export const iso = (d) => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
export const range = (a, z) => Array.from({ length: z - a + 1 }, (_, i) => a + i);
export const W = (ms) => new Promise((r) => setTimeout(r, ms));
export const browser = await chromium.launch({ args: ['--lang=fr-FR'], env: { ...process.env, LANG: 'fr_FR.UTF-8', LANGUAGE: 'fr', LC_ALL: 'fr_FR.UTF-8' } });
const CONFIG = (start = '2027-02-08') => ({ ramadan: { start, days: null, name: 'Ramadan 1448', showDaysBefore: 10, enabled: null }, testMode: false });
/** Un téléphone. state : données de l'appli (null = première ouverture). opt : { ramadanStart, emu, dsf, clock } */
export async function phone(state, opt = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: opt.dsf ?? 3, locale: 'fr-FR', timezoneId: 'Africa/Dakar' });
  await ctx.route('**/config.json*', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify(CONFIG(opt.ramadanStart)) }));
  await ctx.route('**/khatm-push**', (r) => r.fulfill({ contentType: 'application/json', body: '{"ok":true}' }));
  await ctx.addInitScript(([s, emu, install]) => {
    if (sessionStorage.getItem('kit-init')) return; sessionStorage.setItem('kit-init', '1');
    if (!install) localStorage.setItem('khatm-navigateur', '1');
    if (emu) localStorage.setItem('khatm-emulateur', '1');
    if (s) localStorage.setItem('khatam-entre-soeurs', JSON.stringify(s));
  }, [state, !!opt.emu, !!opt.install]);
  const p = await ctx.newPage(); p.on('pageerror', (e) => console.log('ERR', e.message));
  if (opt.clock) await p.clock.install({ time: new Date(opt.clock) });
  await p.goto(URL);
  if (opt.clock) await p.clock.runFor(opt.wait ?? 4300); else await W(opt.wait ?? 4300);
  return p;
}
export const base = { version: 2, onboarded: true, name: 'Aïcha', gender: 'f', theme: 'light', accountEmail: 'aicha@exemple.fr', backupNoted: true, genderAsked: true,
  catchPlan: null, focusHintSeen: true, gestureHintSeen: true, history: [], reminders: { sessions: true, lateEvening: true } };
export const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' }).then(() => console.log('✓', n));
// Positions des touches (centre de l'élément, en points de l'écran 390 × 664).
const TF = OUT + 'taps.json';
const taps = existsSync(TF) ? JSON.parse(readFileSync(TF, 'utf8')) : {};
export async function tap(name, loc) {
  const r = await loc.first().boundingBox();
  if (!r) throw new Error('touche introuvable : ' + name);
  taps[name] = [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
  writeFileSync(TF, JSON.stringify(taps, null, 1));
  writeFileSync(OUT + 'taps.js', 'window.TAPS = ' + JSON.stringify(taps) + ';\n');
}
