// « Signaler un problème » (21/12/2026, à sa demande) : le message part dans Firestore (`reports`),
// lu par l'équipe dans la console Firebase. Avec le texte : version de l'appli, téléphone, écran ouvert,
// prénom, e-mail du compte (pour pouvoir répondre) et un court résumé de l'état de l'appli (sans le texte lu).
import { fb } from './group';
import { getState, currentDay, isPaused } from './store';
import { BUILD } from './update';
import { isStandalone } from './device';
import { PUSH_URL } from './push';

// Un e-mail à l'équipe pour chaque signalement, rapports automatiques compris (30/12/2026, à sa demande :
// « tout, à chaque fois »). Envoyé par le programme des notifications (push/worker.js, /report), sans attendre ;
// s'il échoue, le signalement reste dans Firestore (`reports`).
async function mailReport(id: string, doc: Record<string, string>) {
  try {
    const { auth } = await fb();
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    await fetch(PUSH_URL + '/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, id, ...doc }) });
  } catch { /* jamais bloquant */ }
}

/** Résumé de l'état utile pour comprendre un problème (pas de données personnelles en plus du prénom et de l'e-mail). */
function summary() {
  const s = getState();
  const k = s.khatam;
  const g = (x: typeof s.group) => x ? { id: x.id, purpose: x.purpose, share: !!x.share, start: x.khatam.start, days: x.khatam.days, done: x.done.length, members: x.memberCount ?? null } : null;
  return JSON.stringify({
    khatm: k ? { days: k.days, start: k.start, day: currentDay(s, 'personal'), done: s.done.length, paused: isPaused(s), finished: !!k.finishedOn, ext: (k as { ext?: unknown[] }).ext?.length ?? 0 } : null,
    ramadan: s.ramadan ? { day: currentDay(s, 'ramadan'), done: s.ramadan.done.length } : null,
    group: g(s.group), sgroup: g(s.sgroup), rgroup: g(s.rgroup),
    theme: s.theme ?? 'auto', online: navigator.onLine, installed: isStandalone(),
    size: `${window.innerWidth}x${window.innerHeight}`, date: new Date().toString(),
  }).slice(0, 6000);
}

/** Envoie le signalement. Rejette avec 'offline' sans réseau (un envoi Firestore hors connexion attendrait sans fin). */
export async function sendReport(text: string): Promise<void> {
  if (!navigator.onLine) throw new Error('offline');
  const s = getState();
  const send = (async () => {
    const { db, fs, uid } = await fb();
    const doc = {
      uid, name: (s.name || '').slice(0, 60), email: (s.accountEmail || '').slice(0, 200),
      text: text.trim().slice(0, 3000), version: BUILD, device: navigator.userAgent.slice(0, 400),
      screen: document.documentElement.dataset.tab || '', info: summary(),
    };
    const ref = await fs.addDoc(fs.collection(db, 'reports'), { ...doc, at: fs.serverTimestamp() });
    void mailReport(ref.id, doc);
  })();
  const timeout = new Promise<never>((_, no) => setTimeout(() => no(new Error('offline')), 15000));
  await Promise.race([send, timeout]);
}

// Refus du serveur signalés tout seuls (29/12/2026, à sa demande) : une sœur avait vu « vérifiez la connexion »
// alors que la règle de sécurité refusait l'action ; personne ne l'aurait su sans elle. Désormais, un refus qui
// n'est pas un problème de réseau envoie une note technique dans `reports` (action, code, message d'erreur,
// mêmes infos qu'un signalement), au plus une fois par jour pour une même action et un même code.
export const NET_MSG = 'Impossible pour le moment : vérifiez la connexion.';
export const REFUSED_MSG = "Cette action n'a pas pu se faire. L'équipe est prévenue : réessayez un peu plus tard.";
const NET = /network|fetch|load|offline|timeout|unavailable|connexion/i;

/** Vrai si l'erreur vient du réseau (rien à signaler). Les erreurs « maison » de l'appli (Error sans code) aussi. */
function networkish(e: unknown) {
  const code = (e as { code?: string })?.code || '';
  const msg = String((e as Error)?.message ?? e ?? '');
  if (!navigator.onLine || code === 'unavailable' || code === 'deadline-exceeded' || code === 'cancelled') return true;
  if (!code && (e as Error)?.name === 'Error') return true;
  return !code && NET.test(msg);
}

/** Note automatique d'un refus (sans attendre, sans jamais gêner l'écran). */
export function autoReport(action: string, e: unknown) {
  try {
    const code = (e as { code?: string })?.code || (e as Error)?.name || 'erreur';
    const msg = String((e as Error)?.message ?? e ?? '').slice(0, 400);
    const key = `khatm-auto-${action}-${code}`.slice(0, 120);
    const day = new Date().toDateString();
    if (localStorage.getItem(key) === day) return;
    localStorage.setItem(key, day);
    void sendReport(`[Rapport automatique] ${action} · ${code} · ${msg}`).catch(() => { localStorage.removeItem(key); });
  } catch { /* jamais bloquant */ }
}

/** Message à afficher après un échec ; signale tout seul ce qui n'est pas un problème de réseau. */
export function failMsg(e: unknown, action: string, net = NET_MSG): string {
  if (networkish(e)) return net;
  autoReport(action, e);
  return REFUSED_MSG;
}
