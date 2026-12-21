// Khatm partagé : les 30 juz répartis entre les membres d'un groupe (cadrage du 14/12/2026, voir CLAUDE.md).
//
// Chaque juz est un document groups/{gid}/juz/{n} (absent = libre) : { owner, name, done, passed, passedBy, passedName, passedAt, alerted }.
// - Les juz se prennent dans l'ordre : on choisit combien, on reçoit les suivants (un trou laissé avant est rempli d'abord).
// - Avant le début : « Modifier » (en moins : ses derniers juz redeviennent libres ; en plus : ceux qui suivent, s'ils sont libres).
// - Le khatm commence quand les 30 juz sont pris, ou quand l'admin le lance ; il dure `days` jours.
// - Pas de « Quitter » : en cas de force majeure, on passe ses juz au groupe (avec son prénom) ; le premier qui le reprend le lit.
// - La veille de la fin, un juz pas encore lu peut être repris par un autre membre (celui qui l'avait est prévenu).
import { fb, lives, endingByMe } from './group';
import type { Juz } from './group';
import { getState, update, todayISO, addDays, groupEnd } from './store';
import type { HistoryItem, State } from './store';
import { pushGroupMessage } from './push';

/** Un juz passé depuis 2 jours sans être repris : l'admin est prévenu et peut le confier à un membre. */
export const UNCLAIMED_DAYS = 2;

const sg = () => {
  const g = getState().sgroup;
  if (!g?.share) throw new Error('groupe');
  return g;
};
const myName = () => getState().name || 'Sans prénom';

/** Libre : pas de document, ou rendu sans être passé. */
export const isFree = (j: Juz | undefined) => !j || (!j.owner && !j.passed && !j.done);

async function send(type: 'passed' | 'taken' | 'complete' | 'unclaimed' | 'deleted' | 'launched' | 'org' | 'milestone', p: { target?: string; juz?: number[]; action?: string; count?: number } = {}) {
  try {
    const { auth } = await fb();
    const g = getState().sgroup;
    if (!g) return;
    await pushGroupMessage({ idToken: await auth.currentUser!.getIdToken(), target: p.target ?? '', type, groupId: g.id, from: myName(), juz: p.juz, action: p.action, count: p.count });
  } catch { /* sans réseau : les autres le verront dans l'appli */ }
}

/**
 * Notifications de l'organisation (18/12/2026, à sa demande) : khatm lancé → tout le groupe ;
 * avant le début, juz pris / modifiés / rendus → l'admin seulement (pas quand c'est l'admin elle-même).
 */
async function tellOrg(started: boolean, action: 'take' | 'modify' | 'giveback', juz: number[]) {
  const g = getState().sgroup;
  if (!g) return;
  if (started) { await send('launched'); return; }
  if (g.role !== 'admin') await send('org', { target: g.adminUid, action, juz });
}

/** Champs du début du khatm : aujourd'hui, dernier jour, et à partir de quand les juz en retard peuvent être repris. */
async function startFields(days: number) {
  const { fs } = await fb();
  const startedOn = todayISO();
  const deadline = groupEnd(startedOn, days);
  const [y, m, d] = addDays(deadline, -1).split('-').map(Number);
  return { startedOn, deadline, lateFrom: fs.Timestamp.fromDate(new Date(y, m - 1, d)) };
}

/**
 * Prendre `count` juz : les premiers libres, dans l'ordre. Si les 30 sont alors pris, le khatm commence.
 * Renvoie les juz reçus.
 */
export async function takeJuz(count: number): Promise<number[]> {
  const g = sg();
  const { db, fs, uid } = await fb();
  const res = await fs.runTransaction(db, async (tx) => {
    const gref = fs.doc(db, 'groups', g.id);
    const gsnap = await tx.get(gref);
    const gd = gsnap.data();
    if (!gd || gd.completedOn) throw new Error('fini');
    const snaps = await Promise.all(Array.from({ length: 30 }, (_, i) => tx.get(fs.doc(db, 'groups', g.id, 'juz', String(i + 1)))));
    const taken = snaps.map((d) => d.exists() && (d.data().owner || d.data().passed || d.data().done));
    const free = taken.map((t, i) => (t ? 0 : i + 1)).filter(Boolean);
    const got = free.slice(0, Math.max(1, count));
    if (!got.length) throw new Error('complet');
    for (const n of got) tx.set(fs.doc(db, 'groups', g.id, 'juz', String(n)), { owner: uid, name: myName(), done: false, passed: false, passedBy: '', passedName: '', passedAt: null, alerted: false });
    // Au moins 2 membres pour commencer (21/12/2026).
    const starts = !gd.startedOn && free.length === got.length && Number(gd.memberCount ?? 0) >= 2;
    if (starts) tx.update(gref, await startFields(Number(gd.days)));
    return { got, starts, before: !gd.startedOn };
  });
  if (res.before) void tellOrg(res.starts, 'take', res.got);
  return res.got;
}

