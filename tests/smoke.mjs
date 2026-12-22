// Vérifications automatiques avant chaque mise en ligne (18/12/2026, à sa demande).
// Lancé par GitHub (.github/workflows/pages.yml) après la construction : si une vérification échoue,
// rien n'est mis en ligne. En local : `npm run build && npm test`.
// Sans Firebase ni réseau extérieur : seulement l'appli construite (dossier dist), sur un iPhone 13 simulé.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { createRequire } from 'node:module';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const DIST = join(import.meta.dirname, '..', 'dist');
const ROOT = join(import.meta.dirname, '..');

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? '✓' : '✗'} ${name}${!ok && detail ? ` : ${detail}` : ''}`);
  if (!ok) failed++;
};

// 1. Le texte du Coran et les repères (jamais modifiés par erreur)
{
  const hafs = JSON.parse(readFileSync(join(ROOT, 'public/data/ar-hafs.json'), 'utf8'));
  const ar = JSON.parse(readFileSync(join(ROOT, 'public/data/ar.json'), 'utf8'));
  const fr = JSON.parse(readFileSync(join(ROOT, 'public/data/fr.json'), 'utf8'));
  const meta = JSON.parse(readFileSync(join(ROOT, 'src/data/meta.json'), 'utf8'));
  const count = (t) => t.reduce((n, s) => n + s.length, 0);
  check('Coran : 114 sourates, 6236 versets (Médine)', hafs.length === 114 && count(hafs) === 6236);
  check('Coran : même nombre de versets (Classique, traduction)', count(ar) === 6236 && count(fr) === 6236);
  // Mots seulement : les signes seuls (۞ début de hizb, signes de pause) ne comptent pas.
  const words = (v) => v.trim().split(/\s+/).filter((w) => !/^[\u06D6-\u06ED]+$/.test(w)).length;
  const diff = hafs.flatMap((s, i) => s.map((v, j) => (words(v) !== words(ar[i][j]) ? `${i + 1}:${j + 1}` : null))).filter(Boolean);
  check('Coran : mêmes mots dans les deux écritures', diff.length === 0, diff.slice(0, 5).join(', '));
  const lens = hafs.map((s) => s.length);
  const ref = (abs) => { let n = abs; for (let s = 0; s < 114; s++) { if (n <= lens[s]) return `${s + 1}:${n}`; n -= lens[s]; } return '?'; };
  check('Juz : 30 débuts', meta.J.length === 31);
  check('Juz 4 au 3:93, juz 11 au 9:93 (comme le mushaf papier)', ref(meta.J[3]) === '3:93' && ref(meta.J[10]) === '9:93', `${ref(meta.J[3])}, ${ref(meta.J[10])}`);
  const config = JSON.parse(readFileSync(join(ROOT, 'public/config.json'), 'utf8'));
  check('config.json lisible', typeof config === 'object' && config !== null);
}

// 2. La construction
{
  const sw = readFileSync(join(DIST, 'sw.js'), 'utf8');
  check('Service worker : liste des fichiers hors connexion remplie', !sw.includes('self.__ASSETS__ = [];'));
  check('version.txt présent', existsSync(join(DIST, 'version.txt')));
}

// 3. L'appli dans un iPhone simulé
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain' };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  try { const body = await readFile(join(DIST, p)); res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, r));
const URL_ = `http://localhost:${server.address().port}/`;

const today = new Date().toISOString().slice(0, 10);
const addD = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const state = { version: 2, onboarded: true, name: 'Awa', gender: 'f', theme: 'light', programmeId: 'p1', accountEmail: 'test@exemple.fr', history: [], readDays: [], khatam: { id: 'k1', kind: 'custom', name: 'Khatm', days: 60, start: addD(today, -5) }, done: [1, 2, 3], sessions: {}, catchPlan: null };

const browser = await chromium.launch();
async function phone({ seed, browserMode = true } = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  // Pas de réseau extérieur (polices Google, Firebase…) : l'appli doit marcher sans.
  await ctx.route((u) => !u.href.startsWith(URL_), (r) => r.abort());
  await ctx.addInitScript(([st, nav]) => {
    if (sessionStorage.getItem('init')) return; sessionStorage.setItem('init', '1');
    if (nav) localStorage.setItem('khatm-navigateur', '1');
    localStorage.setItem('khatm-rappels-plus-tard', String(Date.now()));
    if (st) localStorage.setItem('khatam-entre-soeurs', JSON.stringify(st));
  }, [seed ?? null, browserMode]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, errors };
}

