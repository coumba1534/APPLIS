// « Où vous êtes-vous arrêtée ? » (21/12/2026, option A du suivi des groupes) : en quittant Lire après avoir lu
// la part d'un groupe ou un juz du khatm partagé, on confirme la page où l'on s'est arrêté. La page vue en
// dernier est proposée ; on peut la corriger, ou garder la position d'avant (défiler sans lire ne compte pas).
import { useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { useStore } from '../store';
import { answerAsk, markIn } from '../follow';
import { pageOf } from '../data/quran';
import { BigSheet } from './BigSheet';

export function FollowAskSheet() {
  const s = useStore();
  const a = s.followAsk;
  const [page, setPage] = useState<number | null>(null);
  if (!a) return null;
  const first = pageOf(a.from), last = pageOf(a.to);
  const p = Math.min(Math.max(page ?? pageOf(a.seen), first), last);
  const prev = markIn(a.key, a.from, a.to);
  const f = s.gender !== 'm';
  const done = (x: number | null) => { setPage(null); answerAsk(x); };
  return createPortal(
    <BigSheet compact label="Où vous êtes-vous arrêtée ?" onClose={() => done(null)}>
      <div class="cfs fa">
        <h3>Où vous êtes-vous {f ? 'arrêtée' : 'arrêté'} ?</h3>
        <div class="cfs-tx"><p>{a.label === 'Groupe' ? 'Votre part du groupe' : a.label} · pages {first} à {last}. Vous étiez page {pageOf(a.seen)} en quittant la lecture.</p></div>
        <div class="stepper fa-step">
          <button class="ghost" aria-label="Page précédente" disabled={p <= first} onClick={() => setPage(p - 1)}>−</button>
          <b>page {p}</b>
          <button class="ghost" aria-label="Page suivante" disabled={p >= last} onClick={() => setPage(p + 1)}>+</button>
        </div>
        <button class="btn teal" onClick={() => done(p)}>Je me suis {f ? 'arrêtée' : 'arrêté'} page {p}</button>
        <button class="cfs-no" onClick={() => done(null)}>{prev !== null && prev > a.from ? `Je n'ai pas avancé (rester page ${pageOf(prev)})` : "Je n'ai pas encore lu"}</button>
      </div>
    </BigSheet>,
    document.body,
  );
}