/** Avant le début : garder `count` juz (en moins : les derniers sont rendus ; en plus : ceux qui suivent, s'ils sont libres). */
export async function setMyCount(count: number) {
  const g = sg();
  const { db, fs, uid } = await fb();
  const res = await fs.runTransaction(db, async (tx) => {
    const gref = fs.doc(db, 'groups', g.id);
    const gd = (await tx.get(gref)).data();
    if (!gd || gd.startedOn) throw new Error('commencé');
    const snaps = await Promise.all(Array.from({ length: 30 }, (_, i) => tx.get(fs.doc(db, 'groups', g.id, 'juz', String(i + 1)))));
    const mine = snaps.map((d, i) => (d.exists() && d.data().owner === uid ? i + 1 : 0)).filter(Boolean);
    if (!mine.length) throw new Error('aucun');
    const first = mine[0];
    const want = Math.max(1, count);
    // Mes juz au-delà du nombre voulu : rendus.
    for (const n of mine) if (n >= first + want) tx.delete(fs.doc(db, 'groups', g.id, 'juz', String(n)));
    // Ceux qui manquent, à la suite, s'ils sont libres.
    let added = 0;
    const now: number[] = mine.filter((n) => n < first + want);
    for (let n = first; n < first + want && n <= 30; n++) {
      if (mine.includes(n)) continue;
      const d = snaps[n - 1];
      if (d.exists() && (d.data().owner || d.data().passed)) break;
      now.push(n);
      tx.set(fs.doc(db, 'groups', g.id, 'juz', String(n)), { owner: uid, name: myName(), done: false, passed: false, passedBy: '', passedName: '', passedAt: null, alerted: false });
      added++;
    }
    const others = snaps.filter((d) => d.exists() && ((d.data().owner && d.data().owner !== uid) || d.data().passed)).length;
    const kept = mine.filter((n) => n < first + want).length;
    const starts = others + kept + added >= 30 && Number(gd.memberCount ?? 0) >= 2;
    if (starts) tx.update(gref, await startFields(Number(gd.days)));
    return { starts, now: now.sort((a, b) => a - b), changed: now.length !== mine.length };
  });
  if (res.changed || res.starts) void tellOrg(res.starts, 'modify', res.now);
}

/** Avant le début : rendre tous ses juz. */
export async function giveBackAll() {
  const g = sg();
  const { db, fs, uid } = await fb();
  const batch = fs.writeBatch(db);
  const mine = lives.sgroup.juz.filter((j) => j.owner === uid && !j.done).map((j) => j.n);
  for (const n of mine) batch.delete(fs.doc(db, 'groups', g.id, 'juz', String(n)));
  await batch.commit();
  void tellOrg(false, 'giveback', mine);
}

/** L'admin lance le khatm sans attendre que les 30 juz soient pris (les juz libres restent à prendre). */
export async function launchNow() {
  const g = sg();
  if ((g.memberCount ?? 2) < 2) throw new Error('seule');
  const { db, fs } = await fb();
  await fs.updateDoc(fs.doc(db, 'groups', g.id), await startFields(g.khatam.days));
  await send('launched');
}

/** Une 2e personne vient d'être acceptée : si les 30 juz étaient déjà pris, le khatm commence maintenant. */
export async function startIfFull() {
  const g = sg();
  if (g.share?.startedOn) return;
  const juz = lives.sgroup.juz;
  if (juz.filter((j) => j.owner || j.passed).length < 30) return;
  await launchNow();
}

