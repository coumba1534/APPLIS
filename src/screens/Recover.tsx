// Récupérer un khatm arrêté par erreur (15 jours, décidé le 10/12/2026). Utilisé sur Aujourd'hui et dans Programme.
import { useState } from 'preact/hooks';
import { useStore, recoverable, recoverKhatam, recoverUntil, endDate, formatDate, addDays, todayISO, daysBetween } from '../store';
import { toast } from '../ui';

export function RecoverKhatam({ compact }: { compact?: boolean }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const x = recoverable(s);
  if (!x) return null;
  const k = x.khatam;
  const off = Math.max(0, daysBetween(x.at, todayISO()));
  const to = addDays(todayISO(), -1);
  const after = !k.pausedSince && off > 0 ? { ...k, pauses: [...(k.pauses ?? []), { from: x.at, to }] } : k;
  const end = endDate(after, { ...s, khatam: after });
  return (
    <div class={`recover ${compact ? 'compact' : 'card'}`}>
      {!open ? (
        <button class="link" onClick={() => setOpen(true)}>Arrêté par erreur ? Récupérer « {k.name} »</button>
      ) : (
        <div class="confirm">
          <p><b>Récupérer « {k.name} » ?</b></p>
          <p>Commencé le {formatDate(k.start)} · {x.done.length}/{k.days} jours lus · {x.pages} pages. Vous reprendrez exactement là où vous l'avez laissé.</p>
          <p>{k.pausedSince ? 'Il était en pause : la pause continue.'
            : off > 0 ? `Les ${off} jour${off > 1 ? 's' : ''} d'arrêt comptent comme une pause : la date de fin recule au ${formatDate(end)}.`
            : `La date de fin reste le ${formatDate(end)}.`}</p>
          <p class="note">Possible jusqu'au {formatDate(recoverUntil(x))}, tant que vous ne commencez pas un nouveau khatm.</p>
          <div class="actions-row">
            <button class="btn teal" onClick={() => { recoverKhatam(); toast('Khatm récupéré'); }}>Récupérer</button>
            <button class="ghost" onClick={() => setOpen(false)}>Annuler</button>
          </div>
        </div>
      )}
    </div>
  );
}
