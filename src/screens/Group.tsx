import { ConfirmSheet } from './ConfirmSheet';
import { BigSheet } from './BigSheet';
import { createPortal } from 'preact/compat';
import { changeGroupStart, startFor } from '../group';
import { isoAtTz } from '../dates';
import { BackPage } from './EdgeBack';
import { takeGroupView, openPlain } from '../follow';
import { TrackCard } from './Today';
import { useEffect, useState } from 'preact/hooks';
import { useStore, currentDay, endDate, formatDate, todayISO, addDays, groupPaused, groupWaiting, rgroupWaiting, requestKey, groupCrossesRamadan, groupEnd, GROUPS_PAUSE_IN_RAMADAN } from '../store';
import type { Gender, GroupSlot } from '../store';
import { BUILT_IN, programmeById } from '../data/programmes';
import { dayLabel } from '../data/khatam';
import { ramadanEnd, ramadanStart, ramadanName, daysToRamadan, ramadanVisible, RAMADAN_KHATAM_DAYS, ramadanLatePace } from '../config';
import { daysBetween } from '../store';
import { Moon, Stars, StarBurst } from './RamadanArt';
import { APP_NAME } from '../brand';
import { toast } from '../ui';
import { failMsg } from '../report';
import { GenderChoice } from './Profile';
import { update } from '../store';
import {
  createGroup, findGroup, requestJoin, cancelRequest, acceptRequest, refuseRequest, removeMember, leaveGroup,
  joinBlock, cleanCode, useLive, MAX_MEMBERS, ramadanGroupsOpen, inRamadanMonth, ramadanLimit, RAMADAN_LIMIT_MSG, RAMADAN_GROUPS_DAYS_BEFORE, ramadanGroupsJoinable, RAMADAN_CLOSED_MSG,
} from '../group';
import type { GroupInfo, Member } from '../group';
import { SharedView } from './Shared';

/**
 * Deux places : un groupe de lecture (toute l'année) et un groupe du Ramadan (ouvert 3 jours avant le 1er jour).
 * Pendant le Ramadan, le groupe de lecture continue (28/12/2026) ; on peut faire en plus le Ramadan seul ou en groupe du Ramadan.
 */
/** Jour du khatm du Ramadan (1 = 1er jour du Ramadan), pour tout le groupe. */
const ramadanDay = () => daysBetween(ramadanStart(), todayISO()) + 1;

/** Code reçu par un lien d'invitation (…/APPLIS/#K7M4QX), à proposer dans « Rejoindre ». */
let pendingCode = '';
export const setPendingCode = (c: string) => { pendingCode = c; };

/**
 * Invitation par code seul (décidé le 26/11/2026) : le lien sert à installer l'appli, le code à rejoindre le groupe
 * depuis l'appli installée (sur iPhone, un lien s'ouvre dans Safari, qui n'a pas les données de l'appli).
 */
export async function shareInvite(intro: string, code: string) {
  const app = `${location.origin}${location.pathname}`;
  const text = `${intro}\n\n1. Installe l'appli ${APP_NAME} (gratuite) : ${app}\n2. Ouvre-la depuis son icône, va dans Groupe › « Rejoindre un groupe » et entre le code : ${code}`;
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast('Invitation copiée'); }
  } catch { /* partage annulé */ }
}

const sectionWord = (g: Gender, plural = true) => (g === 'f' ? (plural ? 'sœurs' : 'sœur') : (plural ? 'frères' : 'frère'));
const kindLabel = (kind: 'classic' | 'guided', gender: Gender | null, adminName: string) =>
  kind === 'guided' ? `Groupe encadré par ${adminName}` : `Groupe de ${sectionWord(gender ?? 'f')}`;
const COLORS = ['#1F5C52', '#B8741F', '#7A5BA5', '#3C7EA6', '#A8503F', '#5E7A3A', '#8A6D3B', '#2F6F8F'];
export const colorOf = (uid: string) => COLORS[[...uid].reduce((t, c) => t + c.charCodeAt(0), 0) % COLORS.length];

/** `share` : khatm partagé imposé (true), « chacun lit tout » imposé (false), ou au choix (absent). */
type Mode = null | { form: 'create' | 'guided' | 'join'; purpose: 'ramadan' | 'reading'; share?: boolean };

export function Group() {
  const s = useStore();
  const [mode, setMode] = useState<Mode>(pendingCode ? { form: 'join', purpose: 'reading' } : null);
  const [adding, setAdding] = useState<'reading' | 'shared' | null>(null);
  const [view, setView] = useState<GroupSlot>(() => takeGroupView() ?? (s.rgroup ? 'rgroup' : (s.sgroup || s.sgroupRequest) && !s.group ? 'sgroup' : 'group'));
  // Pastilles dans l'ordre où l'on est entré dans chaque groupe : le premier reste le premier (18/12/2026).
  const present = (['rgroup', 'sgroup', 'group'] as GroupSlot[]).filter((sl) => sl === 'rgroup' ? !!s.rgroup : sl === 'group' ? !!(s.group || s.groupRequest) : !!(s.sgroup || s.sgroupRequest));
  const known = (s.slotOrder ?? []).filter((sl) => present.includes(sl));
  const since = (sl: GroupSlot) => (sl === 'rgroup' ? s.rgroup : sl === 'group' ? s.group : s.sgroup)?.joinedOn ?? '9999';
  const order = [...known, ...present.filter((sl) => !known.includes(sl)).sort((a, b) => since(a).localeCompare(since(b)))];
  useEffect(() => { if (order.join() !== (s.slotOrder ?? []).join()) update({ slotOrder: order }); }, [order.join()]);

  // Ouverture festive d'un groupe tout juste créé ou rejoint.
  // Création d'un groupe de lecture ou d'un khatm partagé (21/12/2026) : plus d'écran vert, on arrive dans le groupe
  // (bandeau « Votre groupe est prêt » + carte « Prochaine étape »). L'écran vert reste pour le Ramadan et pour qui rejoint.
  if (s.rgroup && !s.rgroup.welcomed) return <GroupWelcome slot="rgroup" />;
  if (s.group && !s.group.welcomed && s.group.role !== 'admin') return <GroupWelcome slot="group" />;
  if (s.sgroup && !s.sgroup.welcomed && s.sgroup.role !== 'admin') return <GroupWelcome slot="sgroup" />;
  if (!s.gender) {
    return (
      <div class="card">
        <h3>Une question avant tout</h3>
        <p>Les groupes ne sont pas mixtes : un groupe de sœurs n'accueille que des sœurs, un groupe de frères que des frères. Vous êtes… (ce choix ne pourra pas être modifié)</p>
        <GenderChoice value={null} onChange={(g) => update({ gender: g })} />
      </div>
    );
  }
  if (mode?.form === 'create' || mode?.form === 'guided') return <CreateForm purpose={mode.purpose} kind={mode.form === 'guided' ? 'guided' : 'classic'} share={mode.share} onCancel={() => setMode(null)} onCreated={(slot) => { setMode(null); setView(slot); }} />;
  if (mode?.form === 'join') return <JoinForm onCancel={() => { setPendingCode(''); setMode(null); }} onSent={(slot) => { setPendingCode(''); setMode(null); setView(slot); }} />;

  const hasShared = !!(s.sgroup || s.sgroupRequest);
  const hasReading = !!(s.group || s.groupRequest);
  const reading = s.group ? <GroupView slot="group" /> : s.groupRequest ? <Pending slot="group" /> : <ReadingHome onMode={setMode} />;
  const shared = s.sgroup ? <SharedView /> : <Pending slot="sgroup" />;
  // Annonce du Ramadan (ou demande en attente) tant qu'on n'est pas dans un groupe du Ramadan.
  const ramadanBlock = !s.rgroup && (s.rgroupRequest ? <Pending slot="rgroup" /> : ramadanLimit(s) ? <LimitCard ramadan /> : (ramadanGroupsOpen() ? ramadanGroupsJoinable() : ramadanVisible()) && <RamadanIntro onMode={setMode} />);
  // Pastilles des groupes en haut (18/12/2026, maquette https://claude.ai/artifact/8XHqGUbNjAtyiiJoAdqjja) :
  // une par groupe (ce sont les onglets quand il y en a plusieurs), plus « + Créer un … » pour l'autre type
  // (remplace les cartes « Groupe de lecture » / « Khatm partagé » qui étaient tout en bas).
  const LABEL: Record<GroupSlot, string> = { rgroup: '🌙 Ramadan', group: 'Groupe de lecture', sgroup: 'Khatm partagé' };
  const tabs: [GroupSlot, string][] = order.map((sl) => [sl, LABEL[sl]]);
  const add: 'reading' | 'shared' | null = (GROUPS_PAUSE_IN_RAMADAN && inRamadanMonth()) || ramadanLimit(s) ? null
    : !hasReading && (hasShared || s.rgroup) ? 'reading'
    : s.group && !hasShared ? 'shared' : null;
  const cur = tabs.some(([t]) => t === view) ? view : tabs[0]?.[0];
  const chips = (tabs.length > 1 || add) && tabs.length > 0 && (
    <div class="gr-chips" role="tablist">
      {tabs.map(([t, label]) => <button class={`gr-chip ${cur === t ? 'on' : ''}`} aria-pressed={cur === t} onClick={() => setView(t)}>{label}</button>)}
      {add && <button class="gr-chip add" onClick={() => setAdding(add)}>+ Créer {add === 'reading' ? 'un groupe de lecture' : 'un khatm partagé'}</button>}
    </div>
  );
  const sheet = adding && <AddSheet kind={adding} onMode={(m) => { setAdding(null); setMode(m); }} onClose={() => setAdding(null)} />;
  const body = tabs.length === 0 ? <>{ramadanBlock}{reading}</>
    : cur === 'rgroup' ? <GroupView slot="rgroup" />
    : cur === 'sgroup' ? <>{!hasReading && ramadanBlock}{shared}</>
    : <>{ramadanBlock}{reading}</>;
  return <>{chips}{body}{sheet}</>;
}

