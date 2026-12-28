// Notifications même appli fermée : abonnement du téléphone et liste des prochains rappels,
// envoyés au programme Cloudflare (push/worker.js) qui les expédie à l'heure.
import { planGoal } from './data/catchup';
import { getState, subscribe as onStore, todayISO, addDays, daysBetween, getTrack, currentRamadanId, currentDay, livePause, UPTO_KEY , GROUPS_PAUSE_IN_RAMADAN } from './store';
import { pageOf, TOTAL_PAGES } from './data/quran';
import type { State, TrackId } from './store';
import { ramadanStart, ramadanEnd, ramadanVisible, ramadanName, RAMADAN_KHATAM_DAYS } from './config';
import { programmeOf, sessionsFor } from './data/programmes';
import { portion, juzTitle, pagesLabel } from './data/khatam';
import { timeFor } from './device';

export const PUSH_URL = 'https://khatm-push.khatm-app.workers.dev';
export const VAPID_PUBLIC = 'BGEH3Ui3kdZMYm91l3XUOmbaQjnKvw2Nz9Dgf74SUoVu8m-zZ9YC8Q-CsoIki5SZaF_uqlWOD3XcQUbtmi_8MgY';
const ID_KEY = 'khatm-push-id';
const ON_KEY = 'khatm-push-actif';
const DAYS_AHEAD = 14;

const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignoré */ } },
};

/** Identifiant anonyme de ce téléphone pour le programme d'envoi (aléatoire, sans lien avec la personne). */
function deviceId() {
  let id = ls.get(ID_KEY);
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, '0')).join('');
    ls.set(ID_KEY, id);
  }
  return id;
}

/** Vrai quand les notifications passent par le programme Cloudflare (l'appli n'envoie plus les siennes). */
export const pushActive = () => ls.get(ON_KEY) === '1';
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const post = (path: string, body: unknown) =>
  fetch(PUSH_URL + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then((r) => r.json()).catch(() => null);

const keyBytes = (b64: string) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4)), (c) => c.charCodeAt(0));

/** Abonne ce téléphone (notifications autorisées), puis envoie les prochains rappels. */
export async function enablePush(idToken?: string) {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription())
      ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) });
    const r = await post('/subscribe', { id: deviceId(), sub: sub.toJSON(), idToken });
    if (!r?.ok) return false;
    ls.set(ON_KEY, '1');
    lastSent = '';
    await sendSchedule();
    return true;
  } catch {
    return false;
  }
}

/** Relie ce téléphone à la connexion Firebase (pour recevoir les messages de groupe). */
export async function linkPushToAccount(idToken: string) {
  if (pushActive()) await enablePush(idToken);
}

/** Rappel de test envoyé par le programme d'envoi, tout de suite ou dans `delay` secondes. */
export async function testPush(delay = 0) {
  const r = await post('/test', { id: deviceId(), delay });
  return !!r?.ok;
}

/** Message de groupe à un autre membre (vérifié par le programme d'envoi). */
export async function pushGroupMessage(p: { idToken: string; target: string; type: 'request' | 'accepted' | 'refused' | 'removed' | 'passed' | 'taken' | 'complete' | 'unclaimed' | 'deleted' | 'launched' | 'org' | 'milestone' | 'start' | 'left'; groupId: string; from?: string; juz?: number[]; action?: string; count?: number }) {
  await post('/notify', p);
}

// ---- Les rappels des 14 prochains jours ----

type Item = { at: number; title: string; body: string; tag: string };

const atTime = (date: string, hhmm: string) => {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi).getTime();
};

/** Le khatm personnel est-il en pause ce jour-là (Ramadan) ? */
function personalPausedOn(s: State, date: string) {
  const pauses = [...(s.khatam?.pauses ?? []), ...(livePause(s) ? [livePause(s)!] : [])];
  // « Mettre en pause » : en pause jusqu'à ce qu'on reprenne.
  if (s.khatam?.pausedSince && date >= s.khatam.pausedSince) return true;
  return pauses.some((p) => p.from <= date && date <= p.to);
}

