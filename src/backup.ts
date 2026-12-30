// Compte Khatm (e-mail + mot de passe, décidé le 16/12/2026, remplace le code personnel) et sauvegarde automatique.
//
// L'appli crée d'abord un compte Firebase anonyme ; « Créer mon compte » lui ajoute l'e-mail et le mot de passe :
// c'est le même compte, donc groupes et rôle d'admin restent attachés. La progression est rangée dans
// Firestore accounts/{uid}, que seul ce compte peut lire et écrire (firestore.rules).
// Sur un nouveau téléphone, « Me connecter » ramène ce compte, puis la progression.
import { getState, update, subscribe, requestKey, reloadState } from './store';
import type { GroupSlot } from './store';
import { fb, lives, leaveGroup, cancelRequest, wakeNetwork } from './group';
import { disablePush, PUSH_URL } from './push';
import { autoReport } from './report';

const STATE_KEY = 'khatam-entre-soeurs';

let last = '';
let timer: number | undefined;

// ---- Synchronisation entre appareils (30/12/2026 ; en direct et sans question depuis la v153) ----
// Le même compte peut servir sur plusieurs appareils. Chaque appareil retient la version en ligne sur laquelle il
// s'appuie (`khatm-sync` : heure de la version + copie de l'état d'alors) et écoute la copie en ligne en direct
// (`onSnapshot`) : un changement fait ailleurs (reprendre un khatm, cocher une séance…) arrive en une seconde ou
// deux, sans recharger. Si les deux appareils ont changé chacun de leur côté (hors connexion), on fusionne tout
// seul, partie par partie (khatm, Ramadan, historique, réglages…) : pour une partie changée des deux côtés, le
// changement le plus récent l'emporte. Plus aucune question (v151 demandait laquelle garder).
// La copie en ligne porte `_dev`, l'appareil qui l'a écrite (rien à changer dans les règles).
const SYNC_KEY = 'khatm-sync';
const DEV_KEY = 'khatm-appareil';
const EDIT_KEY = 'khatm-sync-modif';
const REBASE_KEY = 'khatm-sync-rebase';
type Meta = { at: number; base: string };
function myDev() {
  try {
    let d = localStorage.getItem(DEV_KEY);
    if (!d) { d = Math.random().toString(36).slice(2, 10); localStorage.setItem(DEV_KEY, d); }
    return d;
  } catch { return 'x'; }
}
const readMeta = (): Meta | null => { try { return JSON.parse(localStorage.getItem(SYNC_KEY) || 'null'); } catch { return null; } };
const writeMeta = (m: Meta) => { try { localStorage.setItem(SYNC_KEY, JSON.stringify(m)); } catch { /* */ } };
const devOf = (json: string): string | undefined => { try { return JSON.parse(json)._dev; } catch { return undefined; } };
const stripDev = (json: string) => { try { const o = JSON.parse(json); delete o._dev; return JSON.stringify(o); } catch { return json; } };
const atOf = (d: Record<string, unknown>) => (d.at as { toMillis?: () => number } | undefined)?.toMillis?.() ?? 0;
/** Propre à chaque appareil : la place dans Lire, les bulles déjà vues… (jamais reprises d'un autre appareil). */
const VOLATILE = ['_dev', 'lastTab', 'readerTarget', 'readerAbs', 'focusHintSeen', 'gestureHintSeen', 'shown', 'notified', 'followAsk', 'hideRamadanBanner', 'accountEmail'];
const SYNC_SLOTS = ['group', 'rgroup', 'sgroup'];
/** Ce que chacun fait dans un groupe ; le reste est recopié du serveur par chaque appareil. */
const SLOT_OWN = ['done', 'sessions', 'catchPlan', 'myProgramme'];
type Obj = Record<string, unknown>;
const parse = (json: string): Obj => { try { return JSON.parse(json) as Obj; } catch { return {}; } };
const js = (v: unknown) => JSON.stringify(v ?? null);
function slotCore(g: unknown) {
  if (!g || typeof g !== 'object') return g ?? null;
  const o = g as Obj, out: Obj = { id: o.id };
  for (const k of SLOT_OWN) out[k] = o[k];
  return out;
}
function core(json: string) {
  const o = parse(json);
  for (const k of VOLATILE) delete o[k];
  for (const k of SYNC_SLOTS) o[k] = slotCore(o[k]);
  return JSON.stringify(o);
}
const partOf = (o: Obj, k: string) => js(SYNC_SLOTS.includes(k) ? slotCore(o[k]) : o[k]);

/** Heure du dernier vrai changement fait sur cet appareil. */
const localEditAt = () => { try { return Number(localStorage.getItem(EDIT_KEY)) || 0; } catch { return 0; } };

/**
 * Fusion à trois : base (dernière version commune), ici, en ligne. Une partie changée seulement en ligne est
 * reprise ; changée seulement ici, gardée ; changée des deux côtés, la plus récente l'emporte.
 */