/** « J'ai lu mon juz » (ou annuler). Le dernier juz lu termine le khatm du groupe. */
export async function markRead(n: number, done = true) {
  const g = sg();
  const { db, fs, uid } = await fb();
  // Ses juz se lisent dans l'ordre : pas de juz coché tant qu'un des siens d'avant n'est pas lu.
  const mine = lives.sgroup.juz.filter((j) => j.owner === uid);
  if (done && mine.some((j) => j.n < n && !j.done)) throw new Error('ordre');
  if (!done && mine.some((j) => j.n > n && j.done)) throw new Error('ordre');
  await fs.updateDoc(fs.doc(db, 'groups', g.id, 'juz', String(n)), { done });
  if (!done) return;
  // Étapes 10 et 20 juz lus : tout le groupe est prévenu (30 = khatm terminé, message à part).
  const count = lives.sgroup.juz.filter((j) => j.done || j.n === n).length;
  if (count === 10 || count === 20) void send('milestone', { count });
  await checkComplete();
}

/**
 * Les 30 juz sont lus : le khatm du groupe est terminé, tout le monde est prévenu.
 * Une simple écriture (pas de transaction sur les 30 juz) : si deux membres finissent en même temps,
 * la seconde est refusée par les règles (déjà terminé) et seule la première prévient le groupe.
 */
export async function checkComplete() {
  const g = getState().sgroup;
  if (!g?.share || g.share.completedOn || !g.share.startedOn) return;
  const juz = lives.sgroup.juz;
  if (juz.length !== 30 || !juz.every((j) => j.done)) return;
  const { db, fs } = await fb();
  try { await fs.updateDoc(fs.doc(db, 'groups', g.id), { completedOn: todayISO() }); } catch { return; }
  await send('complete');
}

/** Force majeure : passer des juz pas encore lus au groupe (avec son prénom). */
export async function passJuz(ns: number[]) {
  const g = sg();
  const { db, fs, uid } = await fb();
  // Seulement par un bout : les premiers ou les derniers de ses juz pas encore lus.
  const unread = lives.sgroup.juz.filter((j) => j.owner === uid && !j.done).map((j) => j.n).sort((a, b) => a - b);
  const want = [...ns].sort((a, b) => a - b), c = want.length;
  const same = (xs: number[]) => xs.length === c && xs.every((x, i) => x === want[i]);
  if (!c || !(same(unread.slice(0, c)) || same(unread.slice(-c)))) throw new Error('bout');
  const batch = fs.writeBatch(db);
  for (const n of ns) {
    batch.update(fs.doc(db, 'groups', g.id, 'juz', String(n)), { owner: null, name: '', passed: true, passedBy: uid, passedName: myName(), passedAt: fs.serverTimestamp(), alerted: false });
  }
  await batch.commit();
  void send('passed', { juz: ns });
}

/** Reprendre un juz passé, ou en retard la veille de la fin. Celui qui l'avait est prévenu. */
export async function takeOver(n: number) {
  const g = sg();
  const { db, fs, uid } = await fb();
  const prev = await fs.runTransaction(db, async (tx) => {
    const ref = fs.doc(db, 'groups', g.id, 'juz', String(n));
    const d = await tx.get(ref);
    if (!d.exists()) {
      tx.set(ref, { owner: uid, name: myName(), done: false, passed: false, passedBy: '', passedName: '', passedAt: null, alerted: false });
      return '';
    }
    const x = d.data();
    if (x.done) throw new Error('lu');
    if (x.owner === uid) return '';
    if (x.passed) { tx.update(ref, { owner: uid, name: myName(), passed: false, alerted: false }); return String(x.passedBy || ''); }
    tx.update(ref, { owner: uid, name: myName() });
    return String(x.owner || '');
  });
  if (prev && prev !== uid) await send('taken', { target: prev, juz: [n] });
}

/** L'admin confie un juz (passé, libre ou en retard) à un membre. */
export async function assignJuz(n: number, member: { uid: string; name: string }) {
  const g = sg();
  const { db, fs } = await fb();
  const prev = lives.sgroup.juz.find((j) => j.n === n);
  await fs.setDoc(fs.doc(db, 'groups', g.id, 'juz', String(n)), { owner: member.uid, name: member.name, done: false, passed: false, passedBy: '', passedName: '', passedAt: null, alerted: false });
  const before = prev?.owner || prev?.passedBy;
  if (before && before !== member.uid) await send('taken', { target: before, juz: [n] });
}

