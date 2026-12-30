// Même compte sur deux appareils (30/12/2026) : les deux ont changé chacun de leur côté, la personne choisit.
import { createPortal } from 'preact/compat';
import { useEffect, useState } from 'preact/hooks';
import { BigSheet } from './BigSheet';
import { onSyncConflict, takeOther, keepMine, postponeConflict } from '../backup';
import type { SyncConflict } from '../backup';
import { getState, currentDay } from '../store';
import type { State } from '../store';
import { pagesRead } from './Today';

function summary(s: State | null) {
  if (!s) return '—';
  try {
    if (s.khatam && !s.khatam.finishedOn) {
      const p = pagesRead(s, 'personal', currentDay(s, 'personal'));
      return `${s.khatam.name} : ${p} page${p > 1 ? 's' : ''} lue${p > 1 ? 's' : ''} · ${s.done.length} jour${s.done.length > 1 ? 's' : ''} lu${s.done.length > 1 ? 's' : ''}`;
    }
    return 'Pas de khatm en cours';
  } catch { return '—'; }
}

function ago(at: number) {
  const m = Math.max(1, Math.round((Date.now() - at) / 60000));
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  return `il y a ${d} jour${d > 1 ? 's' : ''}`;
}

export function SyncConflictSheet() {
  const [c, setC] = useState<SyncConflict | null>(null);
  useEffect(() => onSyncConflict(setC), []);
  if (!c) return null;
  let other: State | null = null;
  try { other = JSON.parse(c.cloud); } catch { /* */ }
  return createPortal(
    <BigSheet compact label="Votre lecture a changé sur un autre appareil" onClose={postponeConflict}>
      <div class="cfs sync-cf">
        <h3>Votre lecture a changé sur un autre appareil</h3>
        <div class="cfs-tx"><p>Vous avez utilisé Khatm avec ce compte sur un autre appareil, et aussi sur celui-ci. Quelle lecture garder ?</p></div>
        <div class="sync-opt"><b>L'autre appareil · {ago(c.at)}</b><span>{summary(other)}</span></div>
        <div class="sync-opt"><b>Cet appareil</b><span>{summary(getState())}</span></div>
        <button class="btn teal" onClick={takeOther}>Reprendre celle de l'autre appareil</button>
        <button class="btn ghost wide" onClick={keepMine}>Garder celle de cet appareil</button>
        <p class="note">Celle que vous ne gardez pas sera remplacée.</p>
      </div>
    </BigSheet>,
    document.body,
  );
}
