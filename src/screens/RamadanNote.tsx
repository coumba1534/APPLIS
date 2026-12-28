import { groupCrossesRamadan, formatDate } from '../store';
import { ramadanStart, ramadanEnd } from '../config';

/** Khatm personnel qui croise le Ramadan estimé : il ne s'arrête que si l'on rejoint le khatm du Ramadan (28/12/2026). */
export function RamadanNote({ start, days, cls = 'note' }: { start: string; days: number; cls?: string }) {
  if (!groupCrossesRamadan(start, days)) return null;
  return (
    <p class={`${cls} ramadan-cross`}>🌙 Ce khatm croise le Ramadan (estimé du {formatDate(ramadanStart(), false)} au {formatDate(ramadanEnd(), false)}). Si vous rejoignez le khatm du Ramadan, celui-ci sera en pause pendant le mois et reprendra après l'Aïd. Sinon, il continue normalement.</p>
  );
}
