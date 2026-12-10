/**
 * Pas de zoom, comme une appli mobile (décidé le 10/12/2026).
 * Le pincement est bloqué par les gestes de Safari (gesturestart…) ; le double toucher par le CSS
 * (`touch-action: pan-x pan-y`). On ne surveille plus touchmove/touchend : sur iPhone, cela faisait
 * bouger la barre des onglets pendant le défilement.
 */
const block = (e: Event) => e.preventDefault();
for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, block, { passive: false });
export {};
