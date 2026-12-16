// Compte Khatm (e-mail + mot de passe), décidé le 16/12/2026 : remplace le code personnel.
import { useEffect, useState } from 'preact/hooks';
import { useStore } from '../store';
import { createAccount, logIn, resetPassword, emailVerified, resendVerification, ACCOUNT_ERRORS } from '../backup';
import { toast } from '../ui';

type Mode = 'create' | 'login';

/**
 * Formulaire du compte : « Créer mon compte » ou « Me connecter » (nouveau téléphone).
 * onCreated : compte créé (ou connexion à un compte sans progression : on continue).
 */
export function AccountForm({ mode: initial = 'create', onCreated, replaceWarning = false, female = true }: {
  mode?: Mode; onCreated?: () => void; replaceWarning?: boolean; female?: boolean;
}) {
  const [mode, setMode] = useState<Mode>(initial);
  const [email, setEmail] = useState('');
  const [pwd, setPwd] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [info, setInfo] = useState('');
  const create = mode === 'create';
  const ready = /\S+@\S+\.\S+/.test(email.trim()) && pwd.length >= 6;

  const submit = async (e: Event) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true); setMsg(''); setInfo('');
    const r = create ? await createAccount(email, pwd) : await logIn(email, pwd);
    setBusy(false);
    if (r === 'ok' && create) { toast('Compte créé'); onCreated?.(); return; }
    if (r === 'ok') return; // l'appli se recharge avec la progression retrouvée
    if (r === 'vide') { toast(`Connecté${female ? 'e' : ''}`); onCreated?.(); return; }
    setMsg(ACCOUNT_ERRORS[r]);
  };
  const forgot = async () => {
    setMsg(''); setInfo('');
    if (!/\S+@\S+\.\S+/.test(email.trim())) { setMsg('Écrivez d\'abord votre adresse e-mail ci-dessus.'); return; }
    const r = await resetPassword(email);
    // Adresse inconnue : même message (on ne dit pas si un compte existe).
    if (r === 'ok' || r === 'wrong') setInfo(`Si un compte existe pour ${email.trim()}, un e-mail vient de vous être envoyé pour choisir un nouveau mot de passe. Pensez à regarder dans les indésirables (spams).`);
    else setMsg(ACCOUNT_ERRORS[r]);
  };

  return (
    <form class="account-form" onSubmit={submit}>
      <label class="field">Adresse e-mail
        <input type="email" name="email" value={email} autocomplete={create ? 'email' : 'username'} inputMode="email" autocapitalize="off" spellcheck={false}
          placeholder="exemple@gmail.com" onInput={(e) => setEmail((e.target as HTMLInputElement).value)} />
      </label>
      <label class="field">{create ? 'Choisissez un mot de passe' : 'Mot de passe'}
        <span class="pwd-wrap">
          <input type={show ? 'text' : 'password'} name="password" value={pwd} autocomplete={create ? 'new-password' : 'current-password'} autocapitalize="off" spellcheck={false}
            onInput={(e) => setPwd((e.target as HTMLInputElement).value)} />
          <button class="pwd-eye" type="button" aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} aria-pressed={show}
            onClick={(e) => { e.preventDefault(); setShow(!show); }}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
              {show && <path d="M4 4l16 16" />}
            </svg>
          </button>
        </span>
      </label>
      {create && <p class="note pwd-hint">6 caractères au moins</p>}
      {/* Place fixe pour les messages : sinon l'écran réutiliserait un bouton à la place d'un autre. */}
      <div class="account-msgs">
        {replaceWarning && !create && <p class="note">Attention : la progression de ce téléphone sera remplacée par celle du compte.</p>}
        {msg && <p class="block-msg">{msg}</p>}
        {info && <p class="note account-info">{info}</p>}
      </div>
      <button class="btn teal" type="submit" disabled={!ready || busy}>
        {busy ? 'Un instant…' : create ? 'Créer mon compte' : 'Me connecter'}
      </button>
      {!create && <button class="link" type="button" onClick={forgot}>Mot de passe oublié ?</button>}
      <button class="link" type="button" onClick={() => { setMode(create ? 'login' : 'create'); setMsg(''); setInfo(''); }}>
        {create ? 'J\'ai déjà un compte : me connecter' : 'Je n\'ai pas de compte : en créer un'}
      </button>
    </form>
  );
}

/** Sur Aujourd'hui, pour les personnes qui utilisaient l'appli avant les comptes : tant qu'il n'y a pas de compte. */
export function AccountCard() {
  const s = useStore();
  if (!s.onboarded || s.accountEmail) return null;
  return (
    <div class="card account-card">
      <h3>Protégez votre progression</h3>
      <p>Créez votre compte Khatm : si vous changez de téléphone ou réinstallez l'appli, vous retrouverez tout (khatm, réglages, groupes) avec votre e-mail et votre mot de passe.</p>
      <AccountForm replaceWarning female={s.gender !== 'm'} />
    </div>
  );
}

/**
 * Dans Réglages › Mon profil (même carte que le prénom et le genre, 16/12/2026) : l'e-mail du compte.
 * Sans compte : le formulaire pour le créer.
 */
export function AccountEmailField() {
  const s = useStore();
  const [verified, setVerified] = useState<boolean | null>(null);
  const [sent, setSent] = useState('');
  useEffect(() => { if (s.accountEmail) void emailVerified().then(setVerified); }, [s.accountEmail]);
  if (!s.accountEmail) {
    return (
      <div class="field">E-mail
        <p class="note">Pas encore de compte : créez-le pour retrouver votre progression sur un nouveau téléphone.</p>
        <AccountForm replaceWarning female={s.gender !== 'm'} />
      </div>
    );
  }
  return (
    <div class="field">E-mail
      <div class="readonly">{s.accountEmail}</div>
      {verified === false && (
        <p class="note">Adresse pas encore vérifiée : ouvrez le lien de l'e-mail reçu (regardez aussi dans les indésirables). {' '}
          <button class="link" onClick={async () => setSent((await resendVerification()) ? 'E-mail renvoyé.' : 'Pas de connexion, réessayez.')}>Renvoyer l'e-mail</button> {sent}
        </p>
      )}
      {verified === true && <p class="note">Adresse vérifiée ✓</p>}
    </div>
  );
}

/** Bas de la carte Mon profil : mot de passe et nouveau téléphone (seulement avec un compte). */
export function AccountFooter() {
  const s = useStore();
  if (!s.accountEmail) return null;
  return (
    <>
      <button class="link" style="justify-self:start" onClick={async () => {
        const r = await resetPassword(s.accountEmail!);
        toast(r === 'ok' ? 'E-mail envoyé pour changer le mot de passe' : ACCOUNT_ERRORS[r]);
      }}>Changer mon mot de passe</button>
      <p class="note">Votre progression est sauvegardée toute seule. Sur un nouveau téléphone : à la première ouverture, « Me connecter ».</p>
    </>
  );
}
