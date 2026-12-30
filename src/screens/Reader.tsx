import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren, VNode } from 'preact';
import { useStore, update, getState } from '../store';
import { followingAt, stopHere } from '../follow';
import {
  SURAHS, JUZ_NAMES, BISMILLAH, TOTAL_PAGES, juzVerses, surahVerses, posOf, pageOf, juzOf, absOf, pageFirstVerse, hizbOf,
  loadArabic, loadFrench, toArabicDigits,
} from '../data/quran';
import { toast, useSwipeClose } from '../ui';
import { PageView } from './PageView';
import { GestureHint } from './GestureHint';
import { ColoredAyah } from './QuranText';
import { setTheme, isDark } from '../theme';
import { BigSheet } from './BigSheet';
import { Unwan } from './Unwan';

export const SCRIPTS = [
  { id: 'medine', font: '"KFGQPC Hafs"', name: 'Mushaf de Médine', short: 'Médine', desc: 'Écriture officielle du Complexe Roi Fahd', text: 'ar-hafs' as const, size: 2 },
  { id: 'classique', font: '"Scheherazade New"', name: 'Classique', short: 'Classique', desc: 'Proche du mushaf de Médine' },
  { id: 'moderne', font: '"Noto Naskh Arabic"', name: 'Moderne posée', short: 'Moderne', desc: 'Lettres nettes, très lisible', spacing: 2.4, size: -2 },
];

/** Tailles du texte proposées en mode défilement (en pixels). */
const SIZES = [18, 20, 23, 26, 29, 32, 36, 40, 44];
/** Tailles du français (17/12/2026 : réglable à part, curseur de la fenêtre « Aa »). */
const FR_SIZES = [12, 14, 16, 18, 20];
const nearestLevel = (size: number) => SIZES.reduce((best, v, i) => (Math.abs(v - size) < Math.abs(SIZES[best] - size) ? i : best), 0);

export type ReaderTarget = { mode: 'juz'; juz: number } | { mode: 'sura'; sura: number } | { mode: 'page'; page: number };

/** Versets (numéros absolus) couverts par une cible. */
function versesOf(t: ReaderTarget): [number, number] {
  if (t.mode === 'juz') return juzVerses(t.juz);
  if (t.mode === 'sura') return surahVerses(t.sura);
  return [pageFirstVerse(t.page), t.page < TOTAL_PAGES ? pageFirstVerse(t.page + 1) - 1 : 6236];
}

/** Pages dessinées au-dessus et au-dessous de celle qui est à l'écran (mode défilement). */
const DRAW_ABOVE = 3, DRAW_BELOW = 4;
/** Premier et dernier verset (numéros absolus) d'une page. */
const pageVerses = (p: number): [number, number] => [pageFirstVerse(p), p < TOTAL_PAGES ? pageFirstVerse(p + 1) - 1 : 6236];

/** Hauteurs des pages pour un affichage donné : mesurées (h) et rapport px / unité pour estimer les autres. */
type Sizes = { h: Map<number, number>; shown: Map<number, number>; ratio: number | null };
const allSizes = new Map<string, Sizes>();
function sizesFor(key: string): Sizes {
  let x = allSizes.get(key);
  if (!x) { x = { h: new Map(), shown: new Map(), ratio: null }; allSizes.set(key, x); }
  return x;
}
/** « Poids » de chaque page (longueur du texte, en-têtes) : sert à estimer sa hauteur avant de la mesurer. */
const bases = new Map<string, number[]>();
function baseFor(ar: { kind: string; data: string[][] } | null, fr: string[][] | null): number[] {
  const key = `${ar?.kind}|${fr ? 1 : 0}`;
  let out = bases.get(key);
  if (out || !ar) return out ?? [];
  out = [0];
  for (let p = 1; p <= TOTAL_PAGES; p++) {
    const [from, to] = pageVerses(p);
    let w = 40;
    for (let i = from; i <= to; i++) {
      const { s, n } = posOf(i);
      w += 60 + ar.data[s - 1][n - 1].length + (fr ? fr[s - 1][n - 1].length * 0.55 : 0);
      if (n === 1) w += 420;
      if (i === juzVerses(juzOf(i))[0]) w += 80;
    }
    out.push(w);
  }
  bases.set(key, out);
  return out;
}
/** Rapport hauteur / poids, tiré des premières pages mesurées, puis figé (pour ne pas tout redécaler sans cesse). */
function calibrate(x: Sizes, base: number[]) {
  if (x.ratio !== null && x.h.size > 6) return;
  let h = 0, w = 0;
  for (const [p, v] of x.h) { h += v; w += base[p] ?? 0; }
  if (w > 0) x.ratio = h / w;
}
const heightOf = (x: Sizes, base: number[], p: number) => x.shown.get(p) ?? (base[p] ?? 2000) * (x.ratio ?? 1.6);

/** Bloc de page qui se trouve à la hauteur y de l'écran (recherche par dichotomie). */
function blockAt(list: Element, y: number): Element | null {
  const blocks = list.children;
  let lo = 0, hi = blocks.length - 1, found: Element | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const el = blocks[mid];
    if (!el.classList.contains('pgb')) { hi = mid - 1; continue; }
    const r = el.getBoundingClientRect();
    if (r.bottom <= y) lo = mid + 1;
    else { found = el; if (r.top <= y) break; hi = mid - 1; }
  }
  return found;
}

