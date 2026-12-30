// Groupes : Firebase (connexion anonyme + Firestore). Chargé seulement quand on utilise les groupes.
//
// Données dans Firestore (les règles de sécurité sont dans firestore.rules) :
//   codes/{CODE}                     → { groupId }                       code d'invitation de 6 caractères
//   groups/{gid}                     → nom, type, genre, admin, calendrier, programme, memberCount
//   groups/{gid}/members/{uid}       → prénom, genre, section, rôle, jours lus, séances cochées
//   groups/{gid}/stats/{uid}         → section, jours lus (sans prénom : sert au chiffre global)
//   groups/{gid}/requests/{uid}      → demandes en attente (prénom, genre)
//   groups/{gid}/juz/{n}             → khatm partagé : le juz n (1 à 30), qui l'a, lu ou non, passé (absent = libre)
//   notices/{uid}/items/{id}         → messages pour un membre (accepté, refusé, retiré)
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';
import type { Firestore, Unsubscribe } from 'firebase/firestore';
import { useEffect, useState } from 'preact/hooks';
import { getState, update, subscribe, todayISO, addDays, formatDate, requestKey, slotOf , GROUPS_PAUSE_IN_RAMADAN } from './store';
import type { Gender, GroupState, GroupSlot, State, SharedInfo } from './store';
import { currentRamadanId, isCurrentSeason } from './store';
import { ramadanStart, ramadanEnd, RAMADAN_KHATAM_DAYS, ramadanJoinOpen } from './config';
import { myTz, isoAtTz } from './dates';
import { pushGroupMessage, linkPushToAccount } from './push';

export const firebaseConfig = {
  apiKey: 'AIzaSyDEoKtwujMNofsciYLoxzipw2-mrcWA6JU',
  authDomain: 'khatm-7bff3.firebaseapp.com',
  projectId: 'khatm-7bff3',
  storageBucket: 'khatm-7bff3.firebasestorage.app',
  messagingSenderId: '1018635404554',
  appId: '1:1018635404554:web:c920597417c547d09ba6f3',
};

/** Nombre maximum de membres : groupe classique, groupe encadré. */
export const MAX_MEMBERS = { classic: 15, guided: 40 } as const;

type Fb = { app: FirebaseApp; auth: Auth; db: Firestore; fs: typeof import('firebase/firestore'); uid: string };
let fbPromise: Promise<Fb> | null = null;

/** Firebase prêt et connecté (connexion anonyme, gardée sur le téléphone). */
export function fb(): Promise<Fb> {
  if (!fbPromise) {
    fbPromise = (async () => {
      const [{ initializeApp }, authMod, fs] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
      // Tests : émulateur Firebase local (jamais utilisé par les vrais utilisateurs).
      const emu = (() => { try { return localStorage.getItem('khatm-emulateur'); } catch { return null; } })();
      const app = initializeApp(emu ? { ...firebaseConfig, projectId: 'demo-khatm' } : firebaseConfig);
      // Connexion gardée dans le téléphone ; une connexion retrouvée grâce au code personnel
      // (déposée par src/backup.ts) est reprise depuis le stockage local.
      const auth = authMod.initializeAuth(app, { persistence: [authMod.indexedDBLocalPersistence, authMod.browserLocalPersistence] });
      const db = fs.getFirestore(app);
      if (emu) { authMod.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); fs.connectFirestoreEmulator(db, '127.0.0.1', 8085); }
      await auth.authStateReady();
      if (!auth.currentUser) await authMod.signInAnonymously(auth);
      // Les messages de groupe (demande acceptée, retrait…) arrivent aussi appli fermée.
      void auth.currentUser!.getIdToken().then(linkPushToAccount).catch(() => {});
      return { app, auth, db, fs, uid: auth.currentUser!.uid };
    })();
    fbPromise.catch(() => { fbPromise = null; });
  }
  return fbPromise;
}

// ---- Codes d'invitation ----

/** Lettres et chiffres sans confusion possible (pas de O/0, I/1, L). */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHABET[b % ALPHABET.length]).join('');
export const cleanCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
export const inviteLink = (code: string) => `${location.origin}${location.pathname}#${code}`;

/** Ce qu'on sait d'un groupe avant d'y entrer. */
export interface GroupInfo {
  id: string; code: string; name: string; kind: 'classic' | 'guided'; gender: Gender | null;
  purpose: 'ramadan' | 'reading'; season: string;
  adminUid: string; adminName: string; days: number; start: string; programmeId: string; memberCount: number;
  /** Moment où la date de début a été fixée à « aujourd'hui » (29/12/2026, fuseaux horaires). */
  startAt?: number;
  /** Khatm partagé : les 30 juz répartis entre les membres. */
  share: boolean; intent: string; round: number; startedOn: string | null; deadline: string | null; completedOn: string | null;
}

