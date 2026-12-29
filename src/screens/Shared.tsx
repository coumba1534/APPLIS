import { ConfirmSheet } from './ConfirmSheet';
import { useEffect, useState } from 'preact/hooks';
import { useStore, formatDate, todayISO, addDays, groupCrossesRamadan, GROUPS_PAUSE_IN_RAMADAN } from '../store';
import type { GroupState } from '../store';
import { useLive, acceptRequest, refuseRequest, removeMember, leaveGroup, MAX_MEMBERS } from '../group';
import type { Live, Member } from '../group';
import {
  takeJuz, setMyCount, giveBackAll, launchNow, markRead, passJuz, takeOver, assignJuz, alertUnclaimed, checkComplete,
  relaunch, keepInHistory, isFree, UNCLAIMED_DAYS, deleteShared,
} from '../shared';
import { ramadanEnd, ramadanStart } from '../config';
import { toast } from '../ui';
import { failMsg } from '../report';
import { StarBurst } from './RamadanArt';
import { shareInvite, colorOf, InviteCode, CreatedHero, NextStep } from './Group';
import { APP_NAME } from '../brand';
import { readFollowing, progressIn, juzKey } from '../follow';
import { juzVerses, pageOf, posOf, SURAHS } from '../data/quran';

/**
 * Khatm partagé (cadrage du 14/12/2026) : les 30 juz répartis entre les membres, pris dans l'ordre ;
 * chacun lit les siens à son rythme ; pas de « Quitter », mais on peut passer ses juz au groupe.
 */