export function Reader({ target, setTarget, onTitle, start = 'resume' }: {
  target: ReaderTarget; setTarget: (t: ReaderTarget) => void; onTitle: (t: [string, string]) => void;
  /** 'resume' : reprendre au dernier verset lu ; 'bookmark' : aller au marque-page. */
  start?: 'resume' | 'bookmark';
}) {
  const s = useStore();
  const prefs = s.reader;
  const layout = prefs.layout ?? 'scroll';
  const script = SCRIPTS.find((x) => x.id === prefs.script) ?? SCRIPTS[0];
  const textKind = script.text ?? 'ar';
  const [ar, setAr] = useState<{ kind: string; data: string[][] } | null>(null);
  const [fr, setFr] = useState<string[][] | null>(null);
  const [error, setError] = useState(false);
  const [panel, setPanel] = useState(false);
  /** Mode focus (mode page) : on masque tout sauf le mushaf. */
  const [focusMode, setFocusMode] = useState(false);
  /** Verset à afficher en haut de l'écran après un changement de mode (numéro absolu). */
  const [focus, setFocus] = useState<number | null>(() => (start === 'resume' ? s.readerAbs : null));
  /** Choix fait dans « Aller à » : on va au début de la sourate ou du juz, pas au marque-page. */
  const fromGoto = useRef(false);
  const markAbs = s.bookmark ? absOf(s.bookmark.s, s.bookmark.n) : -1;

  useEffect(() => {
    if (!panel) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPanel(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panel]);

  useEffect(() => {
    if (layout !== 'scroll') return;
    loadArabic(textKind).then((data) => setAr({ kind: textKind, data })).catch(() => setError(true));
  }, [textKind, layout]);
  useEffect(() => { if (prefs.french && !fr) loadFrench().then(setFr).catch(() => toast('La traduction n\'a pas pu être chargée.')); }, [prefs.french]);

  // En mode page, on affiche une page : celle du marque-page s'il est dans la portion choisie, sinon la première.
  const pageMode = layout === 'page';
  let page = 1;
  if (target.mode === 'page') page = target.page;
  else {
    const [a0, b0] = versesOf(target);
    page = pageOf(markAbs >= a0 && markAbs <= b0 ? markAbs : a0);
  }
  const shown: ReaderTarget = pageMode ? { mode: 'page', page } : target.mode === 'page' ? { mode: 'juz', juz: juzOf(pageFirstVerse(target.page)) } : target;
  // Mode page : en arrivant sur un verset précis (portion du jour, « J'ai lu jusqu'à… »), on le fait briller un instant.
  useEffect(() => {
    if (!pageMode || focus === null) return;
    const v = focus;
    const tm = window.setTimeout(() => {
      const els = document.querySelectorAll<HTMLElement>(`.mushaf [data-abs="${v}"]`);
      els.forEach((el) => el.classList.add('flash-word'));
      window.setTimeout(() => els.forEach((el) => el.classList.remove('flash-word')), 2600);
      setFocus(null);
    }, 400);
    return () => window.clearTimeout(tm);
  }, [pageMode, focus, page]);
  // Mode page : dès qu'une page est affichée, on la fixe. Sinon, poser ou retirer un marque-page
  // changerait la page calculée ci-dessus, et le lecteur se retrouverait ailleurs sans l'avoir voulu.
  useLayoutEffect(() => { if (pageMode && target.mode !== 'page') setTarget({ mode: 'page', page }); }, [pageMode, target.mode, page]);
  const [a, b] = versesOf(shown);

  // Défilement : tout le Coran forme un seul rouleau de 604 pages. Seules les pages proches de l'écran
  // sont dessinées ; les autres gardent leur place (hauteur mesurée, ou estimée tant qu'elle ne l'est pas).
  const startPage = () => pageOf(focus !== null ? focus : !fromGoto.current && markAbs >= a && markAbs <= b ? markAbs : a);
  const navKey = `${a}:${focus ?? ''}`;
  const winRef = useRef<{ key: string; c: number } | null>(null);
  const [, redraw] = useState(0);
  // Nouvelle navigation (autre sourate ou juz, verset à atteindre) : on dessine les pages autour de la destination.
  const w0 = winRef.current;
  if (!w0 || (focus !== null ? w0.key !== navKey : w0.key.split(':')[0] !== String(a))) winRef.current = { key: navKey, c: startPage() };
  const win = winRef.current!;
  const setWin = (w: { key: string; c: number }) => { winRef.current = w; redraw((x) => x + 1); };
  const center = useRef(win.c);
  center.current = win.c;
  /** Mesures des pages pour l'affichage en cours (écriture, taille, espacement, traduction, largeur). */
  const hKey = `${prefs.paper ? 1 : 0}|${textKind}|${prefs.size + (script.size ?? 0)}|${prefs.spacing ?? script.spacing ?? 2.1}|${prefs.french && fr ? prefs.frSize ?? 14 : 0}|${typeof window !== 'undefined' ? window.innerWidth : 0}`;
  const sizes = sizesFor(hKey);
  /** Mesures faites en arrière-plan, appliquées quand on ne défile pas (pour ne pas gêner le défilement). */
  const dirty = useRef(false);
  const lastScroll = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  /** Repère qui ne doit pas bouger à l'écran quand des pages au-dessus changent de hauteur. */
  const keep = useRef<{ el: Element; y: number } | null>(null);

  useEffect(() => {
    if (shown.mode === 'page') {
      const first = posOf(a);
      onTitle([`Page ${shown.page} · ${SURAHS[first.s - 1][1]}`, `Juz ${juzOf(a)} · ${JUZ_NAMES[juzOf(a) - 1]}`]);
    }
  }, [shown.mode, a]);

  // Dans Lire, la barre tout-en-un remplace le titre de l'écran : toute la place va au texte.
  useEffect(() => {
    document.body.classList.add('immersive');
    return () => document.body.classList.remove('immersive');
  }, []);
  useEffect(() => { if (!pageMode) setFocusMode(false); }, [pageMode]);
  /**
 * Mesure en arrière-plan, une à une, les pages proches de la lecture (dans un bloc invisible),
 * pour que leur place soit exacte avant qu'on y arrive : rien ne saute pendant le défilement.
 */
function Measurer({ sizes, near, lastScroll, render, onMeasured }: {
  sizes: Sizes; near: { current: number }; lastScroll: { current: number };
  render: (p: number) => ComponentChildren; onMeasured: () => void;
}) {
  const [p, setP] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const next = () => {
    const c = near.current;
    for (let d = 0; d <= 40; d++) {
      for (const q of [c + d, c - d]) if (q >= 1 && q <= TOTAL_PAGES && !sizes.h.has(q)) return q;
    }
    return null;
  };
  const first = useRef(true);
  useEffect(() => {
    if (p !== null) return;
    let tm = 0, alive = true;
    const tick = () => {
      if (!alive) return;
      // Pas pendant le défilement, ni avant que les polices soient prêtes.
      if (Date.now() - lastScroll.current < 300) { tm = window.setTimeout(tick, 300); return; }
      const q = next();
      if (q === null) { tm = window.setTimeout(tick, 1000); return; }
      setP(q);
    };
    const start = () => { tm = window.setTimeout(tick, first.current ? 600 : 60); first.current = false; };
    if (document.fonts?.ready) document.fonts.ready.then(start); else start();
    return () => { alive = false; window.clearTimeout(tm); };
  }, [sizes, p]);
  useLayoutEffect(() => {
    if (p === null || !box.current) return;
    const h = box.current.offsetHeight;
    if (h > 0 && !sizes.h.has(p)) { sizes.h.set(p, h); onMeasured(); }
    setP(null);
  }, [p]);
  return p === null ? null : <div ref={box} class="pgb measure" aria-hidden="true">{render(p)}</div>;
}

/** Fenêtre « Aller à » ouverte, et menu ⋯ d'un verset (numéro absolu). */
  const [goto, setGoto] = useState(false);
  const [verseMenu, setVerseMenu] = useState<number | null>(null);
  // La barre flottante du bas (Défilement / Page / FR) a été retirée le 17/12/2026 : tout se règle dans « Aa ».
  // À l'ouverture du mode Page, une bulle explique le mode focus (2 s, à chaque passage en mode Page, jusqu'au premier usage du mode focus).
  const [focusTip, setFocusTip] = useState(false);
  useEffect(() => {
    if (!focusTip) return;
    const t = window.setTimeout(() => setFocusTip(false), 2000);
    return () => clearTimeout(t);
  }, [focusTip]);
  useEffect(() => {
    if (!pageMode) return;
    document.body.classList.add('pagemode');
    return () => document.body.classList.remove('pagemode');
  }, [pageMode]);
  // Pouce des gestes (une seule fois, au premier passage en mode Page) : il passe avant la barre et la bulle.
  const [gesture, setGesture] = useState(false);
  useEffect(() => {
    document.body.classList.toggle('gesture-on', gesture);
    return () => document.body.classList.remove('gesture-on');
  }, [gesture]);
  const focusTipAfter = () => { if (!getState().focusHintSeen) setFocusTip(true); };
  useEffect(() => {
    if (!pageMode) { setGesture(false); return; }
    if (!getState().gestureHintSeen) { setGesture(true); return; }
    // La bulle ne s'affiche plus une fois le mode focus utilisé (focusHintSeen : mis à vrai au premier passage en focus).
    const t = window.setTimeout(focusTipAfter, 1200);
    return () => clearTimeout(t);
  }, [pageMode]);
  const gestureDone = () => {
    update({ gestureHintSeen: true });
    setGesture(false); // le pouce a déjà montré le mode focus : pas de bulle juste après
  };
  useEffect(() => { if (focusMode) setFocusTip(false); }, [focusMode]);

  /** Bas de la barre d'outils : c'est là que commence la zone de lecture. */
  const barBottom = () => (document.querySelector('.tools')?.getBoundingClientRect().bottom ?? 0);
  /** Verset en haut de la zone de lecture et son décalage (en px) sous la barre : la position exacte du lecteur. */
  const anchor = useRef<{ abs: number; off: number } | null>(null);
  /** Position à retrouver après un changement d'affichage (traduction, taille, écriture, espacement). */
  const restore = useRef<{ abs: number; off: number } | null>(null);
  /** Dernière navigation déjà placée : on ne se replace pas tout seul quand le texte se recharge. */
  const placed = useRef('');
  /** Verset d'où l'on vient en passant au mode page : on y revient si l'on n'a pas tourné la page. */
  const fromVerse = useRef<number | null>(null);
  /** Jusqu'à quand un placement est en cours (les pages dessinées ne suivent pas l'écran pendant ce temps). */
  const placing = useRef(0);

  /** Place un verset (ou une en-tête) juste sous la barre, puis recommence une fois les polices chargées. */
  const placeAt = (el: Element, off = 0) => {
    // Le verset est recherché par son identifiant à chaque essai : s'il a été redessiné entre-temps, on le retrouve.
    const id = el.id;
    const go = () => {
      const e = el.isConnected ? el : id ? document.getElementById(id) : null;
      if (e) window.scrollBy(0, e.getBoundingClientRect().top - barBottom() - off);
    };
    // Pendant le placement, les pages dessinées restent autour du verset visé. Sur iPhone, le premier
    // déplacement peut être ignoré quand la page vient de grandir d'un coup (passage du mode Page au Défilement) :
    // sans cela, l'appli dessinait le début du Coran et l'on se retrouvait à Al-Fatiha.
    placing.current = Date.now() + 1500;
    go();
    document.fonts?.ready.then(() => requestAnimationFrame(go));
    // Sur iPhone, le clavier qui se ferme (après « Aller à » une page) ou la barre de Safari qui bouge
    // déplacent l'écran juste après : on se replace encore un peu plus tard, sauf si le lecteur a touché l'écran.
    let touched = false;
    const stop = () => { touched = true; placing.current = 0; };
    window.addEventListener('touchstart', stop, { once: true, passive: true });
    window.addEventListener('wheel', stop, { once: true, passive: true });
    for (const ms of [60, 250, 600, 1000, 1400]) window.setTimeout(() => { if (!touched) go(); }, ms);
    window.setTimeout(() => { window.removeEventListener('touchstart', stop); window.removeEventListener('wheel', stop); }, 1500);
  };

  // Défilement : se placer quand on arrive (reprise, marque-page, « Aller à », changement de mode).
  // Rien ne bouge ensuite tant qu'on ne navigue pas : ni recharger le texte, ni poser un marque-page.
  useLayoutEffect(() => {
    if (pageMode) { placed.current = ''; return; }
    if (!ar || ar.kind !== textKind) return;
    if (focus !== null) {
      const { s: fs, n: fn } = posOf(focus);
      const el = document.getElementById(`v${fs}-${fn}`);
      placed.current = `${a}`;
      setFocus(null);
      if (el) {
        placeAt(el);
        el.classList.add('flash');
        window.setTimeout(() => el.classList.remove('flash'), 1600);
        return;
      }
    }
    if (placed.current === `${a}`) return;
    placed.current = `${a}`;
    // Le marque-page s'il est dans le juz ou la sourate ouverts (hors « Aller à »), sinon leur début.
    const explicit = fromGoto.current;
    fromGoto.current = false;
    if (!explicit && markAbs >= a && markAbs <= b) {
      const el = document.getElementById(`v${s.bookmark!.s}-${s.bookmark!.n}`);
      if (el) { placeAt(el, window.innerHeight / 4); return; }
    }
    const { s: ss, n: sn } = posOf(a);
    const head = a === juzVerses(juzOf(a))[0] ? document.getElementById(`j${juzOf(a)}`) : sn === 1 ? document.getElementById(`s${ss}`) : null;
    const el = head ?? document.getElementById(`v${ss}-${sn}`);
    if (!el || (juzOf(a) === 1 && a === 1)) { window.scrollTo(0, 0); return; }
    placeAt(el);
  }, [ar, a, pageMode, focus]);

  // Après un changement d'affichage : retrouver exactement le même verset, au même endroit de l'écran.
  useLayoutEffect(() => {
    const r = restore.current;
    if (!r || pageMode || !ar || ar.kind !== textKind || (prefs.french && !fr)) return;
    const { s: rs, n: rn } = posOf(r.abs);
    const el = document.getElementById(`v${rs}-${rn}`);
    restore.current = null;
    if (el) placeAt(el, r.off);
  });

  /** Retient l'élément en haut de l'écran (verset, sinon page) et sa place dans le document. */
  const noteKeep = () => {
    const list = listRef.current;
    if (!list) return;
    const top = barBottom() + 4;
    let el: Element | null = null;
    for (const v of list.querySelectorAll('.verse[id]')) { const r = v.getBoundingClientRect(); if (r.bottom > top) { el = r.top < window.innerHeight ? v : null; break; } }
    if (!el) el = blockAt(list, top);
    keep.current = el ? { el, y: el.getBoundingClientRect().top + window.scrollY } : null;
  };
  /** Des pages au-dessus ont changé de hauteur : on décale d'autant, le texte ne bouge pas sous les yeux. */
  const holdStill = () => {
    const k = keep.current;
    if (!k || !k.el.isConnected) return;
    const y = k.el.getBoundingClientRect().top + window.scrollY;
    if (Math.abs(y - k.y) > 0.5) { window.scrollBy(0, y - k.y); }
    k.y = y;
  };
  // Après chaque dessin : mesurer les pages dessinées, puis garder le texte immobile.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || pageMode) return;
    let changed = false;
    for (const el of list.querySelectorAll<HTMLElement>('.pgb.on')) {
      const pg = Number(el.dataset.p), h = el.offsetHeight;
      if (h > 0 && Math.abs((sizes.h.get(pg) ?? 0) - h) > 0.5) { sizes.h.set(pg, h); changed = true; }
      if (h > 0) sizes.shown.set(pg, h);
    }
    holdStill();
    // Premières pages mesurées : on peut estimer la hauteur des autres ; on redessine en gardant le texte immobile.
    if (changed && sizes.ratio === null) { calibrate(sizes, baseFor(ar, fr && prefs.french ? fr : null)); noteKeep(); redraw((x) => x + 1); }
    else if (changed) calibrate(sizes, baseFor(ar, fr && prefs.french ? fr : null));
  });
  // Polices chargées, traduction affichée… : la hauteur change, on garde le texte immobile.
  useEffect(() => {
    const list = listRef.current;
    if (!list || pageMode || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => holdStill());
    ro.observe(list);
    return () => ro.disconnect();
  }, [pageMode, !!ar]);

  // En défilement : retenir le verset en haut de l'écran (pour les menus et le changement de mode).
  const [here, setHere] = useState<number | null>(null);
  useEffect(() => {
    if (pageMode) return;
    let queued = false;
    let saveTimer: number | undefined;
    /** Dernier verset en haut de l'écran pas encore enregistré. */
    let pending: number | null = null;
    const flush = () => { window.clearTimeout(saveTimer); if (pending !== null) { update({ readerAbs: pending }); pending = null; } };
    let idleTm = 0;
    const onScroll = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        const y = window.scrollY;
        // Dessiner les pages autour de celle qui est à l'écran.
        lastScroll.current = Date.now();
        const list = listRef.current;
        const blk = list && blockAt(list, window.innerHeight / 2);
        const pv = blk ? Number((blk as HTMLElement).dataset.p) : win.c;
        if (Math.abs(pv - win.c) > 1 && Date.now() > placing.current) { setWin({ key: win.key, c: pv }); }
        noteKeep();
        // Mesures faites en arrière-plan : appliquées quand le défilement s'arrête.
        window.clearTimeout(idleTm); idleTm = window.setTimeout(() => { if (dirty.current) { dirty.current = false; for (const [q, v] of sizes.h) sizes.shown.set(q, v); noteKeep(); redraw((x) => x + 1); } }, 400);
        const v = topVisibleVerse();
        if (v === null || restore.current) return; // texte en cours de chargement ou position à retrouver
        setHere(v);
        const { s: vs, n: vn } = posOf(v);
        const vel = document.getElementById(`v${vs}-${vn}`);
        if (vel) anchor.current = { abs: v, off: vel.getBoundingClientRect().top - barBottom() };
        // Retenir le verset lu, pour reprendre au même endroit à la réouverture.
        pending = v; window.clearTimeout(saveTimer); saveTimer = window.setTimeout(flush, 500);
      });
    };
    // On quitte Lire ou l'appli passe en arrière-plan : enregistrer tout de suite le dernier verset lu.
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    onScroll();
    return () => { window.clearTimeout(idleTm); window.removeEventListener('scroll', onScroll); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', flush); flush(); };
  }, [pageMode, a, ar, win.c, win.key]);

  /** Premier verset visible sous la barre d'outils, en mode défilement. */
  const topVisibleVerse = () => {
    const limit = (document.querySelector('.tools')?.getBoundingClientRect().bottom ?? 0) + 4;
    for (const el of document.querySelectorAll<HTMLElement>('.verse[id]')) {
      // Un verset dont il ne reste qu'un bout visible sous la barre ne compte pas.
      const r = el.getBoundingClientRect();
      if (r.bottom > limit + 40) {
        if (r.top > window.innerHeight) return null; // pas encore dessiné à cet endroit
        const [vs, vn] = el.id.slice(1).split('-').map(Number);
        return absOf(vs, vn);
      }
    }
    return null;
  };

  const style = {
    '--qf': `${script.font}, "Scheherazade New", serif`,
    '--qs': `${prefs.size + (script.size ?? 0)}px`,
    '--lh': String(prefs.spacing ?? script.spacing ?? 2.1),
    '--fs': `${prefs.frSize ?? 14}px`,
  };
  /**
   * Curseurs de taille de la fenêtre « Aa » (17/12/2026) : pendant le glissement, seul l'aperçu change
   * (redessiner tout le Coran à chaque cran rendait le curseur saccadé) ; la lecture change en lâchant.
   */
  const [draft, setDraft] = useState<{ size?: number; frSize?: number }>({});
  const commitDraft = () => {
    if (draft.size === undefined && draft.frSize === undefined) return;
    setPrefs({ ...(draft.size !== undefined ? { size: draft.size } : {}), ...(draft.frSize !== undefined ? { frSize: draft.frSize } : {}) });
    setDraft({});
  };
  const setPrefs = (p: Partial<typeof prefs>) => {
    // Changement d'affichage en défilement : on retiendra le verset en haut de l'écran pour y revenir exactement.
    if (!pageMode && anchor.current && ('french' in p || 'size' in p || 'spacing' in p || 'script' in p || 'frSize' in p)) restore.current = { ...anchor.current };
    update({ reader: { ...prefs, ...p } });
  };
  const level = nearestLevel(prefs.size);
  const toggleFocus = () => {
    const on = !focusMode;
    // L'écran entier passe en focus en même temps que le mushaf (sinon, pendant une image, la page est
    // mesurée sur un écran à moitié changé : le cadre grandissait puis rapetissait).
    document.body.classList.toggle('focus', on);
    setFocusMode(on);
    if (on) {
      window.scrollTo(0, 0);
      if (!s.focusHintSeen) { toast('Mode focus · touchez la page pour revenir'); update({ focusHintSeen: true }); }
    }
  };
  useEffect(() => {
    document.body.classList.toggle('focus', focusMode);
    return () => document.body.classList.remove('focus');
  }, [focusMode]);

  // Fenêtres du bas (réglages, menu d'un verset) : on peut les fermer en les faisant glisser vers le bas.
  const verseSwipe = useSwipeClose(() => setVerseMenu(null));


  const removeBookmark = () => { update({ bookmark: null }); toast('Marque-page retiré'); };
  const mark = (abs: number) => {
    // Sur le verset déjà marqué, le même geste retire le marque-page.
    if (abs === markAbs) { removeBookmark(); return; }
    const { s: si, n } = posOf(abs);
    update({ bookmark: { s: si, n } });
    toast(`Marque-page posé : ${SURAHS[si - 1][1]}, verset ${n} (page ${pageOf(abs)})`);
  };

  // Défilement : appui long sur un verset = marque-page (30/12/2026, à sa demande, comme en mode Page) ;
  // avant, un simple toucher le posait, parfois sans le vouloir en faisant défiler.
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  const pressEnd = () => { if (press.current) clearTimeout(press.current.timer); press.current = null; };
  const pressStart = (e: PointerEvent, abs: number) => {
    pressEnd();
    if ((e.target as HTMLElement).closest('button')) return;
    const p = { x: e.clientX, y: e.clientY, timer: 0 };
    p.timer = window.setTimeout(() => { press.current = null; mark(abs); navigator.vibrate?.(15); }, 550);
    press.current = p;
  };
  const pressMove = (e: PointerEvent) => { const p = press.current; if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) pressEnd(); };
  useEffect(() => { window.addEventListener('scroll', pressEnd, { passive: true }); return () => window.removeEventListener('scroll', pressEnd); }, []);

  const go = (t: ReaderTarget) => { setTarget(t); window.scrollTo(0, 0); };
  const toPageOr = (t: ReaderTarget) => go(pageMode ? { mode: 'page', page: pageOf(versesOf(t)[0]) } : t);
  const setLayout = (l: 'scroll' | 'page') => {
    if (l === layout) return;
    // Rester au même endroit du Coran en changeant de mode.
    if (l === 'page') {
      const v = topVisibleVerse() ?? a;
      fromVerse.current = v;
      setTarget({ mode: 'page', page: pageOf(v) });
      window.scrollTo(0, 0);
    } else {
      // Le verset d'où l'on venait si l'on est resté sur sa page, sinon le marque-page s'il est sur cette page,
      // sinon le premier verset de la page.
      const back = fromVerse.current;
      const v = back !== null && back >= a && back <= b ? back : markAbs >= a && markAbs <= b ? markAbs : a;
      fromVerse.current = null;
      setFocus(v);
      setTarget({ mode: 'juz', juz: juzOf(v) });
    }
    setPrefs({ layout: l });
  };

  /** Aller au marque-page, dans le mode de lecture en cours. */
  const goBookmark = () => {
    if (!s.bookmark) { toast('Pas encore de marque-page : appui long sur un verset pour en poser un'); return; }
    openAt(absOf(s.bookmark.s, s.bookmark.n));
  };
  /** Ouvrir un verset précis, dans le mode de lecture en cours (marque-page). */
  const openAt = (v: number) => {
    if (pageMode) { go({ mode: 'page', page: pageOf(v) }); return; }
    setFocus(v);
    setTarget({ mode: 'juz', juz: juzOf(v) });
  };

  /** Contenu d'une page en mode défilement : repère du juz, en-tête de sourate, « Page N », versets. */
  const pageRows = (p: number, live: boolean) => {
    const out: VNode[] = [];
    if (!ar || ar.kind !== textKind) return out;
    const [from, to] = pageVerses(p);
    for (let i = from; i <= to; i++) {
      const { s: si, n } = posOf(i);
      const j = juzOf(i);
      if (i === juzVerses(j)[0]) out.push(<div class="juzmark" id={live ? `j${j}` : undefined} key={`j${j}`}><span>Juz {j} · {JUZ_NAMES[j - 1]}</span></div>);
      if (n === 1) {
        const m = SURAHS[si - 1];
        out.push(<div class="sura" id={live ? `s${si}` : undefined} key={`s${si}`}><Unwan s={si} /><small>Sourate {si} · {m[1]} · {m[2]} · {m[3]} versets</small></div>);
        if (si !== 1 && si !== 9) out.push(<div class="bism" key={`b${si}`}><ColoredAyah text={BISMILLAH} s={1} n={1} /></div>);
      }
      if (i === from) out.push(<div class="pagemark" key={`p${p}`}>Page {p}</div>);
      out.push(
        <div key={i} id={live ? `v${si}-${n}` : undefined} class={`verse ${i === markAbs ? 'marked' : ''}`} role="button" tabIndex={0} aria-label={`Sourate ${si}, verset ${n}`}
          onPointerDown={(e) => pressStart(e, i)} onPointerMove={pressMove} onPointerUp={pressEnd} onPointerCancel={pressEnd}
          onContextMenu={(e) => e.preventDefault()} onKeyDown={(e) => { if (e.key === 'Enter') mark(i); }}>
          <span class="vh">
            <button class="vmore" aria-label={`Options du verset ${si}:${n}`} onClick={(e) => { e.stopPropagation(); setVerseMenu(i); }}>⋯</button>
          </span>
          <span class="ar"><ColoredAyah text={ar.data[si - 1][n - 1]} s={si} n={n} />{' '}
            {script.id === 'medine' ? <span class="num hafs">{'۝' + toArabicDigits(n)}</span> : <span class="num">﴿{toArabicDigits(n)}﴾</span>}
          </span>
          {prefs.french && fr && <span class="fr"><b>{n}</b><span>{fr[si - 1][n - 1]}</span></span>}
        </div>,
      );
    }
    return out;
  };

  const rows = [];
  if (!pageMode && ar && ar.kind === textKind) {
    const base = baseFor(ar, prefs.french && fr ? fr : null);
    const lo = Math.max(1, win.c - DRAW_ABOVE), hi = Math.min(TOTAL_PAGES, win.c + DRAW_BELOW);
    for (let p = 1; p <= TOTAL_PAGES; p++) {
      rows.push(p >= lo && p <= hi
        ? <div class="pgb on" data-p={p} key={p}>{pageRows(p, true)}</div>
        : <div class="pgb" data-p={p} key={p} style={{ height: `${Math.round(heightOf(sizes, base, p))}px` }}><span>Page {p}</span></div>);
    }
  }

  // Les menus suivent le verset en cours de lecture.
  const reading = !pageMode && here !== null ? here : a;
  const curJuz = pageMode ? juzOf(a) : juzOf(reading);
  const curSura = pageMode ? posOf(a).s : posOf(reading).s;
  const curPage = pageMode ? page : pageOf(reading);
  const curHizb = hizbOf(pageMode ? a : reading);
  useEffect(() => {
    if (pageMode) return;
    const j = juzOf(reading), { s: rs } = posOf(reading);
    onTitle([`Juz ${j} · ${JUZ_NAMES[j - 1]}`, `${SURAHS[rs - 1][1]} · page ${pageOf(reading)}`]);
  }, [pageMode, reading]);

  /** Repère glissé jusqu'à une page (mode défilement) : le texte défile en direct, comme sur iPhone. */
  const jumpToPage = useCallback((pg: number, final: boolean) => {
    const to = () => {
      const el = listRef.current?.querySelector(`.pgb[data-p="${pg}"]`);
      if (el) window.scrollBy(0, el.getBoundingClientRect().top - barBottom());
    };
    to();
    // En lâchant : se recaler une fois la page dessinée.
    if (final) requestAnimationFrame(() => requestAnimationFrame(to));
  }, []);

  return (
    <>
      <div class="tools rbar">
        <button class="where" aria-label="Aller à une sourate, un juz ou une page" onClick={() => setGoto(true)}>
          <span class="medal">{curSura}</span>
          <span class="wtxt">
            <b>{SURAHS[curSura - 1][1]}<span class="war">{SURAHS[curSura - 1][0]}</span></b>
            <small>Page {curPage} · Juz {curJuz} · Hizb {curHizb}</small>
          </span>
          <svg class="chev" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        <button class={`ibtn ${s.bookmark ? 'on' : ''}`} aria-label={s.bookmark ? 'Aller au marque-page' : 'Marque-page'} onClick={goBookmark}>
          <svg viewBox="0 0 24 24" fill={s.bookmark ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z" /></svg>
        </button>
        <button class="ibtn aa" aria-label="Réglages de lecture" aria-expanded={panel} onClick={() => setPanel(true)}>Aa</button>
      </div>

      {!pageMode && <ScrollMark page={curPage} juz={curJuz} onJump={jumpToPage} />}

      {gesture && pageMode && <GestureHint onDone={gestureDone} />}
      {focusTip && pageMode && (
        <div class="focus-tip" aria-live="polite">
          <span class="ft-tap" aria-hidden="true"><i /></span>
          <span>Touchez la page<br />pour passer en <b>mode focus</b></span>
        </div>
      )}

      {goto && <GoTo cur={{ sura: curSura, juz: curJuz, page: curPage }} bookmark={s.bookmark}
        onClose={() => setGoto(false)}
        onBookmark={() => { setGoto(false); goBookmark(); }}
        onGo={(t) => {
          // Fermer le clavier tout de suite (numéro de page tapé), avant de se placer.
          (document.activeElement as HTMLElement | null)?.blur?.();
          setGoto(false);
          fromGoto.current = true;
          // Une page en mode défilement : se placer sur son premier verset.
          if (t.mode === 'page' && !pageMode) { const v = pageFirstVerse(t.page); setFocus(v); setTarget({ mode: 'juz', juz: juzOf(v) }); return; }
          toPageOr(t);
        }} />}

      {verseMenu !== null && (() => {
        const v = verseMenu, { s: vs, n: vn } = posOf(v);
        const text = () => `${ar?.data[vs - 1][vn - 1] ?? ''}${fr ? `\n\n${fr[vs - 1][vn - 1]}` : ''}\n\nSourate ${SURAHS[vs - 1][1]} (${vs}), verset ${vn}`;
        const close = () => setVerseMenu(null);
        return (
          <div class="sheet-backdrop" onClick={close}>
            <div class="sheet vmenu" role="dialog" aria-label={`Verset ${vs}:${vn}`} onClick={(e) => e.stopPropagation()} {...verseSwipe}>
              <div class="sheet-head"><b>{SURAHS[vs - 1][1]} · verset {vn}</b><button class="close" aria-label="Fermer" onClick={close}>✕</button></div>
              {followingAt(v) && <button class="vact" onClick={() => { stopHere(v); close(); }}>Je me suis {s.gender === 'm' ? 'arrêté' : 'arrêtée'} ici</button>}
              <button class="vact" onClick={() => { mark(v); close(); }}>{v === markAbs ? 'Retirer le marque-page' : 'Poser le marque-page ici'}</button>
              <button class="vact" onClick={async () => {
                try { await navigator.clipboard.writeText(text()); toast('Verset copié'); } catch { toast("La copie n'a pas pu se faire"); }
                close();
              }}>Copier le verset{prefs.french ? ' (arabe et français)' : ''}</button>
              {typeof navigator.share === 'function' && (
                <button class="vact" onClick={async () => { try { await navigator.share({ text: text() }); } catch { /* partage annulé */ } close(); }}>Partager</button>
              )}
            </div>
          </div>
        );
      })()}

      {panel && (() => {
        // Fenêtre « Aa » (maquette https://claude.ai/artifact/4ThSAy4djDuxt3ZNu5Sq9H, validée le 17/12/2026) :
        // aperçu en direct (94:5), vignettes, curseurs fins, un seul choix de thème ; se ferme en glissant vers le bas.
        const theme = prefs.paper ? 'papier' : isDark() ? 'sombre' : 'clair';
        const setLook = (t: 'clair' | 'papier' | 'sombre') => { setTheme(t === 'sombre' ? 'dark' : 'light'); setPrefs({ paper: t === 'papier' }); };
        const spacing = prefs.spacing ?? script.spacing ?? 2.1;
        const frLevel = FR_SIZES.indexOf(prefs.frSize ?? 14);
        const dLevel = draft.size !== undefined ? nearestLevel(draft.size) : level;
        const dFrLevel = draft.frSize !== undefined ? FR_SIZES.indexOf(draft.frSize) : frLevel;
        const pct = (v: number, max: number) => ({ '--v': `${(v / max) * 100}%` });
        const prevAr = ar && ar.kind === textKind ? ar.data[93][4] : null;
        return (
          <BigSheet compact label="Réglages de lecture" onClose={() => { commitDraft(); setPanel(false); }}>
            <div class="aa">
              <div class={`aa-prev ${prefs.paper ? 'paper' : ''}`} style={{ ...style,
                ...(draft.size !== undefined ? { '--qs': `${draft.size + (script.size ?? 0)}px` } : {}),
                ...(draft.frSize !== undefined ? { '--fs': `${draft.frSize}px` } : {}) }}>
                {pageMode ? (
                  <><span class="aa-mini pg big" aria-hidden="true">{Array.from({ length: 15 }, () => <i />)}</span>
                    <small>Mushaf de Médine · 15 lignes, comme le papier</small></>
                ) : (
                  <>{prevAr && <div class="ar">{prevAr}</div>}
                    {prefs.french && fr && <div class="fr">{fr[93][4]}</div>}</>
                )}
              </div>

              <div><h3 class="aa-lbl">Mode de lecture</h3><div class="aa-tiles">
                <button class="aa-tile" aria-pressed={!pageMode} onClick={() => setLayout('scroll')}>
                  <span class="aa-mini" aria-hidden="true"><i /><i style="width:78%;margin-left:auto" /><i /></span>Défilement</button>
                <button class="aa-tile" aria-pressed={pageMode} onClick={() => { if (!pageMode && !getState().gestureHintSeen) setPanel(false); setLayout('page'); }}>
                  <span class="aa-mini pg" aria-hidden="true">{Array.from({ length: 8 }, () => <i />)}</span>Page</button>
              </div></div>

              {!pageMode && (
                <>
                  <div><h3 class="aa-lbl">Écriture</h3><div class="aa-tiles three">
                    {SCRIPTS.map((x) => (
                      <button class="aa-tile" aria-pressed={x.id === script.id} onClick={() => setPrefs({ script: x.id, spacing: null })}>
                        <span class="aa-word" style={{ fontFamily: `${x.font}, serif` }}>يُسۡرًا</span>{x.short}</button>
                    ))}
                  </div></div>
                  <div><h3 class="aa-lbl">Taille de l'arabe</h3><div class="aa-range">
                    <span class="s" aria-hidden="true">ع</span>
                    <input type="range" min={0} max={SIZES.length - 1} value={dLevel} style={pct(dLevel, SIZES.length - 1)} aria-label="Taille de l'arabe"
                      onInput={(e) => setDraft({ ...draft, size: SIZES[Number((e.target as HTMLInputElement).value)] })}
                      onChange={(e) => { setPrefs({ size: SIZES[Number((e.target as HTMLInputElement).value)] }); setDraft(({ size: _, ...d }) => d); }} />
                    <span class="l" aria-hidden="true">ع</span>
                  </div></div>
                  <div class="aa-grp">
                    <label class="aa-tg">Traduction française
                      <input type="checkbox" class="switch" checked={prefs.french} onChange={() => setPrefs({ french: !prefs.french })} /></label>
                    {prefs.french && (
                      <div class="aa-range">
                        <span class="s fr" aria-hidden="true">A</span>
                        <input type="range" min={0} max={FR_SIZES.length - 1} value={dFrLevel} style={pct(dFrLevel, FR_SIZES.length - 1)} aria-label="Taille du français"
                          onInput={(e) => setDraft({ ...draft, frSize: FR_SIZES[Number((e.target as HTMLInputElement).value)] })}
                          onChange={(e) => { setPrefs({ frSize: FR_SIZES[Number((e.target as HTMLInputElement).value)] }); setDraft(({ frSize: _, ...d }) => d); }} />
                        <span class="l fr" aria-hidden="true">A</span>
                      </div>
                    )}
                    <label class="aa-tg">Lignes aérées
                      <input type="checkbox" class="switch" checked={spacing >= 2.5} onChange={() => setPrefs({ spacing: spacing >= 2.5 ? 2.1 : 2.6 })} /></label>
                  </div>
                </>
              )}

              <div><h3 class="aa-lbl">Thème</h3><div class="aa-tiles three">
                {([['clair', 'Clair'], ['papier', 'Papier'], ['sombre', 'Sombre']] as const).map(([id, name]) => (
                  <button class="aa-tile" aria-pressed={theme === id} onClick={() => setLook(id)}>
                    <span class={`aa-th ${id}`} aria-hidden="true">بِسۡمِ</span>{name}</button>
                ))}
              </div></div>

              {pageMode && <button class="aa-link" onClick={() => { setPanel(false); setGesture(true); }}>Revoir les gestes du mode Page</button>}
            </div>
          </BigSheet>
        );
      })()}

      {pageMode ? (
        <PageView page={page} onPage={(p) => go({ mode: 'page', page: p })} markAbs={markAbs} onMark={mark} paper={prefs.paper}
          focus={focusMode} onToggleFocus={toggleFocus} />
      ) : (
        <>
          <div ref={listRef} class={`reader ${prefs.paper ? 'paper' : ''}`} style={style}>
            {error ? <p class="loading">Le texte n'a pas pu être chargé. Vérifiez la connexion puis rouvrez cet onglet.</p>
              : rows.length === 0 ? <p class="loading">Chargement du Coran…</p> : rows}
            {rows.length > 0 && <Measurer sizes={sizes} near={center} lastScroll={lastScroll} render={(p) => pageRows(p, false)}
              onMeasured={() => { dirty.current = true; }} />}
          </div>
        </>
      )}
    </>
  );
}

