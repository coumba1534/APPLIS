// Page « Mon compte », ouverte par l'icône profil en haut à droite (16/12/2026, remplace le bouton du thème) :
// prénom, e-mail, genre, mot de passe, se déconnecter, supprimer son compte.
import { useState } from 'preact/hooks';
import { useStore } from '../store';
import { ProfileCard } from './Profile';
import { logOut, deleteAccount, adminBlock } from '../backup';
import { createPortal } from 'preact/compat';
import { BigSheet } from './BigSheet';

export function AccountPage({ onClose }: { onClose: () => void }) {
  const s = useStore();
  return (
    <BigSheet title="Mon compte" onClose={onClose}>
      <div class="account-page">
        <ProfileCard />
        {s.accountEmail && <LogOut />}
        {s.accountEmail && <DeleteAccount />}
      </div>
    </BigSheet>
  );
}

/** `onCancel` : déjà ouvert (la question posée), Annuler le referme (Réglages › Mon compte). */
export function LogOut({ onCancel }: { onCancel?: () => void } = {}) {
  const [step, setStep] = useState<'' | 'ask' | 'offline' | 'busy'>(onCancel ? 'ask' : '');
  const go = async (force: boolean) => {
    setStep('busy');
    if ((await logOut(force)) === 'hors-ligne') setStep('offline');
  };
  if (!step) return <button class="ghost wide" onClick={() => setStep('ask')}>Se déconnecter</button>;
  return (
    <div class="card confirm">
      {step === 'offline'
        ? <p>Pas de connexion : vos derniers changements ne sont pas encore sauvegardés. Si vous vous déconnectez maintenant, ils seront perdus.</p>
        : <p>Votre progression reste dans votre compte : vous la retrouverez avec « Me connecter », votre e-mail et votre mot de passe. Ce téléphone revient à l'écran d'accueil.</p>}
      <div class="actions-row">
        <button class="btn teal" disabled={step === 'busy'} onClick={() => go(step === 'offline')}>
          {step === 'busy' ? 'Un instant…' : step === 'offline' ? 'Me déconnecter quand même' : 'Me déconnecter'}
        </button>
        <button class="ghost" onClick={() => (onCancel ? onCancel() : setStep(''))}>Annuler</button>
      </div>
    </div>
  );
}

export function DeleteAccount({ onCancel }: { onCancel?: () => void } = {}) {
  const [open, setOpen] = useState(!!onCancel);
  const [pwd, setPwd] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (!open) return <button class="link stop-link del-account" onClick={() => { setOpen(true); setMsg(''); }}>Supprimer mon compte</button>;
  const block = adminBlock();
  return (
    <div class="card confirm del-card">
      <h3>Supprimer mon compte</h3>
      {block ? (
        <p class="block-msg">{block === '?'
          ? 'Pas de connexion : réessayez dans un instant.'
          : `Vous êtes l'admin du groupe « ${block} », qui a d'autres membres. Avant de supprimer votre compte, quittez ce groupe dans l'onglet Groupe (le membre arrivé le plus tôt devient admin) ou supprimez-le.`}</p>
      ) : (
        <>
          <p>Votre compte, votre progression sauvegardée et vos rappels seront effacés, et vous quitterez vos groupes. <b>C'est définitif.</b></p>
          <label class="field">Votre mot de passe, pour confirmer
            <span class="pwd-wrap">
              <input type={show ? 'text' : 'password'} value={pwd} autocomplete="current-password" autocapitalize="off" spellcheck={false}
                onInput={(e) => setPwd((e.target as HTMLInputElement).value)} />
              <button class="pwd-eye" type="button" aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} aria-pressed={show} onClick={() => setShow(!show)}>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
                  {show && <path d="M4 4l16 16" />}
                </svg>
              </button>
            </span>
          </label>
          <div class="account-msgs">{msg && <p class="block-msg">{msg}</p>}</div>
        </>
      )}
      <div class="actions-row">
        {!block && (
          <button class="btn danger-fill" disabled={busy || pwd.length < 6} onClick={async () => {
            setBusy(true); setMsg('');
            const r = await deleteAccount(pwd);
            setBusy(false);
            if (r === 'wrong') setMsg('Mot de passe incorrect.');
            else if (r === 'trop') setMsg('Trop d\'essais : réessayez dans quelques minutes.');
            else if (r === 'reseau') setMsg('Pas de connexion : réessayez dans un instant.');
            else if (r === 'admin') setMsg('Vous êtes admin d\'un groupe avec d\'autres membres : quittez-le d\'abord.');
          }}>{busy ? 'Suppression…' : 'Supprimer définitivement'}</button>
        )}
        <button class="ghost" onClick={() => { setOpen(false); setPwd(''); onCancel?.(); }}>Annuler</button>
      </div>
    </div>
  );
}

