// État de l'appli, enregistré sur le téléphone (localStorage).
// Les groupes et la synchronisation en ligne arriveront avec Firebase.
import type { SpreadPlan } from './data/catchup';
import { useEffect, useState } from 'preact/hooks';
import type { ReaderTarget } from './screens/Reader';
import { clampDays, portion, portionPages } from './data/khatam';
import type { Ext } from './data/khatam';
import { TOTAL_VERSES } from './data/quran';
import type { CustomSession } from './data/programmes';
import { addDays, daysBetween, todayISO } from './dates';
import { ramadanStart, ramadanName, ramadanEnd, ramadanTest, setRamadanTest, daysToRamadan, RAMADAN_KHATAM_DAYS, ramadanJoinOpen } from './config';

/**
 * Rattrapage d'un jour manqué : la portion de ce jour est lue en `parts` morceaux égaux,
 * un morceau par jour en plus de la lecture normale.
 */
/**
 * Rattrapage sur 2 jours (lecture toujours à la suite) : le jour où il a été choisi (`since`), on lit jusqu'à la séance
 * `until` (jour, séance) ; le lendemain, jusqu'à la fin de la part du jour, et on est à jour.
 * (Les anciens rattrapages « par morceaux », lus à côté de la part du jour, ne sont plus utilisés.)
 */
/** Rattrapage étalé sur 2 à 4 jours (voir `src/data/catchup.ts`). L'ancien « sur 2 jours » (`mode: 'two'`) est abandonné. */
export type CatchPlan = SpreadPlan;
/** Clé spéciale dans `sessions` : « J'ai lu jusqu'à… » arrêté au milieu d'une séance (numéro absolu du dernier verset lu). */
export const UPTO_KEY = 'u';
/** Suivi de lecture d'un groupe : part suivie, page vue en dernier (src/follow.ts). */
export type FollowAsk = { key: string; from: number; to: number; label: string; seen: number };
export interface ReaderPrefs { script: string; size: number; spacing: number | null; paper: boolean; french: boolean; layout?: 'scroll' | 'page'; frSize?: number }

/** 'shared' : khatm partagé d'un groupe (les 30 juz répartis), gardé seulement dans l'historique : ce n'est pas un khatm personnel. */
export type KhatamKind = 'ramadan' | 'custom' | 'group' | 'shared';

/** Un khatam : une date de début, une durée en jours, et le Coran découpé en autant de portions. */
export interface Khatam {
  id: string;
  kind: KhatamKind;
  name: string;
  /** 1er jour (AAAA-MM-JJ). Pour le Ramadan : date estimée, à ajuster selon l'annonce de la lune. */
  start: string;
  days: number;
  /** En mode essai : la date prévue à l'origine (le début a été avancé à aujourd'hui). */
  plannedStart?: string;
  /** Date à laquelle le dernier jour a été validé. */
  finishedOn?: string;
  /** Ramadan : le début suit la date annoncée à distance, tant qu'on ne l'a pas modifié soi-même. */
  followsConfig?: boolean;
  /** Khatam personnel : périodes de pause (pendant le Ramadan, si on suit le khatam du Ramadan ; attente du choix après la fin). */
  pauses?: Pause[];
  /** Prolongements (10/12/2026) : la lecture restante répartie sur des jours en plus. */
  ext?: Ext[];
  /** Nombre total de jours ajoutés par les prolongements. */
  prolonged?: number;
  /** Pause choisie (« Mettre en pause », 10/12/2026) : en pause depuis cette date, jusqu'à « Reprendre ». */
  pausedSince?: string;
}

/** Une pause du khatam personnel, du `from` au `to` inclus. `test` : issue d'un Ramadan simulé. */
export interface Pause { from: string; to: string; test?: boolean }

/** Le khatam du Ramadan : 29 jours, à côté du khatam personnel (qui est mis en pause pendant le mois). */
export interface RamadanState {
  khatam: Khatam;
  done: number[];
  sessions: Record<string, number[]>;
  catchPlan: CatchPlan | null;
  /** Jour où on l'a rejoint. */
  joinedOn: string;
  /** Le parcours d'accueil du Ramadan a été fait. */
  welcomed?: boolean;
  /** Rythme choisi pour le Ramadan (indépendant du programme habituel). */
  programme?: string;
  /** Rythme personnalisé : les moments choisis. */
  moments?: string[];
  /** Intention (facultative), rappelée chaque jour sur la carte du Ramadan. */
  niyya?: string;
  /** Rappels en plus : encouragement du soir, les 10 dernières nuits. */
  extras?: { evening: boolean; last10: boolean };
}

/** Les suivis possibles : le khatam personnel, celui du Ramadan et celui du groupe. */
export type TrackId = 'personal' | 'ramadan' | 'group';

/**
 * Le groupe dont on est membre (copie locale ; la référence est dans Firestore, voir src/group.ts).
 * Le khatm du groupe suit le calendrier choisi par l'administrateur, en pause pendant le Ramadan pour tout le monde.
 */
export interface GroupState {
  id: string;
  code: string;
  name: string;
  /** Groupe classique (sœurs ou frères) ou encadré (une section Sœurs et une section Frères). */
  kind: 'classic' | 'guided';
  /** Groupe du Ramadan (le khatm du Ramadan, fait ensemble) ou groupe de lecture (toute l'année). */
  purpose: 'ramadan' | 'reading';
  /** Groupe du Ramadan : le Ramadan concerné (`currentRamadanId`). */
  season: string;
  /** L'ouverture festive a été vue. */
  welcomed?: boolean;
  /** Groupe classique : réservé aux femmes ('f') ou aux hommes ('m'). */
  gender: Gender | null;
  role: 'admin' | 'member';
  /** Section du membre (son genre). */
  section: Gender;
  adminUid: string;
  adminName: string;
  programmeId: string;
  /** Mon rythme dans ce groupe de lecture (18/12/2026, à sa demande : chacune choisit le sien, l'admin ne l'impose plus). */
  myProgramme?: string;
  khatam: Khatam;
  done: number[];
  sessions: Record<string, number[]>;
  catchPlan: CatchPlan | null;
  joinedOn: string;
  /** Nombre de membres (copie du groupe en ligne) : il faut être au moins 2 pour commencer (21/12/2026). */
  memberCount?: number;
  /** Groupe du Ramadan : a déjà eu 2 membres (il a commencé ; s'il redevient seul, il continue). */
  paired?: boolean;
  /**
   * Fuseaux horaires (29/12/2026) : date de début du groupe en ligne et moment où elle a été fixée à « aujourd'hui ».
   * `khatam.start` est la date de début vue d'ici : une sœur déjà au lendemain commence au jour 1 à sa propre date.
   */
  baseStart?: string;
  startAt?: number;
  /** Khatm partagé (les 30 juz répartis entre les membres) : copie locale de ce qui est dans Firestore. */
  share?: SharedInfo;
}
/**
 * Khatm partagé (décidé le 14/12/2026, voir CLAUDE.md) : chacun prend des juz dans l'ordre, lit à son rythme,
 * « J'ai lu mon juz » ; le khatm commence quand les 30 juz sont pris (ou quand l'admin le lance) et dure `days` jours.
 */
