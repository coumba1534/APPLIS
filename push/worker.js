// Khatm : programme d'envoi des notifications (Cloudflare Worker, offre gratuite).
//
// - L'appli enregistre l'adresse de notification du téléphone (/subscribe) et lui envoie la liste de ses
//   prochains rappels avec leur heure exacte (/schedule), à chaque changement (séance cochée, programme…).
// - Le programme se réveille chaque minute (cron) et envoie les rappels dont l'heure est arrivée.
// - Messages de groupe (/notify) : vérifiés avec la connexion Firebase de l'expéditeur
//   (seul l'administrateur peut prévenir un membre ; seul un demandeur peut prévenir l'administrateur ;
//   khatm partagé : un membre prévient le groupe d'un juz passé, repris, ou de la fin du khatm).
//
// Données gardées (base D1) : l'adresse de notification, un identifiant anonyme du téléphone,
// l'identifiant Firebase anonyme pour les messages de groupe, et les rappels à venir (heure, titre, texte).
// E-mails du compte (/mail, 28/12/2026) : vérification de l'adresse et nouveau mot de passe, envoyés par Resend
// avec nos textes et nos liens vers khatmalquran.app (Firebase interdit de modifier ses propres modèles).
// Secrets (réglés chez Cloudflare, jamais dans ce fichier) : VAPID_PRIVATE_JWK, RESEND_KEY, FIREBASE_SA.

const FIREBASE_PROJECT = 'khatm-7bff3';
const ORIGINS = ['https://khatmalquran.app', 'https://www.khatmalquran.app', 'https://coumba1534.github.io', 'http://localhost:4192'];
const MAX_ITEMS = 300;
const HORIZON = 16 * 24 * 3600 * 1000; // rappels acceptés jusqu'à 16 jours à l'avance

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ORIGINS.includes(origin) ? origin : ORIGINS[0],
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    };
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method !== 'POST') return json({ ok: true, service: 'khatm-push' });
    let body;
    try { body = await req.json(); } catch { return json({ error: 'json' }, 400); }
    const path = new URL(req.url).pathname;
    try {
      if (path === '/subscribe') return json(await subscribe(env, body));
      if (path === '/schedule') return json(await schedule(env, body));
      if (path === '/notify') return json(await notify(env, body));
      if (path === '/unsubscribe') return json(await unsubscribe(env, body));
      if (path === '/test') return json(await testPush(env, body));
      if (path === '/mail') return json(await mail(env, body, req.headers.get('CF-Connecting-IP') || ''));
      if (path === '/report') return json(await report(env, body));
      // Envoie tout de suite les rappels arrivés à l'heure (le même travail que le réveil de chaque minute).
      if (path === '/tick') { const n = await sendDue(env); return json({ ok: true, sent: n }); }
      return json({ error: 'route' }, 404);
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 400);
    }
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(sendDue(env));
  },
};

// ---- Routes ----

const isId = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(s);
const clip = (s, n) => String(s ?? '').slice(0, n);