const toInfo = (id: string, d: Record<string, unknown>): GroupInfo => ({
  id, code: String(d.code), name: String(d.name), kind: d.kind === 'guided' ? 'guided' : 'classic', gender: (d.gender as Gender) ?? null,
  purpose: d.purpose === 'ramadan' ? 'ramadan' : 'reading', season: String(d.season ?? ''),
  adminUid: String(d.adminUid), adminName: String(d.adminName), days: Number(d.days), start: String(d.start),
  programmeId: String(d.programmeId), memberCount: Number(d.memberCount ?? 0),
  startAt: (d.startAt as { toMillis?: () => number } | null)?.toMillis?.() ?? undefined,
  share: d.share === true, intent: String(d.intent ?? ''), round: Number(d.round ?? 1),
  startedOn: (d.startedOn as string) ?? null, deadline: (d.deadline as string) ?? null, completedOn: (d.completedOn as string) ?? null,
});

/**
 * Date de début vue dans un fuseau (29/12/2026) : si l'admin a fixé le début à « aujourd'hui » alors qu'il était
 * déjà le lendemain chez cette sœur (autre pays), elle commence au jour 1 à sa propre date, sans part à rattraper.
 */
export function startFor(start: string, startAt?: number, tz = myTz()) {
  if (!startAt) return start;
  const d = isoAtTz(startAt, tz);
  return d > start ? d : start;
}

const shareOf = (info: GroupInfo, prev?: SharedInfo): SharedInfo | undefined => info.share ? {
  intent: info.intent, round: info.round, startedOn: info.startedOn, deadline: info.deadline, completedOn: info.completedOn,
  mine: prev && prev.round === info.round ? prev.mine : [], unread: prev && prev.round === info.round ? prev.unread : [],
} : undefined;

function localGroup(info: GroupInfo, role: 'admin' | 'member', section: Gender, joinedOn: string): GroupState {
  return {
    id: info.id, code: info.code, name: info.name, kind: info.kind, gender: info.gender, purpose: info.purpose, season: info.season, welcomed: false, role, section,
    adminUid: info.adminUid, adminName: info.adminName, programmeId: info.programmeId,
    myProgramme: role === 'admin' ? info.programmeId : undefined,
    khatam: { id: `groupe-${info.id}`, kind: 'group', name: info.name, start: startFor(info.start, info.startAt), days: info.days },
    done: [], sessions: {}, catchPlan: null, joinedOn, share: shareOf(info), memberCount: info.memberCount, baseStart: info.start, startAt: info.startAt,
  };
}

/** Les groupes du Ramadan s'ouvrent 3 jours avant le 1er jour, et jusqu'au dernier jour du mois. */
export const RAMADAN_GROUPS_DAYS_BEFORE = 3;
/** Le mois de Ramadan est en cours : les groupes de lecture sont en pause, on ne peut ni en créer ni en rejoindre. */
/** Créer ou rejoindre un groupe du Ramadan : de l'ouverture jusqu'à la 20e nuit. */
export const ramadanGroupsJoinable = (today = todayISO()) => ramadanGroupsOpen(today) && ramadanJoinOpen(today);
export const RAMADAN_CLOSED_MSG = "Les groupes du Ramadan ne sont plus ouverts : on peut les créer ou les rejoindre jusqu'à la 20e nuit.";
export const inRamadanMonth = (today = todayISO()) => today >= ramadanStart() && today <= ramadanEnd();
export const ramadanGroupsOpen = (today = todayISO()) => today >= addDays(ramadanStart(), -RAMADAN_GROUPS_DAYS_BEFORE) && today <= ramadanEnd();
/** Pendant le Ramadan (dès l'ouverture des groupes du Ramadan), 2 groupes au plus, demandes en attente comprises (28/12/2026, à sa demande). */
export const RAMADAN_MAX_GROUPS = 2;
export const groupCount = (s: State = getState()) => (['group', 'sgroup', 'rgroup'] as GroupSlot[]).filter((sl) => s[sl] || s[requestKey(sl)]).length;
export const ramadanLimit = (s: State = getState()) => ramadanGroupsOpen() && groupCount(s) >= RAMADAN_MAX_GROUPS;
export const RAMADAN_LIMIT_MSG = `Pendant le Ramadan, ${RAMADAN_MAX_GROUPS} groupes au plus : vous êtes déjà dans ${RAMADAN_MAX_GROUPS} groupes. Vous pourrez en rejoindre un autre après l'Aïd, in shaa Allah.`;

// ---- Créer, chercher, demander ----