/** « jour 18 » ou « jours 18 à 20 ». */
const daysLabel = (a: number, b: number) => (a === b ? `jour ${a}` : `jours ${a} à ${b}`);

/**
 * Rappels des séances (et du soir) d'un suivi pour un jour donné.
 * En retard (ou période finie sans avoir tout lu), les rappels continuent chaque jour (10/12/2026) :
 * ils disent où reprendre, les jours en retard et la part du jour. Pour les jours à venir, on suppose
 * que rien n'a été lu entre-temps : la liste est renvoyée à chaque séance cochée.
 */
function dayItems(s: State, id: TrackId, date: string, day: number, items: Item[]) {
  const t = getTrack(s, id);
  if (!t || t.khatam.finishedOn || day < 1) return;
  const N = t.khatam.days;
  const over = day > N, cur = Math.min(day, N);
  const unread = (upTo: number) => Array.from({ length: Math.min(upTo, N) }, (_, i) => i + 1).filter((d) => !t.done.includes(d));
  // Jours à venir : « en retard » seulement si on l'est déjà aujourd'hui (une séance cochée sans réseau
  // ne peut pas mettre la liste à jour : mieux vaut ne pas annoncer un retard qui n'existe pas).
  const today = currentDay(s, id);
  const lateToday = unread(today > N ? N : today - 1).length > 0;
  const missed = date === todayISO() || lateToday ? unread(over ? N : cur - 1) : [];
  if (!missed.length && (over || t.done.includes(cur))) return;
  const prog = programmeOf(s, id);
  const prefix = id === 'ramadan' ? '🌙 ' : '';
  const p = portion(t.khatam, cur);
  const evening = id === 'ramadan' ? s.ramadan?.extras?.evening !== false : s.reminders.lateEvening;
  const eveningAt = atTime(date, id === 'ramadan' ? '22:30' : '21:00');

  // Khatm personnel arrivé à son terme sans être fini : une seule notification le lendemain de la fin,
  // puis plus rien tant qu'on n'a pas choisi (prolonger ou terminer ici, décidé le 10/12/2026).
  if (id === 'personal' && over) {
    const all = unread(N);
    if (day !== N + 1 || !all.length || !(date === todayISO() || lateToday)) return;
    const chk = new Set(t.sessions[all[0]] ?? []);
    const nextS = sessionsFor(prog, portion(t.khatam, all[0])).find((x) => !chk.has(x.index));
    const left = TOTAL_PAGES - (nextS?.pageFrom ?? pageOf(portion(t.khatam, all[0])[0])) + 1;
    items.push({ at: atTime(date, '09:00'), title: 'Votre khatm est arrivé à son terme', body: `Il vous reste ${left} page${left > 1 ? 's' : ''} : prolongez-le pour le terminer, ou terminez-le ici.`, tag: `${date}:${id}:terme` });
    return;
  }
  if (missed.length) {
    // Lecture toujours à la suite : on reprend dans le premier jour non lu, là où l'on s'est arrêté.
    const first = missed[0];
    const chk = new Set(t.sessions[first] ?? []);
    const nextS = sessionsFor(prog, portion(t.khatam, first)).find((x) => !chk.has(x.index));
    const upTo = t.sessions[UPTO_KEY]?.[0] ?? null;
    const page = nextS && upTo !== null && upTo >= nextS.a && upTo < nextS.b ? pageOf(upTo + 1) : nextS?.pageFrom ?? pageOf(portion(t.khatam, first)[0]);
    const n = missed.length;
    const late = `${n} jour${n > 1 ? 's' : ''} de retard`;
    const what = over
      ? `Il vous reste ${n > 1 ? `les ${daysLabel(missed[0], missed[n - 1])}` : `le ${daysLabel(missed[0], missed[0])}`} pour terminer votre khatm.`
      : `En retard : ${daysLabel(missed[0], missed[n - 1])}. Aujourd'hui : jour ${cur}.`;
    // Rattrapage étalé sur plusieurs jours : la part prévue ce jour-là.
    const goal = over ? null : planGoal(t.khatam, prog, t.catchPlan, date);
    const planLine = goal && t.catchPlan ? ` Rattrapage sur ${t.catchPlan.days} jours : aujourd'hui, jusqu'à la page ${goal.s.pageTo}.` : '';
    if (s.reminders.sessions) {
      for (const sess of sessionsFor(prog, p)) {
        items.push({ at: atTime(date, timeFor(prog.id, sess.index, sess.defaultTime)), title: `${prefix}${sess.label} · reprendre page ${page}`, body: `${what} Votre lecture reprend page ${page}, à la suite.${planLine} Bismillah !`, tag: `${date}:${id}:s${sess.index}` });
      }
    }
    if (evening) items.push({ at: eveningAt, title: `${prefix}Encore un peu de lecture ce soir`, body: goal ? `Rattrapage : reprenez page ${page}, jusqu'à la page ${goal.s.pageTo} aujourd'hui. Courage !` : `${late} : reprenez page ${page}, à la suite. Chaque page compte, courage !`, tag: `${date}:${id}:soir` });
    return;
  }
  const checked = new Set(t.sessions[cur] ?? []);
  if (s.reminders.sessions) {
    for (const sess of sessionsFor(prog, p)) {
      if (checked.has(sess.index)) continue;
      items.push({
        at: atTime(date, timeFor(prog.id, sess.index, sess.defaultTime)),
        title: `${prefix}${sess.label} · ${juzTitle(...p) ?? `Jour ${cur}`}`,
        body: `${sess.detail ? sess.detail + ', ' : ''}pages ${sess.pageFrom} à ${sess.pageTo} (${pagesLabel(sess.pages)}). Bismillah !`,
        tag: `${date}:${id}:s${sess.index}`,
      });
    }
  }
  if (evening) {
    items.push({ at: eveningAt, title: `${prefix}Jour ${cur} pas encore terminé`, body: 'Il reste encore un peu de temps ce soir, courage !', tag: `${date}:${id}:soir` });
  }
}

