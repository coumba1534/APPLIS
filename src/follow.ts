// Suivi de lecture des khatms de groupe (18/12/2026, maquette https://claude.ai/artifact/CEMUu5rTsKsGEnMmUiD7E4).
// Quand Lire est ouvert depuis « Reprendre » / « Commencer » d'un groupe de lecture ou d'un juz du khatm partagé,
// l'appli retient le dernier verset lu, seulement à l'intérieur de cette part. La lecture libre (onglet Lire,
// « Aller à » vers ailleurs) ne déplace rien. Rien n'est coché automatiquement.
import { getState, subscribe, update } from './store';
import type { GroupSlot, FollowAsk } from './store';
import { pageFirstVerse, pageOf, pagesBetween } from './data/quran';
import { toast } from './ui';

type Follow = { key: string; from: number; to: number; label: string; seen: number | null };
let cur: Follow | null = null;

/** Position actuelle dans Lire : le verset en haut de l'écran (défilement) ou le début de la page (mode Page). */
function readerHere(): number | null {
  const s = getState();
  if (s.reader.layout === 'page' && s.readerTarget?.mode === 'page') return pageFirstVerse(s.readerTarget.page);
  return s.readerAbs;
}

// Limite signalée par elle (18/12/2026) : défiler sans lire faisait avancer la position. Désormais (21/12/2026,
// options A + C) la page vue est seulement notée ; la position ne change que si on la confirme : feuille
// « Où vous êtes-vous arrêtée ? » en quittant Lire (A), ou « Je me suis arrêtée ici » dans le menu d'un verset (C).
subscribe(() => {
  if (!cur) return;
  const abs = readerHere();
  if (abs === null || abs < cur.from || abs > cur.to) return;
  cur.seen = abs;
});

/** Faut-il demander où l'on s'est arrêté ? Oui si la page vue n'est pas celle de la position retenue. */
function askFor(f: Follow): FollowAsk | null {
  if (f.seen === null) return null;
  const at = markIn(f.key, f.from, f.to) ?? f.from;
  if (pageOf(f.seen) === pageOf(at)) return null;
  return { key: f.key, from: f.from, to: f.to, label: f.label, seen: f.seen };
}

/** Fin du suivi (on quitte Lire). `ask` : proposer la feuille « Où vous êtes-vous arrêtée ? ». */
export function stopFollow(ask = true) {
  if (cur && ask) {
    const a = askFor(cur);
    const prev = getState().followAsk;
    if (a) update({ followAsk: a });
    else if (prev?.key === cur.key) update({ followAsk: null });
  }
  cur = null;
}

// Appli mise en arrière-plan pendant la lecture : la question est gardée pour la prochaine ouverture.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden' || !cur) return;
  const a = askFor(cur);
  if (a) update({ followAsk: a });
});

/** Le verset fait-il partie de la part suivie ? (pour « Je me suis arrêtée ici » dans le menu du verset) */
export const followingAt = (abs: number) => !!cur && abs >= cur.from && abs <= cur.to;

/** « Je me suis arrêtée ici » : reprise au verset suivant (dans la part). */
export function stopHere(abs: number) {
  if (!cur || abs < cur.from || abs > cur.to) return;
  const at = Math.min(abs + 1, cur.to);
  update({ marks: { ...(getState().marks ?? {}), [cur.key]: at } });
  cur.seen = at;
  toast(`Position retenue : reprise page ${pageOf(at)}`);
}

/** Réponse à la feuille : page où l'on s'est arrêté (null = garder la position d'avant). */
export function answerAsk(page: number | null) {
  const a = getState().followAsk;
  if (!a) return;
  if (page === null) { update({ followAsk: null }); return; }
  const at = Math.min(Math.max(pageFirstVerse(page), a.from), a.to);
  update({ followAsk: null, marks: { ...(getState().marks ?? {}), [a.key]: at } });
  toast(`Reprise page ${pageOf(at)}`);
}

let opener: ((abs?: number) => void) | null = null;
/** Enregistré par l'appli : ouvre Lire au verset donné (sans verset : au marque-page). */
export const registerOpener = (fn: (abs?: number) => void) => { opener = fn; };
/** Ouvre Lire sans suivi (lecture libre). */
export const openPlain = (abs?: number) => { stopFollow(); opener?.(abs); };

/** Ouvre Lire là où l'on s'est arrêté dans cette part, et suit la lecture tant qu'on y reste. */
export function readFollowing(key: string, from: number, to: number, label: string) {
  const at = markIn(key, from, to) ?? from;
  opener?.(at);
  cur = { key, from, to, label, seen: null };
  toast(`${label} · ${at > from ? 'reprise' : 'début'} page ${pageOf(at)}`);
}

/** Position retenue, si elle est dans la part [from, to]. */
export function markIn(key: string, from: number, to: number): number | null {
  const m = getState().marks?.[key];
  return m !== undefined && m >= from && m <= to ? m : null;
}

/** Pages lues et pages en tout dans la part, d'après la position retenue. */
export function progressIn(key: string, from: number, to: number) {
  const m = markIn(key, from, to);
  const total = Math.max(1, Math.round(pagesBetween(from, to)));
  const read = m === null ? 0 : Math.min(total, Math.max(0, pageOf(m) - pageOf(from)));
  return { mark: m, read, total, pct: Math.round((read / total) * 100) };
}

export const groupKey = (gid: string) => `g:${gid}`;
export const juzKey = (gid: string, round: number, n: number) => `s:${gid}:${round}:${n}`;

/** Onglet du Groupe à ouvrir depuis une carte d'Aujourd'hui. */
let wanted: GroupSlot | null = null;
export const wantGroupView = (v: GroupSlot) => { wanted = v; };
export const takeGroupView = () => { const v = wanted; wanted = null; return v; };