/** « + Créer un groupe de lecture / un khatm partagé » : feuille qui monte du bas, créer ou rejoindre. */
function AddSheet({ kind, onMode, onClose }: { kind: 'reading' | 'shared'; onMode: (m: Mode) => void; onClose: () => void }) {
  const s = useStore();
  const f = s.gender === 'f';
  const besides = kind === 'shared' ? 'votre groupe de lecture' : s.sgroup || s.sgroupRequest ? 'votre khatm partagé' : 'votre groupe du Ramadan';
  return createPortal(
    <BigSheet compact label="Ajouter un groupe" onClose={onClose}>
      <div class="cfs">
        <h3>{kind === 'reading' ? 'Groupe de lecture' : 'Khatm partagé'}</h3>
        <div class="cfs-tx"><p>{kind === 'reading'
          ? `${f ? 'Chacune' : 'Chacun'} lit tout le Coran, ensemble, au même rythme.`
          : `Les 30 juz répartis entre ${f ? 'vous et vos sœurs' : 'vous et vos frères'} : ${f ? 'chacune' : 'chacun'} lit les siens, et le groupe fait un khatm ensemble.`} En plus de {besides}.</p></div>
        <button class="btn teal" onClick={() => onMode({ form: 'create', purpose: 'reading', share: kind === 'shared' })}>Créer {kind === 'reading' ? 'un groupe de lecture' : 'un khatm partagé'}</button>
        <button class="ghost" onClick={() => onMode({ form: 'join', purpose: 'reading' })}>Rejoindre avec un code</button>
        <button class="cfs-no" onClick={onClose}>Annuler</button>
      </div>
    </BigSheet>,
    document.body,
  );
}

/** Pas encore de groupe de lecture : créer, rejoindre, ou groupe encadré. */
function ReadingHome({ onMode }: { onMode: (m: Mode) => void }) {
  const s = useStore();
  if (GROUPS_PAUSE_IN_RAMADAN && inRamadanMonth()) {
    return (
      <div class="card">
        <h3>Groupes de lecture</h3>
        <p>Pendant le Ramadan, seuls les groupes du Ramadan (29 jours) sont possibles. Les groupes de lecture sont en pause et reprennent après l'Aïd.</p>
        <p class="note">Vous pourrez créer ou rejoindre un groupe de lecture à partir du {formatDate(addDays(ramadanEnd(), 1))}, in shaa Allah.</p>
      </div>
    );
  }
  if (ramadanLimit(s)) return <LimitCard />;
  const f = s.gender === 'f';
  return (
    <>
      <div class="card gr-home">
        <div class="gr-avs" aria-hidden="true">{['#1F5C52', '#B8741F', '#7A5BA5', '#A8503F', '#3C7EA6'].map((c) => <span class="av" style={{ background: c }} />)}<span class="av more">+</span></div>
        <h2 class="gr-big">Lire le Coran à plusieurs</h2>
        <p class="note">Invitez vos proches avec un code. Groupe de {sectionWord(s.gender!)} : vous ne pouvez rejoindre que des groupes de {sectionWord(s.gender!)} ou des groupes encadrés.</p>
        <div class="gr-types">
          <div><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 5h7a3 3 0 0 1 3 3v12a2 2 0 0 0-2-2H2zM22 5h-7a3 3 0 0 0-3 3v12a2 2 0 0 1 2-2h8z" /></svg><span><b>{f ? 'Chacune' : 'Chacun'} lit tout le Coran</b><small>Même calendrier pour {f ? 'toutes' : 'tous'}, on voit l'avancée de {f ? 'chacune' : 'chacun'}.</small></span></div>
          <div><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></svg><span><b>On se partage les 30 juz</b><small>{f ? 'Chacune' : 'Chacun'} prend quelques juz : un khatm à plusieurs.</small></span></div>
        </div>
        <button class="dc-cta" onClick={() => onMode({ form: 'create', purpose: 'reading', share: s.sgroup || s.sgroupRequest ? false : undefined })}>Créer un groupe</button>
        <button class="dc-ghost gr-wide" onClick={() => onMode({ form: 'join', purpose: 'reading' })}>Rejoindre un groupe</button>
      </div>
      <div class="card guided-card">
        <h3>{f ? 'Vous êtes oustaza ?' : 'Vous êtes oustaz ?'}</h3>
        <p class="note">Un groupe pour vos auditeurs, sœurs et frères chacun dans sa section : vous suivez tout le monde. Jusqu'à {MAX_MEMBERS.guided} membres.</p>
        <button class="dc-ghost gr-wide" onClick={() => onMode({ form: 'guided', purpose: 'reading' })}>Créer un groupe encadré</button>
      </div>
    </>
  );
}

// ---- Créer ----

const DURATIONS = [30, 60, 90];
/** Khatm partagé : durées proposées une fois les juz répartis. */
const SHARE_DURATIONS: [number, string][] = [[3, '3 jours'], [7, '1 semaine'], [14, '2 semaines'], [30, '1 mois']];