export async function createGroup(p: { name: string; kind: 'classic' | 'guided'; purpose: 'ramadan' | 'reading'; days: number; start: string; programmeId: string; share?: boolean; intent?: string }) {
  // Groupe du Ramadan : le khatm du Ramadan, 29 jours, aux dates du Ramadan.
  if (p.purpose === 'ramadan') p = { ...p, days: RAMADAN_KHATAM_DAYS, start: ramadanStart() };
  const s = getState();
  if (!s.gender) throw new Error('genre');
  if (ramadanLimit(s)) throw new Error(RAMADAN_LIMIT_MSG);
  if (p.purpose === 'ramadan' && !ramadanGroupsJoinable()) throw new Error(RAMADAN_CLOSED_MSG);
  const { db, fs, uid } = await fb();
  const ref = fs.doc(fs.collection(db, 'groups'));
  let code = '';
  for (let i = 0; i < 5 && !code; i++) {
    const c = newCode();
    if (!(await fs.getDoc(fs.doc(db, 'codes', c))).exists()) code = c;
  }
  if (!code) throw new Error('code');
  const info: GroupInfo = {
    id: ref.id, code, name: p.name.trim(), kind: p.kind, gender: p.kind === 'classic' ? s.gender : null,
    purpose: p.purpose, season: p.purpose === 'ramadan' ? currentRamadanId() : '',
    adminUid: uid, adminName: s.name || 'Administrateur', days: p.days, start: p.start, programmeId: p.programmeId, memberCount: 1,
    share: !!p.share, intent: (p.intent ?? '').trim().slice(0, 120), round: 1, startedOn: null, deadline: null, completedOn: null,
  };
  const batch = fs.writeBatch(db);
  const { id: _id, share, intent, round, startedOn, deadline, completedOn, ...base } = info;
  const doc = share ? { ...base, share, intent, round, startedOn, deadline, completedOn, lateFrom: null } : base;
  const now = p.purpose === 'reading' && !share && p.start === todayISO();
  batch.set(ref, { ...doc, ...(now ? { startAt: fs.serverTimestamp() } : {}), createdAt: fs.serverTimestamp() });
  batch.set(fs.doc(db, 'codes', code), { groupId: ref.id });
  batch.set(fs.doc(db, 'groups', ref.id, 'members', uid), { name: info.adminName, gender: s.gender, section: s.gender, role: 'admin', joinedOn: todayISO(), done: [], sessions: {} });
  batch.set(fs.doc(db, 'groups', ref.id, 'stats', uid), { section: s.gender, doneCount: 0, done: [], tz: myTz() });
  await batch.commit();
  const slot = slotOf(info.purpose, info.share);
  update({ [slot]: localGroup(info, 'admin', s.gender, todayISO()), [requestKey(slot)]: null } as Partial<State>);
  return info;
}

/** Le groupe qui correspond à un code, ou null. */
export async function findGroup(codeInput: string): Promise<GroupInfo | null> {
  const code = cleanCode(codeInput);
  if (code.length !== 6) return null;
  const { db, fs } = await fb();
  const c = await fs.getDoc(fs.doc(db, 'codes', code));
  if (!c.exists()) return null;
  const g = await fs.getDoc(fs.doc(db, 'groups', String(c.data().groupId)));
  return g.exists() ? toInfo(g.id, g.data()) : null;
}

/** Peut-on demander à entrer ? Pas de mixité dans les groupes classiques, et une limite de membres. */
export function joinBlock(info: GroupInfo, gender: Gender | null, s: State = getState()): string | null {
  if (!gender) return 'Indiquez d\'abord dans Réglages (roue dentée en haut à droite) › Mon compte si vous êtes une femme ou un homme.';
  const slot = slotOf(info.purpose, info.share);
  if (s[slot]?.id === info.id) return 'Vous faites déjà partie de ce groupe.';
  if (slot === 'sgroup' && s.sgroup) return 'Vous êtes déjà dans un khatm partagé : un seul à la fois, jusqu\'à ce qu\'il soit terminé.';
  if (info.share && info.completedOn) return 'Le khatm de ce groupe est déjà terminé.';
  if (s[slot]) return info.purpose === 'ramadan' ? 'Vous êtes déjà dans un groupe du Ramadan.' : 'Vous êtes déjà dans un groupe de lecture : quittez-le d\'abord pour en rejoindre un autre.';
  if (s[requestKey(slot)]) return 'Vous avez déjà une demande en attente pour un autre groupe : annulez-la d\'abord.';
  if (ramadanLimit(s)) return RAMADAN_LIMIT_MSG;
  if (info.purpose === 'reading' && GROUPS_PAUSE_IN_RAMADAN && inRamadanMonth()) return `Pendant le Ramadan, seuls les groupes du Ramadan (29 jours) sont possibles. Vous pourrez rejoindre ce groupe après l'Aïd, à partir du ${formatDate(addDays(ramadanEnd(), 1))}, in shaa Allah.`;
  if (info.purpose === 'ramadan' && !ramadanGroupsOpen()) return `Les groupes du Ramadan s'ouvrent le ${formatDate(addDays(ramadanStart(), -RAMADAN_GROUPS_DAYS_BEFORE))}, in shaa Allah.`;
  if (info.purpose === 'ramadan' && !ramadanGroupsJoinable() && isCurrentSeason(info.season)) return RAMADAN_CLOSED_MSG;
  if (info.purpose === 'ramadan' && !isCurrentSeason(info.season)) return info.season.endsWith('-essai') ? "Ce groupe a été créé avec les outils de test : simulez aussi un Ramadan sur ce téléphone (Réglages, roue dentée en haut à droite) pour le rejoindre." : 'Ce groupe était pour un Ramadan précédent.';
  if (info.kind === 'classic' && info.gender && info.gender !== gender)
    return info.gender === 'f' ? 'Ce groupe est réservé aux sœurs.' : 'Ce groupe est réservé aux frères.';
  if (info.memberCount >= MAX_MEMBERS[info.kind]) return 'Ce groupe est complet.';
  return null;
}

