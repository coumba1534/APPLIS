// Mises à jour de l'appli (18/12/2026) : appliquées seules, à l'ouverture, sans fermer l'appli deux fois.
// - À l'ouverture (écran « Khatm al-Qur'an ») : si une version plus récente est en ligne, l'appli se recharge
//   pendant l'écran d'ouverture ; on arrive directement sur la nouvelle version.
// - Retour dans l'appli après 30 minutes ou plus : même chose (c'est une nouvelle ouverture pour elle).
// - Pendant l'utilisation : rien ne bouge, la mise à jour attend la prochaine ouverture.
// Seule une mise à jour qui demande de réinstaller (icône, nom) est signalée : voir `Reinstall.tsx`.
declare const __BUILD__: string;
export const BUILD = __BUILD__;

const LONG_AWAY = 30 * 60_000;

async function latest(): Promise<string | null> {
  try {
    const r = await fetch(`./version.txt?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const v = (await r.text()).trim();
    return /^[a-z0-9]{4,20}$/.test(v) ? v : null;
  } catch { return null; }
}

/** Recharge sur la nouvelle version (une seule fois par version, pour ne jamais tourner en boucle). */
function reloadTo(v: string) {
  const key = `khatm-maj-${v}`;
  try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { return; }
  const u = new URL(location.href);
  u.searchParams.set('maj', v); // adresse différente : le téléphone ne peut pas resservir l'ancienne page
  location.replace(u.toString());
}

/** La page affichée est la dernière version : le nouveau service worker (fichiers hors connexion) peut prendre la main. */
function activate(reg: ServiceWorkerRegistration) {
  reg.waiting?.postMessage('SKIP');
}

// Au-delà de ce délai après l'ouverture, on ne recharge plus (on pourrait être en train de toucher l'écran) :
// la mise à jour attend la prochaine ouverture.
const RELOAD_WINDOW = 4000;

async function check(reg: ServiceWorkerRegistration | null, since = Date.now()) {
  const v = await latest();
  if (!v) return;               // hors connexion : on garde la version du téléphone
  if (v !== BUILD) { if (Date.now() - since <= RELOAD_WINDOW) reloadTo(v); return; }
  if (reg) activate(reg);
}

export function startUpdates() {
  // Adresse propre après un rechargement de mise à jour.
  const u = new URL(location.href);
  if (u.searchParams.has('maj')) { u.searchParams.delete('maj'); history.replaceState(history.state, '', u.toString()); }
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;

  const openedAt = Date.now();
  let reg: ServiceWorkerRegistration | null = null;
  navigator.serviceWorker.register('./sw.js').then((r) => {
    reg = r;
    // Nouveau service worker installé pendant cette ouverture : si la page est déjà la dernière version, il prend la main.
    r.addEventListener('updatefound', () => {
      const w = r.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') void check(r, openedAt); });
    });
    void check(r, openedAt);
  }).catch(() => { /* service worker indisponible */ });

  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt >= LONG_AWAY) { void reg?.update().catch(() => {}); void check(reg); }
    hiddenAt = 0;
  });
}

