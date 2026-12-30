// Mode page : une page du mushaf de Médine à la fois, ligne par ligne comme le mushaf imprimé.
// Les pages glissent sous le doigt, comme dans un vrai mushaf : la page suivante arrive par la gauche.
import { Unwan } from './Unwan';
import { OrnateFrame } from './OrnateFrame';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { isAllah, isRabb, RABB_EXCEPTIONS } from '../data/divine';
import { ColoredAyah } from './QuranText';
import { SURAHS, BISMILLAH, posOf, pageFirstVerse, juzOf, loadMushaf, toArabicDigits, MushafLine, TOTAL_PAGES } from '../data/quran';

interface Props {
  page: number;
  onPage: (p: number) => void;
  markAbs: number;
  onMark: (abs: number) => void;
  paper: boolean;
  /** Mode focus : seul le mushaf reste à l'écran. */
  focus: boolean;
  onToggleFocus: () => void;
  /** Glissement du doigt vers le haut sur la page : montre la barre d'affichage. */
  onSwipeUp?: () => void;
  /** Glissement vers le bas : cache la barre d'affichage. */
  onSwipeDown?: () => void;
}

/** Durée du glissement d'une page (ms). */
const TURN_MS = 280;
/** Écart entre deux pages pendant le glissement : un espace de chaque côté du double trait de séparation. */
const GAP = 20;