export async function requestJoin(info: GroupInfo, programme?: string) {
  const s = getState();
  const block = joinBlock(info, s.gender);
  if (block) throw new Error(block);
  const { db, fs, uid } = await fb();
  const local = { groupId: info.id, code: info.code, name: info.name, at: todayISO(), ...(programme ? { programme } : {}) };
  const reqKey = requestKey(slotOf(info.purpose, info.share));
  try {
    await fs.setDoc(fs.doc(db, 'groups', info.id, 'requests', uid), { name: (s.name || 'Sans prénom').slice(0, 30), gender: s.gender, at: fs.serverTimestamp() });
  } catch (e) {
    // « Missing or insufficient permissions » (18/12/2026) : la demande existe déjà en ligne (faite sur un autre
    // appareil) ou l'on est déjà membre. On le reconnaît au lieu d'afficher l'erreur brute.
    if ((e as { code?: string }).code !== 'permission-denied') {
      const r = await import('./report');
      throw new Error(r.failMsg(e, 'Demander à rejoindre', 'La demande n\'a pas pu être envoyée : vérifiez la connexion.'));
    }
    const member = await fs.getDoc(fs.doc(db, 'groups', info.id, 'members', uid)).then((d) => d.exists(), () => false);
    if (member) { update({ [reqKey]: local } as Partial<State>); await handleNotice({ type: 'accepted', groupName: info.name }, info.id); return; }
    const pending = await fs.getDoc(fs.doc(db, 'groups', info.id, 'requests', uid)).then((d) => d.exists(), () => false);
    if (pending) { update({ [reqKey]: local } as Partial<State>); return; }
    void import('./report').then((r) => r.autoReport('Demander à rejoindre : refusé', e));
    throw new Error('La demande n\'a pas pu être envoyée : le groupe est peut-être complet. Réessayez plus tard.');
  }
  update({ [reqKey]: local } as Partial<State>);
  // Prévenir l'administrateur qu'une demande l'attend.
  try {
    const { auth } = await fb();
    await pushGroupMessage({ idToken: await auth.currentUser!.getIdToken(), target: info.adminUid, type: 'request', groupId: info.id, from: s.name });
  } catch { /* sans réseau : il la verra à l'ouverture */ }
}

export async function cancelRequest(slot: GroupSlot) {
  const r = getState()[requestKey(slot)];
  if (!r) return;
  const { db, fs, uid } = await fb();
  await fs.deleteDoc(fs.doc(db, 'groups', r.groupId, 'requests', uid)).catch(() => {});
  update({ [requestKey(slot)]: null } as Partial<State>);
}

// ---- Administration ----

async function notifyMember(memberUid: string, type: 'accepted' | 'refused' | 'removed', g: { id: string; name: string }) {
  const { db, fs, auth } = await fb();
  await fs.addDoc(fs.collection(db, 'notices', memberUid, 'items'), { type, groupId: g.id, groupName: g.name, at: fs.serverTimestamp() });
  // Et une vraie notification sur son téléphone, même appli fermée.
  try { await pushGroupMessage({ idToken: await auth.currentUser!.getIdToken(), target: memberUid, type, groupId: g.id }); } catch { /* sans réseau : le message s'affichera à l'ouverture */ }
}

export async function acceptRequest(slot: GroupSlot, reqUid: string, req: { name: string; gender: Gender }) {
  const g = getState()[slot];
  if (!g || g.role !== 'admin') return;
  const { db, fs } = await fb();
  const today = todayISO();
  const run = (allowRestart: boolean, withAt = true) => fs.runTransaction(db, async (tx) => {
    const gref = fs.doc(db, 'groups', g.id);
    const snap = await tx.get(gref);
    const gd = snap.data();
    const count = Number(gd?.memberCount ?? 0);
    if (count >= MAX_MEMBERS[g.kind]) throw new Error('complet');
    // Au moins 2 pour commencer (21/12/2026) : un groupe de lecture resté seul après sa date de début
    // commence aujourd'hui, avec la 2e personne (même durée). Sauf s'il avait déjà commencé seul (parts lues).
    const restart = allowRestart && count === 1 && gd?.purpose === 'reading' && gd?.share !== true && String(gd?.start) < today && !g.done.length;
    tx.set(fs.doc(db, 'groups', g.id, 'members', reqUid), { name: req.name, gender: req.gender, section: req.gender, role: 'member', joinedOn: todayISO(), done: [], sessions: {} });
    tx.set(fs.doc(db, 'groups', g.id, 'stats', reqUid), { section: req.gender, doneCount: 0, done: [] });
    tx.delete(fs.doc(db, 'groups', g.id, 'requests', reqUid));
    tx.update(gref, restart ? { memberCount: count + 1, start: today, ...(withAt ? { startAt: fs.serverTimestamp() } : {}) } : { memberCount: count + 1 });
    return { restart, count: count + 1 };
  });
  // Règles en ligne pas encore à jour : on accepte quand même, sans changer la date.
  const res = await run(true).catch((e) => {
    if ((e as { code?: string }).code !== 'permission-denied') return Promise.reject(e);
    void import('./report').then((r) => r.autoReport('Accepter : commencer aujourd\'hui refusé', e)); // 29/12/2026 : ne plus le cacher
    return run(true, false).catch((e2) => ((e2 as { code?: string }).code === 'permission-denied' ? run(false) : Promise.reject(e2)));
  });
  const cur = getState()[slot];
  if (cur?.id === g.id) update({ [slot]: { ...cur, memberCount: res.count, ...(res.restart ? { baseStart: today } : {}), khatam: res.restart ? { ...cur.khatam, start: today } : cur.khatam } } as Partial<State>);
  await notifyMember(reqUid, 'accepted', g);
  if (slot === 'sgroup' && res.count === 2) { try { const { startIfFull } = await import('./shared'); await startIfFull(); } catch { /* l'admin pourra le lancer */ } }
}