async function subscribe(env, b) {
  if (!isId(b.id)) throw new Error('id');
  const s = b.sub || {};
  if (typeof s.endpoint !== 'string' || !/^https:\/\//.test(s.endpoint) || !s.keys || !s.keys.p256dh || !s.keys.auth) throw new Error('sub');
  const uid = b.idToken ? (await verifyFirebase(b.idToken)).uid : null;
  await env.DB.prepare(
    'INSERT INTO subs (id, endpoint, p256dh, auth, uid, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6) ' +
    'ON CONFLICT(id) DO UPDATE SET endpoint = ?2, p256dh = ?3, auth = ?4, uid = COALESCE(?5, uid), updated = ?6',
  ).bind(b.id, s.endpoint, s.keys.p256dh, s.keys.auth, uid, Date.now()).run();
  return { ok: true };
}

async function schedule(env, b) {
  if (!isId(b.id)) throw new Error('id');
  const sub = await env.DB.prepare('SELECT id, uid FROM subs WHERE id = ?1').bind(b.id).first();
  if (!sub) return { ok: false, error: 'unknown' };
  const now = Date.now();
  const items = (Array.isArray(b.items) ? b.items : [])
    .filter((x) => x && Number.isFinite(x.at) && x.at > now - 60000 && x.at < now + HORIZON)
    .slice(0, MAX_ITEMS);
  // On remplace les rappels à venir ; ceux dont l'heure vient d'arriver restent, pour être envoyés au prochain réveil.
  const stmts = [env.DB.prepare('DELETE FROM items WHERE sub = ?1 AND at > ?2').bind(b.id, now)];
  for (const x of items) {
    stmts.push(env.DB.prepare('INSERT OR IGNORE INTO items (sub, at, title, body, tag) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(b.id, Math.round(x.at), clip(x.title, 80), clip(x.body, 200), clip(x.tag, 80)));
  }
  // Même compte sur plusieurs appareils (02/01/2027, signalé : rappels reçus khatm en pause) : la lecture est
  // synchronisée, donc les rappels aussi. Un appareil pas rouvert depuis un changement (pause, séance cochée
  // ailleurs) gardait sa vieille liste ; la dernière liste envoyée vaut maintenant pour tous les appareils du compte.
  if (sub.uid) {
    stmts.push(env.DB.prepare('DELETE FROM items WHERE at > ?3 AND sub IN (SELECT id FROM subs WHERE uid = ?1 AND id <> ?2)').bind(sub.uid, b.id, now));
    stmts.push(env.DB.prepare('INSERT OR IGNORE INTO items (sub, at, title, body, tag) SELECT s.id, i.at, i.title, i.body, i.tag FROM items i JOIN subs s ON s.uid = ?1 AND s.id <> ?2 WHERE i.sub = ?2 AND i.at > ?3').bind(sub.uid, b.id, now));
  }
  await env.DB.batch(stmts);
  return { ok: true, count: items.length };
}

async function unsubscribe(env, b) {
  if (!isId(b.id)) throw new Error('id');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM items WHERE sub = ?1').bind(b.id),
    env.DB.prepare('DELETE FROM subs WHERE id = ?1').bind(b.id),
  ]);
  return { ok: true };
}

/** Rappel de test, envoyé tout de suite à ce téléphone (bouton « Envoyer un rappel de test »). */
async function testPush(env, b) {
  if (!isId(b.id)) throw new Error('id');
  const s = await env.DB.prepare('SELECT * FROM subs WHERE id = ?1').bind(b.id).first();
  if (!s) return { ok: false, error: 'unknown' };
  const delay = Math.min(Math.max(Number(b.delay) || 0, 0), 120);
  if (delay > 0) {
    // Rappel différé : il passera par le réveil de chaque minute, pour tester l'appli fermée.
    await env.DB.prepare('INSERT OR REPLACE INTO items (sub, at, title, body, tag) VALUES (?1, ?2, ?3, ?4, ?5)')
      .bind(b.id, Date.now() + delay * 1000, 'Rappel de test 🌙', 'Les rappels arrivent même quand l\'appli est fermée. Bismillah !', 'test').run();
    return { ok: true, delayed: delay };
  }
  return { ok: await deliver(env, s, { title: 'Rappel de test 🌙', body: 'Ceci est un rappel de test. Bismillah !', tag: 'test' }) };
}

/** Message de groupe, vérifié : l'expéditeur est-il bien autorisé à prévenir ce membre ? */
async function notify(env, b) {
  const { uid } = await verifyFirebase(b.idToken);
  const gid = String(b.groupId || '');
  if (!/^[A-Za-z0-9]{10,40}$/.test(gid)) throw new Error('groupe');
  const target = String(b.target || '');
  const doc = async (path) => {
    const r = await fetch(`https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT}/databases/(default)/documents/${path}`, {
      headers: { Authorization: `Bearer ${b.idToken}` },
    });
    return r.ok ? r.json() : null;
  };
  const group = await doc(`groups/${gid}`);
  if (!group) throw new Error('groupe introuvable');
  const adminUid = group.fields?.adminUid?.stringValue;
  const name = clip(group.fields?.name?.stringValue, 60);
  let msg;
  if (b.type === 'request') {
    // Un demandeur prévient l'administrateur : sa demande doit exister.
    if (target !== adminUid || !(await doc(`groups/${gid}/requests/${uid}`))) throw new Error('refusé');
    msg = { title: `Nouvelle demande · ${name}`, body: `${clip(b.from, 30) || 'Quelqu\'un'} demande à rejoindre le groupe.`, tag: `demande-${gid}` };
  } else if (['accepted', 'refused', 'removed'].includes(b.type)) {
    if (uid !== adminUid) throw new Error('refusé');
    msg = b.type === 'accepted'
      ? { title: 'Bienvenue dans le groupe 🌙', body: `Votre demande pour « ${name} » est acceptée. Bismillah !`, tag: `groupe-${gid}` }
      : b.type === 'refused'
        ? { title: name, body: `Votre demande pour rejoindre « ${name} » n'a pas été acceptée.`, tag: `groupe-${gid}` }
        : { title: name, body: `Vous ne faites plus partie du groupe « ${name} ». Votre khatm personnel continue.`, tag: `groupe-${gid}` };
  } else if (b.type === 'start') {
    // L'administrateur d'un groupe de lecture a changé la date de début (18/12/2026) : tout le groupe est prévenu.
    const start = group.fields?.start?.stringValue || '';
    if (uid !== adminUid || group.fields?.share?.booleanValue === true || !/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new Error('refusé');
    msg = { title: name, body: `Le groupe « ${name} » commence maintenant le ${frDate(start)}. Votre calendrier est à jour.`, tag: `debut-${gid}` };
    return { ok: true, sent: await toMembers(env, doc, gid, uid, msg) };
  } else if (b.type === 'left') {
    // Un membre s'en va (22/12/2026), prévenu juste avant son départ : il doit encore être membre.
    // Simple membre → l'administrateur est prévenu ; administrateur → le membre qui reprend le groupe.
    const me = await doc(`groups/${gid}/members/${uid}`);
    if (!me || target === uid || !(await doc(`groups/${gid}/members/${target}`))) throw new Error('refusé');
    const who = clip(me.fields?.name?.stringValue, 30) || 'Un membre';
    if (uid === adminUid) {
      msg = { title: name, body: `${who} a quitté le groupe « ${name} » et vous le confie : vous en êtes maintenant l'admin. C'est vous qui acceptez les demandes.`, tag: `admin-${gid}` };
    } else {
      if (target !== adminUid) throw new Error('refusé');
      msg = { title: name, body: `${who} a quitté le groupe « ${name} ».`, tag: `depart-${gid}-${uid}` };
    }
  } else if (b.type === 'deleted') {
    // L'administrateur supprime un khatm partagé : tous les membres sont prévenus (avant l'effacement du groupe).
    if (uid !== adminUid || group.fields?.share?.booleanValue !== true) throw new Error('refusé');
    msg = { title: name, body: `L'admin a supprimé le khatm partagé « ${name} ». Vos autres lectures continuent.`, tag: `supprime-${gid}` };
    return { ok: true, sent: await toMembers(env, doc, gid, uid, msg) };
  } else if (['passed', 'taken', 'complete', 'unclaimed', 'launched', 'org', 'milestone'].includes(b.type)) {
    // Khatm partagé : l'expéditeur doit être membre du groupe, et ce qu'il annonce doit être vrai dans Firestore.
    if (group.fields?.share?.booleanValue !== true || !(await doc(`groups/${gid}/members/${uid}`))) throw new Error('refusé');
    const f = (group.fields?.gender?.stringValue || 'f') === 'f';
    const juz = (Array.isArray(b.juz) ? b.juz : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 30).slice(0, 30);
    const juzDocs = await Promise.all(juz.map((n) => doc(`groups/${gid}/juz/${n}`)));
    const list = juz.length > 1 ? `les juz ${juz.slice(0, -1).join(', ')} et ${juz[juz.length - 1]}` : `le juz ${juz[0]}`;
    const who = clip(b.from, 30) || (f ? 'Une sœur' : 'Un frère');
    const round = group.fields?.round?.integerValue || group.fields?.round?.doubleValue || '1';
    // Les 30 juz du groupe (documents existants), pour vérifier ce qu'on annonce (18/12/2026).
    const allJuz = async () => ((await doc(`groups/${gid}/juz?pageSize=40`))?.documents || []).map((d) => d.fields || {});
    if (b.type === 'launched') {
      // Le khatm commence (lancé par l'admin, ou les 30 juz pris) : tout le groupe est prévenu.
      const deadline = group.fields?.deadline?.stringValue;
      if (!group.fields?.startedOn?.stringValue || !deadline) throw new Error('refusé');
      msg = { title: `Bismillah · ${name}`, body: `Le khatm partagé commence ! Vous avez jusqu'au ${frDate(deadline)} pour lire vos juz.`, tag: `debut-${gid}-${round}` };
      return { ok: true, sent: await toMembers(env, doc, gid, uid, msg) };
    }
    if (b.type === 'milestone') {
      // Étapes 10 et 20 juz lus (30 = khatm terminé) : tout le groupe est prévenu.
      const count = Number(b.count);
      if (![10, 20].includes(count) || (await allJuz()).filter((x) => x.done?.booleanValue === true).length < count) throw new Error('refusé');
      msg = { title: name, body: `Machallah, ${count} juz lus sur 30 ! Continuons ensemble, in shaa Allah.`, tag: `etape-${gid}-${round}-${count}` };
      return { ok: true, sent: await toMembers(env, doc, gid, uid, msg) };
    }
    if (b.type === 'passed') {
      if (!juz.length || !juzDocs.every((d) => d && d.fields?.passed?.booleanValue === true && d.fields?.passedBy?.stringValue === uid)) throw new Error('refusé');
      msg = { title: name, body: `${who} a passé ${list}. ${f ? 'La première' : 'Le premier'} qui ${juz.length > 1 ? 'les reprend les lit' : 'le reprend le lit'}.`, tag: `passe-${gid}-${juz.join('-')}` };
      return { ok: true, sent: await toMembers(env, doc, gid, uid, msg) };
    }
    if (b.type === 'complete') {
      if (!group.fields?.completedOn?.stringValue) throw new Error('refusé');
      msg = { title: `Machallah ! ${name}`, body: 'Les 30 juz sont lus : le khatm du groupe est terminé. Qu\'Allah l\'accepte de chacun.', tag: `fin-${gid}` };
      return { ok: true, sent: await toMembers(env, doc, gid, uid, msg) };
    }
    if (b.type === 'org') {
      // Avant le début : juz pris, modifiés ou rendus ; seule l'admin est prévenue.
      const action = String(b.action || '');
      if (target !== adminUid || uid === adminUid || group.fields?.startedOn?.stringValue || !['take', 'modify', 'giveback'].includes(action)) throw new Error('refusé');
      const owned = juzDocs.every((d) => d && d.fields?.owner?.stringValue === uid);
      if (action !== 'giveback' && (!juz.length || !owned)) throw new Error('refusé');
      if (action === 'giveback' && juzDocs.some((d) => d && d.fields?.owner?.stringValue === uid)) throw new Error('refusé');
      const all = await allJuz();
      const free = 30 - all.filter((x) => x.owner?.stringValue || x.passed?.booleanValue === true || x.done?.booleanValue === true).length;
      const what = action === 'take' ? `a pris ${list}` : action === 'modify' ? `a maintenant ${list}` : juz.length ? `a rendu ${list}` : 'a rendu ses juz';
      msg = { title: name, body: `${who} ${what}. ${free ? `${free} juz encore libre${free > 1 ? 's' : ''}.` : 'Les 30 juz sont pris.'}`, tag: `orga-${gid}` };
    } else
    if (b.type === 'taken') {
      // Reprendre un juz : il est maintenant à l'expéditeur (ou confié par l'administrateur) ; celui qui l'avait est membre.
      if (juz.length !== 1 || !juzDocs[0] || (juzDocs[0].fields?.owner?.stringValue !== uid && uid !== adminUid)) throw new Error('refusé');
      if (!(await doc(`groups/${gid}/members/${target}`))) throw new Error('refusé');
      // Tout le groupe est prévenu (18/12/2026), avec le prénom de celle qui le lit maintenant.
      const reader = clip(juzDocs[0].fields?.name?.stringValue, 30) || who;
      msg = { title: name, body: `${reader} reprend ${list}. Qu'Allah lui facilite.`, tag: `repris-${gid}-${juz[0]}` };
      return { ok: true, sent: await toMembers(env, doc, gid, uid, msg) };
    } else {
      // Juz passé depuis 2 jours sans être repris : on prévient l'administrateur.
      if (target !== adminUid || !juz.length || !juzDocs.every((d) => d && d.fields?.passed?.booleanValue === true && !d.fields?.owner?.stringValue)) throw new Error('refusé');
      msg = { title: name, body: `${list.charAt(0).toUpperCase() + list.slice(1)} ${juz.length > 1 ? 'attendent' : 'attend'} toujours depuis 2 jours. Vous pouvez ${juz.length > 1 ? 'les' : 'le'} confier à un membre.`, tag: `attente-${gid}` };
    }
  } else throw new Error('type');
  const subs = await env.DB.prepare('SELECT * FROM subs WHERE uid = ?1').bind(target).all();
  let sent = 0;
  for (const s of subs.results || []) if (await deliver(env, s, msg)) sent++;
  return { ok: true, sent };
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
/** « 2026-12-24 » → « 24 décembre ». */
const frDate = (iso) => { const [, m, d] = String(iso).split('-').map(Number); return m ? `${d === 1 ? '1er' : d} ${MOIS[m - 1]}` : String(iso); };

/** Khatm partagé : le même message à tous les membres du groupe, sauf l'expéditeur. */
async function toMembers(env, doc, gid, from, msg) {
  const list = await doc(`groups/${gid}/members?pageSize=100`);
  const uids = (list?.documents || []).map((d) => d.name.split('/').pop()).filter((u) => u && u !== from).slice(0, 100);
  let sent = 0;
  for (const u of uids) {
    const subs = await env.DB.prepare('SELECT * FROM subs WHERE uid = ?1').bind(u).all();
    for (const s of subs.results || []) if (await deliver(env, s, msg)) sent++;
  }
  return sent;
}

/** Chaque minute : envoyer les rappels dont l'heure est arrivée. */
async function sendDue(env) {
  const now = Date.now();
  const due = await env.DB.prepare(
    'SELECT items.sub, items.at, items.title, items.body, items.tag, subs.endpoint, subs.p256dh, subs.auth, subs.id ' +
    'FROM items JOIN subs ON subs.id = items.sub WHERE items.at <= ?1 ORDER BY items.at LIMIT 400',
  ).bind(now).all();
  let n = 0;
  for (const r of due.results || []) {
    // Un rappel en retard de plus de 3 heures (téléphone éteint, panne) n'est plus utile.
    if (now - r.at < 3 * 3600 * 1000 && await deliver(env, r, { title: r.title, body: r.body, tag: r.tag })) n++;
    await env.DB.prepare('DELETE FROM items WHERE sub = ?1 AND tag = ?2').bind(r.sub, r.tag).run();
  }
  return n;
}

/** Envoie une notification ; supprime l'abonnement s'il n'existe plus chez Apple ou Google. */
async function deliver(env, s, msg) {
  try {
    const res = await webPush(env, { endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, JSON.stringify(msg));
    // Journal d'envoi (diagnostic) : on ne garde que les 7 derniers jours.
    const detail = res.ok ? '' : (await res.text()).slice(0, 200);
    await env.DB.prepare('INSERT INTO log (at, sub, tag, status, detail) VALUES (?1, ?2, ?3, ?4, ?5)').bind(Date.now(), String(s.id).slice(0, 6), msg.tag, res.status, detail).run();
    await env.DB.prepare('DELETE FROM log WHERE at < ?1').bind(Date.now() - 7 * 24 * 3600 * 1000).run();
    if (res.status === 404 || res.status === 410) {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM items WHERE sub = ?1').bind(s.id),
        env.DB.prepare('DELETE FROM subs WHERE id = ?1').bind(s.id),
      ]);
      return false;
    }
    return res.ok;
  } catch (e) {
    try { await env.DB.prepare('INSERT INTO log (at, sub, tag, status, detail) VALUES (?1, ?2, ?3, ?4, ?5)').bind(Date.now(), String(s.id).slice(0, 6), msg.tag, 0, String(e).slice(0, 200)).run(); } catch { /* */ }
    return false;
  }
}

// ---- Web Push (RFC 8291 : chiffrement aes128gcm ; RFC 8292 : VAPID) ----

const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const concat = (...a) => { const out = new Uint8Array(a.reduce((t, x) => t + x.length, 0)); let i = 0; for (const x of a) { out.set(x, i); i += x.length; } return out; };

async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
const hkdfExtract = (salt, ikm) => hmac(salt, ikm);
const hkdfExpand = async (prk, info, len) => (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, len);

export async function encrypt(p256dh, authSecret, plaintext) {
  const uaPublic = unb64u(p256dh), auth = unb64u(authSecret);
  const as = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const prkKey = await hkdfExtract(auth, ecdh);
  const ikm = await hkdfExpand(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hkdfExtract(salt, ikm);
  const cek = await hkdfExpand(prk, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExpand(prk, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(plaintext), new Uint8Array([2]))));
  const header = concat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([asPublic.length]), asPublic);
  return concat(header, ct);
}

async function vapidJwt(env, endpoint) {
  const jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://khatmalquran.app/',
  })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${claims}`));
  return `${head}.${claims}.${b64u(sig)}`;
}

async function webPush(env, sub, payload) {
  const body = await encrypt(sub.p256dh, sub.auth, payload);
  return fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: `vapid t=${await vapidJwt(env, sub.endpoint)}, k=${env.VAPID_PUBLIC}`,
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'high',
    },
    body,
  });
}

// ---- Connexion Firebase (jeton anonyme) ----

let jwks = null, jwksAt = 0;
async function verifyFirebase(token) {
  if (typeof token !== 'string') throw new Error('connexion');
  const [h, p, s] = token.split('.');
  const header = JSON.parse(new TextDecoder().decode(unb64u(h)));
  const claims = JSON.parse(new TextDecoder().decode(unb64u(p)));
  const now = Date.now() / 1000;
  if (claims.aud !== FIREBASE_PROJECT || claims.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT}` || claims.exp < now || !claims.sub) throw new Error('connexion');
  if (!jwks || Date.now() - jwksAt > 3600 * 1000) {
    jwks = (await (await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')).json()).keys;
    jwksAt = Date.now();
  }
  const jwk = jwks.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('connexion');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, unb64u(s), enc.encode(`${h}.${p}`));
  if (!ok) throw new Error('connexion');
  return { uid: claims.sub, email: typeof claims.email === 'string' ? claims.email : '', verified: claims.email_verified === true };
}