const ALL = Array.from({ length: 30 }, (_, i) => i + 1);
const juzList = (ns: number[]) => {
  if (!ns.length) return '';
  const contiguous = ns.every((n, i) => i === 0 || n === ns[i - 1] + 1);
  if (ns.length === 1) return `juz ${ns[0]}`;
  if (contiguous) return `juz ${ns[0]} à ${ns[ns.length - 1]}`;
  return `juz ${ns.slice(0, -1).join(', ')} et ${ns[ns.length - 1]}`;
};
/** Bouton de « Rendre ou ajouter des juz » : dit exactement ce qui va changer. */
const changeLabel = (mine: number[], w: number) => {
  const n = mine.length;
  if (w === n) return 'Choisissez combien en garder';
  const ns = w < n ? mine.slice(w) : Array.from({ length: w - n }, (_, i) => mine[n - 1] + 1 + i);
  const list = ns.length === 1 ? `le juz ${ns[0]}` : `les juz ${ns.slice(0, -1).join(', ')} et ${ns[ns.length - 1]}`;
  return `${w < n ? 'Rendre' : 'Prendre'} ${list}`;
};
const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`;
const err = (e: unknown, fallback: string) => {
  const m = (e as Error)?.message;
  toast(m === 'complet' ? 'Tous les juz sont déjà pris.' : m === 'commencé' ? 'Le khatm a commencé entre-temps.' : failMsg(e, 'Khatm partagé', fallback));
};

/** Ce qu'on sait de l'avancement, calculé à partir des juz. */
export function sharedFacts(g: GroupState, live: Live) {
  const sh = g.share!;
  const byN = new Map(live.juz.map((j) => [j.n, j]));
  const get = (n: number) => byN.get(n);
  const me = live.me;
  const mine = ALL.filter((n) => get(n)?.owner === me);
  const free = ALL.filter((n) => isFree(get(n)));
  const read = ALL.filter((n) => get(n)?.done).length;
  const today = todayISO();
  const started = !!sh.startedOn;
  const lastDays = started && !!sh.deadline && today >= addDays(sh.deadline, -1);
  const passed = ALL.filter((n) => get(n)?.passed && !get(n)?.owner);
  const late = lastDays ? ALL.filter((n) => { const j = get(n); return j && j.owner && j.owner !== me && !j.done; }) : [];
  const alone = live.members.filter((m) => m.uid !== me).length === 0;
  return { gid: g.id, sh, get, me, mine, free, read, started, lastDays, passed, late, today, alone };
}

export function SharedView() {
  const s = useStore();
  const live = useLive('sgroup');
  const g = s.sgroup!;
  const f = sharedFacts(g, live);
  const isAdmin = g.role === 'admin';
  const [assign, setAssign] = useState<number | null>(null);
  const [menu, setMenu] = useState<Member | null>(null);

  // Un juz passé depuis 2 jours sans être repris : l'admin est prévenu. Les 30 juz lus : le khatm se termine.
  useEffect(() => { if (live.juz.length) alertUnclaimed().catch(() => {}); }, [live.juz]);
  useEffect(() => { if (f.read === 30 && !f.sh.completedOn) checkComplete().catch(() => {}); }, [f.read]);

  if (f.sh.completedOn) return <SharedEnd />;
  const invite = () => shareInvite(`Assalamou alaykoum ! Partageons-nous le Coran avec « ${g.name} » : chacun prend quelques juz, et on fait un khatm ensemble.${f.sh.intent ? ` Intention : ${f.sh.intent}.` : ''}`, g.code);
  const end = f.sh.deadline;
  const nextStep = isAdmin && (g.memberCount ?? 2) < 2;

  return (
    <>
      {isAdmin && !g.welcomed && <CreatedHero slot="sgroup" sub={`Khatm partagé · ${plural(g.khatam.days, 'jour')} pour lire`} />}
      {nextStep && <NextStep slot="sgroup" code={g.code} onShare={invite} note={f.free.length === 0
        ? 'Les 30 juz sont pris : le khatm commencera dès que quelqu\'un vous rejoindra.'
        : 'Le khatm pourra être lancé dès que vous serez deux.'} />}
      <div class="card group-head shared-head gr-hero">
        {f.sh.intent && <span class="gr-int">{f.sh.intent}</span>}
        <div class="gr-hrow">
          <div>
            <h2 class="gr-big">{f.started ? f.read : 30 - f.free.length} juz <span>{f.started ? 'lus' : 'pris'} sur 30</span></h2>
            <p class="note">{f.started
              ? (end && f.today > end ? `Le délai est passé (${formatDate(end, false)})` : end === f.today ? "Dernier jour aujourd'hui" : `Jusqu'au ${formatDate(end!, false)}`)
              : (g.memberCount ?? 2) < 2 ? 'Le khatm commencera dès que vous serez au moins deux.' : `Le khatm commence quand les 30 juz sont pris${isAdmin ? ', ou quand vous le lancez' : ''}.`}{f.free.length ? ` · ${f.free.length} juz libre${f.free.length > 1 ? 's' : ''}` : ''}</p>
          </div>
          <SharedRing n={f.started ? f.read : 30 - f.free.length} />
        </div>
        <p class="note">Khatm partagé · {plural(g.khatam.days, 'jour')} · groupe de {g.gender === 'm' ? 'frères' : 'sœurs'}{isAdmin ? ' · vous êtes l\'admin' : ''}</p>
        {GROUPS_PAUSE_IN_RAMADAN && f.started && f.sh.startedOn && groupCrossesRamadan(f.sh.startedOn, g.khatam.days) && f.today <= ramadanEnd() && (
          <p class="note ramadan-cross">🌙 Pause du Ramadan du {formatDate(ramadanStart(), false)} au {formatDate(ramadanEnd(), false)} : la date de fin en tient compte.</p>
        )}
        {!live.online && <p class="note">Hors connexion : la grille se mettra à jour au retour du réseau.</p>}
      </div>

      {isAdmin && <Requests live={live} />}
      <Alerts f={f} isAdmin={isAdmin} onAssign={setAssign} female={g.gender !== 'm'} />
      <MyJuz f={f} />

      <div class="card">
        <p class="pg-lab">Les 30 juz</p>
        <div class="g30">
          {ALL.map((n) => {
            const j = f.get(n);
            const me = j?.owner === f.me;
            const red = !!j && !j.done && (j.passed || f.late.includes(n));
            const cls = j?.done ? 'r' : red ? 'late' : me ? 'me' : j?.owner ? 't' : '';
            const label = j?.done ? (me ? 'Vous' : j.name) : j?.passed ? 'passé' : j?.owner ? (me ? 'Vous' : j.name) : '';
            return (
              <button class={cls} key={n} disabled={!isAdmin || !!j?.done} onClick={() => isAdmin && !j?.done && setAssign(n)}>
                {n}{label && <small>{label}</small>}
              </button>
            );
          })}
        </div>
        <div class="legend">
          <span><i />Libre ({f.free.length})</span><span><i class="lm" />Vous</span><span><i class="lt" />Pris</span><span><i class="lr" />Lu</span>
          {(f.passed.length > 0 || f.late.length > 0) && <span><i class="ll" />À reprendre</span>}
        </div>
        {isAdmin && <p class="note">Vous êtes l'admin : touchez un juz pour le confier à un membre.</p>}
      </div>

      <Members f={f} live={live} isAdmin={isAdmin} onMenu={setMenu} />

      {isAdmin && !f.started && !nextStep && (
        <div class="card">
          <h3>Lancer le khatm</h3>
          {(g.memberCount ?? 2) < 2
            ? <p class="note gr-wait">Il faut être au moins deux pour lancer le khatm : invitez vos proches avec le code ci-dessous. {f.free.length === 0 ? 'Les 30 juz sont pris : le khatm commencera dès que quelqu\'un vous rejoindra.' : 'Ensuite, il commencera tout seul quand les 30 juz seront pris, ou quand vous le lancerez.'}</p>
            : <><p class="note">Il commence tout seul quand les 30 juz sont pris. Vous pouvez aussi le lancer maintenant : {f.free.length > 0 ? `les ${f.free.length} juz libre${f.free.length > 1 ? 's' : ''} pourront encore être pris pendant le khatm, ` : ''}chacun aura {plural(g.khatam.days, 'jour')} pour lire.</p>
            <button class="ghost" onClick={async () => { try { await launchNow(); toast('Le khatm commence. Bismillah !'); } catch (e) { toast(failMsg(e, 'Lancer le khatm partagé')); } }}>Lancer le khatm maintenant</button></>}
        </div>
      )}

      {!nextStep && <div class="card invite-card">
        <p class="pg-lab">Inviter</p>
        <InviteCode code={g.code} onShare={invite} />
        <p class="note">{isAdmin ? 'Vous recevrez une demande à accepter pour chaque personne.' : "L'administrateur accepte chaque nouvelle personne."} Groupe de {g.gender === 'm' ? 'frères' : 'sœurs'}, {MAX_MEMBERS.classic} membres au plus.</p>
      </div>}
      <p class="note center">Un khatm partagé ne se quitte pas : c'est un engagement envers le groupe. En cas d'empêchement, passez vos juz.</p>
      {isAdmin && <DeleteShared name={g.name} female={g.gender !== 'm'} />}

      {assign !== null && <AssignSheet n={assign} f={f} live={live} onClose={() => setAssign(null)} />}
      {menu && (
        <ConfirmSheet title={`Retirer ${menu.name} du groupe ?`} confirm="Retirer du groupe" danger onClose={() => setMenu(null)} onConfirm={async () => {
          const m = menu;
          try { await removeMember('sgroup', m.uid, m.name); setMenu(null); toast(`${m.name} ne fait plus partie du groupe`); } catch (e) { toast(failMsg(e, 'Retirer un membre (khatm partagé)')); }
        }}>
          <p>{juzOf(live, menu.uid).length ? `A les ${juzList(juzOf(live, menu.uid))}.` : "N'a pas encore de juz."} Dans le groupe depuis le {formatDate(menu.joinedOn, false)}.</p>
          <p>{menu.name} recevra une notification. Ses juz pas encore lus seront passés au groupe.</p>
        </ConfirmSheet>
      )}
    </>
  );
}