export async function refuseRequest(slot: GroupSlot, reqUid: string) {
  const g = getState()[slot];
  if (!g || g.role !== 'admin') return;
  const { db, fs } = await fb();
  await fs.deleteDoc(fs.doc(db, 'groups', g.id, 'requests', reqUid));
  await notifyMember(reqUid, 'refused', g);
}

export async function removeMember(slot: GroupSlot, memberUid: string, memberName = '') {
  const g = getState()[slot];
  if (!g || g.role !== 'admin') return;
  const { db, fs } = await fb();
  const batch = fs.writeBatch(db);
  batch.delete(fs.doc(db, 'groups', g.id, 'members', memberUid));
  batch.delete(fs.doc(db, 'groups', g.id, 'stats', memberUid));
  batch.update(fs.doc(db, 'groups', g.id), { memberCount: fs.increment(-1) });
  // Khatm partagé : ses juz pas encore lus sont passés au groupe, pour qu'un autre membre les reprenne.
  if (slot === 'sgroup') {
    for (const j of lives.sgroup.juz) if (j.owner === memberUid && !j.done) {
      batch.update(fs.doc(db, 'groups', g.id, 'juz', String(j.n)), { owner: null, name: '', passed: true, passedBy: memberUid, passedName: memberName || j.name, passedAt: fs.serverTimestamp(), alerted: false });
    }
  }
  await batch.commit();
  await notifyMember(memberUid, 'removed', g);
}

/**
 * Quitter le groupe. L'administrateur qui part confie le groupe au membre arrivé le plus tôt ;
 * s'il était seul, le groupe et son code disparaissent.
 */
/**
 * L'admin d'un groupe de lecture change la date de début, tant que le groupe n'a pas commencé (18/12/2026).
 * La durée ne change pas ; les membres sont prévenus.
 */
export async function changeGroupStart(start: string) {
  const g = getState().group;
  if (!g || g.role !== 'admin' || g.purpose !== 'reading' || g.share) throw new Error('admin');
  if (!(g.khatam.start > todayISO()) || start < todayISO()) throw new Error('commencé');
  const { db, fs, auth } = await fb();
  // startAt (29/12/2026) : facultatif ; si les règles en ligne ne le connaissent pas encore, on change la date seule.
  await fs.updateDoc(fs.doc(db, 'groups', g.id), { start, startAt: start === todayISO() ? fs.serverTimestamp() : null })
    .catch((e) => ((e as { code?: string }).code === 'permission-denied' ? fs.updateDoc(fs.doc(db, 'groups', g.id), { start }) : Promise.reject(e)));
  update({ group: { ...g, baseStart: start, khatam: { ...g.khatam, start } } });
  try { await pushGroupMessage({ idToken: await auth.currentUser!.getIdToken(), target: '', type: 'start', groupId: g.id }); } catch { /* les membres le verront dans l'appli */ }
}

export async function leaveGroup(slot: GroupSlot, others: { uid: string; name: string; joinedOn: string }[]) {
  const g = getState()[slot];
  if (!g) return;
  endingByMe(g.id);
  const { db, fs, uid, auth } = await fb();
  const batch = fs.writeBatch(db);
  // Prévenir avant de partir (22/12/2026) : l'admin qu'un membre s'en va, ou le membre qui reprend le groupe.
  // Envoyé avant, car le programme des notifications vérifie qu'on est encore membre.
  const tell = async (target: string) => {
    try { await pushGroupMessage({ idToken: await auth.currentUser!.getIdToken(), target, type: 'left', groupId: g.id }); } catch { /* sans réseau : la liste des membres se met à jour dans l'appli */ }
  };
  if (g.role === 'admin') {
    const next = [...others].filter((m) => m.uid !== uid).sort((a, b) => a.joinedOn.localeCompare(b.joinedOn))[0];
    if (next) await tell(next.uid);
    if (next) {
      batch.update(fs.doc(db, 'groups', g.id), { adminUid: next.uid, adminName: next.name, memberCount: fs.increment(-1) });
      batch.update(fs.doc(db, 'groups', g.id, 'members', next.uid), { role: 'admin' });
    } else {
      batch.delete(fs.doc(db, 'codes', g.code));
      batch.delete(fs.doc(db, 'groups', g.id));
    }
  } else {
    // L'admin a pu changer depuis l'arrivée : on lit celui d'aujourd'hui.
    const admin = await fs.getDoc(fs.doc(db, 'groups', g.id)).then((d) => String(d.data()?.adminUid || ''), () => g.adminUid);
    if (admin && admin !== uid) await tell(admin);
    batch.update(fs.doc(db, 'groups', g.id), { memberCount: fs.increment(-1) });
  }
  batch.delete(fs.doc(db, 'groups', g.id, 'members', uid));
  batch.delete(fs.doc(db, 'groups', g.id, 'stats', uid));
  await batch.commit();
  update({ [slot]: null } as Partial<State>);
}