/** Fenêtre « Aller à » : une sourate (avec recherche), un juz ou une page, et le marque-page. */
function GoTo({ cur, bookmark, onClose, onGo, onBookmark }: {
  cur: { sura: number; juz: number; page: number };
  bookmark: { s: number; n: number } | null;
  onClose: () => void; onGo: (t: ReaderTarget) => void; onBookmark: () => void;
}) {
  const [tab, setTab] = useState<'sura' | 'juz' | 'page'>('sura');
  const [q, setQ] = useState('');
  const [pg, setPg] = useState(String(cur.page));
  const list = useRef<HTMLDivElement>(null);
  const swipe = useSwipeClose(onClose);
  // Ouvrir la liste sur la sourate ou le juz en cours.
  useLayoutEffect(() => {
    list.current?.querySelector<HTMLElement>('.gorow.cur')?.scrollIntoView({ block: 'center' });
  }, [tab]);
  const plain = (x: string) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ'’\-\s]/g, '');
  const qq = plain(q.trim());
  const suras = SURAHS.map((x, i) => ({ x, n: i + 1 })).filter(({ x, n }) =>
    !qq || String(n) === q.trim() || plain(x[1]).includes(qq) || plain(x[2]).includes(qq) || x[0].includes(q.trim()));
  const pageNum = Math.min(Math.max(parseInt(pg, 10) || 0, 0), TOTAL_PAGES);
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet goto" role="dialog" aria-label="Aller à" onClick={(e) => e.stopPropagation()} {...swipe}>
        <div class="sheet-head"><b>Aller à</b><button class="close" aria-label="Fermer" onClick={onClose}>✕</button></div>
        <div class="seg goseg" role="tablist">
          <button role="tab" aria-pressed={tab === 'sura'} onClick={() => setTab('sura')}>Sourate</button>
          <button role="tab" aria-pressed={tab === 'juz'} onClick={() => setTab('juz')}>Juz</button>
          <button role="tab" aria-pressed={tab === 'page'} onClick={() => setTab('page')}>Page</button>
        </div>
        {bookmark && (
          <button class="gomark" onClick={onBookmark}>Reprendre au marque-page · {SURAHS[bookmark.s - 1][1]} {bookmark.n}</button>
        )}
        {tab === 'sura' && <input class="gosearch" type="search" value={q} placeholder="Chercher une sourate (nom ou numéro)" aria-label="Chercher une sourate"
          onInput={(e) => setQ((e.target as HTMLInputElement).value)} />}
        <div class="golist" ref={list}>
          {tab === 'sura' && suras.map(({ x, n }) => (
            <button class={`gorow ${n === cur.sura ? 'cur' : ''}`} onClick={() => onGo({ mode: 'sura', sura: n })}>
              <span class="gono">{n}</span>
              <span class="gotxt"><b>{x[1]}</b><small>{x[2]} · {x[3]} versets · p. {pageOf(surahVerses(n)[0])}</small></span>
              <span class="goar">{x[0]}</span>
            </button>
          ))}
          {tab === 'sura' && suras.length === 0 && <p class="note">Aucune sourate ne correspond à « {q} ».</p>}
          {tab === 'juz' && JUZ_NAMES.map((name, i) => {
            const [ja] = juzVerses(i + 1), { s: js, n: jn } = posOf(ja);
            return (
              <button class={`gorow ${i + 1 === cur.juz ? 'cur' : ''}`} onClick={() => onGo({ mode: 'juz', juz: i + 1 })}>
                <span class="gono">{i + 1}</span>
                <span class="gotxt"><b>Juz {i + 1}</b><small>{SURAHS[js - 1][1]} {js}:{jn} · p. {pageOf(ja)}</small></span>
                <span class="goar">{name}</span>
              </button>
            );
          })}
          {tab === 'page' && (
            <form class="gopage" onSubmit={(e) => { e.preventDefault(); if (pageNum >= 1) onGo({ mode: 'page', page: pageNum }); }}>
              <label for="goto-page">Numéro de page (1 à {TOTAL_PAGES})</label>
              <div class="gopage-row">
                <input id="goto-page" type="number" inputMode="numeric" min={1} max={TOTAL_PAGES} value={pg} onInput={(e) => setPg((e.target as HTMLInputElement).value)} />
                <button class="btn teal" type="submit" disabled={pageNum < 1}>Aller</button>
              </div>
              {pageNum >= 1 && <small class="note">Page {pageNum} : {SURAHS[posOf(pageFirstVerse(pageNum)).s - 1][1]}, juz {juzOf(pageFirstVerse(pageNum))}</small>}
            </form>
          )}
        </div>
      </div>
    </div>
  );
}