export interface SharedInfo {
  intent: string;
  /** Tour (« Refaire un khatm avec ce groupe » repart de zéro avec un nouveau tour). */
  round: number;
  startedOn: string | null;
  /** Dernier jour pour lire (prolongé des jours du Ramadan s'il le croise). */
  deadline: string | null;
  completedOn: string | null;
  /** Mes juz, et ceux pas encore lus (pour les rappels et l'écran Aujourd'hui). */
  mine: number[];
  unread: number[];
}
/** Demande envoyée pour rejoindre un groupe, en attente de l'administrateur. */
export interface GroupRequest { groupId: string; code: string; name: string; at: string; /** Groupe de lecture : le rythme choisi en demandant à rejoindre. */ programme?: string }
/**
 * Les places de groupe, qu'on peut avoir en même temps : groupe de lecture (toute l'année), groupe du Ramadan,
 * et khatm partagé (un groupe qui se partage les 30 juz).
 */
export type GroupSlot = 'group' | 'rgroup' | 'sgroup';
export type RequestKey = 'rgroupRequest' | 'groupRequest' | 'sgroupRequest';
export const requestKey = (slot: GroupSlot): RequestKey => (slot === 'rgroup' ? 'rgroupRequest' : slot === 'sgroup' ? 'sgroupRequest' : 'groupRequest');
export const slotOf = (purpose: 'ramadan' | 'reading', share = false): GroupSlot => (share ? 'sgroup' : purpose === 'ramadan' ? 'rgroup' : 'group');
export interface Track { id: TrackId; khatam: Khatam; done: number[]; sessions: Record<string, number[]>; catchPlan: CatchPlan | null }

export interface HistoryItem {
  id: string;
  name: string;
  kind: KhatamKind;
  start: string;
  days: number;
  doneDays: number;
  /** Date de fin (khatam terminé) ou d'arrêt. */
  end: string;
  status: 'done' | 'stopped';
  /** Arrêté avec « Terminer ici » après la date de fin. Un khatm arrêté ne se reprend pas (décidé le 10/12/2026). */
  endedHere?: boolean;
  /** Pages lues au moment de l'arrêt. */
  pages?: number;
  /** Jours ajoutés par les prolongements. */
  prolonged?: number;
  /** Ancienne version : progression gardée pour une reprise (plus utilisée). */
  progress?: unknown;
}

export type Gender = 'f' | 'm';