// ---- Synchronisation ----

export interface Member { uid: string; name: string; gender: Gender; section: Gender; role: 'admin' | 'member'; joinedOn: string; done: number[] }
export interface Stat { uid: string; section: Gender; doneCount: number; done?: number[]; /** Fuseau de la sœur (minutes à l'est de l'heure universelle). */ tz?: number }
export interface Request { uid: string; name: string; gender: Gender }
/** Khatm partagé : un juz (absent de Firestore = libre). */
export interface Juz { n: number; owner: string | null; name: string; done: boolean; passed: boolean; passedBy: string; passedName: string; passedAt: number; alerted: boolean }
export interface Live { members: Member[]; stats: Stat[]; requests: Request[]; online: boolean; me: string; juz: Juz[] }

const emptyLive = (): Live => ({ members: [], stats: [], requests: [], online: false, me: '', juz: [] });
export const lives: Record<GroupSlot, Live> = { group: emptyLive(), rgroup: emptyLive(), sgroup: emptyLive() };
const liveListeners = new Set<() => void>();
const setLive = (slot: GroupSlot, p: Partial<Live>) => { lives[slot] = { ...lives[slot], ...p }; liveListeners.forEach((l) => l()); };

/** Membres, chiffres et demandes d'un groupe (lecture ou Ramadan), mis à jour en direct. */
export function useLive(slot: GroupSlot): Live {
  const [, force] = useState(0);
  useEffect(() => { const l = () => force((n) => n + 1); liveListeners.add(l); return () => { liveListeners.delete(l); }; }, []);
  return lives[slot];
}

/** Message à afficher à l'ouverture (accepté, refusé, retiré). */
export type Notice = { type: 'accepted' | 'refused' | 'removed' | 'deleted'; groupName: string; shared?: boolean };
let onNotice: (n: Notice) => void = () => {};
export const setNoticeHandler = (f: (n: Notice) => void) => { onNotice = f; };

const SLOTS: GroupSlot[] = ['group', 'rgroup', 'sgroup'];
/** Ce qu'on écoute : les messages pour moi, puis chaque groupe (clé → désabonnements). */
const watching: Record<string, Unsubscribe[]> = {};
const pushTimer: Record<GroupSlot, number | undefined> = { group: undefined, rgroup: undefined, sgroup: undefined };
const lastPushed: Record<GroupSlot, string> = { group: '', rgroup: '', sgroup: '' };
/** Les règles en ligne refusent le fuseau (pas encore republiées) : on ne l'envoie plus jusqu'au prochain lancement. */
let noTz = false;

/**
 * Fin d'un groupe vue par un membre (18/12/2026, cycle revu à sa demande) : supprimé par l'admin, ou membre retiré.
 * On le signale une seule fois, au moment où ça arrive (écoute en direct, ou à l'ouverture de l'appli), dans une
 * feuille qui monte du bas. Les messages en attente (notices) qui arrivent ensuite, ou qui concernent un groupe
 * qui n'est plus sur le téléphone, sont effacés sans rien afficher. Quitter soi-même ne signale rien.
 */
const selfEnding = new Set<string>();
export const endingByMe = (gid: string) => { selfEnding.add(gid); };
const signalled = new Set<string>();
async function groupGone(slot: GroupSlot, g: GroupState) {
  const clear = () => { if (getState()[slot]?.id === g.id) update({ [slot]: null } as Partial<State>); };
  if (selfEnding.has(g.id) || signalled.has(g.id)) { clear(); return; }
  signalled.add(g.id);
  let type: 'deleted' | 'removed' = 'removed';
  try {
    const { db, fs } = await fb();
    const d = await fs.getDocFromServer(fs.doc(db, 'groups', g.id));
    if (!d.exists()) type = 'deleted';
  } catch { /* hors connexion : on garde « retirée » */ }
  clear();
  onNotice({ type, groupName: g.name, shared: !!g.share });
}

/** Relance la connexion de Firestore (figée parfois quand l'iPhone remet l'appli au premier plan) ; une seule fois
 *  pour tous ceux qui la demandent en même temps (groupes, sauvegarde du compte). */
let waking: Promise<void> | null = null;
export function wakeNetwork(): Promise<void> {
  if (!waking) {
    waking = (async () => {
      try { const { db, fs } = await fb(); await fs.disableNetwork(db); await fs.enableNetwork(db); } catch { /* */ }
    })();
    void waking.finally(() => { window.setTimeout(() => { waking = null; }, 2000); });
  }
  return waking;
}

/** Démarre la synchronisation : à appeler une fois au lancement de l'appli. */
export function startGroupSync() {
  const run = () => { void sync(); };
  subscribe(run);
  run();
  // Demande acceptée « hyper en retard » (18/12/2026) : quand l'iPhone remet l'appli au premier plan, la connexion
  // en direct de Firestore reste parfois figée un long moment. Au retour (après 3 s ou plus en arrière-plan),
  // on la relance tout de suite, puis on vérifie nous-mêmes les demandes en attente.
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (!hiddenAt || Date.now() - hiddenAt < 3000) return;
    hiddenAt = 0;
    void (async () => {
      if (!Object.keys(watching).length) return;
      await wakeNetwork();
      await checkPending();
    })();
  });
}