/** Un juz passé depuis 2 jours, pas repris : on prévient l'admin (une seule fois). */
export async function alertUnclaimed() {
  const g = getState().sgroup;
  if (!g?.share || g.share.completedOn) return;
  const old = lives.sgroup.juz.filter((j) => j.passed && !j.owner && !j.alerted && j.passedAt && Date.now() - j.passedAt > UNCLAIMED_DAYS * 86400000);
  if (!old.length) return;
  const { db, fs } = await fb();
  const batch = fs.writeBatch(db);
  for (const j of old) batch.update(fs.doc(db, 'groups', g.id, 'juz', String(j.n)), { alerted: true });
  try { await batch.commit(); } catch { return; }
  await send('unclaimed', { target: g.adminUid, juz: old.map((j) => j.n) });
}

/** L'admin refait un khatm avec le même groupe : les juz repartent de zéro (nouveau tour). */
export async function relaunch(p: { days: number; intent: string }) {
  const g = sg();
  const { db, fs } = await fb();
  const batch = fs.writeBatch(db);
  for (const j of lives.sgroup.juz) batch.delete(fs.doc(db, 'groups', g.id, 'juz', String(j.n)));
  batch.update(fs.doc(db, 'groups', g.id), {
    round: (g.share?.round ?? 1) + 1, days: p.days, intent: p.intent.trim().slice(0, 120),
    startedOn: null, deadline: null, lateFrom: null, completedOn: null,
  });
  await batch.commit();
}

/**
 * L'admin supprime le khatm partagé, à tout moment (décidé le 14/12/2026) : chaque membre est prévenu
 * (notification et message dans l'appli), puis la grille, les membres, le code et le groupe sont effacés.
 */
export async function deleteShared() {
  const g = sg();
  if (g.role !== 'admin') throw new Error('admin');
  endingByMe(g.id);
  const { db, fs, uid } = await fb();
  const members = (await fs.getDocs(fs.collection(db, 'groups', g.id, 'members'))).docs.map((d) => d.id);
  const juz = (await fs.getDocs(fs.collection(db, 'groups', g.id, 'juz'))).docs.map((d) => d.id);
  const requests = (await fs.getDocs(fs.collection(db, 'groups', g.id, 'requests'))).docs.map((d) => d.id);
  // La notification d'abord : le programme d'envoi vérifie dans le groupe que c'est bien l'admin.
  await send('deleted');
  const batch = fs.writeBatch(db);
  for (const m of members) if (m !== uid) batch.set(fs.doc(fs.collection(db, 'notices', m, 'items')), { type: 'deleted', groupId: g.id, groupName: g.name, at: fs.serverTimestamp() });
  for (const n of juz) batch.delete(fs.doc(db, 'groups', g.id, 'juz', n));
  for (const r of requests) batch.delete(fs.doc(db, 'groups', g.id, 'requests', r));
  for (const m of members) { batch.delete(fs.doc(db, 'groups', g.id, 'members', m)); batch.delete(fs.doc(db, 'groups', g.id, 'stats', m)); }
  batch.delete(fs.doc(db, 'codes', g.code));
  batch.delete(fs.doc(db, 'groups', g.id));
  await batch.commit();
  update({ sgroup: null });
}

/** Le khatm terminé, gardé dans l'historique (ce n'est pas un khatm personnel : il ne compte pas dans « khatms terminés »). */
export function historyEntry(s: State): HistoryItem | null {
  const g = s.sgroup;
  if (!g?.share?.completedOn) return null;
  return {
    id: `partage-${g.id}-${g.share.round}`, name: `Khatm partagé · ${g.name}`, kind: 'shared', start: g.share.startedOn ?? g.share.completedOn,
    days: g.khatam.days, doneDays: g.share.mine.length, end: g.share.completedOn, status: 'done',
  };
}

/** Garder le khatm terminé dans l'historique (au moment de quitter le groupe). */
export function keepInHistory() {
  update((s) => {
    const h = historyEntry(s);
    return h ? { history: [h, ...s.history.filter((x) => x.id !== h.id)] } : {};
  });
}