// ---- E-mails du compte (vérification de l'adresse, nouveau mot de passe) ----
// Firebase fabrique le code secret du lien (compte de service), nous écrivons l'e-mail et le lien
// vers nos propres pages (src/screens/ActionPage.tsx), Resend l'envoie depuis khatmalquran.app.

const SITE = 'https://khatmalquran.app/';
const FROM = "Khatm al-Qur'an <bonjour@khatmalquran.app>";
const REPLY_TO = 'khatmalquran.app@gmail.com';

let gTok = '', gTokAt = 0;
async function googleToken(env) {
  if (gTok && Date.now() - gTokAt < 50 * 60 * 1000) return gTok;
  const sa = JSON.parse(env.FIREBASE_SA);
  const now = Math.floor(Date.now() / 1000);
  const part = (o) => b64u(enc.encode(JSON.stringify(o)));
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const jwt = `${unsigned}.${b64u(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(unsigned)))}`;
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${jwt}` });
  const j = await r.json();
  if (!j.access_token) throw new Error('google');
  gTok = j.access_token; gTokAt = Date.now();
  return gTok;
}

/** Code secret du lien, fabriqué par Firebase sans envoyer d'e-mail. null : pas de compte à cette adresse. */
async function oobCode(env, requestType, email) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${FIREBASE_PROJECT}/accounts:sendOobCode`, {
    method: 'POST', headers: { Authorization: `Bearer ${await googleToken(env)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestType, email, returnOobLink: true }),
  });
  const j = await r.json();
  if (!r.ok) {
    const m = String(j.error && j.error.message || '');
    if (/EMAIL_NOT_FOUND|USER_NOT_FOUND/.test(m)) return null;
    throw new Error('firebase ' + m.slice(0, 60));
  }
  if (!j.oobLink) return null; // adresse inconnue (Firebase ne dit pas qui a un compte)
  const code = new URL(j.oobLink).searchParams.get('oobCode');
  if (!code) throw new Error('code');
  return code;
}

/** Limites contre les abus : par adresse, par connexion internet, et en tout (offre gratuite de Resend). */
async function allowMail(env, email, ip) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS maillog (at INTEGER, k TEXT)').run();
  const now = Date.now(), hour = now - 3600e3, day = now - 86400e3;
  await env.DB.prepare('DELETE FROM maillog WHERE at < ?1').bind(day).run();
  const h = b64u(await crypto.subtle.digest('SHA-256', enc.encode(email))).slice(0, 22); // l'adresse n'est pas gardée en clair
  const rules = [['e:' + h, 3, hour], ['ip:' + ip.slice(0, 45), 10, hour], ['all', 75, day]];
  for (const [k, max, since] of rules) {
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM maillog WHERE k = ?1 AND at > ?2').bind(k, since).first();
    if (row && row.n >= max) return false;
  }
  await env.DB.batch(rules.map(([k]) => env.DB.prepare('INSERT INTO maillog (at, k) VALUES (?1, ?2)').bind(now, k)));
  return true;
}

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function mailHtml(hello, paras, button, link, note) {
  const p = paras.map((t) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.55;color:#3E5650">${t}</p>`).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:0;background:#EFE7D6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EFE7D6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FBF7EE;border:1px solid #E2D5BA;border-radius:22px;overflow:hidden;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif">
<tr><td align="center" style="background:#0C2A25;padding:26px 0 22px">
<img src="${SITE}icons/icon-192.png" width="56" height="56" alt="" style="display:block;border-radius:14px;border:2px solid #F1D9A6">
<div style="margin-top:10px;font-size:18px;font-weight:700;color:#F4EAD6">Khatm al-Qur'an</div></td></tr>
<tr><td style="height:4px;background:#D9A441;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:30px 30px 28px">
<p style="margin:0 0 16px;font-size:23px;font-weight:800;color:#173A33">${hello}</p>${p}
<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:10px auto 18px"><tr><td align="center" style="background:#1F5C52;border-radius:14px">
<a href="${link}" style="display:inline-block;padding:16px 30px;font-size:17px;font-weight:700;color:#F4EAD6;text-decoration:none">${button}</a></td></tr></table>
<p style="margin:0;font-size:13.5px;line-height:1.5;color:#5E6F69">${note}</p>
</td></tr></table>
<p style="margin:18px 0 0;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:12.5px;line-height:1.5;color:#5E6F69">Khatm al-Qur'an · lire le Coran en entier, à votre rythme<br><a href="${SITE}" style="color:#5E6F69">khatmalquran.app</a></p>
</td></tr></table></body></html>`;
}

async function mail(env, b, ip) {
  if (!env.FIREBASE_SA || !env.RESEND_KEY) throw new Error('config');
  let email, kind;
  if (b.type === 'verify') {
    const c = await verifyFirebase(b.token);
    if (!c.email) throw new Error('email');
    if (c.verified) return { ok: true, already: true };
    email = c.email.toLowerCase(); kind = 'VERIFY_EMAIL';
  } else if (b.type === 'reset') {
    email = String(b.email || '').trim().toLowerCase();
    if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error('email');
    kind = 'PASSWORD_RESET';
  } else throw new Error('type');
  if (!(await allowMail(env, email, ip))) return { ok: false, error: 'trop' };
  const code = await oobCode(env, kind, email);
  if (!code) return { ok: true }; // pas de compte : même réponse, pour ne pas révéler qui a un compte
  const link = `${SITE}?mode=${kind === 'VERIFY_EMAIL' ? 'verifyEmail' : 'resetPassword'}&oobCode=${encodeURIComponent(code)}&lang=fr`;
  let m;
  if (kind === 'VERIFY_EMAIL') {
    // Prénom et salam accordé : seulement pour sa propre adresse (connexion vérifiée).
    const name = clip(b.name, 40).replace(/[<>&"'\r\n]/g, '').trim();
    const salam = b.gender === 'f' ? 'alayki' : b.gender === 'm' ? 'alayka' : 'alaykoum';
    const hello = `Assalamou ${salam}${name ? ' ' + esc(name) : ''},`;
    m = { subject: "Vérifiez votre adresse pour Khatm al-Qur'an",
      html: mailHtml(hello, ['Bienvenue dans Khatm ! Confirmez votre adresse e-mail : c’est elle qui vous permettra de retrouver votre lecture sur un nouveau téléphone.'], 'Vérifier mon adresse', link, 'Vous n’avez pas créé de compte Khatm ? Ignorez simplement ce message.'),
      text: `${hello.replace(/&#39;/g, "'")}\n\nBienvenue dans Khatm ! Confirmez votre adresse e-mail en ouvrant ce lien :\n${link}\n\nVous n'avez pas créé de compte Khatm ? Ignorez simplement ce message.\n\nKhatm al-Qur'an · khatmalquran.app` };
  } else {
    m = { subject: "Changez votre mot de passe Khatm al-Qur'an",
      html: mailHtml('Assalamou alaykoum,', [`Vous avez demandé à changer le mot de passe de votre compte Khatm (<b style="color:#173A33">${esc(email)}</b>).`, 'Touchez le bouton pour en choisir un nouveau. Le lien est valable une heure.'], 'Choisir un nouveau mot de passe', link, 'Vous n’avez rien demandé ? Ignorez ce message : votre mot de passe reste le même.'),
      text: `Assalamou alaykoum,\n\nVous avez demandé à changer le mot de passe de votre compte Khatm (${email}). Ouvrez ce lien pour en choisir un nouveau (valable une heure) :\n${link}\n\nVous n'avez rien demandé ? Ignorez ce message : votre mot de passe reste le même.\n\nKhatm al-Qur'an · khatmalquran.app` };
  }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [email], reply_to: REPLY_TO, subject: m.subject, html: m.html, text: m.text }),
  });
  if (!r.ok) throw new Error('envoi ' + r.status);
  return { ok: true };
}