export interface State {
  version: 2;
  onboarded: boolean;
  name: string;
  /** Homme ou femme : les groupes ne sont pas mixtes (null tant que la question n'a pas été posée). */
  gender: Gender | null;
  groupCode: string;
  programmeId: string;
  /** Séances du programme personnalisé. */
  customProgramme: CustomSession[];
  /** Date du Ramadan pour laquelle on a masqué le bandeau « Le Ramadan approche ». */
  hideRamadanBanner: string | null;
  /** Le khatam personnel en cours (un seul à la fois), ou null s'il n'y en a pas. */
  khatam: Khatam | null;
  /** E-mail du compte Khatm (vide tant que le compte n'est pas créé ; remplace le code personnel le 16/12/2026). */
  accountEmail?: string;
  /** Le groupe de lecture dont on fait partie, et la demande en attente. */
  group: GroupState | null;
  groupRequest: GroupRequest | null;
  /** Le groupe du Ramadan dont on fait partie (en même temps qu'un groupe de lecture, en pause), et la demande en attente. */
  rgroup: GroupState | null;
  rgroupRequest: GroupRequest | null;
  /** Le khatm partagé dont on fait partie (en plus des autres groupes), et la demande en attente. */
  sgroup: GroupState | null;
  sgroupRequest: GroupRequest | null;
  /**
   * Jours (dates) où la part du jour a été entièrement lue le jour même : pour « jours d'affilée ».
   * Les rattrapages ne comptent pas ; une part incomplète non plus.
   */
  readDays: string[];
  /** Le khatam du Ramadan, si on l'a rejoint. */
  ramadan: RamadanState | null;
  /** Message après « Terminer ici » (khatm personnel arrivé à son terme sans être fini). */
  khatamEnded: { name: string; doneDays: number; days: number; pages: number; prolonged: number } | null;
  /** Dernier khatm arrêté, mis de côté 15 jours pour pouvoir le récupérer (décidé le 10/12/2026). */
  /** Khatm déjà en cours ailleurs (mushaf papier) : Aujourd'hui demande où l'on s'est arrêté. */
  askUpTo?: boolean;
  stoppedKhatam?: { at: string; khatam: Khatam; done: number[]; sessions: Record<string, number[]>; catchPlan: CatchPlan | null; pages: number } | null;
  /** Message à afficher après la fin du Ramadan (khatam terminé ou non). */
  ramadanEnded: { name: string; doneDays: number; days: number; finished: boolean; test?: boolean } | null;
  /** Notifications ponctuelles déjà envoyées (annonce du Ramadan, premier jour…). */
  notified: string[];
  history: HistoryItem[];
  /** Jours du khatam terminés. */
  done: number[];
  /** Séances cochées, par jour : { "12": [0, 1] } */
  sessions: Record<string, number[]>;
  catchPlan: CatchPlan | null;
  bookmark: { s: number; n: number } | null;
  reader: ReaderPrefs;
  /** Dernier onglet ouvert, pour rouvrir l'appli au même endroit. */
  lastTab: string;
  /** Dernière portion ouverte dans Lire (juz, sourate ou page). */
  readerTarget: ReaderTarget | null;
  /** Dernier verset lu en haut de l'écran, en mode défilement (numéro absolu). */
  readerAbs: number | null;
  /** L'astuce du mode focus a déjà été montrée. */
  focusHintSeen: boolean;
  /** Le pouce des gestes du mode Page a déjà été montré. */
  gestureHintSeen?: boolean;
  /** Apparence : 'auto' suit le réglage du téléphone. */
  theme: 'auto' | 'light' | 'dark';
  /** Heures de rappel personnalisées, clé `${programmeId}:${index}` (programmes prédéfinis). */
  reminderTimes: Record<string, string>;
  reminders: { sessions: boolean; lateEvening: boolean };
  /** Rappels déjà affichés, pour ne pas les répéter : `${date}:${clé}`. */
  shown: string[];
  /** Où l'on s'est arrêté dans chaque khatm de groupe (18/12/2026) : `g:<groupe>` (groupe de lecture),
   *  `s:<groupe>:<tour>:<juz>` (khatm partagé) → verset (numéro absolu). Séparé de la lecture libre. */
  marks?: Record<string, number>;
  /** Question « Où vous êtes-vous arrêtée ? » en attente (suivi des groupes, src/follow.ts). */
  followAsk?: FollowAsk | null;
  /** Ordre des pastilles de l'onglet Groupe : ordre d'arrivée dans les groupes (18/12/2026, à sa demande). */
  slotOrder?: GroupSlot[];
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Khatam du Ramadan : 30 jours, 1 juz par jour. Par défaut, il suit la date annoncée à distance. */
export function ramadanKhatam(start = ramadanStart()): Khatam {
  return { id: newId(), kind: 'ramadan', name: 'Ramadan', start, days: 30, followsConfig: start === ramadanStart() };
}

/** Khatam d'un mois qui commence aujourd'hui : le point de départ avant le premier choix. */
export const monthKhatam = (): Khatam => ({ id: newId(), kind: 'custom', name: "Khatm d'un mois", start: todayISO(), days: 30 });

const initial: State = {
  version: 2,
  onboarded: false,
  name: '',
  gender: null,
  accountEmail: '',
  group: null,
  groupRequest: null,
  rgroup: null,
  rgroupRequest: null,
  sgroup: null,
  sgroupRequest: null,
  readDays: [],
  groupCode: '',
  programmeId: 'p1',
  customProgramme: [],
  khatam: monthKhatam(),
  ramadan: null,
  ramadanEnded: null,
  khatamEnded: null,
  notified: [],
  history: [],
  hideRamadanBanner: null,
  done: [],
  sessions: {},
  catchPlan: null,
  bookmark: null,
  theme: 'light',
  focusHintSeen: false,
  lastTab: 'today',
  readerTarget: null,
  readerAbs: null,
  reader: { script: 'medine', size: 26, spacing: null, paper: false, french: false, layout: 'scroll' },
  reminderTimes: {},
  reminders: { sessions: true, lateEvening: true },
  shown: [],
};

const KEY = 'khatam-entre-soeurs';

/** Reprend les données de la version 1 (Ramadan seulement, 30 juz). */
function migrate(old: Record<string, unknown>): State {
  const start = (old.trialStart as string | null) ?? (old.ramadanStart as string | undefined) ?? ramadanStart();
  const khatam: Khatam = { ...ramadanKhatam(start), ...(old.trialStart ? { plannedStart: (old.ramadanStart as string) ?? ramadanStart() } : {}) };
  let catchPlan: CatchPlan | null = null;
  const cp = old.catchPlan as { juz: number; perDay: number; read: number; lastDay: string | null } | null | undefined;
  if (cp && cp.juz) {
    const [a, b] = portion(30, cp.juz);
    const parts = Math.max(1, Math.round(portionPages(a, b) / Math.max(1, cp.perDay)));
    catchPlan = null; void parts; // ancien rattrapage « par morceaux » : abandonné (lecture à la suite)
  }
  const { ramadanStart: _r, trialStart: _t, ...rest } = old;
  return { ...initial, ...(rest as Partial<State>), version: 2, khatam, history: [], customProgramme: [], catchPlan };
}

/** Nouveau nom (« khatm ») dans les noms déjà enregistrés : « Khatam de 2 mois » devient « Khatm de 2 mois ». */
function renameKhatm(s: State): State {
  const fix = (n: string) => n.replace(/\bKhatam\b/g, 'Khatm').replace(/\bkhatam\b/g, 'khatm');
  return {
    ...s,
    khatam: s.khatam ? { ...s.khatam, name: fix(s.khatam.name) } : s.khatam,
    history: s.history.map((h) => ({ ...h, name: fix(h.name) })),
  };
}

/** Ancienne version : le groupe du Ramadan était rangé à la place du groupe de lecture. */
function splitGroups(s: State): State {
  const out = { ...s, rgroup: s.rgroup ?? null, rgroupRequest: s.rgroupRequest ?? null };
  if (out.group?.purpose === 'ramadan') { out.rgroup = out.group; out.group = null; }
  return out;
}

/**
 * Première fois : on reconstitue les jours de lecture à partir de l'ancienne série (jours du khatm lus à la suite),
 * pour que le compteur affiché ne retombe pas à zéro à la mise à jour.
 */
function seedReadDays(s: State): string[] {
  const id = activeTrackId(s);
  const t = id ? getTrack(s, id) : null;
  if (!t || !id) return [];
  const day = Math.min(currentDay(s, id), t.khatam.days);
  let n = 0;
  for (let d = t.done.includes(day) ? day : day - 1; d > 0 && t.done.includes(d); d--) n++;
  const last = t.done.includes(day) ? todayISO() : addDays(todayISO(), -1);
  return Array.from({ length: n }, (_, i) => addDays(last, -i)).reverse();
}

/**
 * Ancien khatm personnel « Ramadan » (1re version de l'appli), jamais commencé : on le retire.
 * Le Ramadan se fait maintenant avec sa propre carte (rejoindre au 1er jour). Il réapparaissait aussi
 * à cause d'un bug corrigé le 10/12/2026 (après l'arrêt d'un khatm). Sans lui : « Prêt pour un khatm ? ».
 */
function dropLegacyRamadan(s: State): State {
  const k = s.khatam;
  if (!k || k.kind !== 'ramadan' || s.done.length > 0 || Object.values(s.sessions).some((x) => x.length > 0)) return s;
  return { ...s, khatam: null, sessions: {}, catchPlan: null };
}

function read(): State {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const data = JSON.parse(raw);
      // `readDays` absent (ancienne version) : reconstitué à la fin de ce fichier, quand tous les calculs sont prêts.
      const st = dropLegacyRamadan(splitGroups(renameKhatm(data.version === 2 ? { ...initial, ...data } : migrate(data))));
      return Array.isArray(data.readDays) ? st : { ...st, readDays: undefined as unknown as string[] };
    }
  } catch {
    // Données illisibles : on repart de zéro, mais on garde une copie de côté (revue du 22/12/2026) pour pouvoir
    // les récupérer à la main si besoin, au lieu de les écraser à la première modification.
    try { const raw = localStorage.getItem(KEY); if (raw) localStorage.setItem(KEY + '-secours', raw); } catch { /* ignoré */ }
  }
  return initial;
}

let state: State = read();
const listeners = new Set<() => void>();

export const getState = () => state;

/** Être prévenu à chaque changement (synchronisation des groupes). */
export function subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }

export function update(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignoré */ }
  listeners.forEach((l) => l());
}

/** Relit l'état rangé dans le téléphone (une autre version vient d'y être écrite : synchronisation du compte). */
export function reloadState() {
  state = read();
  listeners.forEach((l) => l());
}

export function useStore(): State {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((x) => x + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return state;
}

// ---- Calendrier ----

export { todayISO, addDays, daysBetween };

const later = (a: string, b: string) => (a > b ? a : b);
const earlier = (a: string, b: string) => (a < b ? a : b);
/** Nombre de jours communs aux périodes [from, to] et [a, b] (bornes incluses). */
function overlap(from: string, to: string, a: string, b: string) {
  const x = later(from, a), y = earlier(to, b);
  return x > y ? 0 : daysBetween(x, y) + 1;
}

/**
 * Pause en cours ou à venir du khatam personnel : pendant le Ramadan, si on a rejoint son khatam.
 * Elle commence au 1er jour du Ramadan (ou au jour où on l'a rejoint) et finit au dernier jour du mois.
 */
export function livePause(s: State = state): Pause | null {
  if (!s.ramadan || !s.khatam) return null;
  const from = later(s.ramadan.khatam.start, s.ramadan.joinedOn);
  const to = ramadanEnd();
  return from > to ? null : { from, to, test: !!ramadanTest() };
}
/** Pause choisie en cours : du jour où on l'a mise jusqu'à aujourd'hui (le calendrier est figé). */
const openPause = (s: State): Pause[] => (s.khatam?.pausedSince ? [{ from: s.khatam.pausedSince, to: later(todayISO(), s.khatam.pausedSince) }] : []);
const pausesOf = (s: State) => [...(s.khatam?.pauses ?? []), ...openPause(s), ...(livePause(s) ? [livePause(s)!] : [])];
/** Khatm personnel mis en pause par soi-même (et non par le Ramadan). */
export const manualPause = (s: State = state) => !!s.khatam?.pausedSince;

/** « Mettre en pause » : le calendrier s'arrête, la date de fin recule d'autant, plus de rappels. */
export function pauseKhatam() {
  update((s) => (s.khatam && !s.khatam.pausedSince ? { khatam: { ...s.khatam, pausedSince: todayISO() } } : {}));
}
/** « Reprendre » : la pause est gardée (du jour où on l'a mise à hier), on reprend là où on en était. */
export function resumePausedKhatam() {
  update((s) => {
    const k = s.khatam;
    if (!k?.pausedSince) return {};
    const { pausedSince, ...rest } = k;
    const to = addDays(todayISO(), -1);
    const pauses = pausedSince <= to ? [...(k.pauses ?? []), { from: pausedSince, to }] : k.pauses;
    return { khatam: { ...rest, ...(pauses ? { pauses } : {}) }, shown: [] };
  });
}
const pausedDays = (s: State, a: string, b: string) => pausesOf(s).reduce((t, p) => t + overlap(p.from, p.to, a, b), 0);

/** Vrai si le khatam personnel est en pause aujourd'hui (Ramadan). */
export function isPaused(s: State = state) {
  const t = todayISO();
  return !!s.khatam && t >= s.khatam.start && pausesOf(s).some((p) => p.from <= t && t <= p.to);
}
/** Fin de la pause en cours : le khatam personnel reprend le lendemain. */
export function pauseEnd(s: State = state) {
  const t = todayISO();
  return pausesOf(s).find((p) => p.from <= t && t <= p.to)?.to ?? null;
}

/** Jours du Ramadan (annoncé) compris entre a et b : le khatm de groupe est en pause pendant le mois. */
const ramadanDaysBetween = (a: string, b: string) => overlap(ramadanStart(), ramadanEnd(), a, b);
/**
 * Un groupe de lecture croise-t-il le Ramadan (date estimée) ? Il fait alors une pause pendant tout le mois :
 * pendant le Ramadan, seuls les groupes du Ramadan (29 jours) sont possibles.
 */
export const groupCrossesRamadan = (start: string, days: number) => ramadanStart() <= addDays(start, days - 1) && ramadanEnd() >= start;
/** Dernier jour d'un groupe de lecture : prolongé des jours du Ramadan (à partir de son début) s'il le croise. */
// 28/12/2026 (à sa demande, option A) : les groupes de lecture et les khatms partagés CONTINUENT pendant le Ramadan.
// Chacun décide de faire en plus le khatm du Ramadan (seul ou en groupe du Ramadan). Mettre à true pour revenir à la pause.
export const GROUPS_PAUSE_IN_RAMADAN = false;
export const groupEnd = (start: string, days: number) => {
  const plain = addDays(start, days - 1);
  return GROUPS_PAUSE_IN_RAMADAN && groupCrossesRamadan(start, days) ? addDays(plain, ramadanDaysBetween(start, ramadanEnd())) : plain;
};
/** Vrai si le khatm du groupe est en pause aujourd'hui (Ramadan). */
/**
 * Groupe de lecture en attente (21/12/2026, à sa demande : au moins 2 membres pour commencer) : la date de début
 * est arrivée mais personne n'a encore rejoint. Il commence le jour où la 2e personne est acceptée (`acceptRequest`).
 * Un groupe déjà commencé seul (avant cette règle, avec des parts lues) continue.
 */
/** Groupe du Ramadan sans 2e membre : ce n'est pas encore un groupe, le khatm du Ramadan n'y démarre pas (30/12/2026, à sa demande). */
export function rgroupWaiting(s: State = state) {
  const g = s.rgroup;
  return !!g && (g.memberCount ?? 2) < 2 && !g.paired;
}

export function groupWaiting(s: State = state) {
  const g = s.group;
  return !!g && g.purpose === 'reading' && !g.share && (g.memberCount ?? 2) < 2 && todayISO() >= g.khatam.start && !g.done.length;
}

export function groupPaused(s: State = state) {
  const t = todayISO();
  return GROUPS_PAUSE_IN_RAMADAN && !!s.group && t >= s.group.khatam.start && t >= ramadanStart() && t <= ramadanEnd();
}

/** Dernier jour d'un khatam (le khatam personnel et celui du groupe sont prolongés de leurs jours de pause). */
export const endDate = (k: Khatam, s: State = state) => {
  if (k.kind === 'group') return groupEnd(k.start, k.days);
  return addDays(k.start, k.days - 1 + (s.khatam && k.id === s.khatam.id ? pausedDays(s, k.start, '9999-12-31') : 0));
};

/**
 * Jour du khatam : 1 à `days`, 0 ou moins avant le début, plus de `days` après la fin (0 sans khatam).
 * Les jours de pause ne comptent pas : le calendrier du khatam personnel se décale pendant le Ramadan.
 */
export function currentDay(s: State = state, id: TrackId = 'personal', t: string = todayISO()) {
  if (id === 'ramadan') return s.ramadan ? daysBetween(s.ramadan.khatam.start, t) + 1 : 0;
  if (id === 'group') {
    if (!s.group) return 0;
    const raw = daysBetween(s.group.khatam.start, t) + 1;
    return raw < 1 || !GROUPS_PAUSE_IN_RAMADAN ? raw : raw - ramadanDaysBetween(s.group.khatam.start, t);
  }
  if (!s.khatam) return 0;
  const raw = daysBetween(s.khatam.start, t) + 1;
  return raw < 1 ? raw : raw - pausedDays(s, s.khatam.start, t);
}

/** Le suivi demandé (khatam personnel ou du Ramadan), ou null s'il n'existe pas. */
export function getTrack(s: State, id: TrackId): Track | null {
  if (id === 'personal') return s.khatam ? { id, khatam: s.khatam, done: s.done, sessions: s.sessions, catchPlan: s.catchPlan } : null;
  if (id === 'group') return s.group ? { id, khatam: s.group.khatam, done: s.group.done, sessions: s.group.sessions, catchPlan: s.group.catchPlan } : null;
  return s.ramadan ? { id, khatam: s.ramadan.khatam, done: s.ramadan.done, sessions: s.ramadan.sessions, catchPlan: s.ramadan.catchPlan } : null;
}
type TrackPatch = Partial<Pick<Track, 'khatam' | 'done' | 'sessions' | 'catchPlan'>>;
function patchTrack(s: State, id: TrackId, p: TrackPatch): Partial<State> {
  if (id === 'ramadan') return s.ramadan ? { ramadan: { ...s.ramadan, ...p } } : {};
  if (id === 'group') return s.group ? { group: { ...s.group, ...p } } : {};
  return { ...p } as Partial<State>;
}

/** Le Ramadan est-il en cours pour ce khatam du Ramadan (du 1er jour au dernier jour du mois) ? */
export function ramadanActive(s: State = state) {
  const t = todayISO();
  return !!s.ramadan && t >= s.ramadan.khatam.start && t <= ramadanEnd();
}

/** Vrai si un khatam personnel est en cours (commencé ou à venir, pas terminé). */
export const hasActiveKhatam = (s: State = state) => !!s.khatam && !s.khatam.finishedOn;

export function formatDate(iso: string, withWeekday = true) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { ...(withWeekday ? { weekday: 'long' } : {}), day: 'numeric', month: 'long', ...(withWeekday ? {} : { year: 'numeric' }) });
}

