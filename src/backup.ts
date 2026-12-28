// Compte Khatm (e-mail + mot de passe, décidé le 16/12/2026, remplace le code personnel) et sauvegarde automatique.
//
// L'appli crée d'abord un compte Firebase anonyme ; « Créer mon compte » lui ajoute l'e-mail et le mot de passe :
// c'est le même compte, donc groupes et rôle d'admin restent attachés. La progression est rangée dans
// Firestore accounts/{uid}, que seul ce compte peut lire et écrire (firestore.rules).
// Sur un nouveau téléphone, « Me connecter » ramène ce compte, puis la progression.
import { getState, update, subscribe, requestKey } from './store';
import type { GroupSlot } from './store';
import { fb, lives, leaveGroup, cancelRequest } from './group';
import { disablePush, PUSH_URL } from './push';

const STATE_KEY = 'khatam-entre-soeurs';

let last = '';
let timer: number | undefined;

/** Envoie la progression ; vrai si elle est bien enregistrée en ligne (ou déjà à jour). */
async function save(): Promise<boolean> {
  const s = getState();
  if (!s.onboarded || !s.accountEmail) return false;
  try {
    const { db, fs, auth, uid } = await fb();
    if (!auth.currentUser?.email) return false; // pas encore de compte (sécurité)
    const payload = JSON.stringify(getState());
    if (payload === last) return true;
    await fs.setDoc(fs.doc(db, 'accounts', uid), { state: payload, at: fs.serverTimestamp() });
    last = payload;
    return true;
  } catch { return false; /* hors connexion : on réessaiera au prochain changement */ }
}

/** Sauvegarde quelques secondes après chaque série de changements. */
export function startBackup() {
  const plan = (delay: number) => { window.clearTimeout(timer); timer = window.setTimeout(() => void save(), delay); };
  subscribe(() => plan(5000));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void save(); });
  plan(4000);
}

const authMod = () => import('firebase/auth');
const errCode = (e: unknown) => (e as { code?: string })?.code ?? '';

export type AccountError = 'email' | 'weak' | 'used' | 'wrong' | 'trop' | 'off' | 'reseau';
export const ACCOUNT_ERRORS: Record<AccountError, string> = {
  email: 'Cette adresse e-mail ne semble pas correcte.',
  weak: 'Le mot de passe doit avoir au moins 6 caractères.',
  used: 'Cette adresse a déjà un compte Khatm : connectez-vous plutôt.',
  wrong: 'E-mail ou mot de passe incorrect.',
  trop: 'Trop d\'essais : réessayez dans quelques minutes.',
  off: 'La création de compte n\'est pas encore ouverte. Réessayez plus tard.',
  reseau: 'Pas de connexion internet. Réessayez dans un instant.',
};
function toError(e: unknown): AccountError {
  const c = errCode(e);
  if (c === 'auth/invalid-email' || c === 'auth/missing-email') return 'email';
  if (c === 'auth/weak-password' || c === 'auth/missing-password') return 'weak';
  if (c === 'auth/email-already-in-use' || c === 'auth/credential-already-in-use') return 'used';
  if (c === 'auth/invalid-credential' || c === 'auth/wrong-password' || c === 'auth/user-not-found' || c === 'auth/invalid-login-credentials') return 'wrong';
  if (c === 'auth/too-many-requests') return 'trop';
  if (c === 'auth/operation-not-allowed' || c === 'auth/admin-restricted-operation') return 'off';
  return 'reseau';
}