function CreateForm({ kind, purpose, share: forced, onCancel, onCreated }: { kind: 'classic' | 'guided'; purpose: 'ramadan' | 'reading'; share?: boolean; onCancel: () => void; onCreated: (slot: GroupSlot) => void }) {
  const isR = purpose === 'ramadan';
  const s = useStore();
  const [name, setName] = useState('');
  /** Le choix « Chacun lit tout » / « On se partage le Coran » (groupes de lecture classiques). */
  const choose = !isR && kind === 'classic' && forced === undefined;
  const [share, setShare] = useState(forced ?? false);
  const [intent, setIntent] = useState('');
  const [days, setDays] = useState(60);
  const [other, setOther] = useState(false);
  const [start, setStart] = useState(addDays(todayISO(), 1));
  const [prog, setProg] = useState(BUILT_IN[0].id);
  const [busy, setBusy] = useState(false);
  const valid = name.trim().length > 0 && (isR || (days >= 1 && days <= 365 && (share || start >= todayISO())));
  const pickShare = (v: boolean) => { setShare(v); setOther(false); setDays(v ? 7 : 60); };
  const submit = async () => {
    setBusy(true);
    try {
      const info = await createGroup({ name, kind, purpose, days, start: share ? todayISO() : start, programmeId: prog, share, intent });
      onCreated(info.share ? 'sgroup' : info.purpose === 'ramadan' ? 'rgroup' : 'group'); // le formulaire se ferme : on arrive dans le groupe
    } catch (e) {
      console.error('Création du groupe', e);
      toast([RAMADAN_LIMIT_MSG, RAMADAN_CLOSED_MSG].includes((e as Error)?.message) ? (e as Error).message : failMsg(e, 'Créer un groupe', "Le groupe n'a pas pu être créé. Vérifiez la connexion et réessayez."));
    } finally { setBusy(false); }
  };
  const title = isR ? (kind === 'guided' ? 'Groupe du Ramadan encadré' : 'Créer un groupe du Ramadan') : kind === 'guided' ? 'Créer un groupe encadré' : forced ? 'Créer un khatm partagé' : 'Créer un groupe';
  return (
    <BackPage title={title} onBack={onCancel}>
    <div class="card">
      <p class="note">{kind === 'guided'
        ? `Vous en serez l'encadrant. Une section Sœurs et une section Frères : chaque auditeur est placé dans la sienne. ${MAX_MEMBERS.guided} membres au plus.`
        : `Vous en serez l'administrat${s.gender === 'f' ? 'rice' : 'eur'}. Groupe de ${sectionWord(s.gender!)}, ${MAX_MEMBERS.classic} membres au plus.`}{isR && ramadanLatePace() ? ' ' + ramadanLatePace() : ''}</p>
      <label class="field">Nom du groupe
        <input type="text" value={name} maxLength={40} placeholder={kind === 'guided' ? (isR ? 'Ex. Cours du samedi · Ramadan' : 'Ex. Cours du samedi') : (isR ? 'Ex. Famille Diallo · Ramadan' : 'Ex. Famille Diallo')} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
      </label>
      {choose && (
        <div class="field">Comment lire ensemble ?
          <button class={`opt-card ${!share ? 'on' : ''}`} onClick={() => pickShare(false)} disabled={!!s.group}>
            <span class="oc-ic">604</span><span><b>Chacun lit tout le Coran</b><small>{s.group ? 'Vous êtes déjà dans un groupe de lecture' : 'Même calendrier : chacun fait son khatm, et voit où en sont les autres'}</small></span>
          </button>
          <button class={`opt-card ${share ? 'on' : ''}`} onClick={() => pickShare(true)}>
            <span class="oc-ic">30</span><span><b>On se partage le Coran</b><small>Les 30 juz répartis entre les membres : un khatm à plusieurs</small></span>
          </button>
        </div>
      )}
      {share ? (<>
        <div class="field">Durée, une fois les juz répartis
          <div class="chips">
            {SHARE_DURATIONS.map(([d, t]) => <button class={`chip ${!other && days === d ? 'on' : ''}`} onClick={() => { setOther(false); setDays(d); }}>{t}</button>)}
            <button class={`chip ${other ? 'on' : ''}`} onClick={() => setOther(true)}>Autre…</button>
          </div>
          {other && <input type="number" min={1} max={365} value={days} aria-label="Nombre de jours" onInput={(e) => setDays(Math.round(Number((e.target as HTMLInputElement).value) || 0))} />}
        </div>
        <label class="field"><span>Intention <span class="opt-hint">(facultatif)</span></span>
          <input type="text" value={intent} maxLength={120} placeholder="Khatm pour…" onInput={(e) => setIntent((e.target as HTMLInputElement).value)} />
        </label>
        <p class="note">Chacun prend des juz dans l'ordre. Le khatm commence quand les 30 juz sont pris (ou quand vous le lancez), puis chacun a {days >= 1 ? `${days} jour${days > 1 ? 's' : ''}` : '…'} pour lire les siens. Un khatm partagé ne se quitte pas : c'est un engagement envers le groupe.</p>
      </>) : isR ? (
        <div class="card ramadan-info">
          <h3>Le khatm du {ramadanName()}</h3>
          <p class="note">{RAMADAN_KHATAM_DAYS} jours, du {formatDate(ramadanStart())} au {formatDate(addDays(ramadanStart(), RAMADAN_KHATAM_DAYS - 1))}, environ 21 pages par jour. Les dates suivent l'annonce de la lune. Chacun choisit son rythme (après le suhur, autour de l'iftar…).</p>
        </div>
      ) : (<>
      <div class="field">Durée du khatm
        <div class="chips">
          {DURATIONS.map((d) => <button class={`chip ${!other && days === d ? 'on' : ''}`} onClick={() => { setOther(false); setDays(d); }}>{d / 30} mois</button>)}
          <button class={`chip ${other ? 'on' : ''}`} onClick={() => setOther(true)}>Autre…</button>
        </div>
        {other && <input type="number" min={1} max={365} value={days} aria-label="Nombre de jours" onInput={(e) => setDays(Math.round(Number((e.target as HTMLInputElement).value) || 0))} />}
      </div>
      <label class="field">Date de début
        <input type="date" value={start} min={todayISO()} onInput={(e) => setStart((e.target as HTMLInputElement).value)} />
      </label>
      <div class="field">Votre rythme de lecture
        <div class="chips">{BUILT_IN.map((p) => <button class={`chip ${prog === p.id ? 'on' : ''}`} onClick={() => setProg(p.id)}>{p.name}</button>)}</div>
        <small class="note">Chaque membre choisira le sien en rejoignant le groupe.</small>
      </div>
      {days >= 1 && days <= 365 && <p class="note">{days} jours · {dayLabel(days)}. La durée ne pourra plus changer une fois le groupe créé.</p>}
      {days >= 1 && days <= 365 && start && groupCrossesRamadan(start, days) && (
        <p class="note ramadan-cross">🌙 Ce khatm croise le Ramadan (estimé du {formatDate(ramadanStart(), false)} au {formatDate(ramadanEnd(), false)}). Le groupe continue pendant le mois : {s.gender === 'm' ? 'ceux' : 'celles'} qui le souhaitent peuvent faire en plus le khatm du Ramadan, {s.gender === 'm' ? 'seuls' : 'seules'} ou en groupe du Ramadan.</p>
      )}
      </>)}
      {!isR && <p class="note gr-min">👥 <b>Il faut être au moins deux pour commencer.</b> Une fois le groupe créé, partagez son code à vos proches.</p>}
      {isR && <p class="note gr-min">👥 <b>Il faut être au moins deux pour commencer.</b> Le khatm du groupe démarre à l'arrivée de la 2e personne ; si elle arrive après le 1er jour, les nuits passées seront à rattraper.</p>}
      <button class="btn" disabled={!valid || busy} onClick={submit}>{busy ? 'Création…' : kind === 'guided' ? 'Créer le groupe encadré' : 'Créer le groupe'}</button>
    </div>
    </BackPage>
  );
}