// ---- Actions ----

/** Applique un nouvel ensemble de jours terminés : enregistre la fin du khatam dans l'historique, ou l'en retire. */
/** Une autre lecture (personnel, Ramadan, groupe) a déjà sa part d'aujourd'hui terminée. */
function otherTrackDoneToday(s: State, id: TrackId, date: string = todayISO()) {
  return (['personal', 'ramadan', 'group'] as TrackId[]).some((o) => {
    if (o === id) return false;
    const t = getTrack(s, o);
    const d = currentDay(s, o, date);
    return !!t && d >= 1 && d <= t.khatam.days && t.done.includes(d);
  });
}

function commitDone(s: State, id: TrackId, doneSet: Set<number>, extra: TrackPatch = {}): Partial<State> {
  const done = [...doneSet].sort((a, b) => a - b);
  const t = getTrack(s, id);
  if (!t) return {};
  // Jours d'affilée : la part d'aujourd'hui terminée aujourd'hui compte ; décochée, elle ne compte plus.
  const today = todayISO(), dToday = currentDay(s, id);
  let readDays = s.readDays ?? [];
  if (dToday >= 1 && dToday <= t.khatam.days) {
    const was = t.done.includes(dToday), now = doneSet.has(dToday);
    if (now && !was && !readDays.includes(today)) readDays = [...readDays, today].slice(-400);
    if (!now && was && readDays.includes(today) && !otherTrackDoneToday(s, id)) readDays = readDays.filter((x) => x !== today);
  }
  const k = t.khatam;
  const complete = done.length >= k.days;
  let khatam = k, history = s.history;
  if (complete && !k.finishedOn) {
    const end = todayISO();
    khatam = { ...k, finishedOn: end };
    history = [{ id: k.id, name: k.name, kind: k.kind, start: k.start, days: k.days, doneDays: done.length, end, status: 'done' }, ...history.filter((h) => h.id !== k.id)];
  } else if (!complete && k.finishedOn) {
    const { finishedOn: _f, ...rest } = k;
    khatam = rest;
    history = history.filter((h) => h.id !== k.id);
  }
  // Un jour terminé autrement (séances cochées, « Je l'ai déjà lu ») n'a plus besoin de son rattrapage.
  const plan = 'catchPlan' in extra ? extra.catchPlan : t.catchPlan;
  const catchPlan = plan && (plan as Partial<CatchPlan>).mode === 'spread' ? plan : null;
  return { ...patchTrack(s, id, { done, khatam, ...extra, catchPlan }), history, readDays };
}

export function toggleSession(day: number, index: number, total: number, id: TrackId = 'personal') {
  update((s) => {
    const t = getTrack(s, id);
    if (!t) return {};
    const cur = new Set(t.sessions[day] ?? (t.done.includes(day) ? [...Array(total).keys()] : []));
    cur.has(index) ? cur.delete(index) : cur.add(index);
    const doneSet = new Set(t.done);
    cur.size >= total ? doneSet.add(day) : doneSet.delete(day);
    return commitDone(s, id, doneSet, { sessions: { ...t.sessions, [day]: [...cur] } });
  });
}

export function setDayDone(day: number, done: boolean, id: TrackId = 'personal') {
  update((s) => {
    const t = getTrack(s, id);
    if (!t) return {};
    const doneSet = new Set(t.done);
    done ? doneSet.add(day) : doneSet.delete(day);
    const sessions = { ...t.sessions };
    delete sessions[day];
    return commitDone(s, id, doneSet, { sessions });
  });
}

export function setCatchPlan(plan: CatchPlan | null, id: TrackId = 'personal') {
  update((s) => patchTrack(s, id, { catchPlan: plan }));
}

/**
 * Coche des séances dans l'ordre (plusieurs jours possibles) et retient, s'il y a lieu, l'endroit exact où l'on s'est arrêté
 * au milieu de la séance suivante. Les jours dont toutes les séances sont cochées deviennent lus.
 */