export function PageView({ page, onPage, markAbs, onMark, paper, focus, onToggleFocus, onSwipeUp, onSwipeDown }: Props) {
  const [pages, setPages] = useState<MushafLine[][] | null>(null);
  const [error, setError] = useState(false);
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const turning = useRef(false);

  // Toucher brièvement la page : mode focus. Appui long sur un verset : marque-page.
  const press = useRef<{ x: number; y: number; t: number; timer: number; long: boolean; moved: boolean } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) { press.current = null; return; }
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-abs]');
    const p = { x: e.clientX, y: e.clientY, t: Date.now(), timer: 0, long: false, moved: false };
    if (target) p.timer = window.setTimeout(() => { p.long = true; onMark(Number(target.dataset.abs)); navigator.vibrate?.(15); }, 550);
    press.current = p;
  };
  const onPointerMove = (e: PointerEvent) => {
    const p = press.current;
    if (p && !p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) { p.moved = true; clearTimeout(p.timer); }
  };
  const onPointerUp = () => {
    const p = press.current; press.current = null;
    if (!p) return;
    clearTimeout(p.timer);
    if (!p.long && !p.moved && Date.now() - p.t < 400) onToggleFocus();
  };

  useEffect(() => { loadMushaf().then(setPages).catch(() => setError(true)); }, []);

  // ---- Glissement des pages ----
  // La piste contient 3 pages côte à côte : [suivante, actuelle, précédente] (sens arabe).
  // Au repos, on voit celle du milieu ; décalée vers la droite, on voit la suivante.
  const setX = (px: number, animate: boolean) => {
    const el = track.current;
    if (!el) return;
    el.style.transition = animate ? `transform ${TURN_MS}ms cubic-bezier(.2,.7,.3,1)` : 'none';
    el.style.transform = `translateX(calc(-100% - ${GAP}px + ${px}px))`;
  };
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Tourne la page : 1 = suivante (la page glisse vers la droite), -1 = précédente. */
  const turn = (dir: 1 | -1) => {
    const target = page + dir;
    if (turning.current) return;
    if (target < 1 || target > TOTAL_PAGES) { setX(0, true); return; }
    if (reduceMotion()) { onPage(target); return; }
    turning.current = true;
    const w = (viewport.current?.clientWidth ?? 0) + GAP;
    setX(dir === 1 ? w : -w, true);
    window.setTimeout(() => onPage(target), TURN_MS);
  };

  // Nouvelle page affichée : on recentre la piste sans animation (la page visible ne bouge pas).
  useLayoutEffect(() => { setX(0, false); turning.current = false; }, [page, pages]);

  const drag = useRef<{ x: number; y: number; t: number; dx: number; dy: number; dir: 'h' | 'v' | null } | null>(null);
  const onTouchStart = (e: TouchEvent) => {
    if (turning.current || e.touches.length > 1) { drag.current = null; return; }
    const t = e.touches[0];
    drag.current = { x: t.clientX, y: t.clientY, t: Date.now(), dx: 0, dy: 0, dir: null };
  };
  const onTouchMove = (e: TouchEvent) => {
    const d = drag.current;
    if (!d) return;
    const t = e.touches[0];
    const dx = t.clientX - d.x, dy = t.clientY - d.y;
    if (!d.dir && Math.hypot(dx, dy) > 8) d.dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
    if (d.dir !== 'h') { d.dy = dy; return; }
    // Au bord du mushaf (page 1 ou 604), la page résiste un peu.
    const blocked = (dx > 0 && page >= TOTAL_PAGES) || (dx < 0 && page <= 1);
    d.dx = blocked ? dx * 0.25 : dx;
    setX(d.dx, false);
  };
  const onTouchEnd = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.dir === 'v' && d.dy < -40 && !focus) onSwipeUp?.();
    if (d?.dir === 'v' && d.dy > 40) onSwipeDown?.();
    if (!d || d.dir !== 'h') return;
    const w = viewport.current?.clientWidth ?? 1;
    const speed = Math.abs(d.dx) / Math.max(1, Date.now() - d.t); // px/ms
    const dir: 1 | -1 = d.dx > 0 ? 1 : -1;
    const blocked = (dir === 1 && page >= TOTAL_PAGES) || (dir === -1 && page <= 1);
    if (!blocked && (Math.abs(d.dx) > w * 0.25 || (speed > 0.5 && Math.abs(d.dx) > 30))) turn(dir);
    else setX(0, true);
  };

  if (error) return <p class="loading">Les pages n'ont pas pu être chargées. Vérifiez la connexion puis rouvrez cet onglet.</p>;
  if (!pages) return <p class="loading">Chargement du mushaf…</p>;

  const first = pageFirstVerse(page);
  const startRef = posOf(first);
  const slides = [page + 1, page, page - 1];

  return (
    <div
      class={`mushaf ${paper ? 'paper' : ''} ${focus ? 'focus' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { if (press.current) clearTimeout(press.current.timer); press.current = null; }}
      onContextMenu={(e) => e.preventDefault()}
      onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={() => { drag.current = null; setX(0, true); }}
    >
      <div class="mviewport" ref={viewport}>
        <div class="mtrack" ref={track}>
          {slides.map((p, i) => (
            <div class="mslide" key={p >= 1 && p <= TOTAL_PAGES ? p : `vide-${i}`} aria-hidden={p !== page}>
              {p >= 1 && p <= TOTAL_PAGES && <Sheet lines={pages[p - 1]} page={p} markAbs={markAbs} focus={focus} />}
            </div>
          ))}
        </div>
      </div>
      <div class="mfoot">
        <button class="marr" aria-label="Page suivante" disabled={page >= TOTAL_PAGES} onClick={() => turn(1)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6" /></svg></button>
        <span class="minfo"><b>{page}</b><small>Juz {juzOf(first)} · {SURAHS[startRef.s - 1][0]}</small></span>
        <button class="marr" aria-label="Page précédente" disabled={page <= 1} onClick={() => turn(-1)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg></button>
      </div>
    </div>
  );
}

/** Resserrement maximal d'une ligne trop longue (20 %) avant de rapetisser toute la page. */
const SQUEEZE = 1.2;
/** Espace minimal entre deux mots d'une ligne, en fraction de la taille du texte. */
const MIN_GAP = 0.1;

/** Hauteur d'une page en mode normal (hors focus) : le cadre des pages 1 et 2 la garde aussi en mode focus. */
let normalHeight = 0;

/**
 * Marque-page en mode Page (30/12/2026, signalé par elle : le surlignage était coupé entre les mots, espacés pour
 * remplir la ligne) : une seule bande par ligne, du premier au dernier mot du verset marqué (`.has-mk::before`).
 */
function markBand(el: HTMLElement) {
  el.querySelectorAll<HTMLElement>('.mline.text').forEach((line) => {
    const mk = [...line.querySelectorAll<HTMLElement>('.mk')];
    if (!mk.length) { line.classList.remove('has-mk'); return; }
    const l = Math.min(...mk.map((k) => k.offsetLeft));
    const r = Math.max(...mk.map((k) => k.offsetLeft + k.offsetWidth));
    line.style.setProperty('--mk-l', `${l - 2}px`);
    line.style.setProperty('--mk-r', `${line.clientWidth - r - 2}px`);
    line.classList.add('has-mk');
  });
}

/** Une page du mushaf, avec sa taille de texte ajustée à l'écran. */
function Sheet({ lines, page, markAbs, focus }: { lines: MushafLine[]; page: number; markAbs: number; focus: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const special = page <= 2; // Al-Fatiha et le début d'Al-Baqara : lignes centrées, cadre orné

  // Taille du texte : la page entière doit tenir à l'écran (15 lignes) et chaque ligne dans la largeur.
  // Toutes les lignes d'une page gardent la même taille, comme dans le mushaf imprimé.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      if (!el.clientWidth) return;
      // 1. Largeur : la ligne la plus longue de la page doit tenir.
      let size = el.clientWidth / 16.2;
      el.style.setProperty('--mfs', `${size}px`);
      const lines = [...el.querySelectorAll<HTMLElement>('.mline.text')];
      lines.forEach((line) => { line.style.width = ''; line.style.transform = ''; });
      // Longueur réelle de chaque ligne (somme des mots + espaces) : une ligne centrée qui déborde ne se voit pas dans scrollWidth.
      const overOf = (line: HTMLElement) => {
        const kids = [...line.children] as HTMLElement[];
        // Espace minimal entre deux mots (sinon les mots d'une ligne serrée se touchent).
        const gap = parseFloat(getComputedStyle(line).columnGap) || size * MIN_GAP;
        const need = kids.reduce((w, k) => w + k.getBoundingClientRect().width, 0) + gap * Math.max(0, kids.length - 1);
        return Math.max(line.scrollWidth / line.clientWidth, need / line.clientWidth);
      };
      const over = Math.max(1, ...lines.map(overOf));
      // Une ligne très serrée ne fait pas rapetisser toute la page : elle est resserrée seule (jusqu'à SQUEEZE),
      // comme les lignes serrées du mushaf imprimé ; la page ne rapetisse que pour le surplus.
      size /= Math.max(1, over / (special ? 1 : SQUEEZE)); // pages 1 et 2 : inchangées
      el.style.setProperty('--mfs', `${size}px`);
      // 2. Hauteur : la page entière doit tenir au-dessus du pied de page et de la barre de navigation.
      const top = el.getBoundingClientRect().top;
      // Barre des onglets flottante (17/12/2026) : on compte toute la place sous son bord haut (barre, marge, zone de l'iPhone).
      const navBox = document.querySelector('nav.tabs')?.getBoundingClientRect();
      const nav = !navBox ? 80 : navBox.height > 0 ? window.innerHeight - navBox.top : 0;
      const footer = el.closest('.mushaf')?.querySelector('.mfoot')?.getBoundingClientRect().height ?? 48;
      const mu = el.closest('.mushaf') as HTMLElement | null;
      const inFocus = !!mu?.classList.contains('focus');
      let available = window.innerHeight - top - nav - footer - 28;
      // Mode focus : la page remplit exactement la hauteur du mushaf plein écran (zones de l'iPhone déduites),
      // pour que rien ne défile et que les cadres des pages 1 et 2 restent au même endroit.
      if (inFocus && mu) {
        const cs = getComputedStyle(mu);
        const minH = parseFloat(cs.minHeight);
        if (minH > 0) available = minH - footer - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - (parseFloat(cs.rowGap) || 0) - 2;
      }
      if (el.scrollHeight > available && available > 200) size *= available / el.scrollHeight;
      size = Math.max(13, size);
      el.style.setProperty('--mfs', `${size}px`);
      // Resserre les lignes qui dépassent encore la largeur (elles gardent la taille de la page).
      const squeeze = () => lines.forEach((line) => {
        line.style.width = ''; line.style.transform = '';
        const o = overOf(line);
        if (o > 1.005) { line.style.width = `${o * 100}%`; line.style.transform = `scaleX(${1 / o})`; }
      });
      // 3. Toutes les pages ont la même hauteur (cadre et boutons ne bougent pas, même sur les pages 1 et 2) :
      // la page occupe toute la place disponible, le texte est centré dedans.
      if (!inFocus && !document.body.classList.contains('focus') && available > 200) normalHeight = Math.floor(available);
      if (!special) {
        if (available > 200) el.style.minHeight = `${Math.floor(available)}px`;
        squeeze();
        return;
      }
      // 4. Pages 1 et 2 (cadre orné) : hauteur fixe, la même en mode normal et en mode focus ;
      // l'écriture rapetisse si le texte ne tient pas dans le cadre.
      const fh = normalHeight || Math.floor(available);
      if (fh <= 200) { squeeze(); return; }
      el.style.minHeight = '';
      el.style.height = `${fh}px`;
      for (let k = 0; k < 3 && el.scrollHeight > fh + 1; k++) {
        size *= fh / el.scrollHeight;
        el.style.setProperty('--mfs', `${size}px`);
      }
      squeeze();
    };
    const fitAll = () => { fit(); markBand(el); };
    fitAll();
    const raf = requestAnimationFrame(fitAll); // après l'affichage ou le masquage des menus (mode focus)
    const ro = new ResizeObserver(fitAll);
    ro.observe(el);
    document.fonts?.ready.then(fitAll);
    window.addEventListener('resize', fitAll);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener('resize', fitAll); };
  }, [lines, focus]);
  useLayoutEffect(() => { if (box.current) markBand(box.current); }, [markAbs, page]);

  let abs = pageFirstVerse(page);
  let rabbInAyah = 0; // occurrences de Rabb dans le verset en cours (pour les exceptions)
  /** Vrai pour les noms d'Allah et de Rabb (sauf exceptions). */
  const divine = (w: string, verse: number) => {
    if (isAllah(w)) return true;
    if (!isRabb(w)) return false;
    rabbInAyah++;
    const { s: vs, n: vn } = posOf(verse);
    return !(RABB_EXCEPTIONS[`${vs}:${vn}`] ?? []).includes(rabbInAyah);
  };

  return (
    <div class={`mpage ${special ? 'special' : ''}`} ref={box} dir="rtl">
      {special && <OrnateFrame />}
      {lines.map((line, li) => {
        if (line[0] === 'H') {
          const s = line[1] as number;
          return <div class="mline head" key={li}><Unwan s={s} /></div>;
        }
        if (line[0] === 'B') return <div class="mline bism-line" key={li}><ColoredAyah text={BISMILLAH} s={1} n={1} /></div>;
        return (
          <div class={`mline text ${special ? 'center' : ''}`} key={li}>
            {line.map((tok, ti) => {
              const here = abs;
              if (typeof tok === 'number') {
                abs++;
                rabbInAyah = 0;
                return <span key={ti} data-abs={here} class={`aya ${here === markAbs ? 'mk' : ''}`}>{'۝' + toArabicDigits(tok)}</span>;
              }
              const cls = [here === markAbs ? 'mk' : '', divine(tok, here) ? 'allah' : ''].filter(Boolean).join(' ');
              return <span key={ti} data-abs={here} class={cls || undefined}>{tok}</span>;
            })}
          </div>
        );
      })}
    </div>
  );
}
