// « Autorisez les rappels » sur Aujourd'hui (16/12/2026) : l'étape des rappels de l'accueil est sautée
// après « Me connecter » (nouveau téléphone) ou « Passer ». Sur iPhone, la demande d'autorisation
// ne peut venir que d'un toucher : d'où cette carte, tant que les rappels n'ont été ni acceptés ni refusés.
import { useState } from 'preact/hooks';
import { useStore } from '../store';
import { askNotifications, notificationPermission, notificationsSupported } from '../device';
import { toast } from '../ui';

/** « Pas maintenant » : propre à ce téléphone (l'autorisation l'est aussi), la carte revient 7 jours après. */
const LATER_KEY = 'khatm-rappels-plus-tard';
const LATER_DAYS = 7;
const snoozed = () => {
  try { const t = Number(localStorage.getItem(LATER_KEY)); return t > 0 && Date.now() - t < LATER_DAYS * 864e5; } catch { return false; }
};

export function NotifCard() {
  const s = useStore();
  const [, redraw] = useState(0);
  if (!s.onboarded || !notificationsSupported() || notificationPermission() !== 'default' || snoozed()) return null;
  return (
    <div class="card notif-card">
      <h3>Autorisez les rappels</h3>
      <p>Un rappel à l'heure de chaque séance, même appli fermée, pour ne pas perdre le fil de votre lecture.</p>
      <div class="actions-row">
        <button class="btn teal" onClick={async () => {
          const p = await askNotifications();
          toast(p === 'granted' ? 'Rappels activés' : 'Rappels non activés');
          redraw((x) => x + 1);
        }}>Autoriser les rappels</button>
        <button class="ghost" onClick={() => { try { localStorage.setItem(LATER_KEY, String(Date.now())); } catch { /* ignoré */ } redraw((x) => x + 1); }}>Pas maintenant</button>
      </div>
    </div>
  );
}