/** Mon rythme dans le groupe de lecture : chacune le sien (18/12/2026). */
function MyRhythm() {
  const s = useStore();
  const g = s.group!;
  const [open, setOpen] = useState(false);
  const cur = programmeById(g.myProgramme ?? g.programmeId);
  const choose = (id: string) => { update((st) => st.group ? { group: { ...st.group, myProgramme: id } } : {}); setOpen(false); toast(`Votre rythme : ${programmeById(id).name}`); };
  return (
    <div class="card gr-rhythm">
      <div class="gr-rrow">
        <span><small>Mon rythme dans ce groupe</small><b>{cur.name}</b></span>
        <button class="ghost" onClick={() => setOpen(!open)}>{open ? 'Fermer' : 'Changer'}</button>
      </div>
      {!open && <p class="note">{cur.sessions.map((x) => x.label).join(' · ')}</p>}
      {open && <RhythmPick value={cur.id} onPick={choose} />}
    </div>
  );
}

function RhythmPick({ value, onPick }: { value: string | null; onPick: (id: string) => void }) {
  return (
    <div class="gr-rpick" role="radiogroup">
      {BUILT_IN.map((p) => (
        <button role="radio" aria-checked={value === p.id} class={value === p.id ? 'on' : ''} onClick={() => onPick(p.id)}>
          <b>{p.name}</b><small>{p.sessions.map((x) => x.label).join(' · ')}</small>
        </button>
      ))}
    </div>
  );
}

// ---- Rejoindre ----