function merge(base: Obj, local: Obj, cloud: Obj, cloudAt: number): Obj {
  const out: Obj = { ...local };
  const cloudWins = cloudAt >= localEditAt();
  const keys = new Set([...Object.keys(local), ...Object.keys(cloud)]);
  for (const k of keys) {
    if (VOLATILE.includes(k)) continue;
    const b = partOf(base, k), l = partOf(local, k), c = partOf(cloud, k);
    if (c === b || c === l) continue;
    if (l !== b && !cloudWins) continue;
    if (SYNC_SLOTS.includes(k)) {
      const lg = local[k] as Obj | null, cg = cloud[k] as Obj | null;
      // Même groupe : on reprend seulement sa propre lecture ; l'appareil recopie le reste du serveur.
      if (lg && cg && lg.id === cg.id) { const g: Obj = { ...lg }; for (const f of SLOT_OWN) g[f] = cg[f]; out[k] = g; continue; }
    }
    out[k] = cloud[k];
  }
  return out;
}

let applying = false;
let lastCore = '';
/** Écrit la version fusionnée dans le téléphone et l'affiche ; un groupe rejoint ou quitté rouvre l'appli. */
function apply(next: Obj) {
  const cur = getState() as unknown as Obj;
  next.accountEmail = cur.accountEmail ?? next.accountEmail;
  delete next._dev;
  const plain = JSON.stringify(next);
  const groupsMoved = SYNC_SLOTS.some((k) => js((cur[k] as Obj | null)?.id) !== js((next[k] as Obj | null)?.id))
    || ['groupRequest', 'rgroupRequest', 'sgroupRequest'].some((k) => js(cur[k]) !== js(next[k]));
  try { localStorage.setItem(STATE_KEY, plain); } catch { return; }
  if (groupsMoved) { try { localStorage.setItem(REBASE_KEY, '1'); } catch { /* */ } location.reload(); return; }
  applying = true;
  try { reloadState(); } finally { applying = false; }
  lastCore = core(JSON.stringify(getState()));
}

/** Une version en ligne vient d'arriver (écoute en direct, ouverture, retour dans l'appli). */
function receive(cloud: string, at: number) {
  const meta = readMeta();
  if (meta && at <= meta.at) return;
  const dev = devOf(cloud);
  const localJson = JSON.stringify(getState());
  if (dev === myDev()) { writeMeta({ at, base: stripDev(cloud) }); return; }
  if (core(cloud) === core(localJson)) { last = ''; writeMeta({ at, base: localJson }); return; }
  // Premier passage avec la synchronisation : une copie écrite par une ancienne version ne dit pas d'où elle
  // vient, ce téléphone fait foi (comme avant) ; écrite par un autre appareil à jour, elle est reprise.
  // Une version d'un autre appareil : la dernière copie envoyée d'ici ne compte plus (revenir à un état déjà
  // envoyé, ex. reprendre un khatm mis en pause ailleurs, doit repartir).
  last = '';
  if (!meta && !dev) { writeMeta({ at, base: localJson }); return; }
  const base = meta ? parse(meta.base) : parse(localJson);
  const merged = merge(base, parse(localJson), parse(cloud), at);
  const mergedJson = JSON.stringify(merged);
  const cloudPlain = stripDev(cloud);
  writeMeta({ at, base: cloudPlain });
  if (core(mergedJson) !== core(localJson)) apply(merged);
  // Il restait des changements faits ici : ils partent en ligne.
  if (core(mergedJson) !== core(cloudPlain)) plan(1000);
}

let checking = false;
let retries = 0;
/** Va chercher la version en ligne (ouverture, retour dans l'appli, retour du réseau). */
export async function checkSync(): Promise<void> {
  const s = getState();
  if (!s.onboarded || !s.accountEmail || checking) return;
  checking = true;
  try {
    const { db, fs, auth, uid } = await fb();
    if (!auth.currentUser?.email) return;
    // Sur iPhone, une connexion figée peut faire attendre sans fin : au-delà de 10 s on abandonne et on réessaie.
    const snap = await Promise.race([
      fs.getDocFromServer(fs.doc(db, 'accounts', uid)),
      new Promise<never>((_, no) => window.setTimeout(() => no(new Error('délai')), 10_000)),
    ]);
    retries = 0;
    syncedAt = Date.now(); syncErr = '';
    if (!snap.exists()) return;
    const d = snap.data();
    receive(String(d.state), atOf(d));
  } catch (e) {
    syncFail('synchro-lecture', e);
    // Hors connexion, ou réseau qui revient à peine : on réessaie un peu plus tard.
    if (retries < 4) { retries++; window.setTimeout(() => void checkSync(), 6000 * retries); }
  } finally { checking = false; }
}

