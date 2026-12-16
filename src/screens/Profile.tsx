import { useEffect, useState } from 'preact/hooks';
import { restore } from '../backup';
import { useStore, update } from '../store';
import type { Gender } from '../store';
import { toast } from '../ui';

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

/** Mon profil (onglet Réglages) : prénom et genre. Le genre ne se change pas quand on est dans un groupe. */
export function ProfileCard(_: { inGroup?: boolean }) {
  const s = useStore();
  return (
    <div class="card">
      <label class="field">Prénom<input type="text" value={s.name} autocomplete="given-name" maxLength={30}
        onChange={(e) => { update({ name: (e.target as HTMLInputElement).value.trim() }); toast('Prénom enregistré'); }} /></label>
      {/* Le genre est choisi une fois pour toutes : sinon on pourrait le changer pour entrer dans un groupe de l'autre genre. */}
      <div class="field">Vous êtes
        {s.gender
          ? <p class="note">{s.gender === 'f' ? 'Une femme' : 'Un homme'} · ce choix ne peut pas être modifié.</p>
          : <GenderChoice value={null} onChange={(g) => { update({ gender: g }); toast('Enregistré'); }} />}
      </div>
    </div>
  );
}

// ---- Code personnel (sauvegarde) ----

/** Envoie le code à soi-même (WhatsApp, Notes…) ou le copie. */
export async function sendCode(code: string) {
  const text = `Mon code personnel Khatm : ${code}\nIl permet de retrouver ma progression sur un nouveau téléphone (Mon profil > Retrouver ma progression).`;
  try {
    if (navigator.share) { await navigator.share({ text }); return; }
    await navigator.clipboard.writeText(text); toast('Code copié');
  } catch { /* partage annulé */ }
}

/**
 * « Enregistrer dans mon téléphone » : le code est présenté comme un mot de passe,
 * pour que l'iPhone (Trousseau iCloud) ou Android (Google) propose de le garder,
 * puis le propose tout seul dans « Retrouver ma progression ».
 * Le formulaire est vraiment envoyé (sinon l'iPhone ne propose rien, essai du 16/12/2026),
 * mais à une adresse que le service worker arrête : rien ne quitte le téléphone, l'appli se rouvre.
 */
export function KeepCode({ code, name, before, after }: { code: string; name?: string; before?: () => void; after?: () => void }) {
  const s = useStore();
  const who = (name ?? s.name).trim();
  const user = who ? `${who} · Khatm` : 'Khatm';
  // Le service worker qui arrête l'envoi est-il là ? (sinon l'envoi partirait sur internet)
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!navigator.serviceWorker?.controller) return;
    fetch('./garder-le-code').then((r) => r.text()).then((t) => setReady(t === 'ok')).catch(() => {});
  }, []);
  const submit = (e: Event) => {
    // Enregistré juste après le départ de l'envoi : si l'écran changeait avant, le navigateur l'annulerait.
    const save = () => { before?.(); update({ backupNoted: true, backupKept: true }); };
    // Android (Chrome) : on peut demander directement à enregistrer.
    const PC = (window as unknown as { PasswordCredential?: new (d: object) => Credential }).PasswordCredential;
    if (PC) {
      e.preventDefault();
      save();
      navigator.credentials.store(new PC({ id: user, password: code, name: 'Khatm' })).then(() => toast('Code enregistré')).catch(() => {});
      after?.();
      return;
    }
    if (ready) { window.setTimeout(save, 0); return; } // iPhone : envoi réel du formulaire, l'appli se rouvre aussitôt.
    e.preventDefault();
    save();
    toast('Utilisez « Me l\'envoyer » pour garder votre code');
    after?.();
  };
  return (
    <form class="keep-code" method="post" action="./garder-le-code" onSubmit={submit}>
      <input class="kc-field" type="text" name="username" autocomplete="username" value={user} tabIndex={-1} aria-hidden="true" onInput={() => {}} />
      <input class="kc-field" type="password" name="password" autocomplete="new-password" value={code} tabIndex={-1} aria-hidden="true" onInput={() => {}} />
      <button class="btn teal" type="submit">Enregistrer dans mon téléphone</button>
    </form>
  );
}

/** Retour après « Enregistrer dans mon téléphone » (l'appli s'est rouverte). */
export const keptReturn = (() => {
  if (!location.search.includes('code-garde')) return false;
  history.replaceState(null, '', location.pathname);
  return true;
})();

