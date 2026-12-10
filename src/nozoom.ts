/**
 * Pas de zoom, comme une appli mobile (décidé le 10/12/2026).
 * Safari sur iPhone ignore en partie `user-scalable=no` : on bloque aussi le pincement
 * et le double toucher (hors boutons et champs, pour ne pas perdre les touches rapides).
 */
const block = (e: Event) => e.preventDefault();
for (const t of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(t, block, { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

let last = 0;
document.addEventListener('touchend', (e) => {
  const now = Date.now();
  const interactive = (e.target as Element | null)?.closest?.('button, a, input, select, textarea, label, [role=button], [contenteditable]');
  if (!interactive && now - last < 350 && e.touches.length === 0) e.preventDefault();
  last = now;
}, { passive: false });
export {};
