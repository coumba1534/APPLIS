import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';

/**
 * Glisser depuis le bord gauche pour revenir, comme sur iPhone.
 * Les écouteurs sont posés sur la page elle-même (jamais sur toute l'appli).
 */
export function useEdgeBack(back: () => void) {
  const inner = useRef<HTMLDivElement>(null);
  const latest = useRef(back);
  latest.current = back;
  const drag = useRef<{ x: number; y: number; t: number; on: boolean } | null>(null);
  const onTouchStart = (e: TouchEvent) => {
    const p = e.touches[0];
    drag.current = p.clientX < 30 ? { x: p.clientX, y: p.clientY, t: Date.now(), on: false } : null;
  };
  const onTouchMove = (e: TouchEvent) => {
    const d = drag.current, el = inner.current;
    if (!d || !el) return;
    const p = e.touches[0], dx = p.clientX - d.x, dy = p.clientY - d.y;
    if (!d.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag.current = null; return; }
      if (dx < 8) return;
      d.on = true;
    }
    e.preventDefault();
    el.style.transition = 'none';
    el.style.transform = `translateX(${Math.max(0, dx)}px)`;
  };
  const onTouchEnd = (e: TouchEvent) => {
    const d = drag.current, el = inner.current;
    drag.current = null;
    if (!d?.on || !el) return;
    const dx = e.changedTouches[0].clientX - d.x;
    const fast = dx > 40 && dx / Math.max(1, Date.now() - d.t) > 0.5;
    el.style.transition = 'transform .22s ease';
    if (dx > window.innerWidth * 0.33 || fast) {
      el.style.transform = 'translateX(100%)';
      setTimeout(() => { el.style.transition = ''; el.style.transform = ''; latest.current(); }, 200);
    } else {
      el.style.transform = '';
    }
  };
  return { inner, handlers: { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: onTouchEnd } };
}

export function BackIcon() {
  return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>;
}

/** Page plein écran avec ‹ en haut à gauche et retour en glissant depuis le bord gauche (comme Réglages). */
export function BackPage({ title, onBack, children }: { title: string; onBack: () => void; children: ComponentChildren }) {
  const { inner, handlers } = useEdgeBack(onBack);
  return (
    <div class="st st-soft" role="dialog" aria-label={title} {...handlers}>
      <div class="st-in" ref={inner}>
        <div class="st-bar">
          <button class="st-back" aria-label="Retour" onClick={onBack}><BackIcon /></button>
          <h2>{title}</h2>
          <span />
        </div>
        {children}
      </div>
    </div>
  );
}