export function checkSessions(items: { day: number; index: number; total: number }[], upTo: number | null, id: TrackId = 'personal') {
  update((s) => {
    const t = getTrack(s, id);
    if (!t) return {};
    const sessions: Record<string, number[]> = { ...t.sessions };
    const doneSet = new Set(t.done);
    for (const it of items) {
      const cur = new Set(sessions[it.day] ?? []);
      cur.add(it.index);
      sessions[it.day] = [...cur];
      if (cur.size >= it.total) doneSet.add(it.day);
    }
    if (upTo === null) delete sessions[UPTO_KEY]; else sessions[UPTO_KEY] = [upTo];
    return commitDone(s, id, doneSet, { sessions });
  });
}

/**
 * « Je me suis arrêtée à… » en arrière (18/12/2026, à sa demande) : tout ce qui suit le verset `abs` redevient à lire
 * (séances et jours), avec l'arrêt au milieu d'une séance s'il y a lieu. Jours d'affilée corrigés : un jour dont
 * la part redevient non lue sort de la série (sauf si un autre suivi a été lu ce jour-là).
 */
export function rewindTo(abs: number, sessionsOf: (day: number) => { index: number; a: number; b: number }[], id: TrackId = 'personal') {
  update((s) => {
    const t = getTrack(s, id);
    if (!t) return {};
    const sessions: Record<string, number[]> = { ...t.sessions };
    const doneSet = new Set(t.done);
    const undone: number[] = [];
    let partial: number | null = null;
    for (let d = 1; d <= t.khatam.days; d++) {
      const ss = sessionsOf(d);
      if (!ss.length || ss[ss.length - 1].b <= abs) continue;
      if (ss.some((x) => x.a <= abs && abs < x.b)) partial = abs;
      const keep = new Set(ss.filter((x) => x.b <= abs).map((x) => x.index));
      const before = doneSet.has(d) ? ss.map((x) => x.index) : (sessions[d] ?? []);
      if (doneSet.has(d)) { doneSet.delete(d); undone.push(d); }
      const now = before.filter((i) => keep.has(i));
      if (now.length) sessions[d] = now; else delete sessions[d];
    }
    if (partial !== null) sessions[UPTO_KEY] = [partial]; else delete sessions[UPTO_KEY];
    const res = commitDone(s, id, doneSet, { sessions });
    const gone = new Set(undone);
    const readDays = (res.readDays ?? s.readDays ?? []).filter((date) => !(gone.has(currentDay(s, id, date)) && !otherTrackDoneToday(s, id, date)));
    return { ...res, readDays };
  });
}

/** Décoche une séance (la dernière cochée de la file) ; son jour n'est plus lu. */
export function uncheckSession(day: number, index: number, total: number, id: TrackId = 'personal') {
  update((s) => {
    const t = getTrack(s, id);
    if (!t) return {};
    const cur = new Set(t.sessions[day] ?? (t.done.includes(day) ? [...Array(total).keys()] : []));
    cur.delete(index);
    const doneSet = new Set(t.done);
    doneSet.delete(day);
    const sessions: Record<string, number[]> = { ...t.sessions, [day]: [...cur] };
    delete sessions[UPTO_KEY];
    return commitDone(s, id, doneSet, { sessions });
  });
}

/** Vrai si le khatam a déjà un début de lecture (un jour terminé ou une séance cochée). */
export const hasProgress = (s: State = state, id: TrackId = 'personal') => {
  const t = getTrack(s, id);
  return !!t && (t.done.length > 0 || Object.values(t.sessions).some((x) => x.length > 0));
};

/** Le khatam en cours, tel qu'on le range dans l'historique s'il est interrompu (null s'il n'a pas commencé ou s'il est terminé). */
function interruptedEntry(s: State): HistoryItem | null {
  const cur = s.khatam;
  if (!cur || cur.finishedOn || !hasProgress(s)) return null;
  return {
    id: cur.id, name: cur.name, kind: cur.kind, start: cur.start, days: cur.days, doneDays: realDays(cur, s.done), end: todayISO(), status: 'stopped',
    pages: readPages(s), ...(cur.prolonged ? { prolonged: cur.prolonged } : {}),
  };
}

/** Jours vraiment lus (les jours « couverts » par un prolongement ne comptent pas). */
const realDays = (k: Khatam, done: number[]) => done.length - (k.ext ?? []).reduce((t, e) => t + (e.covered ?? 0), 0);

/** Premier verset pas encore lu du khatam personnel (là où la lecture reprend), ou null s'il est fini. */
export function resumeAbs(s: State, sessionsOf: (day: number) => { index: number; a: number; b: number }[]): number | null {
  const k = s.khatam;
  if (!k) return null;
  for (let d = 1; d <= k.days; d++) {
    if (s.done.includes(d)) continue;
    const checked = new Set(s.sessions[d] ?? []);
    const next = sessionsOf(d).find((x) => !checked.has(x.index));
    if (!next) continue;
    const upTo = s.sessions[UPTO_KEY]?.[0] ?? null;
    return upTo !== null && upTo >= next.a && upTo < next.b ? upTo + 1 : next.a;
  }
  return null;
}

/** Pages lues du khatm personnel. */
function readPages(s: State) {
  const k = s.khatam;
  if (!k) return 0;
  let pages = 0;
  for (const d of s.done) { const [a, b] = portion(k, d); if (b >= a) pages += portionPages(a, b); }
  return Math.min(604, Math.round(pages));
}

/** Le khatm personnel a passé sa date de fin sans être fini : on propose de le prolonger ou de le terminer ici. */
export function khatamOver(s: State = state) {
  const k = s.khatam;
  return !!k && !k.finishedOn && s.done.length < k.days && currentDay(s) > k.days && !isPaused(s);
}

/**
 * Prolonge le khatm personnel de `extra` jours à partir d'aujourd'hui : ce qui reste (à partir du verset `from`)
 * est réparti à parts égales ; le retard est effacé. Les jours passés à attendre le choix deviennent une pause.
 */
export function prolongKhatam(extra: number, from: number) {
  update((s) => {
    const k = s.khatam;
    if (!k || from > TOTAL_VERSES) return {};
    const N = k.days;
    const firstOver = addDays(endDate(k, s), 1); // date du jour N + 1
    const yesterday = addDays(todayISO(), -1);
    const pauses = firstOver <= yesterday ? [...(k.pauses ?? []), { from: firstOver, to: yesterday }] : k.pauses;
    const khatam: Khatam = { ...k, days: N + extra, ext: [...(k.ext ?? []), { after: N, from, covered: N - s.done.filter((d) => d <= N).length }], prolonged: (k.prolonged ?? 0) + extra, ...(pauses ? { pauses } : {}) };
    return { khatam, done: Array.from({ length: N }, (_, i) => i + 1), sessions: {}, catchPlan: null, shown: [] };
  });
}