/**
 * Se déconnecter et Supprimer mon compte dans une feuille qui monte du bas (17/12/2026, à sa demande,
 * comme la pause et l'arrêt du khatm). Placée dans <body> : la page Réglages bouge (glisser pour revenir),
 * une feuille fixe à l'intérieur se dessinerait dans la page.
 */
export function LogOutSheet({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<'ask' | 'offline' | 'busy'>('ask');
  const go = async (force: boolean) => {
    setStep('busy');
    if ((await logOut(force)) === 'hors-ligne') setStep('offline');
  };
  return createPortal(
    <BigSheet compact label="Se déconnecter" onClose={onClose}>
      <div class="cfs">
        <h3>Se déconnecter ?</h3>
        <div class="cfs-tx">{step === 'offline'
          ? <p>Pas de connexion : vos derniers changements ne sont pas encore sauvegardés. Si vous vous déconnectez maintenant, ils seront perdus.</p>
          : <p>Votre progression reste dans votre compte : vous la retrouverez avec « Me connecter », votre e-mail et votre mot de passe. Ce téléphone revient à l'écran d'accueil.</p>}</div>
        <button class="btn teal" disabled={step === 'busy'} onClick={() => go(step === 'offline')}>
          {step === 'busy' ? 'Un instant…' : step === 'offline' ? 'Me déconnecter quand même' : 'Me déconnecter'}
        </button>
        <button class="cfs-no" onClick={onClose}>Annuler</button>
      </div>
    </BigSheet>,
    document.body,
  );
}

export function DeleteAccountSheet({ onClose }: { onClose: () => void }) {
  const [pwd, setPwd] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const block = adminBlock();
  return createPortal(
    <BigSheet compact label="Supprimer mon compte" onClose={onClose}>
      <div class="cfs">
        <h3>Supprimer mon compte ?</h3>
        {block ? (
          <div class="cfs-tx"><p>{block === '?'
            ? 'Pas de connexion : réessayez dans un instant.'
            : `Vous êtes l'admin du groupe « ${block} », qui a d'autres membres. Avant de supprimer votre compte, quittez ce groupe dans l'onglet Groupe (le membre arrivé le plus tôt devient admin) ou supprimez-le.`}</p></div>
        ) : (
          <>
            <div class="cfs-tx"><p>Votre compte, votre progression sauvegardée et vos rappels seront effacés, et vous quitterez vos groupes. <b>C'est définitif.</b></p></div>
            <label class="field">Votre mot de passe, pour confirmer
              <span class="pwd-wrap">
                <input type={show ? 'text' : 'password'} value={pwd} autocomplete="current-password" autocapitalize="off" spellcheck={false}
                  onInput={(e) => setPwd((e.target as HTMLInputElement).value)} />
                <button class="pwd-eye" type="button" aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} aria-pressed={show} onClick={() => setShow(!show)}>
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
                    {show && <path d="M4 4l16 16" />}
                  </svg>
                </button>
              </span>
            </label>
            <div class="account-msgs">{msg && <p class="block-msg">{msg}</p>}</div>
            <button class="btn danger-fill" disabled={busy || pwd.length < 6} onClick={async () => {
              setBusy(true); setMsg('');
              const r = await deleteAccount(pwd);
              setBusy(false);
              if (r === 'wrong') setMsg('Mot de passe incorrect.');
              else if (r === 'trop') setMsg('Trop d\'essais : réessayez dans quelques minutes.');
              else if (r === 'reseau') setMsg('Pas de connexion : réessayez dans un instant.');
              else if (r === 'admin') setMsg('Vous êtes admin d\'un groupe avec d\'autres membres : quittez-le d\'abord.');
            }}>{busy ? 'Suppression…' : 'Supprimer définitivement'}</button>
          </>
        )}
        <button class="cfs-no" onClick={onClose}>Annuler</button>
      </div>
    </BigSheet>,
    document.body,
  );
}