async function checkPending() {
  const s = getState();
  const pending = SLOTS.map((sl) => s[requestKey(sl)]).filter(Boolean);
  if (!pending.length) return;
  try {
    const { db, fs, uid } = await fb();
    for (const r of pending) {
      const m = await fs.getDoc(fs.doc(db, 'groups', r!.groupId, 'members', uid));
      if (m.exists()) { await handleNotice({ type: 'accepted', groupName: r!.name }, r!.groupId); continue; }
      const q = await fs.getDoc(fs.doc(db, 'groups', r!.groupId, 'requests', uid));
      if (!q.exists()) await handleNotice({ type: 'refused', groupName: r!.name }, r!.groupId);
    }
  } catch { /* sans réseau : l'écoute en direct prendra le relais */ }
}

function unwatch(key: string) { (watching[key] ?? []).forEach((u) => u()); delete watching[key]; }

async function sync() {
  const s = getState();
  const busy = SLOTS.some((sl) => s[sl] || s[requestKey(sl)]);
  // Rien à suivre : pas de groupe, pas de demande. On ne charge même pas Firebase.
  if (!busy) { Object.keys(watching).forEach(unwatch); return; }
  let f: Fb;
  try { f = await fb(); } catch { SLOTS.forEach((sl) => setLive(sl, { online: false })); return; }
  const { db, fs, uid } = f;
  // Messages pour moi : demande acceptée ou refusée, retrait d'un groupe.
  if (!watching.notices) {
    watching.notices = [fs.onSnapshot(fs.collection(db, 'notices', uid, 'items'), (snap) => {
      snap.docChanges().forEach((ch) => {
        if (ch.type !== 'added') return;
        const d = ch.doc.data();
        void handleNotice({ type: d.type, groupName: String(d.groupName ?? '') }, String(d.groupId ?? ''));
        void fs.deleteDoc(ch.doc.ref);
      });
    })];
  }
  for (const slot of SLOTS) {
    const g = getState()[slot];
    const key = g ? `${slot}:${g.id}:${g.role}:${g.section}` : '';
    const old = Object.keys(watching).find((k) => k.startsWith(`${slot}:`));
    if (old && old !== key) unwatch(old);
    if (!g) { if (old) setLive(slot, emptyLive()); continue; }
    if (!watching[key]) {
      const u: Unsubscribe[] = (watching[key] = []);
      u.push(fs.onSnapshot(fs.doc(db, 'groups', g.id), (d) => {
        if (!d.exists()) { if (!d.metadata.fromCache && getState()[slot]?.id === g.id) void groupGone(slot, getState()[slot]!); return; }
        const info = toInfo(d.id, d.data());
        const cur = getState()[slot];
        if (!cur || cur.id !== g.id) return;
        const role = info.adminUid === uid ? 'admin' : 'member';
        update({ [slot]: { ...cur, name: info.name, adminUid: info.adminUid, adminName: info.adminName, role, programmeId: info.programmeId, memberCount: info.memberCount, ...(slot === 'rgroup' && (info.memberCount ?? 0) >= 2 ? { paired: true } : {}), baseStart: info.start, startAt: info.startAt, khatam: { ...cur.khatam, name: info.name, start: startFor(info.start, info.startAt), days: info.days }, share: shareOf(info, cur.share) } } as Partial<State>);
      }));
      // Khatm partagé : les 30 juz, en direct ; on garde aussi ses propres juz sur le téléphone (rappels, Aujourd'hui).
      if (slot === 'sgroup') {
        u.push(fs.onSnapshot(fs.collection(db, 'groups', g.id, 'juz'), (snap) => {
          const juz: Juz[] = snap.docs.map((d) => {
            const x = d.data();
            return { n: Number(d.id), owner: (x.owner as string) ?? null, name: String(x.name ?? ''), done: x.done === true, passed: x.passed === true,
              passedBy: String(x.passedBy ?? ''), passedName: String(x.passedName ?? ''), passedAt: x.passedAt?.toMillis?.() ?? 0, alerted: x.alerted === true };
          }).filter((j) => j.n >= 1 && j.n <= 30).sort((a, b) => a.n - b.n);
          setLive(slot, { juz, me: uid });
          const cur = getState().sgroup;
          if (!cur?.share || cur.id !== g.id) return;
          const mine = juz.filter((j) => j.owner === uid).map((j) => j.n);
          const unread = juz.filter((j) => j.owner === uid && !j.done).map((j) => j.n);
          if (String(mine) !== String(cur.share.mine) || String(unread) !== String(cur.share.unread)) update({ sgroup: { ...cur, share: { ...cur.share, mine, unread } } });
        }, () => {}));
      }
      // Membres visibles : tout le groupe classique ; dans un groupe encadré, sa section (l'encadrant voit tout).
      const mcol = fs.collection(db, 'groups', g.id, 'members');
      const mq = g.kind === 'guided' && g.role !== 'admin' ? fs.query(mcol, fs.where('section', '==', g.section)) : mcol;
      u.push(fs.onSnapshot(mq, (snap) => {
        const members = snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<Member, 'uid'>) }));
        setLive(slot, { members, online: true, me: uid });
        // Retiré du groupe : ma fiche a disparu.
        if (snap.metadata.fromCache === false && !members.some((m) => m.uid === uid) && getState()[slot]?.id === g.id) {
          void groupGone(slot, getState()[slot]!);
        }
      }, () => setLive(slot, { online: false })));
      u.push(fs.onSnapshot(fs.collection(db, 'groups', g.id, 'stats'), (snap) => {
        setLive(slot, { stats: snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<Stat, 'uid'>) })) });
      }, () => {}));
      if (g.role === 'admin') {
        u.push(fs.onSnapshot(fs.collection(db, 'groups', g.id, 'requests'), (snap) => {
          setLive(slot, { requests: snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<Request, 'uid'>) })) });
        }, () => {}));
      } else setLive(slot, { requests: [] });
    }
    // Envoyer ma progression (jours lus, séances cochées) quand elle change.
    const prog = progressOf(getState(), slot);
    const payload = prog ? JSON.stringify([prog.done, prog.sessions]) : lastPushed[slot];
    if (payload !== lastPushed[slot]) {
      window.clearTimeout(pushTimer[slot]);
      pushTimer[slot] = window.setTimeout(async () => {
        const cur = getState()[slot];
        if (!cur) return;
        const p = progressOf(getState(), slot);
        if (!p) return;
        try {
          const batch = fs.writeBatch(db);
          batch.update(fs.doc(db, 'groups', cur.id, 'members', uid), { done: p.done, sessions: p.sessions });
          batch.update(fs.doc(db, 'groups', cur.id, 'stats', uid), { doneCount: p.done.length, done: p.done, ...(noTz ? {} : { tz: myTz() }) });
          await batch.commit().catch((e) => {
            // Règles en ligne pas encore à jour (29/12/2026) : on renvoie sans le fuseau.
            if ((e as { code?: string }).code !== 'permission-denied' || noTz) throw e;
            noTz = true;
            const b2 = fs.writeBatch(db);
            b2.update(fs.doc(db, 'groups', cur.id, 'members', uid), { done: p.done, sessions: p.sessions });
            b2.update(fs.doc(db, 'groups', cur.id, 'stats', uid), { doneCount: p.done.length, done: p.done });
            return b2.commit();
          });
          lastPushed[slot] = JSON.stringify([p.done, p.sessions]);
        } catch { /* hors connexion : Firestore renverra plus tard */ }
      }, 800);
    }
  }
}

