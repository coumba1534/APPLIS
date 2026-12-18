// Suivi de lecture des khatms de groupe (18/12/2026, maquette https://claude.ai/artifact/CEMUu5rTsKsGEnMmUiD7E4).
// Quand Lire est ouvert depuis « Reprendre » / « Commencer » d'un groupe de lecture ou d'un juz du khatm partagé,
// l'appli retient le dernier verset lu, seulement à l'intérieur de cette part. La lecture libre (onglet Lire,
// « Aller à » vers ailleurs) ne déplace rien. Rien n'est coché automatiquement.
import { getState, subscribe, update } from './store';
import type { GroupSlot } from './store';
import { pageFirstVerse, pageOf, pagesBetween } from './data/quran';
import { toast } from './ui';

type Follow = { key: string; from: number; to: number };
let cur: Follow | null = null;

/** Position actuelle dans Lire : le verset en haut de l'écran (défilement) ou le début de la page (mode Page). */
function readerHere(): number | null {
  const s = getState();
  if (s.reader.layout === 'page' && s.readerTarget?.mode === 'page') return pageFirstVerse(s.readerTarget.page);
  return s.readerAbs;
}

subscribe(() => {
  if (!cur) return;
  const abs = readerHere();
  if (abs === null || abs < cur.from || abs > cur.to) return;
  const marks = getState().marks ?? {};
  if (marks[cur.key] === abs) return;
  update({ marks: { ...marks, [cur.key]: abs } });
});

export const stopFollow = () => { cur = null; };

let opener: ((abs?: number) => void) | null = null;
/** Enregistré par l'appli : ouvre Lire au verset donné (sans verset : au marque-page). */
export const registerOpener = (fn: (abs?: number) => void) => { opener = fn; };
/** Ouvre Lire sans suivi (lecture libre). */
export const openPlain = (abs?: number) => { cur = null; opener?.(abs); };

/** Ouvre Lire là où l'on s'est arrêté dans cette part, et suit la lecture tant qu'on y reste. */
export function readFollowing(key: string, from: number, to: number, label: string) {
  const at = markIn(key, from, to) ?? from;
  opener?.(at);
  cur = { key, from, to };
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