try {
  // Page d'installation (navigateur sans appli installée)
  {
    const { ctx, page, errors } = await phone({ browserMode: false });
    await page.goto(URL_);
    check("Page d'installation affichée dans Safari", await page.getByText('Installer Khatm', { exact: false }).first().isVisible({ timeout: 8000 }).catch(() => false));
    check("Page d'installation : aucune erreur", errors.length === 0, errors[0]);
    await ctx.close();
  }

  // Première ouverture : l'accueil
  {
    const { ctx, page, errors } = await phone();
    await page.goto(URL_);
    check('Accueil : bouton « Commencer »', await page.getByRole('button', { name: 'Commencer' }).isVisible({ timeout: 8000 }).catch(() => false));
    check('Accueil : aucune erreur', errors.length === 0, errors[0]);
    await ctx.close();
  }

  // Appli en cours d'utilisation : les 4 onglets et les réglages
  {
    const { ctx, page, errors } = await phone({ seed: state });
    await page.goto(URL_);
    const tabs = page.locator('nav.tabs');
    check('Aujourd\'hui : salam et part du jour', await page.getByText('Assalamou alayki, Awa').isVisible({ timeout: 8000 }).catch(() => false)
      && await page.locator('.dc').first().isVisible().catch(() => false));

    await tabs.getByRole('button', { name: 'Lire' }).click();
    // Le texte arabe d'un verset (la machine de GitHub est plus lente : jusqu'à 30 s).
    const shown = await page.waitForFunction(() => (document.querySelector('main')?.textContent.match(/[\u0621-\u064A]/g) || []).length > 300, null, { timeout: 30000 }).then(() => true, () => false);
    check('Lire : le texte du Coran s\'affiche', shown, shown ? '' : (await page.locator('main').innerText().catch(() => '')).slice(0, 200));

    await tabs.getByRole('button', { name: 'Programme' }).click();
    check('Programme : « Mon khatm »', await page.getByText('Mon khatm').first().isVisible({ timeout: 5000 }).catch(() => false));

    await tabs.getByRole('button', { name: 'Groupe' }).click();
    check('Groupe : « Créer un groupe »', await page.getByText('Créer un groupe').first().isVisible({ timeout: 5000 }).catch(() => false));

    await page.getByRole('button', { name: 'Réglages' }).click();
    check('Réglages : la page s\'ouvre', await page.locator('.st').first().isVisible({ timeout: 5000 }).catch(() => false));
    check('Réglages : « Signaler un problème » est là', await page.getByRole('button', { name: /Signaler un problème/ }).isVisible().catch(() => false));

    check('Onglets et réglages : aucune erreur', errors.length === 0, errors[0]);

    // Hors connexion : l'appli se rouvre
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForTimeout(1500);
    await ctx.setOffline(true);
    await page.reload().catch(() => {});
    check('Hors connexion : l\'appli se rouvre', await page.locator('nav.tabs').isVisible({ timeout: 8000 }).catch(() => false));
    await ctx.close();
  }

  // Minuit passe, l'appli restée ouverte : Aujourd'hui passe au jour suivant (revue du 22/12/2026).
  {
    const { ctx, page, errors } = await phone({ seed: { ...state, khatam: { ...state.khatam, start: '2026-12-10' }, done: Array.from({ length: 13 }, (_, i) => i + 1) } });
    await page.clock.install({ time: new Date('2026-12-22T23:58:00') });
    await page.goto(URL_);
    await page.clock.runFor(5000);
    const before = (await page.locator('main').innerText().catch(() => '')).includes('Votre part du jour est lue');
    await page.clock.runFor(7 * 60 * 1000);
    const after = await page.locator('main').innerText().catch(() => '');
    check('Minuit : Aujourd\'hui passe au jour suivant', before && /JOUR 14 SUR 60/i.test(after), after.slice(0, 80));
    check('Minuit : aucune erreur', errors.length === 0, errors[0]);
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

console.log(failed ? `\n${failed} vérification(s) en échec : rien n'est mis en ligne.` : '\nTout est bon.');
process.exit(failed ? 1 : 0);