/** Ce qu'on partage avec le groupe : le khatm du Ramadan pour un groupe du Ramadan, le khatm du groupe sinon. */
function progressOf(s: State, slot: GroupSlot): { done: number[]; sessions: Record<string, number[]> } | null {
  const g = s[slot];
  if (!g) return null;
  // Khatm partagé : la progression est dans les juz eux-mêmes.
  if (slot === 'sgroup') return null;
  // Groupe du Ramadan : rien à envoyer avant d'avoir commencé, ni après l'Aïd (le khatm est alors rangé dans l'historique).
  if (slot === 'rgroup') return s.ramadan ? { done: s.ramadan.done, sessions: s.ramadan.sessions } : null;
  return { done: g.done, sessions: g.sessions };
}

/** Une demande acceptée : on entre dans le groupe (et on récupère sa progression si on l'avait déjà). */
async function handleNotice(n: Notice, groupId: string) {
  const s = getState();
  const reqSlot = SLOTS.find((sl) => s[requestKey(sl)]?.groupId === groupId);
  // Déjà traitée par la vérification directe (ou l'inverse) : pas de second message.
  if ((n.type === 'accepted' || n.type === 'refused') && !reqSlot) return;
  if (handling.has(groupId)) return;
  handling.add(groupId);
  try { await handleOne(n, groupId, s, reqSlot); } finally { handling.delete(groupId); }
}
const handling = new Set<string>();

async function handleOne(n: Notice, groupId: string, s: State, reqSlot: GroupSlot | undefined) {
  if (n.type === 'accepted' && reqSlot) {
    const { db, fs, uid } = await fb();
    const g = await fs.getDoc(fs.doc(db, 'groups', groupId));
    const m = await fs.getDoc(fs.doc(db, 'groups', groupId, 'members', uid));
    if (g.exists() && m.exists()) {
      const md = m.data();
      const info = toInfo(g.id, g.data());
      const slot = slotOf(info.purpose, info.share);
      const local = localGroup(info, 'member', md.section, String(md.joinedOn ?? todayISO()));
      const chosen = getState()[requestKey(reqSlot)]?.programme;
      if (chosen) local.myProgramme = chosen;
      update({ [slot]: { ...local, done: md.done ?? [], sessions: md.sessions ?? {} }, [requestKey(reqSlot)]: null } as Partial<State>);
    }
  }
  if (n.type === 'refused' && reqSlot) update({ [requestKey(reqSlot)]: null } as Partial<State>);
  if (n.type === 'removed' || n.type === 'deleted') {
    // Message en retard ou déjà signalé : effacé sans rien afficher.
    const memberSlot = SLOTS.find((sl) => getState()[sl]?.id === groupId);
    if (!memberSlot) return;
    await groupGone(memberSlot, getState()[memberSlot]!);
    return;
  }
  onNotice(n);
}