/** Le code personnel, dans « Mon profil ». */
export function BackupCard() {
  const s = useStore();
  const [restoring, setRestoring] = useState(false);
  return (
    <div class="card backup-card">
      <h3>Mon code personnel</h3>
      <p class="note">Votre progression est sauvegardée toute seule. Sur un nouveau téléphone, ou si vous réinstallez l'appli, ce code fait tout revenir : khatm, réglages et groupe.</p>
      {s.backupCode ? <div class="bcode">{s.backupCode}</div> : <p class="note">Code en préparation… (il faut une connexion internet)</p>}
      {s.backupCode && <KeepCode code={s.backupCode} />}
      {s.backupCode && <button class="ghost" onClick={() => sendCode(s.backupCode)}>Me l'envoyer (WhatsApp, Notes…)</button>}
      <p class="note">Gardez-le pour vous, comme un mot de passe : sans lui, la progression ne peut pas être retrouvée.</p>
      {!restoring ? <button class="link" onClick={() => setRestoring(true)}>Retrouver une progression avec un code</button> : <RestoreForm onCancel={() => setRestoring(false)} replaceWarning />}
    </div>
  );
}

/**
 * Sur l'écran Aujourd'hui : noter son code, une première fois, puis un rappel unique
 * après 7 jours de lecture ou en entrant dans un groupe (« la progression compte »).
 */
export function BackupNoteCard() {
  const s = useStore();
  if (!s.onboarded || !s.backupCode) return null;
  const inGroup = !!(s.group || s.rgroup || s.sgroup);
  const reminder = s.backupNoted && !s.backupReminded && !s.backupKept && (inGroup || (s.readDays ?? []).length >= 7);
  if (s.backupNoted && !reminder) return null;
  const close = () => update(reminder ? { backupReminded: true } : { backupNoted: true });
  return (
    <div class="card backup-card">
      <h3>{reminder ? 'Votre progression compte' : 'Notez votre code personnel'}</h3>
      <p>{reminder
        ? (inGroup ? 'Vous lisez avec un groupe : gardez bien votre code. ' : 'Déjà plusieurs jours de lecture, machallah ! Gardez bien votre code. ')
          + 'Il fait tout revenir si vous changez de téléphone ou réinstallez l\'appli.'
        : 'Il permet de retrouver toute votre progression si vous changez de téléphone ou réinstallez l\'appli.'}</p>
      <div class="bcode">{s.backupCode}</div>
      <KeepCode code={s.backupCode} />
      <div class="actions-row">
        <button class="ghost" onClick={() => sendCode(s.backupCode)}>Me l'envoyer</button>
        <button class="ghost" onClick={close}>C'est noté</button>
      </div>
      <p class="note">Vous le retrouverez à tout moment dans « Mon profil » (onglet Réglages).</p>
    </div>
  );
}

/** Saisir un code pour retrouver sa progression. */
export function RestoreForm({ onCancel, replaceWarning = false }: { onCancel: () => void; replaceWarning?: boolean }) {
  const [code, setCode] = useState('');
  const [show, setShow] = useState(false);
  const [state, setState] = useState<'' | 'busy' | 'code' | 'introuvable' | 'reseau'>('');
  return (
    <div class="restore">
      {/* Champ « identifiant » discret : avec le champ mot de passe, l'iPhone propose le code enregistré. */}
      <input class="kc-field" type="text" name="username" autocomplete="username" tabIndex={-1} aria-hidden="true" />
      <label class="field">Votre code personnel
        <input type={show ? 'text' : 'password'} name="password" value={code} placeholder="KHTM-XXXX-XXXX" autocapitalize="characters" autocomplete="current-password" spellcheck={false}
          onInput={(e) => setCode((e.target as HTMLInputElement).value)} />
      </label>
      <p class="note">Votre téléphone peut proposer le code s'il l'a enregistré : touchez le champ. <button class="link" type="button" onClick={() => setShow(!show)}>{show ? 'Masquer' : 'Afficher'} le code</button></p>
      {replaceWarning && <p class="note">Attention : la progression de ce téléphone sera remplacée par celle du code.</p>}
      {state === 'code' && <p class="block-msg">Ce code n'a pas le bon format : il ressemble à KHTM-7Q4F-2MZX.</p>}
      {state === 'introuvable' && <p class="block-msg">Aucune sauvegarde ne correspond à ce code. Vérifiez-le, lettre par lettre.</p>}
      {state === 'reseau' && <p class="block-msg">Pas de connexion. Réessayez dans un instant.</p>}
      <div class="actions-row">
        <button class="btn teal" disabled={state === 'busy' || code.trim().length < 8} onClick={async () => { setState('busy'); const r = await restore(code); if (r !== 'ok') setState(r); }}>
          {state === 'busy' ? 'Recherche…' : 'Retrouver ma progression'}
        </button>
        <button class="ghost" onClick={onCancel}>Annuler</button>
      </div>
    </div>
  );
}
