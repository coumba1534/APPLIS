import { useEffect, useRef, useState } from 'preact/hooks';

/**
 * Pouce qui montre les gestes du mode Page (choix A de la maquette, 11/12/2026) :
 * écran assombri, glisser vers la droite (page suivante), vers la gauche (page précédente),
 * vers le haut (barre d'options), puis toucher la page (mode focus). Affiché une fois, au premier passage en mode Page ;
 * « Revoir les gestes » (réglages Aa) le rejoue ; toucher l'écran le ferme.
 */
type Props = { onUpSwipe: () => void; onDone: () => void };

const CAPTIONS = [
  ['Glissez pour tourner la page', 'vers la droite : page suivante'],
  ['Glissez pour tourner la page', 'vers la gauche : page précédente'],
  ['Glissez vers le haut', 'pour afficher les options'],
  ['Touchez la page', 'pour le mode focus · encore pour revenir'],
] as const;

export function GestureHint({ onUpSwipe, onDone }: Props) {
  const hand = useRef<SVGSVGElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const trail = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(-1);
  const [shown, setShown] = useState(false);
  const alive = useRef(true);
  const done = useRef(false);
  const finish = () => { if (done.current) return; done.current = true; alive.current = false; onDone(); };

  useEffect(() => {
    alive.current = true;
    const wait = (ms: number) => new Promise<boolean>((r) => setTimeout(() => r(alive.current), ms));
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const W = window.innerWidth, H = window.innerHeight;

    async function swipe(x0: number, y0: number, x1: number, y1: number) {
      const h = hand.current, tr = trail.current;
      if (!h || !tr || reduce) return wait(1500);
      const hw = h.getBoundingClientRect().width;
      const at = (x: number, y: number) => `translate(${x - hw * 0.3}px,${y - hw * 0.12}px)`;
      h.animate([{ transform: at(x0, y0) + ' scale(1.1)', opacity: 0 }, { transform: at(x0, y0) + ' scale(1)', opacity: 1 }], { duration: 300, fill: 'forwards' });
      if (!await wait(320)) return false;
      ring.current?.animate([{ opacity: 0, transform: 'scale(.5)' }, { opacity: 1, transform: 'scale(1.3)' }, { opacity: 0, transform: 'scale(1.6)' }], { duration: 500 });
      h.animate([{ transform: at(x0, y0) }, { transform: at(x1, y1) }], { duration: 750, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
      const horiz = y0 === y1;
      tr.getAnimations().forEach((a) => a.cancel());
      tr.className = 'gh-trail' + (horiz ? (x1 < x0 ? ' l' : '') : ' v');
      if (horiz) {
        const d = Math.abs(x1 - x0), x = Math.min(x0, x1);
        tr.style.cssText = `top:${y0 - 3}px;left:${x}px`;
        // Vers la gauche, la traînée part du bord droit (x0) et s'allonge vers la gauche.
        const k = x1 < x0 ? [{ left: `${x0}px`, width: '0px', opacity: 0.9 }, { left: `${x}px`, width: `${d}px`, opacity: 0.9 }, { left: `${x}px`, width: `${d}px`, opacity: 0 }]
          : [{ width: '0px', opacity: 0.9 }, { width: `${d}px`, opacity: 0.9 }, { width: `${d}px`, opacity: 0 }];
        tr.animate(k, { duration: 1050, fill: 'forwards' });
      } else {
        tr.style.cssText = `left:${x0 - 3}px`;
        tr.animate([{ top: `${y0}px`, height: '0px', opacity: 0.9 }, { top: `${y1}px`, height: `${y0 - y1}px`, opacity: 0.9 }, { top: `${y1}px`, height: `${y0 - y1}px`, opacity: 0 }], { duration: 1050, fill: 'forwards' });
      }
      if (!await wait(800)) return false;
      h.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' });
      return wait(400);
    }

    // Toucher (mode focus) : le pouce appuie deux fois au même endroit, avec l'anneau doré.
    async function tap(x: number, y: number) {
      const h = hand.current;
      if (!h || reduce) return wait(1800);
      const hw = h.getBoundingClientRect().width;
      const at = `translate(${x - hw * 0.3}px,${y - hw * 0.12}px)`;
      h.animate([{ transform: at + ' scale(1.1)', opacity: 0 }, { transform: at + ' scale(1)', opacity: 1 }], { duration: 300, fill: 'forwards' });
      if (!await wait(450)) return false;
      for (let k = 0; k < 2; k++) {
        h.animate([{ transform: at + ' scale(1)' }, { transform: at + ' scale(.9)' }, { transform: at + ' scale(1)' }], { duration: 320, fill: 'forwards' });
        ring.current?.animate([{ opacity: 0, transform: 'scale(.5)' }, { opacity: 1, transform: 'scale(1.3)' }, { opacity: 0, transform: 'scale(1.8)' }], { duration: 600 });
        if (!await wait(750)) return false;
      }
      h.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' });
      return wait(400);
    }

    (async () => {
      if (!await wait(50)) return;
      setShown(true); setStep(0);
      if (!await wait(300)) return;
      const y = H * 0.52;
      if (!await swipe(W * 0.25, y, W * 0.72, y)) return;
      setStep(1);
      if (!await swipe(W * 0.72, y, W * 0.25, y)) return;
      setStep(-1);
      if (!await wait(300)) return;
      setStep(2);
      for (let k = 0; k < 2; k++) {
        if (!await swipe(W * 0.5, H * 0.74, W * 0.5, H * 0.48)) return;
        onUpSwipe();
        if (!await wait(k === 0 ? 500 : 0)) return;
      }
      setStep(-1);
      if (!await wait(500)) return;
      setStep(3);
      if (!await tap(W * 0.5, H * 0.5)) return;
      setStep(-1); setShown(false);
      if (!await wait(350)) return;
      finish();
    })();
    return () => { alive.current = false; };
  }, []);

  const cap = step >= 0 ? CAPTIONS[step] : null;
  return (
    <div class={`gesture-hint ${shown ? 'show' : ''}`} onClick={finish} onTouchStart={(e) => { e.preventDefault(); finish(); }} role="dialog" aria-label="Comment utiliser le mode Page">
      <div class={`gh-cap ${cap ? 'show' : ''}`} aria-live="polite">
        {cap && <>{cap[0]}<small>{cap[1]}</small></>}
      </div>
      <div ref={trail} class="gh-trail" />
      <svg ref={hand} class="gh-hand" viewBox="0 0 100 130" aria-hidden="true">
        <circle ref={ring} cx="30" cy="12" r="11" fill="none" stroke="#D39A35" stroke-width="4" opacity="0" style="transform-origin:30px 12px" />
        <path d="M24 12c0-6 12-6 12 0v44c3-5 13-4 13 2v4c3-5 13-4 13 3v3c3-5 12-3 12 4v24c0 16-10 30-28 30H40c-12 0-18-7-24-17L6 88c-4-7 4-13 10-8l8 8z" fill="#fff" stroke="#1F5C52" stroke-width="4" stroke-linejoin="round" />
        <path d="M36 56v10M49 62v8M62 68v6" stroke="#1F5C52" stroke-width="3" stroke-linecap="round" opacity=".5" />
      </svg>
      <div class="gh-close">Touchez l'écran pour fermer</div>
    </div>
  );
}