// ---- Un e-mail à l'équipe pour chaque signalement (30/12/2026, à sa demande : « tout, à chaque fois ») ----
// L'appli écrit le signalement dans Firestore (`reports`), puis l'envoie ici avec son jeton de connexion.
// Limites : 1 e-mail par signalement, 10 par compte et 22 en tout par jour (Resend gratuit : 100 par jour,
// les e-mails du compte en gardent 75).
const REPORT_TO = REPLY_TO;

async function allowReport(env, uid, id) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS maillog (at INTEGER, k TEXT)').run();
  const now = Date.now(), day = now - 86400e3;
  await env.DB.prepare('DELETE FROM maillog WHERE at < ?1').bind(day).run();
  if (await env.DB.prepare('SELECT 1 FROM maillog WHERE k = ?1').bind('rid:' + id).first()) return false;
  const rules = [['ru:' + uid.slice(0, 64), 10], ['rall', 22]];
  for (const [k, max] of rules) {
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM maillog WHERE k = ?1 AND at > ?2').bind(k, day).first();
    if (row && row.n >= max) return false;
  }
  await env.DB.batch([...rules.map(([k]) => k), 'rid:' + id].map((k) => env.DB.prepare('INSERT INTO maillog (at, k) VALUES (?1, ?2)').bind(now, k)));
  return true;
}

