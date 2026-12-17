// Grande feuille qui monte du bas, comme le compte de l'App Store (16/12/2026, à sa demande, remplace la croix
// de « Mon compte » et « Nouveau khatm ») : petite barre grise, titre et « OK » en haut ; on ferme en la faisant
// glisser vers le bas (depuis le haut, ou depuis le contenu quand il est tout en haut), en touchant l'écran
// visible au-dessus, ou avec « OK ».
// `compact` (fenêtre « Aa » de Lire, 17/12/2026) : sans titre ni bouton, hauteur selon le contenu, voile léger
// pour voir le texte changer derrière.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function BigSheet({ title, label, okLabel = 'OK', compact, onClose, children }: { title?: string; label?: string; okLabel?: string; compact?: boolean; onClose: () => void; children: ComponentChildren }) {
  const panel = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const drag = useRef<{ x0: number; y0: number; t0: number; dy: number; on: boolean; fromTop: boolean } | null>(null);

  const close = () => {
    if (closing) return;
    setClosing(true);
    const p = panel.current;
    if (!p || reduced()) { onClose(); return; }
    p.style.transition = 'transform .18s ease-in';
    p.style.transform = 'translateY(100%)';
    window.setTimeout(onClose, 170);
  };

  useEffect(() => {
    // La page derrière ne défile pas pendant que la feuille est ouverte.
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', key); };
  }, []);

  const start = (e: TouchEvent) => {
    const p = panel.current!;
    const fromTop = !!(e.target as HTMLElement).closest('.bs-top');
    // Un curseur (taille de l'écriture) se glisse de côté : il ne ferme jamais la feuille (17/12/2026).
    if ((e.target as HTMLElement).closest('input[type="range"]')) { drag.current = null; return; }
    drag.current = { x0: e.touches[0].clientX, y0: e.touches[0].clientY, t0: Date.now(), dy: 0, on: false, fromTop };
    // Contenu déjà défilé : le geste fait défiler, il ne ferme pas.
    if (!fromTop && p.scrollTop > 0) drag.current = null;
  };
  const move = (e: TouchEvent) => {
    const d = drag.current; if (!d) return;
    const dy = e.touches[0].clientY - d.y0, dx = e.touches[0].clientX - d.x0;
    if (!d.on) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { drag.current = null; return; }
      if (dy < 6) { if (dy < -6 && !d.fromTop) drag.current = null; return; }
      d.on = true;
    }
    if (e.cancelable) e.preventDefault();
    d.dy = Math.max(0, dy);
    const p = panel.current!;
    p.style.transition = 'none';
    p.style.transform = `translateY(${d.dy}px)`;
  };
  const end = () => {
    const d = drag.current; drag.current = null;
    if (!d || !d.on) return;
    const p = panel.current!;
    // Fermer plus facilement (17/12/2026 : « le swipe down est lent ») : 90 px, ou un geste vif de 30 px.
    const fast = d.dy / Math.max(1, Date.now() - d.t0) > 0.4;
    if (d.dy > 90 || (fast && d.dy > 30)) close();
    else { p.style.transition = 'transform .18s ease-out'; p.style.transform = ''; }
  };

  return (
    <div class={'bs-backdrop' + (compact ? ' compact' : '') + (closing ? ' out' : '')} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div class={'bs' + (compact ? ' compact' : '')} role="dialog" aria-modal="true" aria-label={label ?? title} ref={panel}
        onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
        <div class="bs-top">
          <span class="bs-grab" aria-hidden="true" />
          {title && <div class="bs-head"><h1>{title}</h1><button class="bs-ok" onClick={close}>{okLabel}</button></div>}
        </div>
        <div class="bs-body">{children}</div>
      </div>
    </div>
  );
}