export function buildSchedule(s: State = getState()): Item[] {
  const items: Item[] = [];
  const today = todayISO();
  const rStart = ramadanStart(), rEnd = ramadanEnd();
  // Jour du khatm personnel pour chaque date : il n'avance pas les jours de pause.
  let pDay = s.khatam ? currentDay(s, 'personal') : 0;
  for (let i = 0; i < DAYS_AHEAD; i++) {
    const date = addDays(today, i);
    if (i > 0 && s.khatam && !personalPausedOn(s, date) && date >= s.khatam.start) pDay++;
    const inRamadan = date >= rStart && date <= addDays(rStart, RAMADAN_KHATAM_DAYS - 1);
    if (s.ramadan && inRamadan) dayItems(s, 'ramadan', date, daysBetween(s.ramadan.khatam.start, date) + 1, items);
    else if (s.khatam && !personalPausedOn(s, date)) dayItems(s, 'personal', date, pDay, items);
    // Groupe de lecture : pas de rappels tant qu'il n'y a pas 2 membres (il ne commence qu'avec la 2e personne).
    if (s.group && !(s.group.purpose === 'reading' && (s.group.memberCount ?? 2) < 2)) {
      const gDay = daysBetween(s.group.khatam.start, date) + 1;
      if (!GROUPS_PAUSE_IN_RAMADAN || !(date >= rStart && date <= rEnd)) dayItems(s, 'group', date, gDay, items);
    }
  }
  // Khatm partagé : rappels avant la fin, tant qu'il reste des juz à lire (7 jours avant, 3 jours avant, le dernier jour).
  const sh = s.sgroup?.share;
  if (sh?.deadline && sh.startedOn && !sh.completedOn && sh.unread.length) {
    const list = sh.unread.length > 1 ? `les juz ${sh.unread.slice(0, -1).join(', ')} et ${sh.unread[sh.unread.length - 1]}` : `le juz ${sh.unread[0]}`;
    const end = sh.deadline.split('-').reverse().join('/');
    for (const [date, last] of [[addDays(sh.deadline, -6), false], [addDays(sh.deadline, -2), false], [sh.deadline, true]] as [string, boolean][]) {
      if (date < today || date <= sh.startedOn || (date >= rStart && date <= rEnd)) continue;
      items.push({
        at: atTime(date, '10:00'), title: `${s.sgroup!.name} · ${last ? 'dernier jour' : 'vos juz'}`,
        body: last ? `Dernier jour du khatm partagé : il vous reste ${list}. Courage !` : `Il vous reste ${list} à lire, avant le ${end}.`,
        tag: `partage:${s.sgroup!.id}:${sh.round}:${date}`,
      });
    }
  }
  // Khatm mis en pause : un seul message doux, 7 jours après (décidé le 10/12/2026).
  if (s.khatam?.pausedSince) {
    const at = addDays(s.khatam.pausedSince, 7);
    if (at >= today) items.push({ at: atTime(at, '10:00'), title: 'Votre khatm vous attend', body: 'Reprenez quand vous le souhaitez, là où vous en étiez : touchez « Reprendre mon khatm » sur Aujourd\'hui.', tag: `pause:${s.khatam.pausedSince}` });
  }
  // Ramadan : annonce, ouverture, veille des 10 dernières nuits.
  const rid = currentRamadanId();
  const doneThisYear = s.history.some((h) => h.id === rid);
  const announce = addDays(rStart, -10);
  if (!s.ramadan && !doneThisYear && announce >= today && ramadanVisible(announce)) {
    items.push({ at: atTime(announce, '10:00'), title: `${ramadanName()} approche 🌙`, body: `Il commence le ${rStart.split('-').reverse().join('/')}, selon l'annonce de la lune. Faites votre khatm du Ramadan seul ou en groupe : les groupes du Ramadan ouvrent 3 jours avant.`, tag: `annonce:${rid}` });
  }
  if (!s.ramadan && !doneThisYear && !s.rgroup && rStart >= today) {
    items.push({ at: atTime(rStart, '09:00'), title: 'Le khatm du Ramadan est ouvert 🌙', body: "Rejoignez-le dans l'appli : le Coran en entier en 29 jours, comme dans les mosquées.", tag: `ouvert:${rid}` });
  }
  if (s.rgroup && rStart >= today) {
    items.push({ at: atTime(rStart, '07:00'), title: 'Ramadan Moubarak 🌙', body: `Votre khatm du Ramadan commence aujourd'hui avec « ${s.rgroup.name} ». Ouvrez l'appli pour choisir votre rythme. Bismillah !`, tag: `debut-groupe:${rid}` });
  }
  if ((s.ramadan || s.rgroup) && s.ramadan?.extras?.last10 !== false) {
    const d20 = addDays(rStart, 19);
    if (d20 >= today) items.push({ at: atTime(d20, '18:00'), title: 'Les 10 dernières nuits commencent ce soir 🌙', body: 'La dernière ligne droite de votre khatm du Ramadan. Courage, vous y êtes presque !', tag: `dix:${rid}` });
  }
  const now = Date.now();
  return items.filter((x) => x.at > now).sort((a, b) => a.at - b.at);
}

let lastSent = '';
let timer: number | undefined;
async function sendSchedule() {
  if (!pushActive()) return;
  const items = buildSchedule();
  const key = JSON.stringify(items);
  if (key === lastSent) return;
  const r = await post('/schedule', { id: deviceId(), items });
  if (r?.ok) lastSent = key;
  else if (r?.error === 'unknown') { ls.set(ON_KEY, ''); void enablePush(); }
}

/** À appeler au lancement : réabonne si besoin, puis renvoie les rappels à chaque changement. */
export function startPush() {
  if (!pushSupported()) return;
  if (Notification.permission === 'granted') void enablePush();
  else ls.set(ON_KEY, '');
  onStore(() => { window.clearTimeout(timer); timer = window.setTimeout(() => void sendSchedule(), 1500); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { lastSent = ''; void sendSchedule(); } });
}


/** Déconnexion ou suppression du compte : ce téléphone ne reçoit plus rien (rappels, messages de groupe). */
export async function disablePush() {
  try {
    await post('/unsubscribe', { id: deviceId() });
    const reg = await navigator.serviceWorker?.ready;
    await (await reg?.pushManager.getSubscription())?.unsubscribe();
  } catch { /* hors connexion */ }
  ls.set(ON_KEY, '');
}