/** « Terminer ici » : le khatm passe dans l'historique, définitivement, et un message bienveillant s'affiche. */
export function endKhatamHere() {
  update((s) => {
    const k = s.khatam;
    if (!k) return {};
    const entry: HistoryItem = { id: k.id, name: k.name, kind: k.kind, start: k.start, days: k.days, doneDays: realDays(k, s.done), end: todayISO(), status: 'stopped', endedHere: true, pages: readPages(s), ...(k.prolonged ? { prolonged: k.prolonged } : {}) };
    return {
      khatam: null, history: [entry, ...s.history], done: [], sessions: {}, catchPlan: null, shown: [],
      khatamEnded: { name: k.name, doneDays: entry.doneDays, days: k.days - (k.prolonged ?? 0), pages: entry.pages ?? 0, prolonged: k.prolonged ?? 0 },
    };
  });
}

/** Retire un khatam de l'historique. */
export function deleteHistoryItem(id: string) {
  update((s) => ({ history: s.history.filter((h) => h.id !== id) }));
}

/** Commence un nouveau khatam. Le khatam en cours, s'il n'est pas terminé, est gardé dans l'historique comme interrompu. */
export function startKhatam(k: Omit<Khatam, 'id'>) {
  update((s) => {
    const stopped = interruptedEntry(s);
    const history = stopped ? [stopped, ...s.history] : s.history;
    return {
      history,
      khatam: { ...k, id: newId(), days: clampDays(k.days), followsConfig: k.kind === 'ramadan' && k.start === ramadanStart() },
      done: [], sessions: {}, catchPlan: null, shown: [], stoppedKhatam: null,
    };
  });
}

/** Change les réglages du khatam en cours sans toucher à la progression (date de début). */
export function setKhatamStart(start: string) {
  update((s) => (s.khatam ? { khatam: { ...s.khatam, start, plannedStart: undefined, followsConfig: false } } : {}));
}

/**
 * Arrête le khatam personnel en cours, définitivement (pas de reprise, décidé le 10/12/2026).
 * `keep` : il est gardé dans l'historique ; sinon il est supprimé.
 */
export function stopKhatam(keep: boolean) {
  update((s) => {
    const stopped = keep ? interruptedEntry(s) : null;
    // Mis de côté 15 jours : « Annuler » tout de suite, ou « Récupérer » plus tard.
    const aside = s.khatam && !s.khatam.finishedOn && s.khatam.kind !== 'ramadan'
      ? { at: todayISO(), khatam: s.khatam, done: s.done, sessions: s.sessions, catchPlan: s.catchPlan, pages: readPages(s) } : null;
    return { khatam: null, history: stopped ? [stopped, ...s.history] : s.history, done: [], sessions: {}, catchPlan: null, shown: [], stoppedKhatam: aside };
  });
}

/** Nombre de jours pendant lesquels un khatm arrêté peut être récupéré. */
export const RECOVER_DAYS = 15;
/** Khatm arrêté encore récupérable (aucun khatm en cours, moins de 15 jours). */
export function recoverable(s: State = state) {
  const x = s.stoppedKhatam;
  if (!x || s.khatam) return null;
  return daysBetween(x.at, todayISO()) < RECOVER_DAYS ? x : null;
}
/** Dernier jour où l'on peut récupérer le khatm arrêté. */
export const recoverUntil = (x: { at: string }) => addDays(x.at, RECOVER_DAYS - 1);
/**
 * Récupère le khatm arrêté, exactement là où il était. Les jours d'arrêt comptent comme une pause :
 * la date de fin recule d'autant, le retard d'avant reste.
 */
export function recoverKhatam() {
  update((s) => {
    const x = recoverable(s);
    if (!x) return {};
    const k = x.khatam;
    const to = addDays(todayISO(), -1);
    // Khatm déjà en pause au moment de l'arrêt : la pause continue simplement.
    const pauses = !k.pausedSince && x.at <= to ? [...(k.pauses ?? []), { from: x.at, to }] : k.pauses;
    return { khatam: { ...k, ...(pauses ? { pauses } : {}) }, done: x.done, sessions: x.sessions, catchPlan: x.catchPlan, shown: [], stoppedKhatam: null };
  });
}

/** Mode essai : commence aujourd'hui, en gardant la date prévue. */
export function startTrial() {
  update((s) => !s.khatam ? {} : ({ khatam: { ...s.khatam, plannedStart: s.khatam.plannedStart ?? s.khatam.start, start: todayISO() }, done: [], sessions: {}, catchPlan: null, shown: [] }));
}

export function stopTrial() {
  update((s) => !s.khatam ? {} : ({ khatam: { ...s.khatam, start: s.khatam.plannedStart ?? s.khatam.start, plannedStart: undefined, finishedOn: undefined }, done: [], sessions: {}, catchPlan: null, shown: [], history: s.history.filter((h) => h.id !== s.khatam!.id) }));
}

/** Heure de rappel d'une séance : programme personnalisé (dans le programme) ou prédéfini (réglage à part). */
export function setReminderTime(programmeId: string, index: number, time: string) {
  update((s) => {
    if (programmeId === 'custom') {
      const list = s.customProgramme.map((x, i) => (i === index ? { ...x, time } : x));
      return { customProgramme: list };
    }
    return { reminderTimes: { ...s.reminderTimes, [`${programmeId}:${index}`]: time } };
  });
}

/**
 * Quand la date du Ramadan change à distance (annonce de la lune), les khatams du Ramadan
 * qui n'ont pas encore commencé et dont la date n'a pas été modifiée suivent la nouvelle date.
 */
export function syncRamadanStart() {
  const s = state, target = ramadanStart(), today = todayISO();
  const k = s.khatam;
  if (k && k.kind === 'ramadan' && k.followsConfig && !k.plannedStart && k.start !== target && daysBetween(today, k.start) > 0) {
    update({ khatam: { ...k, start: target } });
  }
  const r = state.ramadan;
  if (r && r.khatam.followsConfig && r.khatam.start !== target && (daysBetween(today, r.khatam.start) > 0 || isTestRamadan(r))) {
    update({ ramadan: { ...r, khatam: { ...r.khatam, start: target } } });
  }
}

// ---- Khatam du Ramadan ----

const isTestRamadan = (r: RamadanState) => r.khatam.id.endsWith('-essai');

/** Identifiant du khatam du Ramadan de cette année (ou du Ramadan simulé). */
/**
 * Identifiant du Ramadan en cours. Il suit l'année de l'hégire (« Ramadan 1448 » → ramadan-1448) et non la date :
 * si la date est corrigée à l'annonce de la lune, les groupes et l'historique restent ceux du même Ramadan.
 * En essai (outils de test), il suit la date simulée.
 */