/** Dernière fois que la version en ligne a été vue, et dernier souci (affichés dans Réglages › Mon compte). */
let syncedAt = 0;
let syncErr = '';
export const lastSyncAt = () => syncedAt;
export const syncInfo = () => ({ at: syncedAt, err: syncErr, dev: myDev(), base: readMeta()?.at ?? 0 });
const syncCode = (e: unknown) => (e as { code?: string })?.code || (e as Error)?.message || String(e);
/** Un souci de synchronisation qui n'est pas un simple manque de réseau est signalé tout seul (une fois par jour). */
function syncFail(action: string, e: unknown) {
  syncErr = syncCode(e).slice(0, 80);
  if (navigator.onLine && !/délai|unavailable|offline|network/i.test(syncErr)) autoReport(action, e);
}
let listening: (() => void) | null = null;
const stopListening = () => { try { listening?.(); } catch { /* */ } listening = null; };
/** Écoute la copie en ligne en direct tant que l'appli est ouverte. */
async function listen() {
  const s = getState();
  if (listening || !s.onboarded || !s.accountEmail) return;
  try {
    const { db, fs, auth, uid } = await fb();
    if (!auth.currentUser?.email || listening) return;
    listening = fs.onSnapshot(fs.doc(db, 'accounts', uid), (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites || snap.metadata.fromCache) return;
      syncedAt = Date.now();
      const d = snap.data();
      receive(String(d.state), atOf(d));
    }, (e) => { listening = null; syncFail('synchro-direct', e); });
  } catch { /* hors connexion : checkSync au retour du réseau */ }
}

let saving = false;
/** Envoie la progression ; vrai si elle est bien enregistrée en ligne (ou déjà à jour). */
async function save(): Promise<boolean> {
  const s = getState();
  if (!s.onboarded || !s.accountEmail) return false;
  if (saving) { plan(1500); return false; }
  saving = true;
  try {
    const { db, fs, auth, uid } = await fb();
    if (!auth.currentUser?.email) return false; // pas encore de compte (sécurité)
    const plain = JSON.stringify(getState());
    const payload = JSON.stringify({ ...getState(), _dev: myDev() });
    if (payload === last) return true;
    // Rien changé depuis la version en ligne (simple ouverture, ou version reprise d'un autre appareil) : on
    // n'envoie rien, sinon cet appareil passerait pour « le plus récent » sans rien avoir fait.
    const meta0 = readMeta();
    if (meta0 && core(plain) === core(meta0.base)) { last = payload; return true; }
    const ref = fs.doc(db, 'accounts', uid);
    const res = await Promise.race([fs.runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        const d = snap.data();
        const dev = devOf(String(d.state));
        const meta = readMeta();
        // Une version plus récente écrite ailleurs : on la fusionne d'abord (puis on renvoie).
        if (dev !== myDev() && (meta ? atOf(d) > meta.at : !!dev)) return { cloud: String(d.state), at: atOf(d) };
      }
      tx.set(ref, { state: payload, at: fs.serverTimestamp() });
      return null;
    }), new Promise<never>((_, no) => window.setTimeout(() => no(new Error('délai')), 15_000))]);
    if (res) { receive(res.cloud, res.at); return false; }
    last = payload;
    syncedAt = Date.now();
    try {
      const back = await fs.getDocFromServer(ref);
      if (back.exists()) { const m = readMeta(); const at = atOf(back.data()); if (!m || at >= m.at) writeMeta({ at, base: plain }); }
    } catch { /* l'heure sera reprise à la prochaine vérification (copie écrite par cet appareil) */ }
    return true;
  } catch (e) { syncFail('synchro-envoi', e); plan(20_000); return false; /* hors connexion ou connexion figée : on réessaie dans 20 s */ }
  finally { saving = false; }
}

const plan = (delay: number) => { window.clearTimeout(timer); timer = window.setTimeout(() => void save(), delay); };

/** « Synchroniser maintenant » (Réglages › Mon compte). */
let syncNow: () => Promise<void> = async () => { await checkSync(); };
export const forceSync = () => syncNow();

/** Sauvegarde peu après chaque changement, et écoute les autres appareils. */
export function startBackup() {
  // Juste après avoir repris une version d'un autre appareil : la référence est l'état tel que l'appli l'a relu.
  try { if (localStorage.getItem(REBASE_KEY)) { localStorage.removeItem(REBASE_KEY); const m = readMeta(); if (m) writeMeta({ ...m, base: JSON.stringify(getState()) }); } } catch { /* */ }
  lastCore = core(JSON.stringify(getState()));
  subscribe(() => {
    if (applying) return;
    const c = core(JSON.stringify(getState()));
    if (c !== lastCore) { lastCore = c; try { localStorage.setItem(EDIT_KEY, String(Date.now())); } catch { /* */ } }
    plan(800);
    void listen();
  });
  // Retour dans l'appli : sur iPhone la connexion en direct est souvent figée ; on la relance, on se réabonne et
  // on va chercher la version en ligne nous-mêmes.
  const wake = syncNow = async () => {
    await wakeNetwork();
    stopListening();
    void listen();
    await checkSync();
    plan(800);
  };
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); window.clearTimeout(timer); void save(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 3000) void wake(); else void listen();
  });
  window.addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted) void wake(); });
  window.addEventListener('online', () => { void wake(); });
  // Filet de sécurité, appli ouverte et visible : un coup d'œil à la version en ligne toutes les 45 s.
  window.setInterval(() => { if (document.visibilityState === 'visible') void checkSync(); }, 45_000);
  void checkSync().then(() => { plan(1500); void listen(); });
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
    delete state._dev;
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
    writeMeta({ at: atOf(snap.data()), base: JSON.stringify(state) });
    localStorage.setItem(REBASE_KEY, '1');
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