const juzOf = (live: Live, uid: string) => live.juz.filter((j) => j.owner === uid).map((j) => j.n);
type Facts = ReturnType<typeof sharedFacts>;

/** Demandes pour rejoindre (admin). */
function Requests({ live }: { live: Live }) {
  if (!live.requests.length) return null;
  return (
    <div class="card requests-card">
      <h3>{plural(live.requests.length, 'demande')} pour rejoindre</h3>
      {live.requests.map((r) => (
        <div class="mem" key={r.uid}>
          <span class="av" style={{ background: colorOf(r.uid) }}>{r.name.slice(0, 1).toUpperCase()}</span>
          <span><b>{r.name}</b></span>
          <span class="req-actions">
            <button class="ghost" onClick={async () => { try { await acceptRequest('sgroup', r.uid, r); toast(`${r.name} a rejoint le groupe`); } catch (e) { toast((e as Error)?.message === 'complet' ? 'Le groupe est complet.' : failMsg(e, 'Accepter une demande (khatm partagé)', 'Le groupe est complet ou la connexion manque.')); } }}>Accepter</button>
            <button class="ghost danger" onClick={async () => { await refuseRequest('sgroup', r.uid); toast('Demande refusée'); }}>Refuser</button>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Juz passés (avec le prénom), juz en retard la veille de la fin, juz restés libres pendant le khatm. */
export function Alerts({ f, isAdmin, onAssign, female, max = 3 }: { f: Facts; isAdmin: boolean; onAssign?: (n: number) => void; female: boolean; max?: number }) {
  const [busy, setBusy] = useState(0);
  const take = async (n: number) => {
    setBusy(n);
    try { await takeOver(n); toast(`Le juz ${n} est à vous. Bismillah !`); } catch (e) { toast(failMsg(e, 'Reprendre un juz en retard', 'Ce juz a déjà été repris, ou la connexion manque.')); } finally { setBusy(0); }
  };
  const items: { n: number; title: string; text: string; admin?: boolean }[] = [];
  for (const n of f.passed) {
    const j = f.get(n)!;
    const mineBefore = j.passedBy === f.me;
    if (mineBefore) continue;
    const old = isAdmin && j.passedAt && Date.now() - j.passedAt > UNCLAIMED_DAYS * 86400000;
    items.push({ n, title: `${j.passedName || (female ? 'Une sœur' : 'Un frère')} a passé le juz ${n}`, text: old ? `Personne ne l'a repris depuis ${UNCLAIMED_DAYS} jours : vous pouvez le confier à un membre.` : `${female ? 'La première' : 'Le premier'} qui le reprend le lit.`, admin: !!old });
  }
  for (const n of f.late) {
    const j = f.get(n)!;
    items.push({ n, title: `Juz ${n} pas encore lu`, text: `${j.name} n'a pas encore fini, et le khatm se termine ${f.today >= (f.sh.deadline ?? '') ? "aujourd'hui" : 'demain'}. Vous pouvez le reprendre.` });
  }
  if (!items.length) return null;
  return (
    <>
      {items.slice(0, max).map((a) => (
        <div class="card shared-alert" key={a.n}>
          <b>{a.title}</b>
          <p>{a.text}</p>
          <div class="actions-row">
            <button class="btn danger-fill" disabled={busy === a.n} onClick={() => take(a.n)}>Je le reprends</button>
            {a.admin && onAssign && <button class="ghost" onClick={() => onAssign(a.n)}>Confier à…</button>}
          </div>
        </div>
      ))}
    </>
  );
}

/** Mes juz : les prendre (dans l'ordre), les modifier avant le début, « J'ai lu mon juz », les passer. */
export function MyJuz({ f, onRead }: { f: Facts; onRead?: (n: number) => void }) {
  const [want, setWant] = useState(1);
  const [giving, setGiving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  // Passer ses juz par un bout seulement (18/12/2026) : les premiers à lire ou les derniers.
  const [passing, setPassing] = useState<{ side: 'first' | 'last'; count: number } | null>(null);
  const run = async (fn: () => Promise<unknown>, fallback: string) => {
    setBusy(true);
    try { await fn(); } catch (e) { err(e, fallback); } finally { setBusy(false); }
  };
  const n = f.mine.length;
  /** Prendre des juz libres, dans l'ordre (avant le début, ou pendant le khatm s'il en reste). */
  const take = (title: string, note: string) => {
    const w = Math.min(Math.max(want, 1), f.free.length);
    const got = f.free.slice(0, w);
    return <>
      <h3>{title}</h3>
      <Stepper value={w} min={1} max={f.free.length} onChange={setWant} label={juzList(got)} />
      <p class="note">{note}</p>
      <button class="btn" disabled={busy} onClick={() => run(async () => { const r = await takeJuz(w); setWant(1); toast(`Juz pris : ${juzList(r).replace('juz ', '')}`); }, 'Impossible pour le moment : vérifiez la connexion.')}>{busy ? 'Un instant…' : `Prendre ${w > 1 ? `ces ${w} juz` : 'ce juz'}`}</button>
    </>;
  };
  // Pas encore de juz : combien en prendre ?
  if (!n) {
    if (f.started && !f.free.length) return null;
    if (!f.free.length) return <div class="card"><h3>Tous les juz sont pris</h3><p class="note">Le khatm va commencer. Si un juz est passé, vous pourrez le reprendre.</p></div>;
    return <div class="card my-juz">{take(f.started ? `${f.free.length} juz encore libre${f.free.length > 1 ? 's' : ''}` : 'Combien de juz prenez-vous ?', "Les juz sont donnés dans l'ordre : vous recevez les suivants.")}</div>;
  }
  // Avant le début : « Modifier » (combien en garder), « Rendre tous mes juz ».
  if (!f.started) {
    let max = n;
    for (let k = f.mine[n - 1] + 1; k <= 30 && isFree(f.get(k)); k++) max++;
    const w = Math.min(Math.max(want, 1), max);
    const blocked = w === max && f.mine[0] + max <= 30 ? f.mine[0] + max : 0;
    if (!editing) return (
      <div class="card my-juz">
        <h3>Vos juz : {juzList(f.mine).replace('juz ', '')}</h3>
        <p class="note">Pris dans l'ordre, à la suite de ceux des autres. Jusqu'au début du khatm, vous pouvez en rendre ou en ajouter.</p>
        <button class="ghost" onClick={() => { setWant(n); setEditing(true); }}>Rendre ou ajouter des juz</button>
      </div>
    );
    return (
      <div class="card my-juz">
        <h3>Rendre ou ajouter des juz</h3>
        <Stepper value={w} min={1} max={max} onChange={setWant} label={juzList(ALL.slice(f.mine[0] - 1, f.mine[0] - 1 + w))} />
        <p class="note">{blocked ? `Le juz ${blocked} est déjà pris par ${f.get(blocked)?.name || 'un autre membre'} : vous ne pouvez pas en prendre plus à la suite.` : 'En moins : vos derniers juz redeviennent libres. En plus : vous prenez ceux qui suivent.'}</p>
        <button class="btn" disabled={busy || w === n} onClick={() => run(async () => { await setMyCount(w); setEditing(false); toast(w < n ? 'Juz rendus' : 'Juz ajoutés'); }, 'Impossible pour le moment : vérifiez la connexion.')}>{changeLabel(f.mine, w)}</button>
        <button class="ghost" onClick={() => setEditing(false)}>Annuler</button>
        <button class="link danger-link" disabled={busy} onClick={() => setGiving(true)}>Rendre tous mes juz</button>
        {giving && (
          <ConfirmSheet title="Rendre tous vos juz ?" confirm="Rendre mes juz" danger onClose={() => setGiving(false)} onConfirm={() => run(async () => { await giveBackAll(); setGiving(false); setEditing(false); setWant(1); toast('Vos juz sont rendus'); }, 'Impossible pour le moment : vérifiez la connexion.')}>
            <p>Vos {juzList(f.mine)} redeviendront libres. Vous pourrez en reprendre tant que le khatm n'a pas commencé.</p>
          </ConfirmSheet>
        )}
      </div>
    );
  }
  // Pendant le khatm : « J'ai lu mon juz », et « Je ne peux pas lire mes juz ».
  // Vos juz se lisent dans l'ordre (18/12/2026) : seul le prochain se coche, seul le dernier lu se décoche.
  const unread = f.mine.filter((k) => !f.get(k)?.done);
  const next = unread[0];
  const undoable = [...f.mine].reverse().find((k) => f.get(k)?.done && (next === undefined || k < next));
  const toPass = passing ? (passing.side === 'first' ? unread.slice(0, passing.count) : unread.slice(-passing.count)) : [];
  return (
    <div class="card my-juz">
      <h3>Vos juz</h3>
      {f.mine.map((k) => {
        const done = !!f.get(k)?.done;
        if (done) return (
          <div class="myjuz" key={k}>
            <span class="n ok">{k}</span>
            <span><b>Juz {k}</b><small>Lu, machallah</small></span>
            {k === undoable ? <button class="okt" disabled={busy} onClick={() => run(() => markRead(k, false), 'Impossible pour le moment.')}>✓ Lu</button> : <span class="okt still" aria-label="Lu">✓</span>}
          </div>
        );
        if (k !== next) return null;
        // Suivi de lecture (18/12/2026) : où l'on s'est arrêtée dans ce juz, et « Reprendre ».
        const [from, to] = juzVerses(k);
        const key = juzKey(f.gid, f.sh.round, k);
        const p = progressIn(key, from, to);
        const started = p.mark !== null && p.mark > from;
        return (
          <div class="myjuz mjf" key={k}>
            <div class="mj-top">
              <span class={`n ${started ? '' : 'off'}`}>{k}</span>
              <span><b>Juz {k}</b><small>{started ? `Arrêtée page ${pageOf(p.mark!)} · ${SURAHS[posOf(p.mark!).s - 1][1]}` : 'Pas encore commencé'}{f.sh.deadline ? ` · avant le ${formatDate(f.sh.deadline, false)}` : ''}</small></span>
            </div>
            <div class="mj-bar" aria-hidden="true"><i style={{ width: `${p.pct}%` }} /></div>
            <small class="mj-pages">{p.read} page{p.read > 1 ? 's' : ''} lue{p.read > 1 ? 's' : ''} sur {p.total}</small>
            <span class="mj-act">
              <button class={`btn ${started ? '' : 'mj-start'}`} onClick={() => readFollowing(key, from, to, `Juz ${k}`)}>{started ? 'Reprendre' : 'Commencer'} <small>· p. {pageOf(p.mark ?? from)}</small></button>
              <button class="ghost" disabled={busy} onClick={() => run(async () => { await markRead(k); toast('Machallah ! Juz ' + k + ' lu'); }, 'Impossible pour le moment : vérifiez la connexion.')}>J'ai lu ce juz</button>
            </span>
          </div>
        );
      })}
      {unread.length > 1 && (
        <div class="myjuz locked">
          <span class="n off">{unread.length - 1}</span>
          <span><b>Ensuite, à la suite</b><small>{juzList(unread.slice(1)).replace(/^juz/, 'Juz')} · après le juz {next}</small></span>
          <svg class="dc-lock" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
        </div>
      )}
      {unread.length > 0 && <button class="ghost wide" onClick={() => setPassing({ side: 'last', count: 1 })}>Je ne peux pas lire mes juz</button>}
      {f.free.length > 0 && <div class="free-take">{take(`${f.free.length} juz encore libre${f.free.length > 1 ? 's' : ''}`, "Personne ne les a pris : vous pouvez en lire d'autres, dans l'ordre.")}</div>}
      {f.passed.some((k) => f.get(k)?.passedBy === f.me) && (
        <p class="note">Vous avez passé le {juzList(f.passed.filter((k) => f.get(k)?.passedBy === f.me))} : en attente que quelqu'un le reprenne.</p>
      )}
      {passing && (
        <div class="sheet-backdrop" onClick={() => setPassing(null)}>
          <div class="sheet vmenu" role="dialog" aria-label="Passer vos juz" onClick={(e) => e.stopPropagation()}>
            <div class="sheet-head"><b>Passer vos juz</b><button class="close" aria-label="Fermer" onClick={() => setPassing(null)}>✕</button></div>
            <p class="note">{f.alone ? 'Personne n\'a encore rejoint le groupe : ces juz seront proposés aux membres qui arriveront. Pas besoin de vous justifier.' : 'Le groupe pourra les reprendre. Pas besoin de vous justifier.'}</p>
            {unread.length > 1 && (['first', 'last'] as const).map((side) => (
              <button class={`opt-card ${passing.side === side ? 'on' : ''}`} onClick={() => setPassing({ ...passing, side })}>
                <span class="oc-ic">{side === 'first' ? unread[0] : unread[unread.length - 1]}</span>
                <span><b>{side === 'first' ? 'Les premiers' : 'Les derniers'}</b><small>{side === 'first' ? `À partir du juz ${unread[0]}, le prochain à lire` : `En partant du juz ${unread[unread.length - 1]}, le dernier`}</small></span>
              </button>
            ))}
            <Stepper value={passing.count} min={1} max={unread.length} onChange={(count) => setPassing({ ...passing, count })} label={juzList([...toPass].sort((a, b) => a - b))} />
            <p class="note">Vos juz restent à la suite : on ne passe que par un bout, jamais un juz au milieu.</p>
            <p class="note">{f.alone ? 'Vos juz déjà lus restent à vous. Vous restez dans le groupe.' : 'Le groupe verra votre prénom et le juz, et sera prévenu. Vos juz déjà lus restent à vous. Vous restez dans le groupe.'}</p>
            <button class="btn" disabled={!toPass.length || busy} onClick={() => run(async () => { await passJuz([...toPass].sort((a, b) => a - b)); setPassing(null); toast(f.alone ? 'Juz libérés : ils attendent les prochains membres' : 'Le groupe a été prévenu'); }, 'Impossible pour le moment : vérifiez la connexion.')}>{f.alone ? 'Libérer ces juz' : 'Passer au groupe'}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function SharedRing({ n }: { n: number }) {
  const C = 2 * Math.PI * 26, pct = Math.round((n / 30) * 100);
  return (
    <span class="pg-ring" role="img" aria-label={`${n} juz sur 30`}>
      <svg width="62" height="62" viewBox="0 0 62 62"><circle cx="31" cy="31" r="26" fill="none" stroke="var(--teal-soft)" stroke-width="6" /><circle cx="31" cy="31" r="26" fill="none" stroke="var(--teal)" stroke-width="6" stroke-linecap="round" stroke-dasharray={C} stroke-dashoffset={C * (1 - n / 30)} /></svg>
      <b>{pct}%</b>
    </span>
  );
}

function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (n: number) => void; label: string }) {
  return (
    <div class="stepper">
      <button class="ghost" aria-label="Moins" disabled={value <= min} onClick={() => onChange(value - 1)}>−</button>
      <b>{value}</b>
      <button class="ghost" aria-label="Plus" disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
      <span>{label}</span>
    </div>
  );
}

function Members({ f, live, isAdmin, onMenu }: { f: Facts; live: Live; isAdmin: boolean; onMenu: (m: Member) => void }) {
  const shown = [...live.members].sort((a, b) => {
    const fa = juzOf(live, a.uid)[0] ?? 99, fb = juzOf(live, b.uid)[0] ?? 99;
    return fa - fb || a.name.localeCompare(b.name);
  });
  return (
    <div class="card members">
      <p class="pg-lab">Le groupe · {plural(live.members.length, 'membre')}</p>
      {shown.length === 0 && <p class="note">{live.online ? 'Personne pour le moment.' : 'Chargement…'}</p>}
      {shown.map((m) => {
        const js = juzOf(live, m.uid);
        const rd = js.filter((n) => f.get(n)?.done).length;
        const me = m.uid === live.me;
        return (
          <button class="mem" key={m.uid} disabled={!isAdmin || me} onClick={() => onMenu(m)}>
            <span class="av" style={{ background: colorOf(m.uid) }}>{m.name.slice(0, 1).toUpperCase()}</span>
            <span>
              <b>{m.name}{me ? ' (vous)' : ''}{m.role === 'admin' ? ' · admin' : ''}</b>
              <small>{js.length ? `${juzList(js)}${f.started ? ` · ${rd}/${js.length} lu${rd > 1 ? 's' : ''}` : ''}` : 'Pas encore de juz'}</small>
            </span>
            {f.started && js.length > 0 && <span class={`pill ${rd === js.length ? '' : 'today'}`}>{rd === js.length ? 'Fini ✓' : `${js.length - rd} à lire`}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** L'admin confie un juz à un membre. */
function AssignSheet({ n, f, live, onClose }: { n: number; f: Facts; live: Live; onClose: () => void }) {
  const j = f.get(n);
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet vmenu" role="dialog" aria-label={`Juz ${n}`} onClick={(e) => e.stopPropagation()}>
        <div class="sheet-head"><b>Juz {n}</b><button class="close" aria-label="Fermer" onClick={onClose}>✕</button></div>
        <p class="note">{j?.passed ? `Passé par ${j.passedName}.` : j?.owner ? `Pris par ${j.name}.` : 'Libre.'} Confier ce juz à :</p>
        {live.members.filter((m) => m.uid !== j?.owner).map((m) => (
          <button class="vact" key={m.uid} onClick={async () => {
            onClose();
            try { await assignJuz(n, { uid: m.uid, name: m.name }); toast(`Juz ${n} confié à ${m.name}`); } catch (e) { toast(failMsg(e, 'Confier un juz')); }
          }}>{m.name}{m.uid === live.me ? ' (vous)' : ''}</button>
        ))}
      </div>
    </div>
  );
}

// ---- Fin du khatm ----

function SharedEnd() {
  const s = useStore();
  const live = useLive('sgroup');
  const g = s.sgroup!;
  const sh = g.share!;
  const isAdmin = g.role === 'admin';
  const [burst, setBurst] = useState(true);
  const [img, setImg] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const [closing, setClosing] = useState(false);
  const [days, setDays] = useState(g.khatam.days);
  const [intent, setIntent] = useState('');
  useEffect(() => { const t = window.setTimeout(() => setBurst(false), 2600); return () => window.clearTimeout(t); }, []);
  const readers = live.members.filter((m) => live.juz.some((j) => j.owner === m.uid));
  const shareCard = async () => {
    const blob = await drawSharedCard(g.name, sh.intent, readers.length);
    const file = new File([blob], 'khatm-partage.png', { type: 'image/png' });
    try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; } } catch { return; }
    setImg(URL.createObjectURL(blob));
  };
  return (
    <>
      {burst && <StarBurst />}
      <div class="card shared-end">
        <div class="se-badge">30<small>juz</small></div>
        <b class="se-title">Machallah !</b>
        <p>Les 30 juz sont lus : « {g.name} » a terminé son khatm{sh.completedOn ? ` le ${formatDate(sh.completedOn, false)}` : ''}. Qu'Allah l'accepte de chacun.</p>
        {sh.intent && <p class="intent-line">Intention : {sh.intent}</p>}
        <p class="note">{readers.map((m) => m.name).join(' · ')}</p>
        <button class="btn" onClick={shareCard}>Partager la carte du khatm</button>
        {img && <><img class="ge-img" src={img} alt="Carte du khatm partagé" /><p class="note">Appui long sur l'image pour l'enregistrer.</p></>}
      </div>
      {isAdmin && (!again ? (
        <div class="card">
          <h3>Refaire un khatm avec ce groupe</h3>
          <p class="note">Les mêmes membres, sans réinviter personne. La grille repart de zéro.</p>
          <button class="ghost" onClick={() => setAgain(true)}>Refaire un khatm</button>
        </div>
      ) : (
        <div class="card">
          <h3>Nouveau khatm avec ce groupe</h3>
          <div class="field">Durée, une fois les juz répartis
            <div class="chips">{([[3, '3 jours'], [7, '1 semaine'], [14, '2 semaines'], [30, '1 mois']] as [number, string][]).map(([d, t]) => <button class={`chip ${days === d ? 'on' : ''}`} onClick={() => setDays(d)}>{t}</button>)}</div>
          </div>
          <label class="field"><span>Intention <span class="opt-hint">(facultatif)</span></span>
            <input type="text" value={intent} maxLength={120} placeholder="Khatm pour…" onInput={(e) => setIntent((e.target as HTMLInputElement).value)} />
          </label>
          <button class="btn" onClick={async () => {
            keepInHistory();
            try { await relaunch({ days, intent }); setAgain(false); toast('Nouveau khatm : chacun peut prendre ses juz. Bismillah !'); } catch (e) { toast(failMsg(e, 'Refaire un khatm partagé')); }
          }}>Lancer le nouveau khatm</button>
          <button class="ghost" onClick={() => setAgain(false)}>Annuler</button>
        </div>
      ))}
      {isAdmin && <DeleteShared name={g.name} female={g.gender !== 'm'} />}
      <button class="link stop-link" onClick={() => setClosing(true)}>Ranger dans l'historique et quitter le groupe</button>
      {closing && (
        <ConfirmSheet title={`Ranger et quitter « ${g.name} » ?`} confirm="Ranger et quitter" onClose={() => setClosing(false)} onConfirm={async () => {
          keepInHistory();
          try { await leaveGroup('sgroup', live.members.map((m) => ({ uid: m.uid, name: m.name, joinedOn: m.joinedOn }))); toast('Gardé dans l\'historique'); }
          catch (e) { toast(failMsg(e, 'Khatm partagé')); }
        }}>
          <p>Le khatm sera gardé dans votre historique, et vous quitterez le groupe.{isAdmin ? (live.members.length > 1 ? ' Le groupe sera confié au membre arrivé le plus tôt, qui pourra refaire un khatm.' : ' Vous êtes seul : le groupe sera supprimé.') : " Si l'admin refait un khatm, vous n'en ferez plus partie."}</p>
        </ConfirmSheet>
      )}
    </>
  );
}

/** Carte carrée à partager : 30 juz, le nom du groupe, l'intention. */
async function drawSharedCard(name: string, intent: string, readers: number): Promise<Blob> {
  const W = 1080, cv = document.createElement('canvas');
  cv.width = W; cv.height = W;
  const ctx = cv.getContext('2d')!;
  try { await Promise.all(['700 64px "Bricolage Grotesque"', '96px Amiri', '28px "Atkinson Hyperlegible"'].map((x) => document.fonts.load(x))); } catch { /* polices de secours */ }
  ctx.fillStyle = '#F6F1E7'; ctx.fillRect(0, 0, W, W);
  ctx.strokeStyle = '#1F5C52'; ctx.lineWidth = 10; ctx.strokeRect(40, 40, W - 80, W - 80);
  ctx.strokeStyle = '#C9A15A'; ctx.lineWidth = 3; ctx.strokeRect(62, 62, W - 124, W - 124);
  // Les 30 juz, en grille 10 × 3, tous lus.
  const cell = 62, gap = 12, x0 = (W - (10 * cell + 9 * gap)) / 2, y0 = 150;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i < 30; i++) {
    const x = x0 + (i % 10) * (cell + gap), y = y0 + Math.floor(i / 10) * (cell + gap);
    ctx.fillStyle = '#1F5C52'; ctx.beginPath(); ctx.roundRect(x, y, cell, cell, 12); ctx.fill();
    ctx.fillStyle = '#F6DDB0'; ctx.font = '700 26px "Bricolage Grotesque", sans-serif'; ctx.fillText(String(i + 1), x + cell / 2, y + cell / 2 + 1);
  }
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#B8741F'; ctx.font = '96px Amiri, serif'; ctx.direction = 'rtl';
  ctx.fillText('ما شاء الله', W / 2, 520);
  ctx.direction = 'ltr';
  ctx.fillStyle = '#1D2B27'; ctx.font = '700 56px "Bricolage Grotesque", sans-serif';
  ctx.fillText(`« ${name.length > 26 ? name.slice(0, 25) + '…' : name} »`, W / 2, 640);
  ctx.font = '700 40px "Bricolage Grotesque", sans-serif';
  ctx.fillText(`a terminé un khatm à ${readers}`, W / 2, 710);
  if (intent) {
    ctx.fillStyle = '#5B6B66'; ctx.font = 'italic 32px "Atkinson Hyperlegible", sans-serif';
    const t = intent.length > 48 ? intent.slice(0, 47) + '…' : intent;
    ctx.fillText(t, W / 2, 790);
  }
  ctx.fillStyle = 'rgba(31,92,82,.55)'; ctx.font = '700 24px "Atkinson Hyperlegible", sans-serif';
  ctx.fillText(APP_NAME.toUpperCase().split('').join(' '), W / 2, 980);
  return new Promise((ok) => cv.toBlob((b) => ok(b!), 'image/png'));
}


/** L'admin peut supprimer le khatm partagé à tout moment (décidé le 14/12/2026), avec confirmation. */
function DeleteShared({ name, female }: { name: string; female: boolean }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button class="link stop-link" onClick={() => setAsking(true)}>Supprimer ce khatm partagé</button>
      {asking && (
        <ConfirmSheet title={`Supprimer « ${name} » ?`} confirm="Supprimer" danger onClose={() => setAsking(false)} onConfirm={async () => {
          try { await deleteShared(); toast('Le khatm partagé a été supprimé'); }
          catch (e) { toast(failMsg(e, 'Khatm partagé')); }
        }}>
          <p>{female ? 'Toutes les membres seront prévenues' : 'Tous les membres seront prévenus'}, la grille et le groupe seront effacés. C'est définitif.</p>
        </ConfirmSheet>
      )}
    </>
  );
}