export const currentRamadanId = () => {
  if (ramadanTest()) return `ramadan-${ramadanStart()}-essai`;
  const year = ramadanName().match(/\d{4}/)?.[0];
  return year ? `ramadan-${year}` : `ramadan-${ramadanStart()}`;
};
/** Ce groupe est-il du Ramadan en cours ? (En essai, tous les groupes d'essai comptent, quelle que soit la date simulée.) */
export const isCurrentSeason = (season: string) =>
  season === currentRamadanId() || (!!ramadanTest() && season.endsWith('-essai'));

/** Le khatam qu'on lit en ce moment : celui du Ramadan pendant le mois (si on l'a rejoint), sinon le personnel (s'il n'est pas en pause). */
export function activeTrackId(s: State = state): TrackId | null {
  if (ramadanActive(s)) return 'ramadan';
  return s.khatam && !isPaused(s) ? 'personal' : null;
}

/** Rejoint le khatam du Ramadan : 29 jours. Le khatam personnel sera en pause pendant le mois. */
/** Khatam du Ramadan de cette année déjà terminé (on ne le propose plus). */
export const ramadanDoneThisYear = (s: State = state) => s.history.some((h) => h.id === currentRamadanId() && h.status === 'done');

/** On peut rejoindre le khatam du Ramadan seulement une fois le mois commencé, et jusqu'à la 20e nuit
 * (`ramadanJoinOpen`) ; dans un groupe du Ramadan (rejoint à temps), il démarre jusqu'au dernier jour. */
export const canJoinRamadan = (s: State = state) =>
  !s.ramadan && !ramadanDoneThisYear(s) && daysToRamadan() <= 0 && todayISO() <= ramadanEnd() && (!!s.rgroup || ramadanJoinOpen());

/** Rejoint (ou recommence à zéro) le khatam du Ramadan : les jours déjà passés sont à rattraper. */
export function joinRamadan() {
  update((s) => {
    if (!canJoinRamadan(s)) return {};
    const start = ramadanStart();
    return {
      // Recommencer après avoir quitté : l'ancien essai interrompu laisse la place au nouveau.
      history: s.history.filter((h) => h.id !== currentRamadanId()),
      // La pause figée en quittant ne doit pas compter deux fois les jours de la nouvelle pause.
      ...(s.khatam?.pausedSince ? { khatam: (() => { const { pausedSince, ...k } = s.khatam!; const to = addDays(todayISO(), -1);
        return { ...k, pauses: [...(k.pauses ?? []).map((p) => (p.to >= todayISO() ? { ...p, to: addDays(todayISO(), -1) } : p)).filter((p) => p.from <= p.to), ...(pausedSince && pausedSince <= to ? [{ from: pausedSince, to }] : [])] }; })() }
      : s.khatam?.pauses?.length ? { khatam: { ...s.khatam, pauses: s.khatam.pauses
        .map((p) => (p.to >= todayISO() ? { ...p, to: addDays(todayISO(), -1) } : p))
        .filter((p) => p.from <= p.to) } } : {}),
      ramadan: {
        khatam: { id: currentRamadanId(), kind: 'ramadan', name: ramadanName(), start, days: RAMADAN_KHATAM_DAYS, followsConfig: true },
        done: [], sessions: {}, catchPlan: null, joinedOn: todayISO(),
      },
    };
  });
}

/** La pause du khatam personnel, figée jusqu'à `to` (inclus), ajoutée à ses pauses. */
function freezePause(s: State, to: string): Partial<State> {
  const p = livePause(s);
  if (!p || !s.khatam) return {};
  const end = earlier(p.to, to);
  if (end < p.from) return {};
  return { khatam: { ...s.khatam, pauses: [...(s.khatam.pauses ?? []), { ...p, to: end }] } };
}

/** Enregistre les choix du parcours d'accueil du Ramadan. */
export function setRamadanSetup(p: Partial<Pick<RamadanState, 'welcomed' | 'programme' | 'moments' | 'niyya' | 'extras'>>) {
  update((s) => (s.ramadan ? { ramadan: { ...s.ramadan, ...p } } : {}));
}

/** Quitte le khatam du Ramadan avant la fin : le khatam personnel reprend dès demain. */
export function leaveRamadan() {
  update((s) => {
    const r = s.ramadan;
    if (!r) return {};
    const k = r.khatam;
    const history = r.done.length > 0 && !k.finishedOn
      ? [{ id: k.id, name: k.name, kind: k.kind, start: k.start, days: k.days, doneDays: r.done.length, end: todayISO(), status: 'stopped' as const }, ...s.history]
      : s.history;
    return { ...freezePause(s, todayISO()), history, ramadan: null };
  });
}

/**
 * Après le dernier jour du Ramadan : le khatam du Ramadan s'arrête (les jours non lus disparaissent),
 * il passe dans l'historique, un message s'affiche, et le khatam personnel reprend.
 */
export function closeRamadanIfOver() {
  const s = state, r = s.ramadan;
  if (!r || daysBetween(ramadanEnd(), todayISO()) <= 0) return;
  const k = r.khatam, finished = !!k.finishedOn, test = isTestRamadan(r);
  const history = finished ? s.history
    : [{ id: k.id, name: k.name, kind: k.kind, start: k.start, days: k.days, doneDays: r.done.length, end: ramadanEnd(), status: 'stopped' as const }, ...s.history.filter((h) => h.id !== k.id)];
  update({
    ...freezePause(s, ramadanEnd()),
    history,
    ramadan: null,
    ramadanEnded: { name: k.name, doneDays: r.done.length, days: k.days, finished, test },
  });
}

/** Outils de test : simule un Ramadan qui commence à `start` (sur ce téléphone seulement), ou arrête la simulation. */
export function simulateRamadan(start: string | null) {
  setRamadanTest(start);
  if (start === null) {
    update((s) => ({
      ramadan: s.ramadan && isTestRamadan(s.ramadan) ? null : s.ramadan,
      history: s.history.filter((h) => !h.id.endsWith('-essai')),
      khatam: s.khatam ? { ...s.khatam, pauses: (s.khatam.pauses ?? []).filter((p) => !p.test) } : null,
      ramadanEnded: s.ramadanEnded?.test ? null : s.ramadanEnded,
      notified: s.notified.filter((n) => !n.endsWith('-essai')),
      hideRamadanBanner: null,
    }));
    return;
  }
  const r = state.ramadan;
  if (r && isTestRamadan(r)) update({ ramadan: { ...r, khatam: { ...r.khatam, start } } });
  closeRamadanIfOver();
}

// Ancienne version sans `readDays` : on reconstitue la série maintenant (tous les calculs du fichier sont prêts).
if (!Array.isArray(state.readDays)) {
  try { state = { ...state, readDays: seedReadDays(state) }; } catch { state = { ...state, readDays: [] }; }
}
