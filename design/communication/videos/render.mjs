import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import { mkdirSync, rmSync } from 'fs';
import { execSync } from 'child_process';
const v = process.argv[2], FPS = 30, dir = process.cwd();
const frames = dir + '/frames-' + v; rmSync(frames, { recursive: true, force: true }); mkdirSync(frames);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto('file://' + dir + '/compose.html?v=' + v); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(1500);
const dur = await p.evaluate(() => window.DURATION); const n = Math.round(dur * FPS);
for (let f = 0; f < n; f++) {
  await p.evaluate((t) => window.render(t), f / FPS);
  if (f % 15 === 0) await p.waitForTimeout(30);
  await p.screenshot({ path: frames + '/f' + String(f).padStart(4, '0') + '.jpg', type: 'jpeg', quality: 90 });
}
await b.close();
execSync('ffmpeg -y -loglevel error -framerate ' + FPS + ' -i ' + frames + '/f%04d.jpg -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p -movflags +faststart ' + dir + '/khatm-' + v + '.mp4');
rmSync(frames, { recursive: true, force: true });
console.log(v, dur + ' s', n + ' images');
