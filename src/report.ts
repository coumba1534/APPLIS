// « Signaler un problème » (21/12/2026, à sa demande) : le message part dans Firestore (`reports`),
// lu par l'équipe dans la console Firebase. Avec le texte : version de l'appli, téléphone, écran ouvert,
// prénom, e-mail du compte (pour pouvoir répondre) et un court résumé de l'état de l'appli (sans le texte lu).
import { fb } from './group';
import { getState, currentDay, isPaused } from './store';
import { BUILD } from './update';
import { isStandalone } from './device';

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
    await fs.addDoc(fs.collection(db, 'reports'), {
      uid, name: (s.name || '').slice(0, 60), email: (s.accountEmail || '').slice(0, 200),
      text: text.trim().slice(0, 3000), version: BUILD, device: navigator.userAgent.slice(0, 400),
      screen: document.documentElement.dataset.tab || '', info: summary(), at: fs.serverTimestamp(),
    });
  })();
  const timeout = new Promise<never>((_, no) => setTimeout(() => no(new Error('offline')), 15000));
  await Promise.race([send, timeout]);
}
