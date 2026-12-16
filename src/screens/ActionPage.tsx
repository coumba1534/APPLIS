// Page ouverte par les liens des e-mails du compte Khatm (vérifier l'adresse, choisir un nouveau mot de passe).
// Firebase ajoute à l'adresse de l'appli : ?mode=verifyEmail|resetPassword&oobCode=…  (réglage « URL d'action »
// des modèles d'e-mails dans la console Firebase). Elle s'ouvre en général dans Safari, hors de l'appli installée :
// elle ne se connecte à aucun compte, elle applique seulement le code du lien.
import { useEffect, useState } from 'preact/hooks';
import { firebaseConfig } from '../group';
import { isStandalone } from '../device';

export const actionParams = () => {
  const q = new URLSearchParams(location.search);
  const mode = q.get('mode'), code = q.get('oobCode');
  return mode && code ? { mode, code } : null;
};

async function authOnly() {
  const [{ initializeApp }, a] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
  const emu = (() => { try { return localStorage.getItem('khatm-emulateur'); } catch { return null; } })();
  const app = initializeApp(emu ? { ...firebaseConfig, projectId: 'demo-khatm' } : firebaseConfig, 'action');
  const auth = a.initializeAuth(app, { persistence: a.inMemoryPersistence });
  if (emu) a.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  auth.languageCode = 'fr';
  return { auth, a };
}

type Err = 'expire' | 'reseau' | 'weak' | 'autre';
const errOf = (e: unknown): Err => {
  const c = (e as { code?: string })?.code ?? '';
  if (c.includes('expired') || c.includes('invalid-action') || c.includes('user-not-found') || c.includes('user-disabled')) return 'expire';
  if (c.includes('network')) return 'reseau';
  if (c.includes('weak-password')) return 'weak';
  return 'autre';
};
const ERR_TEXT: Record<Err, string> = {
  expire: 'Ce lien a déjà servi ou n\'est plus valable. Demandez-en un nouveau depuis l\'appli Khatm.',
  reseau: 'Pas de connexion internet. Vérifiez votre réseau, puis touchez à nouveau le lien de l\'e-mail.',
  weak: 'Ce mot de passe est trop court : 6 caractères au moins.',
  autre: 'Une erreur est survenue. Réessayez dans un instant, ou demandez un nouveau lien depuis l\'appli Khatm.',
};

const BACK = 'Retournez dans l\'appli Khatm sur votre écran d\'accueil.';

function Eye({ show }: { show: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
      {show && <path d="M4 4l16 16" />}
    </svg>
  );
}

function Verify({ code }: { code: string }) {
  const [st, setSt] = useState<'wait' | 'ok' | Err>('wait');
  useEffect(() => { (async () => {
    try { const { auth, a } = await authOnly(); await a.applyActionCode(auth, code); setSt('ok'); } catch (e) { setSt(errOf(e)); }
  })(); }, []);
  if (st === 'wait') return <p class="ap-wait">Vérification en cours…</p>;
  if (st === 'ok') return (
    <>
      <div class="ap-ok" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></div>
      <h1>Votre adresse est vérifiée</h1>
      <p>Machallah ! Votre compte Khatm est bien à vous : votre progression est sauvegardée et vous la retrouverez sur un nouveau téléphone.</p>
      <p class="ap-note">{BACK}</p>
    </>
  );
  return <><h1>Lien non valable</h1><p>{ERR_TEXT[st]}</p></>;
}

function Reset({ code }: { code: string }) {
  const [st, setSt] = useState<'wait' | 'form' | 'ok' | Err>('wait');
  const [email, setEmail] = useState('');
  const [pwd, setPwd] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => { (async () => {
    try { const { auth, a } = await authOnly(); setEmail(await a.verifyPasswordResetCode(auth, code)); setSt('form'); } catch (e) { setSt(errOf(e)); }
  })(); }, []);
  const submit = async (e: Event) => {
    e.preventDefault();
    if (pwd.length < 6) { setMsg(ERR_TEXT.weak); return; }
    setBusy(true); setMsg('');
    try { const { auth, a } = await authOnly(); await a.confirmPasswordReset(auth, code, pwd); setSt('ok'); }
    catch (err) { const k = errOf(err); if (k === 'expire') setSt(k); else setMsg(ERR_TEXT[k]); }
    setBusy(false);
  };
  if (st === 'wait') return <p class="ap-wait">Un instant…</p>;
  if (st === 'ok') return (
    <>
      <div class="ap-ok" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></div>
      <h1>Mot de passe changé</h1>
      <p>Votre nouveau mot de passe est enregistré. Dans l'appli, touchez « Me connecter » avec votre e-mail et ce nouveau mot de passe.</p>
      <p class="ap-note">{BACK}</p>
    </>
  );
  if (st !== 'form') return <><h1>Lien non valable</h1><p>{ERR_TEXT[st]}</p></>;
  return (
    <>
      <h1>Nouveau mot de passe</h1>
      <p>Pour le compte <b>{email}</b>.</p>
      <form class="ap-form" onSubmit={submit}>
        <input type="email" name="email" value={email} autocomplete="username" hidden readOnly />
        <label>Nouveau mot de passe
          <span class="pwd-wrap">
            <input id="ap-pwd" type={show ? 'text' : 'password'} name="password" value={pwd} autocomplete="new-password" autocapitalize="off" spellcheck={false}
              onInput={(e) => setPwd((e.target as HTMLInputElement).value)} />
            <button class="pwd-eye" type="button" aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} aria-pressed={show}
              onClick={(e) => { e.preventDefault(); setShow(!show); }}><Eye show={show} /></button>
          </span>
        </label>
        <p class="ap-hint">6 caractères au moins</p>
        <div class="ap-msg" role="alert">{msg}</div>
        <button class="ap-btn" type="submit" disabled={busy}>{busy ? 'Un instant…' : 'Enregistrer mon mot de passe'}</button>
      </form>
    </>
  );
}

export function ActionPage({ mode, code }: { mode: string; code: string }) {
  const inApp = isStandalone();
  return (
    <div class="ip ap">
      <section class="ip-hero ap-hero">
        <div class="ip-in"><div class="ip-brand"><img src="icons/icon-192.png" alt="" />Khatm al-Qur'an</div></div>
      </section>
      <main class="ip-in">
        <div class="ap-card">
          {mode === 'verifyEmail' ? <Verify code={code} />
            : mode === 'resetPassword' ? <Reset code={code} />
            : <><h1>Lien non reconnu</h1><p>Ce lien ne correspond à rien dans Khatm.</p></>}
          {inApp && <a class="ap-btn ghost" href={location.pathname}>Continuer dans l'appli</a>}
        </div>
      </main>
    </div>
  );
}