// ---- E-mails du compte par Khatm (28/12/2026) ----
// Firebase interdit de modifier ses modèles d'e-mail pour ce projet : notre programme Cloudflare (/mail) envoie
// nos propres e-mails, avec des liens vers nos pages (ActionPage.tsx). S'il ne répond pas, Firebase envoie le sien.
type MailResult = 'ok' | 'trop' | 'non';
async function khatmMail(body: Record<string, unknown>): Promise<MailResult> {
  try { if (localStorage.getItem('khatm-emulateur')) return 'non'; } catch { /* */ }
  try {
    const r = await fetch(PUSH_URL + '/mail', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    return j.ok === true ? 'ok' : j.error === 'trop' ? 'trop' : 'non';
  } catch { return 'non'; }
}
async function verifyMail(user: { getIdToken(force?: boolean): Promise<string> }): Promise<MailResult> {
  const s = getState();
  return khatmMail({ type: 'verify', token: await user.getIdToken(true), name: s.name, gender: s.gender });
}

/** « Créer mon compte » : l'e-mail et le mot de passe sont ajoutés au compte de ce téléphone. */
export async function createAccount(email: string, password: string): Promise<'ok' | AccountError> {
  email = email.trim().toLowerCase();
  try {
    const { auth } = await fb();
    const a = await authMod();
    auth.languageCode = 'fr';
    const user = auth.currentUser!;
    if (!user.email) await a.linkWithCredential(user, a.EmailAuthProvider.credential(email, password));
    update({ accountEmail: auth.currentUser!.email ?? email });
    void verifyMail(auth.currentUser!).then((r) => { if (r === 'non') return a.sendEmailVerification(auth.currentUser!); }).catch(() => {});
    void save();
    return 'ok';
  } catch (e) {
    return toError(e);
  }
}

/**
 * « Me connecter » (nouveau téléphone) : reprend le compte et sa progression, puis recharge l'appli.
 * 'vide' : le compte existe mais n'a pas encore de progression enregistrée (on continue l'accueil).
 */
export async function logIn(email: string, password: string): Promise<'ok' | 'vide' | AccountError> {
  email = email.trim().toLowerCase();
  try {
    const { auth, db, fs } = await fb();
    const a = await authMod();
    const cred = await a.signInWithEmailAndPassword(auth, email, password);
    const snap = await fs.getDoc(fs.doc(db, 'accounts', cred.user.uid));
    if (!snap.exists()) { update({ accountEmail: email }); return 'vide'; }
    const state = { ...JSON.parse(snap.data().state as string), accountEmail: email };
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
    location.reload();
    return 'ok';
  } catch (e) {
    return toError(e);
  }
}

/** « Mot de passe oublié » / « Changer mon mot de passe » : Firebase envoie un e-mail (en français). */
export async function resetPassword(email: string): Promise<'ok' | AccountError> {
  try {
    const { auth } = await fb();
    const a = await authMod();
    auth.languageCode = 'fr';
    email = email.trim().toLowerCase();
    const r = await khatmMail({ type: 'reset', email });
    if (r === 'trop') return 'trop';
    if (r === 'non') await a.sendPasswordResetEmail(auth, email);
    return 'ok';
  } catch (e) {
    return toError(e);
  }
}

/** Adresse vérifiée ? (le lien de l'e-mail de vérification a été ouvert) */
export async function emailVerified(): Promise<boolean | null> {
  try {
    const { auth } = await fb();
    await auth.currentUser?.reload();
    return auth.currentUser?.emailVerified ?? null;
  } catch { return null; }
}

export async function resendVerification(): Promise<boolean> {
  try {
    const { auth } = await fb();
    const a = await authMod();
    auth.languageCode = 'fr';
    const r = await verifyMail(auth.currentUser!);
    if (r === 'trop') return false;
    if (r === 'non') await a.sendEmailVerification(auth.currentUser!);
    return true;
  } catch { return false; }
}

// ---- Déconnexion et suppression du compte (16/12/2026) ----

/** Efface tout ce que l'appli garde sur ce téléphone (sauf les réglages des tests), puis rouvre l'accueil. */
function wipeAndReload() {
  try {
    const keep = ['khatm-navigateur', 'khatm-emulateur'].map((k) => [k, localStorage.getItem(k)] as const);
    localStorage.clear();
    for (const [k, v] of keep) if (v !== null) localStorage.setItem(k, v);
  } catch { /* ignoré */ }
  location.reload();
}

/**
 * « Se déconnecter » : dernière sauvegarde, puis la progression quitte ce téléphone (on la retrouve avec « Me connecter »).
 * 'hors-ligne' : la dernière sauvegarde n'a pas pu partir (on demande confirmation, sauf `force`).
 */
export async function logOut(force = false): Promise<'hors-ligne' | 'ok'> {
  window.clearTimeout(timer);
  if (!(await save()) && !force) return 'hors-ligne';
  await disablePush();
  try { const { auth } = await fb(); await auth.signOut(); } catch { /* hors connexion */ }
  wipeAndReload();
  return 'ok';
}

const SLOTS: GroupSlot[] = ['group', 'rgroup', 'sgroup'];

/**
 * Suppression bloquée pour l'admin d'un groupe qui a d'autres membres (décidé le 16/12/2026) :
 * renvoie le nom du groupe, ou '?' si les membres ne sont pas encore chargés (pas de connexion).
 */
export function adminBlock(): string | null {
  const s = getState();
  for (const slot of SLOTS) {
    const g = s[slot];
    if (!g || g.role !== 'admin') continue;
    const live = lives[slot];
    if (!live.online || !live.members.length) return '?';
    if (live.members.length > 1) return g.name;
  }
  return null;
}

/** Quitte proprement un groupe (khatm partagé : ses juz pas encore lus sont passés au groupe ou rendus). */
async function leave(slot: GroupSlot) {
  const g = getState()[slot];
  if (!g) return;
  if (slot === 'sgroup' && g.share && !g.share.completedOn) {
    const sh = await import('./shared');
    if (g.share.startedOn) { if (g.share.unread.length) await sh.passJuz(g.share.unread); }
    else await sh.giveBackAll();
  }
  await leaveGroup(slot, lives[slot].members);
}

/** « Supprimer mon compte » : groupes quittés, sauvegarde, rappels et compte effacés, téléphone remis à zéro. */
export async function deleteAccount(password: string): Promise<'admin' | 'wrong' | 'trop' | 'reseau' | 'ok'> {
  if (adminBlock()) return 'admin';
  try {
    const { auth, db, fs } = await fb();
    const a = await authMod();
    const user = auth.currentUser!;
    try { await a.reauthenticateWithCredential(user, a.EmailAuthProvider.credential(user.email!, password)); }
    catch (e) { const r = toError(e); return r === 'trop' ? 'trop' : r === 'reseau' ? 'reseau' : 'wrong'; }
    window.clearTimeout(timer);
    const s = getState();
    for (const slot of SLOTS) {
      if (s[requestKey(slot)]) await cancelRequest(slot).catch(() => {});
      await leave(slot);
    }
    await fs.deleteDoc(fs.doc(db, 'accounts', user.uid));
    // Ancienne sauvegarde du temps du code personnel (avant le 16/12/2026), s'il y en avait une.
    const code = (s as unknown as { backupCode?: string }).backupCode;
    if (code) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`khatm-sauvegarde-id:${code}`));
      const id = Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, '0')).join('');
      await fs.deleteDoc(fs.doc(db, 'backups', id)).catch(() => {});
    }
    await disablePush();
    await a.deleteUser(user);
    wipeAndReload();
    return 'ok';
  } catch {
    return 'reseau';
  }
}