export function reportMail(b, c) {
  const text = clip(b.text, 3000).trim();
  const auto = text.startsWith('[Rapport automatique]');
  const name = clip(b.name, 60).replace(/[\r\n]/g, ' ').trim() || '(sans prénom)';
  const email = c.email || clip(b.email, 200);
  const subject = auto ? clip(text.replace(/^\[Rapport automatique\]\s*/, 'Rapport automatique · '), 120).replace(/[\r\n]/g, ' ')
    : `Signalement de ${name} · ${clip(text.replace(/\s+/g, ' '), 60)}`;
  let info = clip(b.info, 6000);
  try { info = JSON.stringify(JSON.parse(info), null, 2); } catch { /* tel quel */ }
  const rows = [['Prénom', name], ['Compte', email || '(pas de compte)'], ['Version', clip(b.version, 40)], ['Onglet', clip(b.screen, 30)],
    ['Téléphone', clip(b.device, 400)], ['Code du signalement', clip(b.id, 64)]];
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body style="margin:0;padding:20px;background:#EFE7D6;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif">
<div style="max-width:620px;margin:auto;background:#FBF7EE;border:1px solid #E2D5BA;border-radius:18px;padding:24px">
<p style="margin:0 0 6px;font-size:13px;font-weight:700;color:${auto ? '#9A7A2E' : '#1F5C52'};text-transform:uppercase;letter-spacing:.04em">${auto ? 'Rapport automatique' : 'Problème signalé'}</p>
<div style="margin:0 0 18px;padding:14px 16px;background:#fff;border-radius:12px;border:1px solid #E2D5BA;font-size:16px;line-height:1.5;color:#173A33;white-space:pre-wrap">${esc(text)}</div>
<table cellpadding="0" cellspacing="0" style="width:100%;font-size:13.5px;color:#3E5650">${rows.map(([k, v]) => `<tr><td style="padding:4px 10px 4px 0;vertical-align:top;color:#5E6F69;white-space:nowrap">${k}</td><td style="padding:4px 0;word-break:break-word">${esc(v)}</td></tr>`).join('')}</table>
<p style="margin:16px 0 6px;font-size:13px;color:#5E6F69">État de l'appli</p>
<pre style="margin:0;padding:12px;background:#F3EDE0;border-radius:10px;font-size:12px;line-height:1.4;white-space:pre-wrap;word-break:break-word;color:#3E5650">${esc(info)}</pre>
${email && !auto ? '<p style="margin:16px 0 0;font-size:13px;color:#5E6F69">Répondez à cet e-mail pour lui écrire.</p>' : ''}
</div></body></html>`;
  const plain = `${auto ? 'Rapport automatique' : 'Problème signalé'}\n\n${text}\n\n${rows.map(([k, v]) => `${k} : ${v}`).join('\n')}\n\nÉtat de l'appli :\n${info}\n`;
  return { subject, html, text: plain, replyTo: email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : REPLY_TO };
}

async function report(env, b) {
  if (!env.RESEND_KEY) throw new Error('config');
  const c = await verifyFirebase(b.token);
  const id = String(b.id || '');
  if (!/^[A-Za-z0-9]{10,40}$/.test(id) || typeof b.text !== 'string' || b.text.trim().length < 3) throw new Error('signalement');
  if (b.uid && b.uid !== c.uid) throw new Error('refusé');
  if (!(await allowReport(env, c.uid, id))) return { ok: false, error: 'trop' };
  const m = reportMail(b, c);
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [REPORT_TO], reply_to: m.replyTo, subject: m.subject, html: m.html, text: m.text }),
  });
  if (!r.ok) throw new Error('envoi ' + r.status);
  return { ok: true };
}
