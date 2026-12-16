import { useStore, update } from '../store';
import type { Gender } from '../store';
import { toast } from '../ui';
import { AccountEmailField, AccountFooter } from './Account';

/** Choix « Un homme / Une femme » : les groupes ne sont pas mixtes. */
export function GenderChoice({ value, onChange }: { value: Gender | null; onChange: (g: Gender) => void }) {
  return (
    <div class="gchoice" role="radiogroup" aria-label="Vous êtes">
      <button role="radio" aria-checked={value === 'f'} onClick={() => onChange('f')}>Une femme</button>
      <button role="radio" aria-checked={value === 'm'} onClick={() => onChange('m')}>Un homme</button>
    </div>
  );
}

/** Question posée une fois aux personnes qui avaient déjà l'appli avant l'arrivée des groupes. */
export function GenderCard() {
  const s = useStore();
  if (!s.onboarded || s.gender) return null;
  return (
    <div class="card gender-card">
      <h3>Une question pour les groupes</h3>
      <p>Les groupes de lecture ne sont pas mixtes : un groupe de sœurs n'accueille que des sœurs, un groupe de frères que des frères. Vous êtes… (ce choix ne pourra pas être modifié)</p>
      <GenderChoice value={null} onChange={(g) => { update({ gender: g }); toast('Merci, c\'est noté'); }} />
    </div>
  );
}

/** Mon profil (onglet Réglages) : prénom, e-mail du compte et genre, dans une seule carte (16/12/2026). */
export function ProfileCard(_: { inGroup?: boolean }) {
  const s = useStore();
  return (
    <div class="card profile-card">
      <label class="field">Prénom<input type="text" value={s.name} autocomplete="given-name" maxLength={30}
        onChange={(e) => { update({ name: (e.target as HTMLInputElement).value.trim() }); toast('Prénom enregistré'); }} /></label>
      <AccountEmailField />
      {/* Le genre est choisi une fois pour toutes : sinon on pourrait le changer pour entrer dans un groupe de l'autre genre. */}
      <div class="field">Vous êtes
        {s.gender
          ? <><div class="readonly">{s.gender === 'f' ? 'Une femme' : 'Un homme'}</div><p class="note">Ce choix ne peut pas être modifié.</p></>
          : <GenderChoice value={null} onChange={(g) => { update({ gender: g }); toast('Enregistré'); }} />}
      </div>
      <AccountFooter />
    </div>
  );
}
