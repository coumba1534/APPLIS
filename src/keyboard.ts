/**
 * Clavier de l'iPhone (appli installée sur l'écran d'accueil), 16/12/2026.
 * Quand on touche un bouton qui change l'écran alors que le clavier est ouvert (ex. « Créer le groupe »
 * après avoir tapé le nom), l'iPhone ferme le clavier sans remettre l'écran en place : la barre des onglets
 * restait au milieu de l'écran et l'en-tête disparaissait (capture de Coumba, page du khatm partagé).
 * 1. Toucher un bouton pendant la saisie ferme d'abord le clavier (sauf l'œil du mot de passe).
 * 2. Une fois le clavier fermé, si l'écran est resté décalé, on le remet en place.
 * Pas de surveillance de touchmove sur toute la page (voir nozoom.ts).
 */
const isField = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement && (el.isContentEditable || el.matches('input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select'));

document.addEventListener('click', (e) => {
  const b = (e.target as Element | null)?.closest?.('button, a, [role=button]');
  if (!b || b.closest('.pwd-wrap')) return;
  const a = document.activeElement;
  if (isField(a)) a.blur();
}, true);

const vv = window.visualViewport;
let timer = 0;
const repair = () => {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    if (!vv || isField(document.activeElement)) return;
    // Clavier fermé (fenêtre visible = fenêtre de l'appli) mais écran resté décalé.
    if (vv.offsetTop > 1 && Math.abs(vv.height - window.innerHeight) < 4) window.scrollTo(window.scrollX, window.scrollY + vv.offsetTop);
  }, 120);
};
vv?.addEventListener('resize', repair);
vv?.addEventListener('scroll', repair);
document.addEventListener('focusout', repair);
export {};
