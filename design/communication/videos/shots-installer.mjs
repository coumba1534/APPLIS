// Vidéo « installer » : page d'installation (Safari, appli pas encore installée).
import { browser, phone, shot, W } from './lib.mjs';
const p = await phone(null, { install: true, wait: 2500 });
await shot(p, 'install-1');
await p.evaluate(() => document.getElementById('installer')?.scrollIntoView()); await W(800);
await shot(p, 'install-2');
await browser.close();