function JoinForm({ onCancel, onSent }: { onCancel: () => void; onSent: (slot: GroupSlot) => void }) {
  const s = useStore();
  const [code, setCode] = useState(pendingCode);
  const [info, setInfo] = useState<GroupInfo | null>(null);
  const [state, setState] = useState<'idle' | 'search' | 'none' | 'error' | 'send'>('idle');
  const [prog, setProg] = useState(BUILT_IN[0].id);
  const search = async (c = code) => {
    setState('search'); setInfo(null);
    try {
      const g = await findGroup(c);
      setInfo(g); setState(g ? 'idle' : 'none');
    } catch { setState('error'); }
  };
  useEffect(() => { if (cleanCode(pendingCode).length === 6) void search(pendingCode); }, []);
  // Pendant l'envoi, la demande est déjà sur le téléphone : ne pas afficher « Vous avez déjà une demande » avant la page suivante.
  const block = info && state !== 'send' ? joinBlock(info, s.gender) : null;
  return (
    <BackPage title="Rejoindre un groupe" onBack={onCancel}>
    <div class="card">
      <label class="field">Code du groupe
        <input type="text" value={code} placeholder="Ex. K7M4QX" autocapitalize="characters" autocomplete="off" maxLength={8}
          onInput={(e) => setCode(cleanCode((e.target as HTMLInputElement).value))} />
      </label>
      <button class="btn teal" disabled={cleanCode(code).length !== 6 || state === 'search'} onClick={() => search()}>{state === 'search' ? 'Recherche…' : 'Chercher le groupe'}</button>
      {state === 'none' && <p class="note">Aucun groupe ne correspond à ce code. Vérifiez-le auprès de la personne qui vous l'a envoyé.</p>}
      {state === 'error' && <p class="note">Pas de connexion. Réessayez dans un instant.</p>}
      {info && (
        <div class="card join-preview">
          <h3>{info.name}</h3>
          <p>{kindLabel(info.kind, info.gender, info.adminName)} · {info.memberCount} membre{info.memberCount > 1 ? 's' : ''} sur {MAX_MEMBERS[info.kind]}</p>
          {info.share && info.intent && <p class="intent-line">Intention : {info.intent}</p>}
          <p class="note">{info.share
            ? `Khatm partagé : les 30 juz répartis entre les membres, ${info.days} jour${info.days > 1 ? 's' : ''} pour lire une fois les juz pris.${info.startedOn ? ' Déjà commencé.' : ''}`
            : info.purpose === 'ramadan'
            ? `Groupe du Ramadan · khatm du ${ramadanName()} : ${RAMADAN_KHATAM_DAYS} jours à partir du ${formatDate(ramadanStart())}, chacun à son rythme.${ramadanLatePace() ? ' ' + ramadanLatePace() : ''}`
            : `Khatm de ${info.days} jours, à partir du ${formatDate(info.start)}.`}</p>
          {block ? <p class="block-msg">{block}</p> : (
            <>
              {!info.share && info.purpose === 'reading' && (
                <div class="field">Votre rythme de lecture
                  <div class="chips">{BUILT_IN.map((p) => <button class={`chip ${prog === p.id ? 'on' : ''}`} onClick={() => setProg(p.id)}>{p.name}</button>)}</div>
                  <small class="note">Le vôtre, selon vos heures : chaque membre choisit le sien.</small>
                </div>
              )}
              <button class="btn" disabled={state === 'send'} onClick={async () => {
                setState('send');
                try { await requestJoin(info, !info.share && info.purpose === 'reading' ? prog : undefined); toast('Demande envoyée'); onSent(info.share ? 'sgroup' : info.purpose === 'ramadan' ? 'rgroup' : 'group'); } catch (e) { toast((e as Error).message || 'La demande n\'a pas pu être envoyée'); setState('idle'); }
              }}>{state === 'send' ? 'Un instant…' : 'Demander à rejoindre'}</button>
              <p class="note">{info.share
                ? "L'administrateur doit accepter votre demande. Vous prendrez ensuite vos juz, dans l'ordre. Un khatm partagé ne se quitte pas : c'est un engagement envers le groupe. Votre khatm personnel continue à côté."
                : info.purpose === 'ramadan'
                ? "L'administrateur doit accepter votre demande. En rejoignant ce groupe, vous faites le khatm du Ramadan avec lui (votre khatm personnel est en pause pendant le mois)."
                : "L'administrateur doit accepter votre demande. Vous ne pouvez être que dans un seul groupe de lecture à la fois ; votre khatm personnel continue à côté."}</p>
            </>
          )}
        </div>
      )}
    </div>
    </BackPage>
  );
}

/** L'admin change la date de début d'un groupe de lecture pas encore commencé (18/12/2026). */
function StartSheet({ start, days, onClose }: { start: string; days: number; onClose: () => void }) {
  const [d, setD] = useState(start);
  const [busy, setBusy] = useState(false);
  const ok = d >= todayISO() && d !== start;
  return createPortal(
    <BigSheet compact label="Date de début" onClose={onClose}>
      <div class="cfs">
        <h3>Date de début du groupe</h3>
        <div class="cfs-tx"><p>Possible tant que le groupe n'a pas commencé. La durée reste de {days} jours ; les membres seront prévenus.</p></div>
        <label class="field">Nouvelle date
          <input type="date" value={d} min={todayISO()} onInput={(e) => setD((e.target as HTMLInputElement).value)} />
        </label>
        {d >= todayISO() && <p class="note">Du {formatDate(d, false)} au {formatDate(groupEnd(d, days), false)}{GROUPS_PAUSE_IN_RAMADAN && groupCrossesRamadan(d, days) ? ', avec la pause du Ramadan' : ''}.</p>}
        <button class="btn teal" disabled={!ok || busy} onClick={async () => {
          setBusy(true);
          try { await changeGroupStart(d); toast('Date changée : les membres sont prévenus'); onClose(); }
          catch (e) { toast((e as Error).message === 'commencé' ? 'Le groupe a déjà commencé : la date ne peut plus changer.' : failMsg(e, 'Changer la date de début')); }
          finally { setBusy(false); }
        }}>{busy ? 'Un instant…' : 'Enregistrer la date'}</button>
        <button class="cfs-no" onClick={onClose}>Annuler</button>
      </div>
    </BigSheet>,
    document.body,
  );
}

function Pending({ slot }: { slot: GroupSlot }) {
  const s = useStore();
  const r = s[requestKey(slot)]!;
  return (
    <div class="card pending-card">
      <h3>Demande envoyée</h3>
      <p>Votre demande pour rejoindre « {r.name} » attend la réponse de l'administrateur. Vous serez prévenu{s.gender === 'f' ? 'e' : ''} dès qu'elle est acceptée.</p>
      <button class="ghost wide" onClick={async () => { await cancelRequest(slot); toast('Demande annulée'); }}>Annuler la demande</button>
    </div>
  );
}

// ---- Le groupe ----

/** Où en est un membre : à jour (aujourd'hui lu), aujourd'hui à lire, ou en retard. */
function status(done: number, day: number, N: number, ramadan = false, doneDays: number[] = []): { cls: string; label: string } {
  const today = Math.min(Math.max(day, 0), N);
  if (ramadan) {
    if (done >= N) return { cls: 'ok', label: 'Khatm terminé ✓' };
    // Nuits passées pas encore lues, et la nuit de ce soir.
    const missed = Array.from({ length: Math.max(today - 1, 0) }, (_, i) => i + 1).filter((d) => !doneDays.includes(d)).length;
    if (missed > 0) return { cls: 'late', label: `${missed} nuit${missed > 1 ? 's' : ''} à rattraper` };
    if (day > N || doneDays.includes(today)) return { cls: 'ok', label: day > N ? 'À jour' : `Nuit ${today} ✓` };
    return { cls: 'today', label: 'Ce soir' };
  }
  if (done >= today) return { cls: 'ok', label: 'À jour' };
  if (done >= today - 1) return { cls: 'today', label: "Aujourd'hui" };
  return { cls: 'late', label: `${today - 1 - done} j de retard` };
}

function GroupView({ slot }: { slot: GroupSlot }) {
  const s = useStore();
  const live = useLive(slot);
  const g = s[slot]!;
  const isR = g.purpose === 'ramadan';
  const N = isR ? RAMADAN_KHATAM_DAYS : g.khatam.days;
  const day = isR ? ramadanDay() : currentDay(s, 'group');
  /** Groupe du Ramadan : après le dernier jour du Ramadan, le groupe est terminé. */
  const ended = isR && todayISO() > ramadanEnd();
  const isAdmin = g.role === 'admin';
  const [tab, setTab] = useState<Gender>(g.section);
  const [menu, setMenu] = useState<Member | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [dating, setDating] = useState(false);
  // Au moins 2 pour commencer (21/12/2026) : seule le jour du début, le groupe attend la 2e personne.
  const waiting = !isR && slot === 'group' && groupWaiting(s);
  const alone = !isR && slot === 'group' && (g.memberCount ?? 2) < 2;
  const someone = g.kind === 'guided' ? 'un membre' : g.gender === 'm' ? 'un frère' : 'une sœur';

  const counted = live.stats.length;
  // Fuseaux horaires (29/12/2026) : chaque sœur est comparée à SA journée (une sœur au Canada n'est pas en retard
  // parce qu'il est déjà le lendemain à Paris). Sans fuseau connu : la journée de celle qui regarde.
  const tzOf = new Map(live.stats.map((x) => [x.uid, x.tz]));
  const dayFor = (uid: string) => {
    const tz = tzOf.get(uid);
    if (isR || waiting || typeof tz !== 'number') return day;
    return daysBetween(startFor(g.baseStart ?? g.khatam.start, g.startAt, tz), isoAtTz(Date.now(), tz)) + 1;
  };
  const upToDate = isR
    ? live.stats.filter((x) => (x.done ?? []).includes(Math.min(Math.max(day, 1), N))).length
    : live.stats.filter((x) => x.doneCount >= Math.min(Math.max(dayFor(x.uid), 0), N)).length;
  const shown = live.members
    .filter((m) => g.kind !== 'guided' || !isAdmin || m.section === tab)
    .sort((a, b) => (a.role === 'admin' ? -1 : b.role === 'admin' ? 1 : a.name.localeCompare(b.name)));
  const sectionCount = (x: Gender) => live.stats.filter((m) => m.section === x).length;

  const share = () => shareInvite(isR
    ? `Assalamou alaykoum ! Faisons notre khatm du Ramadan ensemble avec « ${g.name} » : le Coran en entier en ${N} nuits, à partir du ${formatDate(ramadanStart())}.`
    : `Assalamou alaykoum ! Je lance un khatm du Coran avec « ${g.name} » : ${N} jours, à partir du ${formatDate(g.khatam.start)}.`, g.code);

  const rWait = isR && slot === 'rgroup' && rgroupWaiting(s);
  const nextStep = ((!isR && alone) || rWait) && isAdmin && !ended;
  return (
    <>
      {!isR && isAdmin && !g.welcomed && <CreatedHero slot={slot} sub={`Khatm de ${N} jours · à partir du ${formatDate(g.khatam.start)}`} />}
      {nextStep && <NextStep slot={slot} code={g.code} onShare={share} note={rWait
        ? (day < 1
          ? `Le khatm du groupe commencera le ${formatDate(ramadanStart())} si ${someone} vous a rejoint d'ici là, sinon le jour de son arrivée : les nuits déjà passées seront alors à rattraper.`
          : `Le khatm du groupe commencera le jour où ${someone} vous rejoindra : les nuits déjà passées seront à rattraper. On peut rejoindre jusqu'à la 20e nuit.`)
        : waiting
        ? `Le groupe commencera le jour où ${someone} le rejoindra, pour ${N} jours.`
        : `Le groupe commencera le ${formatDate(g.khatam.start)} si quelqu'un vous a rejoint d'ici là, sinon le jour de son arrivée.`} />}
      {isR ? <RamadanHead slot={slot} day={day} N={N} ended={ended} upToDate={upToDate} counted={counted} finished={live.stats.filter((x) => x.doneCount >= N).length} isAdmin={isAdmin} /> : (
      <div class="card group-head gr-hero">
        <div class="gr-hrow">
          <h2 class="gr-big">{waiting ? 'En attente' : day === 0 ? 'Demain, bismillah' : day < 1 ? `Dans ${1 - day} jours` : day > N ? 'Période finie' : <>Jour {day} <span>sur {N}</span></>}</h2>
          {isAdmin && <span class="pill">{g.kind === 'guided' ? 'Vous encadrez' : 'Admin'}</span>}
        </div>
        {waiting && !nextStep ? <p class="note gr-wait">Il faut être au moins deux pour commencer. Le groupe commencera le jour où {someone} le rejoindra, pour {N} jours. Invitez vos proches avec le code ci-dessous.</p>
          : <p class="note">{kindLabel(g.kind, g.gender, g.adminName)} · {day < 1 ? `commence le ${formatDate(g.khatam.start, false)}` : `jusqu'au ${formatDate(endDate(g.khatam), false)}`}</p>}
        {alone && !waiting && !nextStep && day < 1 && <p class="note gr-wait">Il faut être au moins deux pour commencer : si personne n'a rejoint le groupe d'ici là, il attendra {someone}.</p>}
        {isAdmin && !isR && !g.share && day < 1 && <button class="ghost wide gr-start" onClick={() => setDating(true)}>Changer la date de début</button>}
        {dating && <StartSheet start={g.khatam.start} days={N} onClose={() => setDating(false)} />}
        {counted > 0 && day >= 1 && !waiting && <>
          <div class="gr-segs" aria-hidden="true">{live.stats.map((x) => <i class={x.doneCount >= Math.min(Math.max(dayFor(x.uid), 0), N) ? 'on' : ''} />)}</div>
          <p class="gr-segl"><b>{upToDate} sur {counted}</b> {upToDate > 1 ? 'sont' : 'est'} à jour aujourd'hui</p>
        </>}
        {!isR && groupPaused(s) && <p class="note">En pause pendant le Ramadan pour tout le groupe : pendant le mois, seuls les groupes du Ramadan (29 jours) sont possibles. Reprise le {formatDate(addDays(ramadanEnd(), 1))}.</p>}
        {!isR && !groupPaused(s) && ramadanVisible() && todayISO() < ramadanStart() && groupCrossesRamadan(g.khatam.start, g.khatam.days) && (
          <p class="note ramadan-cross">🌙 Le Ramadan commence vers le {formatDate(ramadanStart())}, selon l'annonce de la lune. Le groupe continue pendant le mois : si vous le souhaitez, faites en plus votre khatm du Ramadan, {s.gender === 'm' ? 'seul' : 'seule'} ou en groupe.</p>
        )}
        {!live.online && <p class="note">Hors connexion : la liste se mettra à jour au retour du réseau.</p>}
      </div>)}

      {!isR && slot === 'group' && !groupPaused(s) && !waiting && <div class="gr-mine"><TrackCard id="group" openReader={openPlain} onNewKhatam={() => {}} onGroup={() => {}} /></div>}
      {!isR && slot === 'group' && !ended && <MyRhythm />}

      {isAdmin && live.requests.length > 0 && (
        <div class="card requests-card">
          <h3>{live.requests.length} demande{live.requests.length > 1 ? 's' : ''} pour rejoindre</h3>
          {live.requests.map((r) => (
            <div class="mem" key={r.uid}>
              <span class="av" style={{ background: colorOf(r.uid) }}>{r.name.slice(0, 1).toUpperCase()}</span>
              <span><b>{r.name}</b>{g.kind === 'guided' && <small>{r.gender === 'f' ? 'Section Sœurs' : 'Section Frères'}</small>}</span>
              <span class="req-actions">
                <button class="ghost" onClick={async () => { try { await acceptRequest(slot, r.uid, r); toast(`${r.name} a rejoint le groupe`); } catch (e) { toast((e as Error)?.message === 'complet' ? 'Le groupe est complet.' : failMsg(e, 'Accepter une demande', 'Le groupe est complet ou la connexion manque.')); } }}>Accepter</button>
                <button class="ghost danger" onClick={async () => { await refuseRequest(slot, r.uid); toast('Demande refusée'); }}>Refuser</button>
              </span>
            </div>
          ))}
        </div>
      )}


      {g.kind === 'guided' && isAdmin && (
        <div class="seg section-tabs" role="tablist">
          <button aria-pressed={tab === 'f'} onClick={() => setTab('f')}>Sœurs · {sectionCount('f')}</button>
          <button aria-pressed={tab === 'm'} onClick={() => setTab('m')}>Frères · {sectionCount('m')}</button>
        </div>
      )}
      <div class="card members">
        <p class="pg-lab">{g.kind === 'guided' && !isAdmin ? `Section ${g.section === 'f' ? 'Sœurs' : 'Frères'}` : 'Le groupe'} · {shown.length} membre{shown.length > 1 ? 's' : ''}</p>
        {shown.length === 0 && <p class="note">{live.online ? 'Personne pour le moment. Partagez le code pour inviter.' : 'Chargement…'}</p>}
        {shown.map((m) => {
          const st = rWait ? { cls: 'today', label: 'Attend une 2e personne' } : status(m.done?.length ?? 0, waiting ? 0 : dayFor(m.uid), N, isR, m.done ?? []);
          const nd = m.done?.length ?? 0;
          const me = m.uid === live.me;
          return (
            <button class="mem" key={m.uid} disabled={!isAdmin || me} onClick={() => setMenu(m)}>
              <span class="av" style={{ background: colorOf(m.uid) }}>{m.name.slice(0, 1).toUpperCase()}</span>
              <span>
                <b>{m.name}{me ? ' (vous)' : ''}{m.role === 'admin' ? (g.kind === 'guided' ? ' · encadrant' : ' · admin') : ''}</b>
                {isR
                  ? <small>{rWait ? 'Le groupe n\'a pas encore commencé' : day < 1 ? `Prêt${m.gender === 'f' ? 'e' : ''} pour le 1er jour` : `${nd}/${N} nuits lues`}</small>
                  : <small>{nd} jour{nd > 1 ? 's' : ''} lu{nd > 1 ? 's' : ''}</small>}
                {!isR && <span class="mb"><i style={{ width: `${(nd / N) * 100}%` }} /></span>}
              </span>
              {isR && day >= 1 && <span class="mem-moon"><Moon k={Math.min(nd / N, 1)} size={26} /></span>}
              {day >= 1 && !ended && <span class={`pill ${st.cls}`}>{st.label}</span>}
            </button>
          );
        })}
      </div>

      {!ended && !nextStep && <div class="card invite-card">
        <p class="pg-lab">Inviter</p>
        <InviteCode code={g.code} onShare={share} />
        <p class="note">{isAdmin ? 'Vous recevrez une demande à accepter pour chaque personne.' : "L'administrateur accepte chaque nouvelle personne."} {g.kind === 'guided' ? `${MAX_MEMBERS.guided} membres au plus.` : `Groupe de ${sectionWord(g.gender ?? 'f')}, ${MAX_MEMBERS.classic} membres au plus.`}</p>
      </div>}

      {!ended && <button class="link stop-link" onClick={() => setLeaving(true)}>Quitter le groupe</button>}
      {leaving && !ended && (
        <ConfirmSheet title={`Quitter « ${g.name} » ?`} confirm="Quitter le groupe" danger onClose={() => setLeaving(false)} onConfirm={async () => {
          try { await leaveGroup(slot, live.members.map((m) => ({ uid: m.uid, name: m.name, joinedOn: m.joinedOn }))); setLeaving(false); toast('Vous avez quitté le groupe'); }
          catch (e) { toast(failMsg(e, 'Quitter le groupe')); }
        }}>
          <p>{isR ? 'Vous continuerez votre khatm du Ramadan seul, sans le groupe.' : 'Votre progression dans ce groupe sera perdue.'}{isAdmin ? (live.members.length > 1 ? ' Le groupe sera confié au membre arrivé le plus tôt.' : ' Vous êtes seul : le groupe sera supprimé.') : ''}</p>
        </ConfirmSheet>
      )}

      {menu && (
        <ConfirmSheet title={`Retirer ${menu.name} du groupe ?`} confirm="Retirer du groupe" danger onClose={() => setMenu(null)} onConfirm={async () => {
          const m = menu;
          try { await removeMember(slot, m.uid); setMenu(null); toast(`${m.name} ne fait plus partie du groupe`); } catch (e) { toast(failMsg(e, 'Retirer un membre')); }
        }}>
          <p>{menu.done?.length ?? 0} jours lus sur {N} · dans le groupe depuis le {formatDate(menu.joinedOn, false)}.</p>
          <p>{menu.name} recevra une notification. Son khatm personnel n'est pas touché.</p>
        </ConfirmSheet>
      )}
    </>
  );
}

/**
 * Haut de l'onglet Groupe juste après la création (21/12/2026, maquette https://claude.ai/artifact/1qaRW1tQasUAuEUvgVpCF2,
 * C + haut de A) : médaille, « Votre groupe est prêt », nom. Affiché jusqu'à ce qu'on quitte l'onglet ou qu'on invite.
 */
export function CreatedHero({ slot, sub }: { slot: GroupSlot; sub: string }) {
  const s = useStore();
  const g = s[slot]!;
  useEffect(() => () => markWelcomed(slot), []);
  return (
    <div class="gr-made">
      <span class="gr-medal" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span>
      <small>Votre groupe est prêt</small>
      <h2>{g.name}</h2>
      <p>{sub}</p>
    </div>
  );
}
const markWelcomed = (slot: GroupSlot) => update((st) => { const cur = st[slot]; return cur && !cur.welcomed ? { [slot]: { ...cur, welcomed: true } } : {}; });

/** « Prochaine étape » : tant que l'admin est seule, inviter une première personne (au moins deux pour commencer). */
export function NextStep({ slot, code, onShare, note }: { slot: GroupSlot; code: string; onShare: () => void; note: string }) {
  const s = useStore();
  const g = s[slot]!;
  const who = g.kind === 'guided' ? 'une première personne' : g.gender === 'm' ? 'un premier frère' : 'une première sœur';
  return (
    <div class="card gr-next">
      <p class="pg-lab">Prochaine étape</p>
      <div class="gr-nrow">
        <span class="gr-pair" aria-hidden="true"><i style={{ background: colorOf(getStateUid(g)) }}>{(s.name || '?').slice(0, 1).toUpperCase()}</i><i class="q">?</i></span>
        <span><b>Invitez {who}</b><small>Il faut être au moins deux pour commencer</small></span>
      </div>
      <div class="gr-ncode">{code}</div>
      <button class="btn teal gr-nshare" onClick={() => { markWelcomed(slot); onShare(); }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v13M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></svg>
        Inviter mes proches
      </button>
      <p class="note">{note} Cette carte disparaît dès la première arrivée.</p>
    </div>
  );
}
const getStateUid = (g: { adminUid?: string; id: string }) => g.adminUid ?? g.id;

/** Code d'invitation en grand, avec le bouton de partage à côté (17/12/2026). */
export function InviteCode({ code, onShare }: { code: string; onShare: () => void }) {
  return (
    <div class="gr-inv">
      <div class="code">{code}</div>
      <button class="gr-share" aria-label="Partager l'invitation" onClick={onShare}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v13M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" /></svg>
      </button>
    </div>
  );
}

/** Limite de 2 groupes pendant le Ramadan atteinte : pas de création ni d'adhésion. */
function LimitCard({ ramadan }: { ramadan?: boolean }) {
  const g = useStore().gender;
  return (
    <div class="card gr-limit">
      <h3>{ramadan ? 'Groupes du Ramadan' : 'Groupes de lecture'}</h3>
      <p>{RAMADAN_LIMIT_MSG}</p>
      {ramadan && <p class="note">Vous pouvez faire votre khatm du Ramadan seul{g === 'f' ? 'e' : ''}, depuis l'onglet Aujourd'hui.</p>}
    </div>
  );
}

// ---- Groupes du Ramadan ----

/** Onglet Groupe avant d'avoir un groupe, au lancement (seulement des groupes du Ramadan). */
function RamadanIntro({ onMode }: { onMode: (m: Mode) => void }) {
  const s = useStore();
  const n = daysToRamadan();
  if (!ramadanGroupsOpen()) {
    const after = todayISO() > ramadanEnd();
    return (
      <>
        <div class="card night-card">
          <span class="nc-moon"><Moon k={0.15} size={40} /></span>
          <h3>{after ? 'Les groupes du Ramadan sont terminés' : 'Les groupes du Ramadan ouvrent bientôt'}</h3>
          {after
            ? <p>Qu'Allah accepte la lecture de chacun. Les groupes du prochain Ramadan ouvriront {RAMADAN_GROUPS_DAYS_BEFORE} jours avant le mois, in shaa Allah.</p>
            : <p>Faites votre khatm du Ramadan <b>seul{s.gender === 'f' ? 'e' : ''} ou en groupe</b>. À partir du <b>{formatDate(addDays(ramadanStart(), -RAMADAN_GROUPS_DAYS_BEFORE))}</b> in shaa Allah, vous pourrez créer un groupe du Ramadan ou rejoindre celui de vos proches{s.group ? ' (votre groupe de lecture continue en même temps)' : ''}.</p>}
          {!after && n > 1 && <p class="note">{ramadanName()} commence dans {n} jours, selon l'annonce de la lune.</p>}
        </div>
      </>
    );
  }
  const started = daysToRamadan() <= 0;
  return (
    <>
      <div class="card night-card">
        <span class="nc-moon"><Moon k={started ? Math.min(ramadanDay() / RAMADAN_KHATAM_DAYS, 1) : 0.08} size={40} /></span>
        <h3>{started ? `${ramadanName()} : le khatm se fait aussi ensemble` : n === 1 ? `${ramadanName()} commence demain, in shaa Allah` : `${ramadanName()} commence dans ${n} jours`}</h3>
        <p>Faites votre khatm du Ramadan seul{s.gender === 'f' ? 'e' : ''} ou en groupe : chacun lit le Coran en entier en {RAMADAN_KHATAM_DAYS} nuits, et vous vous encouragez. Groupe de {sectionWord(s.gender!)}.{s.group ? ' Votre groupe de lecture continue en même temps.' : ''}</p>
        {ramadanLatePace() && <p class="note">{ramadanLatePace()} On peut créer ou rejoindre un groupe du Ramadan jusqu'à la 20e nuit.</p>}
        <button class="rw-btn wide" onClick={() => onMode({ form: 'create', purpose: 'ramadan' })}>Créer un groupe du Ramadan</button>
        <button class="nc-ghost" onClick={() => onMode({ form: 'join', purpose: 'ramadan' })}>Rejoindre un groupe du Ramadan</button>
        <button class="nc-ghost" onClick={() => onMode({ form: 'guided', purpose: 'ramadan' })}>{s.gender === 'f' ? 'Oustaza' : 'Oustaz'} : créer un groupe encadré</button>
      </div>
    </>
  );
}

/** En-tête d'un groupe du Ramadan : compte à rebours, nuit en cours, puis fin commune à l'Aïd. */
function RamadanHead({ slot, day, N, ended, upToDate, counted, finished, isAdmin }: {
  slot: GroupSlot; day: number; N: number; ended: boolean; upToDate: number; counted: number; finished: number; isAdmin: boolean;
}) {
  const s = useStore();
  const g = s[slot]!;
  const night = Math.min(day, N);
  if (ended) return <RamadanGroupEnd slot={slot} finished={finished} counted={counted} />;
  return (
    <div class="card night-card group-head">
      <div class="row">
        <h3>{g.name}</h3>
        {isAdmin && <span class="pill nc-pill">{g.kind === 'guided' ? 'Vous encadrez' : 'Admin'}</span>}
      </div>
      <p class="note">{kindLabel(g.kind, g.gender, g.adminName)} · khatm du {ramadanName()}</p>
      {day < 1 ? (
        <div class="nc-count">
          <Moon k={0} size={44} />
          <b>{day === 0 ? 'Demain' : `Dans ${1 - day} jours`}</b>
          <p>Le khatm commence le {formatDate(ramadanStart())}, in shaa Allah. L'accueil du Ramadan s'ouvrira au 1er jour pour préparer votre rythme.</p>
        </div>
      ) : rgroupWaiting(s) && slot === 'rgroup' ? (
        <div class="nc-night">
          <span><b>En attente</b>
            <small>Le khatm du groupe commence dès qu'une 2e personne le rejoint. Nous sommes à la nuit {night}.</small>
          </span>
          <Moon k={0} size={44} />
        </div>
      ) : (
        <div class="nc-night">
          <span><b>{day > N ? 'Rattrapage' : `Nuit ${night}`}</b>
            <small>{day > N ? `Jusqu'au ${formatDate(ramadanEnd())}, dernier jour du Ramadan` : `${upToDate} sur ${counted} ${upToDate > 1 ? 'ont' : 'a'} déjà lu la nuit ${night}${upToDate === counted && counted > 1 ? '. Machallah !' : ''}`}</small>
          </span>
          <Moon k={night / N} size={44} />
        </div>
      )}
    </div>
  );
}

/** Fin commune à l'Aïd : le nombre de khatms terminés, une lune par membre, et la carte à partager. */
function RamadanGroupEnd({ slot, finished, counted }: { slot: GroupSlot; finished: number; counted: number }) {
  const s = useStore();
  const live = useLive(slot);
  const g = s[slot]!;
  const [img, setImg] = useState<string | null>(null);
  const shareCard = async () => {
    const blob = await drawGroupCard(g.name, finished, counted);
    const file = new File([blob], 'khatm-ramadan-groupe.png', { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
    } catch { return; }
    setImg(URL.createObjectURL(blob));
  };
  const close = () => {
    update((st) => ({
      [slot]: null,
      history: [{ id: `groupe-${g.id}`, name: `Groupe · ${g.name}`, kind: 'group' as const, start: ramadanStart(), days: RAMADAN_KHATAM_DAYS,
        doneDays: st.ramadanEnded?.doneDays ?? 0, end: ramadanEnd(), status: 'done' as const }, ...st.history.filter((h) => h.id !== `groupe-${g.id}`)],
    }));
  };
  return (
    <div class="card night-card group-end">
      <Moon k={1} size={64} />
      <b class="ge-title">{finished > 0 ? 'Machallah' : `${ramadanName()} est terminé`}</b>
      <p>{finished > 0
        ? <>Le groupe « {g.name} » a terminé : <b>{finished} khatm{finished > 1 ? 's' : ''} sur {counted}</b>. Qu'Allah accepte la lecture de chacun.</>
        : <>Le groupe « {g.name} » a lu ensemble pendant ce Ramadan. Qu'Allah accepte la lecture de chacun.</>}</p>
      <div class="ge-moons">{live.stats.map((x) => <Moon k={Math.min(x.doneCount / RAMADAN_KHATAM_DAYS, 1)} size={26} />)}</div>
      {finished > 0 && <button class="rw-btn wide" onClick={shareCard}>Partager la carte du groupe</button>}
      {img && <><img class="ge-img" src={img} alt="Carte du groupe" /><p class="note">Appui long sur l'image pour l'enregistrer.</p></>}
      <button class="nc-ghost" onClick={close}>Fermer le groupe</button>
      <p class="note">Le groupe sera gardé dans l'historique. Les nuits non lues ne sont plus à rattraper.</p>
    </div>
  );
}

/** Carte carrée à partager : le nom du groupe, le Ramadan, le nombre de khatms terminés. */
async function drawGroupCard(name: string, finished: number, total: number): Promise<Blob> {
  const W = 1080, cv = document.createElement('canvas');
  cv.width = W; cv.height = W;
  const ctx = cv.getContext('2d')!;
  try { await Promise.all(['700 64px "Bricolage Grotesque"', '96px Amiri', '28px "Atkinson Hyperlegible"'].map((f) => document.fonts.load(f))); } catch { /* polices de secours */ }
  const bg = ctx.createRadialGradient(W / 2, 250, 40, W / 2, 400, 900);
  bg.addColorStop(0, '#17403A'); bg.addColorStop(1, '#071513');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, W);
  for (let i = 0; i < 120; i++) {
    ctx.globalAlpha = 0.25 + Math.random() * 0.6; ctx.fillStyle = '#F7F0E1';
    ctx.beginPath(); ctx.arc(Math.random() * W, Math.random() * W * 0.5, Math.random() * 2.2 + 0.6, 0, 6.28); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Une pleine lune par khatm terminé (jusqu'à 15), les autres en croissant.
  const n = Math.min(total, 15), r = n > 8 ? 26 : 36, gap = r * 2.6, x0 = W / 2 - ((n - 1) * gap) / 2;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * gap, y = 300;
    ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.28); ctx.fill();
    ctx.fillStyle = '#F6DDB0'; ctx.beginPath();
    if (i < finished) ctx.arc(x, y, r, 0, 6.28); else { ctx.arc(x, y, r, -Math.PI / 2, Math.PI / 2); ctx.ellipse(x, y, r * 0.5, r, 0, Math.PI / 2, -Math.PI / 2, true); }
    ctx.fill();
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#E9B45F'; ctx.font = '96px Amiri, serif'; ctx.direction = 'rtl';
  ctx.fillText('ما شاء الله', W / 2, 520);
  ctx.direction = 'ltr';
  ctx.fillStyle = '#F7F0E1'; ctx.font = '700 60px "Bricolage Grotesque", sans-serif';
  ctx.fillText(`« ${name.length > 26 ? name.slice(0, 25) + '…' : name} »`, W / 2, 650);
  ctx.font = '700 48px "Bricolage Grotesque", sans-serif';
  ctx.fillText(`a terminé le khatm du ${ramadanName()}`, W / 2, 730);
  ctx.fillStyle = '#E9B45F'; ctx.font = '700 44px "Bricolage Grotesque", sans-serif';
  ctx.fillText(`${finished} khatm${finished > 1 ? 's' : ''} sur ${total}`, W / 2, 820);
  ctx.fillStyle = 'rgba(247,240,225,.45)'; ctx.font = '700 24px "Atkinson Hyperlegible", sans-serif';
  ctx.fillText(APP_NAME.toUpperCase().split('').join(' '), W / 2, 1010);
  return new Promise((ok) => cv.toBlob((b) => ok(b!), 'image/png'));
}

/** Ouverture festive quand on crée ou rejoint un groupe : ciel étoilé, lune, pluie d'étoiles. */
function GroupWelcome({ slot }: { slot: GroupSlot }) {
  const s = useStore();
  const g = s[slot]!;
  const isR = g.purpose === 'ramadan';
  const isS = !!g.share;
  const [burst, setBurst] = useState(false);
  const creator = g.role === 'admin';
  const done = () => { setBurst(true); window.setTimeout(() => update((st) => { const cur = st[slot]; return cur ? { [slot]: { ...cur, welcomed: true } } : {}; }), 1400); };
  const invite = () => shareInvite(isS
    ? `Assalamou alaykoum ! Partageons-nous le Coran avec « ${g.name} » : chacun prend quelques juz, et on fait un khatm ensemble.${g.share?.intent ? ` Intention : ${g.share.intent}.` : ''}`
    : `Assalamou alaykoum ! Faisons notre khatm ${isR ? 'du Ramadan ' : ''}ensemble avec « ${g.name} ».`, g.code);
  return (
    <div class="rw gw" role="dialog" aria-label={`Bienvenue dans ${g.name}`}>
      <Stars />
      {burst && <StarBurst />}
      <div class="gw-in">
        <div class="gw-moon"><Moon k={isR ? Math.max(0.08, Math.min(ramadanDay() / RAMADAN_KHATAM_DAYS, 1)) : 1} size={96} /></div>
        <p class="gw-kicker">{creator ? 'Votre groupe est prêt' : 'Vous avez rejoint le groupe'}</p>
        <h2 class="rw-greet">« {g.name} »</h2>
        <p class="gw-text">{isS
          ? `Un khatm partagé : les 30 juz répartis entre vous. Chacun prend les siens, dans l'ordre, puis ${g.khatam.days} jour${g.khatam.days > 1 ? 's' : ''} pour les lire.`
          : isR
          ? `Ensemble pour le khatm du ${ramadanName()} : le Coran en entier en ${RAMADAN_KHATAM_DAYS} nuits, à partir du ${formatDate(ramadanStart())}, chacun à son rythme.`
          : `Ensemble pour un khatm de ${g.khatam.days} jours, à partir du ${formatDate(g.khatam.start)}.`}</p>
        {creator && (
          <div class="gw-code"><small>Code du groupe</small><b>{g.code}</b></div>
        )}
        {creator && <button class="rw-btn wide" onClick={invite}>Inviter mes proches</button>}
        <button class={creator ? 'gw-ghost' : 'rw-btn wide'} onClick={done}>Bismillah</button>
      </div>
    </div>
  );
}