/**
 * Repère de lecture en mode défilement (remplace la barre de défilement de l'iPhone, 10/12/2026) :
 * il montre la place dans le Coran entier (page sur 604), apparaît quand on défile et s'efface ensuite.
 * Comme sur iPhone : appui long dessus puis glisser pour aller vite à une page ; on lâche, on y est.
 */
function ScrollMark({ page, juz, onJump }: { page: number; juz: number; onJump: (page: number, final: boolean) => void }) {
  const [show, setShow] = useState(false);
  const [top, setTop] = useState(140);
  /** Page visée pendant qu'on fait glisser le repère (null : pas de glissement). */
  const [drag, setDrag] = useState<number | null>(null);
  const grab = useRef<HTMLDivElement>(null);
  const jump = useRef(onJump);
  jump.current = onJump;
  const hideTm = useRef(0);
  const keep = () => { setShow(true); window.clearTimeout(hideTm.current); hideTm.current = window.setTimeout(() => setShow(false), 1300); };
  useEffect(() => {
    const onScroll = () => {
      const b = document.querySelector('.tools')?.getBoundingClientRect().bottom;
      if (b) setTop(Math.round(b) + 10);
      keep();
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); window.clearTimeout(hideTm.current); };
  }, []);
  // Appui long puis glissement (écouteurs posés seulement sur la zone du repère, pas sur toute la page).
  useEffect(() => {
    const el = grab.current;
    if (!el) return;
    let timer = 0, startY = 0, dragging = false, target: number | null = null;
    const pageAt = (y: number) => {
      const r = el.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (y - r.top - 18) / Math.max(1, r.height - 36)));
      return Math.round(1 + f * (TOTAL_PAGES - 1));
    };
    const start = (e: TouchEvent) => {
      startY = e.touches[0].clientY;
      timer = window.setTimeout(() => {
        dragging = true; target = pageAt(startY); setDrag(target); window.clearTimeout(hideTm.current); setShow(true);
        navigator.vibrate?.(10);
      }, 250);
    };
    const move = (e: TouchEvent) => {
      if (!dragging) { if (Math.abs(e.touches[0].clientY - startY) > 8) window.clearTimeout(timer); return; }
      e.preventDefault();
      const t = pageAt(e.touches[0].clientY);
      if (t === target) return;
      target = t; setDrag(t);
      // Le texte suit le doigt.
      jump.current(t, false);
    };
    const end = () => {
      window.clearTimeout(timer);
      if (dragging && target !== null) jump.current(target, true);
      dragging = false; target = null; setDrag(null); keep();
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end); };
  }, []);
  const p = drag ?? page;
  const j = drag !== null ? juzOf(pageFirstVerse(drag)) : juz;
  const at = `calc(18px + (100% - 36px) * ${(p - 1) / (TOTAL_PAGES - 1)})`;
  return (
    <>
      <div class={`rscroll ${show || drag !== null ? 'show' : ''} ${drag !== null ? 'drag' : ''}`} style={{ top: `${top}px` }} aria-hidden="true">
        <i style={{ top: at }} />
        {/* L'étiquette n'apparaît que pendant le défilement rapide (appui long puis glisser), décidé le 11/12/2026. */}
        {drag !== null && <span style={{ top: at }}>p. {p} · Juz {j} · {SURAHS[posOf(pageFirstVerse(drag)).s - 1][1]}</span>}
      </div>
      <div ref={grab} class={`rscroll-grab ${show || drag !== null ? 'on' : ''}`} style={{ top: `${top}px` }} aria-hidden="true" />
    </>
  );
}

