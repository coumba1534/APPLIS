import { ConfirmSheet } from './ConfirmSheet';
import { useEffect, useState } from 'preact/hooks';
import type { Choice } from './NewKhatam';
import { loadArabic, loadFrench } from '../data/quran';
import { isAllah, isRabb } from '../data/divine';
import { timeFor } from '../device';
import { groupPaused, groupWaiting, rgroupWaiting } from '../store';
import { prolongKhatam, endKhatamHere, manualPause, resumePausedKhatam, resumeAbs } from '../store';
import { daysBetween, rewindTo } from '../store';
import { useStore, update, currentDay, setDayDone, checkSessions, uncheckSession, setCatchPlan, startTrial, todayISO, formatDate, endDate, getTrack, isPaused, pauseEnd, ramadanActive, activeTrackId, addDays, UPTO_KEY } from '../store';
import type { State, TrackId, CatchPlan } from '../store';
import type { Session } from '../data/programmes';
import { ramadanEnd, ramadanStart, useConfig } from '../config';
import { programmeOf, sessionsFor } from '../data/programmes';
import { planActive, planGoal, planSteps, planDayOfStep, MAX_SPREAD } from '../data/catchup';
import { portion, portionPages, juzTitle, arabicName, pagesLabel, dayLabel, pageSpan, isPageStart, refShort, pn, wholeJuz } from '../data/khatam';
import type { Plan } from '../data/khatam';
import { TOTAL_PAGES, TOTAL_VERSES, juzOf, SURAHS, absOf, posOf, pageOf, pageFirstVerse, pagesBetween, refText } from '../data/quran';
import { toast, useSwipeClose } from '../ui';
import { InstallCard } from './InstallCard';
import { RecoverKhatam } from './Recover';
import { RamadanBanner } from './RamadanBanner';
import { Moon } from './RamadanArt';
import { GenderCard } from './Profile';
import { AccountCard } from './Account';
import { NotifCard } from './NotifCard';
import { useLive } from '../group';
import { sharedFacts, Alerts } from './Shared';
import { progressIn, juzKey, groupKey, readFollowing, wantGroupView } from '../follow';
import { juzVerses } from '../data/quran';
import { inRamadanMonth } from '../group';

/** Sur la carte du Ramadan : où en est le groupe ce soir. */
function RamadanGroupLine({ day }: { day: number }) {
  const s = useStore();
  const live = useLive('rgroup');
  const n = live.stats.length;
  const read = live.stats.filter((x) => (x.done ?? []).includes(day)).length;
  return <div class="rm-group">{s.rgroup!.name}{n > 0 ? ` · ${read} sur ${n} ${read > 1 ? 'ont' : 'a'} lu ce soir` : ''}</div>;
}

/**
 * Jours d'affilée : jours du calendrier, à la suite, où la part du jour a été entièrement lue le jour même
 * (jusqu'à aujourd'hui, ou hier si la part d'aujourd'hui n'est pas encore finie). Les rattrapages ne comptent pas.
 */
export function streak(s: State, _id: TrackId | null = activeTrackId(s)) {
  const days = new Set(s.readDays ?? []);
  let d = days.has(todayISO()) ? todayISO() : addDays(todayISO(), -1);
  let n = 0;
  while (days.has(d)) { n++; d = addDays(d, -1); }
  return n;
}

export function pagesRead(s: State, id: TrackId, day: number) {
  const t = getTrack(s, id);
  if (!t) return 0;
  const N = t.khatam.days;
  let pages = 0;
  void day;
  for (const d of t.done) { const [a, b] = portion(t.khatam, d); if (b >= a) pages += portionPages(a, b); }
  // Séances cochées de tous les jours pas encore entièrement lus (retard compris), puis l'arrêt au milieu
  // d'une séance (« Je me suis arrêtée à… ») : sinon le total ne correspondait pas à la page de reprise.
  const prog = programmeOf(s, id);
  const upTo = t.sessions[UPTO_KEY]?.[0] ?? null;
  let first = true;
  for (let d = 1; d <= N; d++) {
    if (t.done.includes(d)) continue;
    const checked = new Set(t.sessions[d] ?? []);
    for (const x of sessionsFor(prog, portion(t.khatam, d))) {
      if (checked.has(x.index)) { pages += x.pages; continue; }
      if (first && upTo !== null && upTo >= x.a && upTo < x.b) pages += pagesBetween(x.a, upTo);
      first = false;
    }
  }
  return Math.min(Math.round(pages), TOTAL_PAGES);
}

/** Nom d'un jour pour les messages : « juz 9 » ou « jour 9 ». */
function dayName(N: number | Plan, d: number) {
  const t = juzTitle(...portion(N, d));
  return t ? t.toLowerCase() : `jour ${d}`;
}

/** « juz 5 → 6 » ou « juz 5 » pour une portion. */
const juzSpan = (a: number, b: number) => { const x = juzOf(a), y = juzOf(b); return x === y ? `juz ${x}` : `juz ${x} → ${y}`; };

const cap = (t: string) => t[0].toUpperCase() + t.slice(1);

const pagesRange = (a: number, b: number) => { const [x, y] = pageSpan(a, b); return x === y ? `p. ${x}` : `p. ${x}–${y}`; };

export type Props = { openReader: (abs?: number) => void; onNewKhatam: (choice?: Choice) => void; onGroup: () => void };
/** Une séance de la file de lecture. */
type Item = { day: number; s: Session; ok: boolean; total: number };

export function Today(props: Props) {
  const s = useStore();
  useConfig();
  const r = s.ramadan;
  const rDay = currentDay(s, 'ramadan');
  const paused = isPaused(s);
  return (
    <>
      <GenderCard />
      <AccountCard />
      <NotifCard />
      {s.khatamEnded && <KhatamEnded onNewKhatam={props.onNewKhatam} />}
      {s.ramadanEnded && (
        <div class="card ramadan-end">
          <h3>{s.ramadanEnded.finished ? `${s.ramadanEnded.name} : khatm terminé` : `${s.ramadanEnded.name} est terminé`}</h3>
          <p>{s.ramadanEnded.finished
            ? "Machallah, vous avez lu le Coran en entier pendant ce Ramadan. Qu'Allah l'accepte de vous."
            : `Vous avez lu ${s.ramadanEnded.doneDays} jour${s.ramadanEnded.doneDays > 1 ? 's' : ''} sur ${s.ramadanEnded.days}. Vous n'avez pas pu terminer ce khatm du Ramadan : qu'Allah vous permette de le compléter l'année prochaine.`}</p>
          {s.khatam && !s.khatam.finishedOn && <p class="note">Votre khatm personnel reprend là où vous l'aviez laissé.</p>}
          <button class="ghost" style="justify-self:start" onClick={() => update({ ramadanEnded: null })}>Fermer</button>
        </div>
      )}
      <RamadanBanner />
      {r && rDay < 1 && (
        <div class="card ramadan-soon">
          <h3>🌙 {r.khatam.name} · J − {1 - rDay}</h3>
          <p>Vous avez rejoint le khatm du Ramadan : le Coran en 29 jours, à partir du {formatDate(r.khatam.start)}, selon l'annonce de la lune.</p>
          {s.khatam && !s.khatam.finishedOn && <p class="note">Votre khatm personnel continue jusque-là, puis il sera en pause pendant le Ramadan.</p>}
        </div>
      )}
      {r && ramadanActive(s) && <TrackCard id="ramadan" {...props} />}
      {paused && manualPause(s) ? <PausedCard {...props} /> : paused ? (
        <div class="card">
          <h3>{s.khatam!.name} · en pause</h3>
          <p>Votre khatm personnel est en pause pendant le Ramadan. Il reprendra le {formatDate(addDays(pauseEnd(s)!, 1))}, là où vous l'avez laissé.</p>
        </div>
      ) : (
        <TrackCard id="personal" {...props} />
      )}
      {s.group && (groupPaused(s) ? (
        <div class="card">
          <h3>{s.group.name} · en pause</h3>
          <p>Le khatm du groupe est en pause pendant le Ramadan, pour tout le groupe. Il reprendra le {formatDate(addDays(ramadanEnd(), 1))}.</p>
        </div>
      ) : <GroupToday onGroup={props.onGroup} />)}
      {s.rgroup && rgroupWaiting(s) && !s.ramadan && (
        <button class="card today-shared ts-go" onClick={() => { wantGroupView('rgroup'); props.onGroup(); }}>
          <div class="row"><span class="ts-lab">Groupe du Ramadan</span><span class="pill">{s.rgroup.name}</span></div>
          <div class="ts-main"><div><b>Le groupe attend {s.rgroup.kind === 'guided' ? 'une 2e personne' : s.rgroup.gender === 'm' ? 'un 2e frère' : 'une 2e sœur'}</b><small>Votre khatm du Ramadan commencera à son arrivée : invitez vos proches</small></div><span class="ts-chev" aria-hidden="true">›</span></div>
        </button>
      )}
      {s.sgroup?.share && <SharedToday {...props} />}
      <InstallCard />
    </>
  );
}

export function TrackCard({ id, openReader, onNewKhatam, onGroup }: Props & { id: TrackId }) {
  const s = useStore();
  const t = getTrack(s, id);
  const k = t?.khatam ?? null;
  const isRamadan = id === 'ramadan';
  const isGroup = id === 'group';
  /** Fenêtre « Je me suis arrêtée à… » ouverte ; toutes les séances de la file affichées. */
  const [reading, setReading] = useState(false);
  const [showAll, setShowAll] = useState(false);
  /** Carte de rattrapage : repliée une fois le choix fait (11/12/2026) ; null = selon le choix enregistré. */
  const [catchOpen, setCatchOpen] = useState<boolean | null>(null);
  /** Khatm déjà en cours ailleurs : la fenêtre s'ouvre seule, avec un mot d'explication. */
  const [welcome, setWelcome] = useState(false);
  useEffect(() => {
    if (s.askUpTo && id === 'personal' && k) { update({ askUpTo: false }); setWelcome(true); setReading(true); }
  }, [s.askUpTo, id, !!k]);

  // ---- Pas de khatam en cours : accueil pour en commencer un (khatm terminé, terminé ici ou arrêté) ----
  if (!k) {
    if (isRamadan || isGroup) return null;
    return <NoKhatam openReader={openReader} onNewKhatam={onNewKhatam} onGroup={onGroup} />;
  }

  const N = k.days;
  const day = currentDay(s, id);
  const tDone = t!.done, tSessions = t!.sessions;
  const finished = !!k.finishedOn || tDone.length >= N;

  // ---- Avant le début ----
  if (day < 1 && !isGroup && k.kind !== 'ramadan') {
    // Khatm personnel qui commence plus tard (« Je commence : Demain / Une autre date », 28/12/2026).
    const when = day === 0 ? 'demain' : `dans ${1 - day} jours`;
    const [a] = portion(k, 1);
    return (
      <div class="dc dc-wait">
        <span class="dc-wait-k">{k.name}</span>
        <b class="dc-wait-t">Votre khatm commence {when}, bismillah</b>
        <p>Jour 1 le {formatDate(k.start)} · fin prévue le {formatDate(endDate(k))}</p>
        <p class="dc-wait-s">Première lecture : {refText(a)} · page {pageOf(a)}</p>
        <p>En attendant, vous pouvez lire librement dans l'onglet Lire. Les rappels commenceront le premier jour.</p>
        <button class="dc-ghost" onClick={() => { startTrial(); toast("C'est parti : jour 1 aujourd'hui"); }}>Commencer dès aujourd'hui</button>
      </div>
    );
  }
  if (day < 1) {
    return (
      <>
        <div class="today">
          <span class="small">{isGroup ? `Groupe · ${k.name}` : k.name}</span>
          <span class="juz">J − {1 - day}</span>
          <p style="margin:0">
            {k.kind === 'ramadan'
              ? <>Le khatm commence le {formatDate(k.start)}, in shaa Allah. La date sera ajustée selon l'annonce de la lune.</>
              : isGroup ? <>Le khatm du groupe commence le {formatDate(k.start)} et se termine le {formatDate(endDate(k))}, in shaa Allah.</>
              : <>Votre khatm commence le {formatDate(k.start)} et se termine le {formatDate(endDate(k))}.</>}
          </p>
          <p class="small" style="margin:0">{N} jours · {dayLabel(N)}</p>
          {!isGroup && <button class="btn" onClick={() => { startTrial(); toast("C'est parti : jour 1 aujourd'hui"); }}>Commencer dès aujourd'hui</button>}
        </div>
        {!isGroup && <p class="note">Vous pourrez revenir à la date prévue dans l'onglet Programme.</p>}
      </>
    );
  }

  // ---- Khatam terminé ----
  if (finished && !isRamadan && !isGroup) return <NoKhatam openReader={openReader} onNewKhatam={onNewKhatam} onGroup={onGroup} />;
  if (finished) {
    return (
      <>
        <div class="card">
          <h3>{isRamadan ? 'Khatm du Ramadan terminé, machallah ✓' : isGroup ? 'Khatm du groupe terminé, machallah ✓' : 'Khatm terminé, machallah ✓'}</h3>
          <p>{k.name} · {N} jours{k.finishedOn ? `, terminé le ${formatDate(k.finishedOn)}` : ''}. Qu'Allah l'accepte de vous.</p>
          {!isRamadan && !isGroup && <button class="btn teal" onClick={() => onNewKhatam()}>Commencer un nouveau khatm</button>}
        </div>
        {!isRamadan && !isGroup && <button class="link" onClick={() => openReader()}>Relire le Coran</button>}
      </>
    );
  }

  const prog = programmeOf(s, id);
  const over = day > N;
  const cur = Math.min(day, N);
  const [a, b] = portion(k, cur);
  const total = portionPages(a, b);
  const whole = wholeJuz(a, b);
  const showRange = !whole;

  // ---- La file de lecture, toujours dans l'ordre du mushaf ----
  // Les jours en retard (non lus, avant aujourd'hui), puis la part d'aujourd'hui. Seule la prochaine séance se coche.
  const upTo = tSessions[UPTO_KEY]?.[0] ?? null;
  const missed = Array.from({ length: over ? N : cur - 1 }, (_, i) => i + 1).filter((d) => !tDone.includes(d));
  const shownDays = over ? missed : [...missed, cur];
  const queue: Item[] = [];
  for (const d of shownDays) {
    const ss = sessionsFor(prog, portion(k, d));
    const checked = new Set(tSessions[d] ?? []);
    for (const x of ss) queue.push({ day: d, s: x, ok: tDone.includes(d) || checked.has(x.index), total: ss.length });
  }
  const pointer = queue.findIndex((q) => !q.ok);
  const next = pointer >= 0 ? queue[pointer] : null;
  /** Début de la lecture à reprendre : là où l'on s'est arrêté dans la prochaine séance. */
  const nextFrom = next ? (upTo !== null && upTo >= next.s.a && upTo < next.s.b ? upTo + 1 : next.s.a) : null;
  const lastOk = pointer === -1 ? queue.length - 1 : pointer - 1;

  // Rattrapage étalé sur 2 à 4 jours (11/12/2026) : objectif du jour = dernière séance à lire aujourd'hui.
  const raw = t!.catchPlan as Partial<CatchPlan> | null;
  const plan = missed.length > 0 && raw && planActive(raw as CatchPlan, todayISO()) ? raw as CatchPlan : null;
  const goal = plan ? planGoal(k, prog, plan, todayISO()) : null;
  const goalIdx = goal ? queue.findIndex((q) => q.day === goal.day && q.s.index === goal.s.index) : queue.length - 1;
  const goalAt = goalIdx >= 0 ? goalIdx : queue.length - 1;
  /** Pour les séances prévues plus tard : « demain », « après-demain », « dans 3 jours ». */
  const laterLabel = (() => {
    if (!plan) return () => '';
    const { steps, total } = planSteps(k, prog, plan);
    const today = daysBetween(plan.since, todayISO()) + 1;
    return (q: Item) => {
      const st = steps.find((x) => x.day === q.day && x.s.index === q.s.index);
      const j = st ? planDayOfStep(st, total, plan.days) - today : 1;
      return j <= 1 ? ' · demain' : j === 2 ? ' · après-demain' : ` · dans ${j} jours`;
    };
  })();
  // Choix proposés : aujourd'hui, ou sur 2 à 4 jours (au plus retard + 1 jours, jamais après la fin du khatm).
  const left = pointer >= 0 ? queue.slice(pointer) : [];
  const maxSpread = over ? 1 : Math.min(MAX_SPREAD, missed.length + 1, N - cur + 1);
  const spreadOptions = Array.from({ length: Math.max(0, maxSpread - 1) }, (_, i) => i + 2).map((n) => {
    let pages = left.reduce((x, y) => x + y.s.pages, 0);
    for (let d = cur + 1; d <= cur + n - 1; d++) pages += sessionsFor(prog, portion(k, d)).reduce((x, y) => x + y.pages, 0);
    return { n, perDay: pages / n };
  });
  const pagesOf = (items: { pages: number }[]) => items.reduce((x, y) => x + y.pages, 0);

  const onCheck = (q: Item) => {
    const completesDay = queue.filter((x) => x.day === q.day && !x.ok).length === 1;
    checkSessions([{ day: q.day, index: q.s.index, total: q.total }], null, id);
    const isToday = q.day === cur && !over;
    toast(completesDay ? `Machallah ! ${cap(dayName(k, q.day))} ${isToday ? 'terminé' : 'rattrapé'}` : 'Séance validée, machallah !');
  };
  const onUncheck = (q: Item) => { uncheckSession(q.day, q.s.index, q.total, id); toast('Séance décochée'); };
  /** « J'ai tout lu » : toutes les séances de la file jusqu'à l'objectif du jour. */
  const allUntilGoal = () => queue.slice(Math.max(pointer, 0), goalAt + 1).filter((q) => !q.ok).map((q) => ({ day: q.day, index: q.s.index, total: q.total }));

  // Groupe de lecture : suivi de la lecture dans la part à lire (18/12/2026), séparé du khatm personnel.
  const follow = isGroup && s.group && next && nextFrom !== null && queue[goalAt] ? (() => {
    const from = nextFrom, to = Math.max(queue[goalAt].s.b, from), key = groupKey(s.group!.id);
    return { key, from, to, p: progressIn(key, from, to) };
  })() : null;
  // Séances regroupées par jour, dans l'ordre.
  const groups: { day: number; items: { q: Item; i: number }[] }[] = [];
  queue.forEach((q, i) => {
    const g = groups[groups.length - 1];
    if (g && g.day === q.day) g.items.push({ q, i }); else groups.push({ day: q.day, items: [{ q, i }] });
  });
  const LIMIT = 6;
  let shownCount = 0;

  const sessionList = (
    <ul class="sessions">
      {groups.map((g) => {
        if (!showAll && shownCount >= LIMIT) return null;
        const late = g.day !== cur || over;
        return (
          <>
            {(missed.length > 0 || over) && <li class="qday"><b>{late ? `Jour ${g.day} · en retard` : `Jour ${g.day} · aujourd'hui`}</b><small>{pagesRange(...portion(k, g.day))}</small></li>}
            {g.items.map(({ q, i }) => {
              if (!showAll && shownCount >= LIMIT) return null;
              shownCount++;
              const isNext = i === pointer;
              const canUndo = q.ok && i === lastOk;
              const locked = !q.ok && !isNext;
              const from = isNext && nextFrom !== null ? nextFrom : q.s.a;
              const exact = isPageStart(from) && isPageStart(q.s.b + 1);
              const beyond = plan && i > goalAt;
              return (
                <li key={`${q.day}-${q.s.index}`}>
                  <label class={`sess ${q.ok ? 'ok' : ''} ${locked ? 'locked' : ''} ${isNext ? 'next' : ''}`}>
                    <input type="checkbox" checked={q.ok} disabled={locked || (q.ok && !canUndo)}
                      onChange={() => (q.ok ? onUncheck(q) : onCheck(q))} />
                    <div>
                      <b>{q.s.label}{beyond ? laterLabel(q) : ''}</b>
                      <small>{isNext && from !== q.s.a ? `reprendre ${pagesRange(from, q.s.b)} · ` : `${q.s.detail ? `${q.s.detail} · ` : ''}${pagesLabel(q.s.pages)} · ${pagesRange(q.s.a, q.s.b)}`}{locked ? ' · à la suite' : ''}</small>
                      {!exact && !locked && <small>{refShort(from)} → {refShort(q.s.b)}</small>}
                    </div>
                    {locked && <span class="lock" aria-hidden="true">🔒</span>}
                  </label>
                  {isNext && <button class="ghost read-btn" onClick={() => openReader(from)}>Lire</button>}
                </li>
              );
            })}
          </>
        );
      })}
      {!showAll && queue.length > LIMIT && <li><button class="link" onClick={() => setShowAll(true)}>Voir les {queue.length - LIMIT} séances suivantes</button></li>}
    </ul>
  );

  // Nouvelle carte du jour (17/12/2026, maquette https://claude.ai/artifact/7XLs7JgfHvaiLMDDfNKj1c) :
  // les séances sur un chemin ; en retard, seule la journée de la prochaine séance est ouverte, la suite est repliée.
  const firstDay = next ? next.day : null;
  const shownItems = showAll || firstDay === null ? groups : groups.filter((g) => g.day === firstDay);
  const hiddenCount = showAll || firstDay === null ? 0 : queue.filter((q) => q.day !== firstDay && !q.ok).length;
  const lastHidden = groups[groups.length - 1]?.day;
  const path = (
    <div class="dc-path">
      {shownItems.map((g) => (
        <>
          {(missed.length > 0 || over) && (showAll || g.day !== cur) && <div class="dc-qday"><b>{g.day !== cur || over ? `Jour ${g.day} · en retard` : `Jour ${g.day} · aujourd'hui`}</b><span>{pagesRange(...portion(k, g.day))}</span></div>}
          <ul class="dc-list">
            {g.items.map(({ q, i }) => {
              const isNext = i === pointer;
              const canUndo = q.ok && i === lastOk;
              const locked = !q.ok && !isNext;
              const from = isNext && nextFrom !== null ? nextFrom : q.s.a;
              const exact = isPageStart(from) && isPageStart(q.s.b + 1);
              const beyond = plan && i > goalAt;
              return (
                <li key={`${q.day}-${q.s.index}`}>
                  <label class={`dc-ses ${q.ok ? 'ok' : ''} ${locked ? 'locked' : ''} ${isNext ? 'next' : ''}`}>
                    <input type="checkbox" checked={q.ok} disabled={locked || (q.ok && !canUndo)} aria-label={`${q.s.label}, jour ${q.day}`}
                      onChange={() => (q.ok ? onUncheck(q) : onCheck(q))} />
                    <span class="dc-tx">
                      <b>{q.s.label}{beyond ? laterLabel(q) : ''}</b>
                      <small>{isNext && from !== q.s.a ? `reprendre ${pagesRange(from, q.s.b)}` : `${exact ? pagesLabel(q.s.pages) : `${refShort(from)} → ${refShort(q.s.b)}`} · ${pagesRange(q.s.a, q.s.b)}`}</small>
                    </span>
                    {locked && <svg class="dc-lock" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>}
                    <span class="dc-time">{timeFor(prog.id, q.s.index, q.s.defaultTime).replace(/^0/, '')}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        </>
      ))}
      {hiddenCount > 0 && <button class="dc-more" onClick={() => setShowAll(true)}><span>{hiddenCount} séance{hiddenCount > 1 ? 's' : ''} à la suite · jusqu'au jour {lastHidden}</span><span aria-hidden="true">▾</span></button>}
      {showAll && missed.length > 0 && <button class="dc-more" onClick={() => setShowAll(false)}><span>Replier</span><span aria-hidden="true">▴</span></button>}
    </div>
  );

  // Khatm personnel arrivé à son terme sans être fini : prolonger ou terminer ici (10/12/2026).
  if (over && !isRamadan && !isGroup && next && nextFrom !== null) return <EndCard from={nextFrom} />;

  const todayDone = !over && tDone.includes(cur);
  /** « Je me suis arrêtée à… » (accordé selon le profil). */
  const stopLabel = `Je me suis arrêté${s.gender === 'f' ? 'e' : s.gender === 'm' ? '' : '(e)'} à…`;
  const behind = missed.length;
  /** « Rattraper aujourd'hui » choisi aujourd'hui (le choix par défaut n'a pas d'enregistrement propre). */
  const choiceKey = `khatm-rattrapage-${id}`;
  let pickedToday = false;
  try { pickedToday = localStorage.getItem(choiceKey) === todayISO(); } catch { /* stockage indisponible */ }
  const catchFolded = catchOpen === null ? !!plan || pickedToday : !catchOpen;
  const picked = () => { try { localStorage.setItem(choiceKey, todayISO()); } catch { /* stockage indisponible */ } setCatchOpen(false); };

  return (
    <>
      {behind > 0 && (
        <div class={`catchup on ${!over && catchFolded ? 'folded' : ''}`}>
          {!over && catchFolded ? (
            <button class="catch-sum" onClick={() => setCatchOpen(true)} aria-expanded="false">
              <span>
                <b>{isRamadan && s.rgroup ? `Votre khatm en groupe a ${behind} nuit${behind > 1 ? 's' : ''} de retard` : `Vous avez ${behind} jour${behind > 1 ? 's' : ''} de retard`}</b>
                <small>{plan && goal
                  ? `Rattrapage sur ${plan.days} jours · jour ${daysBetween(plan.since, todayISO()) + 1} sur ${plan.days} · aujourd'hui jusqu'à la page ${goal.s.pageTo}`
                  : `Rattrapage aujourd'hui · reprise page ${next ? pageSpan(nextFrom!, next.s.b)[0] : ''}`}</small>
              </span>
              <span class="catch-edit">Modifier</span>
            </button>
          ) : (<>
          <b class="dc-late-t">{over ? `${behind} jour${behind > 1 ? 's' : ''} encore à lire` : isRamadan && s.rgroup ? `Votre khatm en groupe a ${behind} nuit${behind > 1 ? 's' : ''} de retard` : `${behind} jour${behind > 1 ? 's' : ''} de retard`}</b>
          <p>{isRamadan && s.rgroup && s.ramadan && s.ramadan.joinedOn > k.start && !over
            ? `Le groupe « ${s.rgroup.name} » a commencé en cours de mois : les nuits déjà passées sont à rattraper d'ici le ${formatDate(ramadanEnd())}. Votre lecture reprend ${next ? pagesRange(nextFrom!, next.s.b).replace(/–.*/, '') : ''}, à la suite.`
            : isRamadan && s.ramadan && s.ramadan.joinedOn > k.start && !over
            ? `Vous avez rejoint le khatm en cours de route. Votre lecture reprend ${next ? pagesRange(nextFrom!, next.s.b).replace(/–.*/, '') : ''}, à la suite, jusqu'au ${formatDate(ramadanEnd())}.`
            : `Pas de souci : on reprend ${next ? `page ${pageSpan(nextFrom!, next.s.b)[0]}` : ''}, là où vous vous êtes arrêté${s.gender === 'f' ? 'e' : ''}. On lit toujours à la suite.`}</p>
          {!over && (
            <>
              <div class="dc-seg" role="radiogroup" aria-label="Rattrapage">
                <button role="radio" aria-checked={!plan} onClick={() => { setCatchPlan(null, id); picked(); }}>Aujourd'hui</button>
                {spreadOptions.map(({ n }) => (
                  <button key={n} role="radio" aria-checked={plan?.days === n} onClick={() => {
                    if (plan?.days === n) { setCatchOpen(false); return; }
                    setCatchPlan({ mode: 'spread', since: todayISO(), days: n, from: nextFrom ?? a, endDay: cur + n - 1 }, id);
                    picked();
                    toast(`Rattrapage sur ${n} jours : à jour ${n === 2 ? 'demain soir' : `le ${formatDate(addDays(todayISO(), n - 1))}`}, in shaa Allah`);
                  }}>Sur {n} jours</button>
                ))}
              </div>
              <p class="dc-res">{!plan
                ? `${pagesLabel(pagesOf(left.map((q) => q.s)))} aujourd'hui, à la suite`
                : goal ? `Jour ${daysBetween(plan.since, todayISO()) + 1} sur ${plan.days} · aujourd'hui jusqu'à la page ${goal.s.pageTo}` : ''}
                {plan && spreadOptions.find((o) => o.n === plan.days) ? ` · ≈ ${pn(spreadOptions.find((o) => o.n === plan.days)!.perDay)} pages par jour` : ''}</p>
              {catchOpen && <button class="dc-link" onClick={() => setCatchOpen(false)}>Fermer</button>}
            </>
          )}
          </>)}
        </div>
      )}

      {over ? (
        <div class="card">
          <h3>{isRamadan ? `${k.name} · dernier jour pour rattraper` : isGroup ? `${k.name} · la période est terminée` : 'La période est terminée'}</h3>
          <p>{tDone.length} jour{tDone.length > 1 ? 's' : ''} lu{tDone.length > 1 ? 's' : ''} sur {N}. {isRamadan
            ? `Vous pouvez terminer jusqu'au ${formatDate(ramadanEnd())}, dernier jour du Ramadan, toujours à la suite.`
            : isGroup ? 'Vous pouvez encore terminer, toujours à la suite.' : 'Vous pouvez encore terminer, toujours à la suite, ou commencer un nouveau khatm.'}</p>
          {sessionList}
          <div class="links"><button class="link" onClick={() => setReading(true)}>{stopLabel}</button></div>
          {!isRamadan && !isGroup && <button class="btn teal" onClick={() => onNewKhatam()}>Commencer un nouveau khatm</button>}
        </div>
      ) : (
        !isRamadan ? (todayDone && !next ? <DoneCard k={k} cur={cur} a={a} b={b} isGroup={isGroup} openReader={openReader} onUndo={() => setDayDone(cur, false, id)} stopLabel={stopLabel} onStop={() => setReading(true)} /> : (
        <div class={`dc ${isGroup ? 'group' : ''}`}>
          <div class="dc-top">
            <span class="dc-lab">{isGroup ? 'Ma part du jour' : `Jour ${cur} sur ${N}`}</span>
            <Ring pct={Math.round((pagesRead(s, id, day) / TOTAL_PAGES) * 100)} />
          </div>
          <div class="dc-sura">
            <div><h3>{juzTitle(a, b) ?? SURAHS[posOf(a).s - 1][1]}</h3><small>{whole ? '' : `${juzSpan(a, b).replace('juz', 'Juz')} · `}{pagesRange(a, b)} · {pagesLabel(total)}</small></div>
            <span class="dc-ar" lang="ar">{arabicName(a, b)}</span>
          </div>
          {plan && <p class="dc-goal">{daysBetween(plan.since, todayISO()) + 1 === plan.days
            ? `Rattrapage sur ${plan.days} jours · dernier jour : ce soir, vous serez à jour`
            : `Rattrapage sur ${plan.days} jours · jour ${daysBetween(plan.since, todayISO()) + 1} sur ${plan.days} · aujourd'hui jusqu'à la page ${queue[goalAt].s.pageTo}`}</p>}
          {follow && follow.p.mark !== null && follow.p.mark > follow.from && <>
            <div class="mj-bar dc-fbar" aria-hidden="true"><i style={{ width: `${follow.p.pct}%` }} /></div>
            <p class="dc-fl">Arrêtée page {pageOf(follow.p.mark)} · <b>encore {pagesLabel(Math.max(1, Math.round(pagesBetween(follow.p.mark, follow.to))))}</b></p>
          </>}
          {path}
          {next && nextFrom !== null && (
            <button class="dc-cta" onClick={() => (follow ? readFollowing(follow.key, follow.from, follow.to, 'Groupe') : openReader(nextFrom))}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5zM12 6.5v13" /></svg>
              {follow && follow.p.mark !== null && follow.p.mark > follow.from ? <>Reprendre <small>· page {pageOf(follow.p.mark)}</small></> : <>Lire <small>· page {pageOf(nextFrom)}</small></>}
            </button>
          )}
          {next && (
            <div class="dc-duo">
              <button class="dc-ghost" onClick={() => {
                const items = allUntilGoal();
                checkSessions(items, null, id);
                toast(behind > 0 && !plan ? 'Machallah ! Vous êtes à jour' : 'Machallah ! Lecture du jour terminée');
              }}>{behind > 0 ? (plan && plan.since === todayISO() ? "J'ai lu l'objectif" : 'Je suis à jour') : 'Jour terminé'}</button>
              <button class="dc-ghost" onClick={() => setReading(true)}>{stopLabel}</button>
            </div>
          )}
          {s.bookmark && <button class="dc-link" onClick={() => openReader()}>Reprendre au marque-page</button>}
        </div>
        )) : (
        <div class={`today ${isRamadan ? 'ramadan' : ''} ${isGroup ? 'group' : ''}`}>
            {isGroup && <span class="track-name">Groupe · {k.name}</span>}
            {isRamadan && (
              <div class="rm-head">
                <span class="track-name">{k.name} · {tDone.length}/29 nuits lues</span>
                <span class="rm-moon" title={`${tDone.length} jours lus sur 29`}><Moon k={tDone.length / 29} size={54} /></span>
              </div>
            )}
            {isRamadan && s.rgroup && <RamadanGroupLine day={cur} />}
            <div class="row"><span class="small">Jour {cur} sur {N}</span><span class="small">{pagesRange(a, b)}</span></div>
            <div class="row"><span class="juz">{juzTitle(a, b) ?? `Jour ${cur}`}</span><span class="ar">{arabicName(a, b)}</span></div>
            {showRange && <span class="small">{juzSpan(a, b)} · de {refShort(a)} à {refShort(b)} · {pagesLabel(total)}</span>}
            {plan && <span class="small goal">{daysBetween(plan.since, todayISO()) + 1 === plan.days
              ? `Rattrapage sur ${plan.days} jours · dernier jour : ce soir, vous serez à jour`
              : `Rattrapage sur ${plan.days} jours · jour ${daysBetween(plan.since, todayISO()) + 1} sur ${plan.days} · objectif aujourd'hui : jusqu'à p. ${queue[goalAt].s.pageTo}`}</span>}
            {sessionList}
            {next ? (
              <button class="btn" onClick={() => {
                const items = allUntilGoal();
                checkSessions(items, null, id);
                toast(behind > 0 && !plan ? 'Machallah ! Vous êtes à jour' : 'Machallah ! Lecture du jour terminée');
              }}>{behind > 0 ? (plan && plan.since === todayISO() ? "J'ai lu l'objectif du jour" : "J'ai tout lu, je suis à jour") : 'Jour terminé'}</button>
            ) : todayDone && (
              <button class="btn soft" onClick={() => { setDayDone(cur, false, id); }}>Annuler « jour terminé »</button>
            )}
            {isRamadan && s.ramadan?.niyya && <div class="rm-niyya">{s.ramadan.niyya}</div>}
            <div class="links">
              <button class="link" onClick={() => setReading(true)}>{stopLabel}</button>
              {!next && <button class="link" onClick={() => openReader(a)}>Relire la portion du jour</button>}
              {s.bookmark && <button class="link" onClick={() => openReader()}>Reprendre au marque-page</button>}
            </div>
          </div>
        )
      )}

      {reading && (
        <ReadUpTo title={welcome ? `Où vous êtes-vous arrêté${s.gender === 'f' ? 'e' : ''} ?` : stopLabel}
          intro={welcome ? `Indiquez la dernière page ou le dernier verset lu dans votre mushaf. Tout ce qui précède sera coché, et votre lecture reprendra juste après.` : undefined}
          min={portion(k, 1)[0]}
          from={next ? nextFrom! : Math.min(queue.length ? queue[queue.length - 1].s.b + 1 : b + 1, TOTAL_VERSES + 1)}
          to={next ? queue[queue.length - 1].s.b : Math.min(queue.length ? queue[queue.length - 1].s.b : b, TOTAL_VERSES)}
          onClose={() => { setReading(false); setWelcome(false); }} onSave={(abs) => {
          const here = next ? nextFrom! : (queue.length ? queue[queue.length - 1].s.b : b) + 1;
          if (abs < here - 1) {
            // En arrière (18/12/2026) : tout ce qui suit redevient à lire.
            rewindTo(abs, (d) => sessionsFor(prog, portion(k, d)), id);
            const resumeAt = Math.min(abs + 1, TOTAL_VERSES);
            update({ readerAbs: resumeAt, readerTarget: s.reader.layout === 'page' ? { mode: 'page', page: pageOf(resumeAt) } : { mode: 'juz', juz: juzOf(resumeAt) } });
            setReading(false); setWelcome(false);
            toast(`Corrigé : votre lecture reprend page ${pageOf(resumeAt)}`);
            return;
          }
          const items: { day: number; index: number; total: number }[] = [];
          let partial: number | null = null;
          for (const q of queue.slice(pointer)) {
            if (q.ok) continue;
            if (q.s.b <= abs) items.push({ day: q.day, index: q.s.index, total: q.total });
            else { if (abs >= q.s.a) partial = abs; break; }
          }
          checkSessions(items, partial, id);
          // L'onglet Lire reprendra juste après l'endroit indiqué.
          const resumeAt = Math.min(abs + 1, TOTAL_VERSES);
          update({ readerAbs: resumeAt, readerTarget: s.reader.layout === 'page' ? { mode: 'page', page: pageOf(resumeAt) } : { mode: 'juz', juz: juzOf(resumeAt) } });
          setReading(false); setWelcome(false);
          toast('Enregistré : la suite reprendra au bon endroit');
        }} />
      )}

      {!isGroup && <div class="dc-stats">
        <div class="dc-nums">
          {k.prolonged ? <div><b>{cur}/{N}</b><small>jours · prolongé</small></div> : <div><b>{tDone.length}/{N}</b><small>jours lus</small></div>}
          <div><b>{pagesRead(s, id, day)}</b><small>pages sur {TOTAL_PAGES}</small></div>
          <div><b>{streak(s, id)}</b><small>{streak(s, id) > 1 ? 'jours' : 'jour'} d'affilée</small></div>
        </div>
        <div class="dc-bar"><i style={`width:${Math.min(100, (pagesRead(s, id, day) / TOTAL_PAGES) * 100)}%`} /></div>
        <div class="dc-barl"><span>Al-Fatiha</span><span>An-Nas</span></div>
      </div>}
      {id === 'personal' && <DailyVerse openReader={openReader} />}
    </>
  );
}

/** Petit anneau : part du Coran déjà lue dans ce khatm. */
function Ring({ pct }: { pct: number }) {
  const C = 2 * Math.PI * 18;
  return (
    <span class="dc-ring" role="img" aria-label={`${pct} % du Coran lu`}>
      <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="18" fill="none" stroke="var(--dc-track)" stroke-width="4" />
        <circle cx="22" cy="22" r="18" fill="none" stroke="var(--teal)" stroke-width="4" stroke-linecap="round" stroke-dasharray={C} stroke-dashoffset={C * (1 - Math.min(100, pct) / 100)} />
      </svg>
      <b>{pct}%</b>
    </span>
  );
}

/** Part du jour lue : carte verte et or, « Machallah », un verset (13:28, lu dans les fichiers), la part de demain. */
function DoneCard({ k, cur, a, b, isGroup, openReader, onUndo, stopLabel, onStop }: { k: Plan & { days: number; name: string }; cur: number; a: number; b: number; isGroup: boolean; openReader: Props['openReader']; onUndo: () => void; stopLabel: string; onStop: () => void }) {
  const s = useStore();
  const [v, setV] = useState<{ ar: string; fr: string } | null>(null);
  useEffect(() => { Promise.all([loadArabic('ar-hafs'), loadFrench()]).then(([ar, fr]) => setV({ ar: ar[12][27], fr: fr[12][27] })).catch(() => {}); }, []);
  const tomorrow = cur < k.days ? portion(k, cur + 1) : null;
  return (
    <div class="dc dc-done">
      {Array.from({ length: 14 }, (_, i) => <i class="dc-spark" style={`left:${(i * 37) % 92 + 4}%;top:${(i * 53) % 88 + 6}%;animation-delay:${((i % 7) * 0.45).toFixed(2)}s`} />)}
      <span class="dc-lab">{isGroup ? `Groupe · ${k.name}` : `Jour ${cur} sur ${k.days}`}</span>
      <span class="dc-medal" aria-hidden="true">
        <svg viewBox="0 0 58 58"><g fill="#D9B26A"><rect x="13" y="13" width="32" height="32" rx="4" /><rect x="13" y="13" width="32" height="32" rx="4" transform="rotate(45 29 29)" /></g><circle cx="29" cy="29" r="16" fill="#F3ECDF" /></svg>
        <i />
      </span>
      <h3>Machallah{s.name ? `, ${s.name}` : ''} !</h3>
      <p>{isGroup ? 'Votre part du jour avec le groupe est lue' : 'Votre part du jour est lue'} : {SURAHS[posOf(a).s - 1][1]}, {pagesRange(a, b).replace('p. ', 'p. ')}.</p>
      {v && (
        <div class="dc-verse">
          <p class="ar" lang="ar" dir="rtl">{v.ar.split(' ').map((w) => <>{isAllah(w) || isRabb(w) ? <span class="d">{w}</span> : w}{' '}</>)}</p>
          <p class="fr">{v.fr}</p>
          <span class="ref">Ar-Ra'd 13:28</span>
        </div>
      )}
      {tomorrow && <span class="dc-tom">Demain · {pagesRange(tomorrow[0], tomorrow[1])}</span>}
      <button class="dc-ghost light" onClick={() => openReader(Math.min(b + 1, TOTAL_VERSES))}>Continuer à lire</button>
      <button class="dc-link light" onClick={onUndo}>Annuler « jour terminé »</button>
      <button class="dc-link light" onClick={onStop}>{stopLabel}</button>
    </div>
  );
}

/**
 * « Je me suis arrêtée à… » : pour qui lit dans un mushaf papier et s'arrête ailleurs que prévu.
 * On choisit la fin d'une page, ou une sourate et un verset, entre l'endroit où l'on en est et la fin de la lecture prévue.
 */
/**
 * « Je me suis arrêtée à… » : `from` = premier verset pas encore lu, `to` = fin de la lecture prévue,
 * `min` = début du khatm. Depuis le 18/12/2026, on peut aussi revenir en arrière (entre `min` et `from`).
 */
function ReadUpTo({ title, intro, min, from, to, onClose, onSave }: { title: string; intro?: string; min: number; from: number; to: number; onClose: () => void; onSave: (abs: number) => void }) {
  const p0 = pageOf(min), p1 = pageOf(to);
  const lastOfPage = (p: number) => Math.min(to, (p < TOTAL_PAGES ? pageFirstVerse(p + 1) : TOTAL_VERSES + 1) - 1);
  const [mode, setMode] = useState<'page' | 'verse'>('page');
  const here = Math.min(from, TOTAL_VERSES);
  const [page, setPage] = useState(Math.min(Math.max(pageOf(here), p0), p1));
  const start = posOf(min);
  const [sura, setSura] = useState(posOf(here).s);
  const [verse, setVerse] = useState(String(posOf(here).n));
  const swipe = useSwipeClose(onClose);
  const suras = Array.from({ length: posOf(to).s - start.s + 1 }, (_, i) => start.s + i);
  const vMin = sura === start.s ? start.n : 1;
  const vMax = sura === posOf(to).s ? posOf(to).n : SURAHS[sura - 1][3];
  const vNum = parseInt(verse, 10);
  // Verset tapé hors des limites : on le dit, sans le corriger en silence.
  const outOfRange = mode === 'verse' && Number.isFinite(vNum) && (vNum < vMin || vNum > vMax);
  const abs = mode === 'page' ? lastOfPage(page) : Number.isFinite(vNum) && !outOfRange ? absOf(sura, vNum) : null;
  const inRange = abs !== null && abs >= min && abs <= to;
  const same = abs !== null && abs === from - 1;
  const back = inRange && abs! < from - 1;
  const ok = inRange && !same;
  return (
    <div class="sheet-backdrop" onClick={onClose}>
      <div class="sheet upto" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()} {...swipe}>
        <div class="sheet-head"><b>{title}</b><button class="close" aria-label="Fermer" onClick={onClose}>✕</button></div>
        {intro && <p class="note" style="margin:0">{intro}</p>}
        <div class="seg">
          <button aria-pressed={mode === 'page'} onClick={() => setMode('page')}>Page</button>
          <button aria-pressed={mode === 'verse'} onClick={() => setMode('verse')}>Sourate et verset</button>
        </div>
        {mode === 'page' ? (
          <div class="stepper">
            <button class="ghost" aria-label="Page précédente" disabled={page <= p0} onClick={() => setPage(page - 1)}>−</button>
            <div><input class="page-in" type="number" inputMode="numeric" aria-label="Page" min={p0} max={p1} value={page} onInput={(e) => { const v = parseInt((e.target as HTMLInputElement).value, 10); if (v >= p0 && v <= p1) setPage(v); }} onBlur={(e) => { (e.target as HTMLInputElement).value = String(page); }} /><small>fin de la page {page}{page === p1 && lastOfPage(page) < (page < TOTAL_PAGES ? pageFirstVerse(page + 1) - 1 : TOTAL_VERSES) ? ' (jusqu\'à la fin de la lecture prévue)' : ''}</small></div>
            <button class="ghost" aria-label="Page suivante" disabled={page >= p1} onClick={() => setPage(page + 1)}>+</button>
          </div>
        ) : (
          <div class="upto-verse">
            <label class="field">Sourate
              <select value={sura} onChange={(e) => { setSura(Number((e.target as HTMLSelectElement).value)); setVerse(''); }}>
                {suras.map((n) => <option value={n}>{n} · {SURAHS[n - 1][1]}</option>)}
              </select>
            </label>
            <label class="field">Verset ({vMin} à {vMax})
              <input type="number" inputMode="numeric" min={vMin} max={vMax} value={verse} onInput={(e) => setVerse((e.target as HTMLInputElement).value)} />
            </label>
          </div>
        )}
        {back ? (
          <div class="res back"><b>Vous revenez en arrière de {pn(pagesBetween(abs! + 1, from - 1))} page{pagesBetween(abs! + 1, from - 1) > 1 ? 's' : ''}</b><span>Tout ce qui suit la page {pageOf(abs!)} redeviendra à lire, et les jours concernés sortiront de vos jours d'affilée.</span></div>
        ) : same ? <p class="note">C'est là où vous en êtes déjà.</p> : ok ? (
          <div class="res"><b>{pn(pagesBetween(from, abs!))} page{pagesBetween(from, abs!) > 1 ? 's' : ''} de plus</b><span>{abs! >= to ? 'Toute la lecture prévue est faite.' : `La suite reprendra page ${pageOf(abs! + 1)}${pageOf(abs! + 1) === pageOf(abs!) ? ` (${SURAHS[posOf(abs! + 1).s - 1][1]} ${posOf(abs! + 1).n})` : ''}.`}</span></div>
        ) : outOfRange
          ? <p class="block-msg">{vNum < vMin ? `Votre khatm commence au verset ${vMin} de cette sourate : choisissez entre ${vMin} et ${vMax}.` : `La lecture prévue s'arrête au verset ${vMax} de cette sourate : choisissez entre ${vMin} et ${vMax}.`}</p>
          : <p class="note">Choisissez un endroit entre la page {p0} et la page {p1}.</p>}
        <button class={`btn ${back ? 'gold' : 'teal'}`} disabled={!ok} onClick={() => ok && onSave(abs!)}>{back ? `Revenir à la page ${pageOf(abs!)}` : 'Enregistrer'}</button>
      </div>
    </div>
  );
}

/**
 * Le lendemain de la date de fin, s'il reste de la lecture : « Prolonger » ou « Terminer ici » (cadrage du 10/12/2026).
 * `from` : premier verset pas encore lu (là où la lecture reprend).
 */
function EndCard({ from }: { from: number }) {
  const s = useStore();
  const k = s.khatam!;
  const [mode, setMode] = useState<'prolong' | 'end' | null>(null);
  const left = Math.max(1, Math.round(pagesBetween(from, TOTAL_VERSES)));
  const read = TOTAL_PAGES - left;
  const ext = k.ext ?? [];
  const covered = ext.reduce((t, e) => t + (e.covered ?? 0), 0);
  // « Au même rythme » : le rythme du khatm de départ.
  const baseDays = ext[0]?.after ?? k.days;
  const same = Math.max(1, Math.round(left / (TOTAL_PAGES / baseDays)));
  const options = [same, ...[7, 15, 30].filter((x) => x !== same)];
  const [pick, setPick] = useState(same);
  const swipe = useSwipeClose(() => setMode(null));
  const endOf = (x: number) => formatDate(addDays(todayISO(), x - 1));
  const crossesRamadan = (x: number) => ramadanStart() > todayISO() && ramadanStart() <= addDays(todayISO(), x - 1);
  const prog = programmeOf(s, 'personal');
  return (
    <>
      <div class="card end-card">
        <h3>Votre khatm est arrivé à son terme</h3>
        <p>{k.prolonged
          ? <>Vous avez lu <b>{read} pages sur {TOTAL_PAGES}</b>, machallah. Il vous reste <b>{left} page{left > 1 ? 's' : ''}</b>.</>
          : <>Vous avez lu <b>{s.done.length - covered} jour{s.done.length - covered > 1 ? 's' : ''} sur {k.days}</b>, machallah. Il vous reste <b>{left} page{left > 1 ? 's' : ''}</b>.</>}</p>
        <div class="bar" style="color:var(--teal)"><i style={{ width: `${(read / TOTAL_PAGES) * 100}%` }} /></div>
        <div class="end-actions">
          <button class="btn teal" onClick={() => setMode('prolong')}>Prolonger</button>
          <button class="ghost" onClick={() => setMode('end')}>Terminer ici</button>
        </div>
        <p class="note" style="margin:0">Plus de rappels de ce khatm tant que vous n'avez pas choisi.</p>
      </div>

      {mode === 'prolong' && (
        <div class="sheet-backdrop" onClick={() => setMode(null)}>
          <div class="sheet" role="dialog" aria-label="Prolonger mon khatm" onClick={(e) => e.stopPropagation()} {...swipe}>
            <div class="sheet-head"><b>Prolonger mon khatm</b><button class="close" aria-label="Fermer" onClick={() => setMode(null)}>✕</button></div>
            <p class="note" style="margin:0">Les {left} pages qui restent, réparties à parts égales.</p>
            <div class="choices">
              {options.map((x) => (
                <button class={`choice ${pick === x ? 'on' : ''}`} aria-pressed={pick === x} onClick={() => setPick(x)}>
                  <b>{x === same ? `Au même rythme · ${x} jour${x > 1 ? 's' : ''}` : `${x} jours`}</b>
                  <small>fin le {endOf(x)} · ≈ {pn(left / x)} page{left / x >= 2 ? 's' : ''} par jour{crossesRamadan(x) ? ' · le Ramadan commence pendant cette période' : ''}</small>
                </button>
              ))}
            </div>
            <p class="note" style="margin:0">Programme « {prog.name} », mêmes heures de rappel. Le retard est effacé : vous repartez sur un plan neuf.</p>
            <button class="btn teal" onClick={() => { prolongKhatam(pick, from); setMode(null); toast(`Khatm prolongé de ${pick} jour${pick > 1 ? 's' : ''}, bismillah !`); }}>Prolonger de {pick} jour{pick > 1 ? 's' : ''}</button>
          </div>
        </div>
      )}

      {mode === 'end' && (
        <ConfirmSheet title="Terminer ici ?" confirm="Terminer" danger onClose={() => setMode(null)} onConfirm={() => { setMode(null); endKhatamHere(); }}>
          <p>C'est définitif : ce khatm passe dans l'historique et ne pourra pas être repris.</p>
        </ConfirmSheet>
      )}
    </>
  );
}

/** Message bienveillant après « Terminer ici ». */
function KhatamEnded({ onNewKhatam }: { onNewKhatam: () => void }) {
  const s = useStore();
  const e = s.khatamEnded!;
  const close = () => update({ khatamEnded: null });
  return (
    <div class="overlay finale khatam-ended" role="dialog" aria-label="Khatm terminé ici">
      <div class="inner">
        <div class="moon">🌙</div>
        <h1>Machallah{s.name ? `, ${s.name}` : ''}</h1>
        {e.prolonged
          ? <div class="figs"><div><b>{e.pages}</b><span>pages sur {TOTAL_PAGES}</span></div></div>
          : <div class="figs"><div><b>{e.doneDays}</b><span>jour{e.doneDays > 1 ? 's' : ''} sur {e.days}</span></div></div>}
        <p>Vous avez lu {e.pages} page{e.pages > 1 ? 's' : ''} du Coran. Chaque page lue compte.</p>
        <button class="btn" style="width:100%" onClick={() => { close(); onNewKhatam(); }}>Commencer un nouveau khatm</button>
        <button class="ghost" style="width:100%" onClick={close}>Fermer</button>
      </div>
    </div>
  );
}

/** Khatm mis en pause par soi-même : « Reprendre » depuis Aujourd'hui. */
function PausedCard({ openReader, onGroup }: Props) {
  const s = useStore();
  const k = s.khatam!;
  const f = s.gender !== 'm';
  const prog = programmeOf(s, 'personal');
  const from = resumeAbs(s, (d) => sessionsFor(prog, portion(k, d)));
  const since = Math.max(0, daysBetween(k.pausedSince!, todayISO()));
  const pages = pagesRead(s, 'personal', 0);
  const pct = Math.round((pages / TOTAL_PAGES) * 100);
  const C = 2 * Math.PI * 43;
  const best = bestStreak(s, k.start);
  return (
    <>
      <div class="nk-hero pz-hero">
        <div class="pz-top">
          <div class="pz-ring" role="img" aria-label={`${pages} pages lues sur ${TOTAL_PAGES}`}>
            <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="43" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="9" /><circle cx="50" cy="50" r="43" fill="none" stroke="#E3A456" stroke-width="9" stroke-linecap="round" stroke-dasharray={C} stroke-dashoffset={C * (1 - pages / TOTAL_PAGES)} /></svg>
            <div><b>{pct} %</b><small>{pages} / {TOTAL_PAGES}<br />pages</small></div>
          </div>
          <div>
            <h2>Votre khatm vous attend</h2>
            <div class="pz-since">{since === 0 ? "En pause depuis aujourd'hui" : `En pause depuis ${since} jour${since > 1 ? 's' : ''}`}</div>
          </div>
        </div>
        <p>« {k.name} » reprendra {from !== null ? `page ${pageOf(from)}, ` : ''}exactement là où vous en êtes.</p>
        <button class="btn" onClick={() => { resumePausedKhatam(); toast('Bismillah, on reprend !'); }}>Reprendre mon khatm</button>
        <span class="pz-fine">La date de fin recule chaque jour de pause. Pas de rappels en attendant.</span>
      </div>

      <h3 class="nk-h">Déjà lu, machallah</h3>
      <div class="pz-acq">
        <div><b>{s.done.length}</b><span>jour{s.done.length > 1 ? 's' : ''} lu{s.done.length > 1 ? 's' : ''}</span></div>
        <div><b>{pages}</b><span>pages</span></div>
        <div><b>{best}</b><span>jour{best > 1 ? 's' : ''} d'affilée au mieux</span></div>
      </div>

      <DailyVerse openReader={openReader} />
      {!s.group && <GroupRow f={f} onGroup={onGroup} />}
    </>
  );
}

/**
 * Versets du jour (accueil sans khatm) : seulement des références, le texte vient toujours
 * du texte arabe officiel et de la traduction Hamidullah de l'appli (jamais recopié de mémoire).
 */
const DAILY: [number, number][] = [[54, 17], [17, 9], [38, 29], [2, 152], [94, 5], [96, 1], [10, 57], [47, 24], [29, 69], [33, 41], [2, 45], [39, 53], [2, 186]];

/** Accueil quand aucun khatm n'est en cours : envie de recommencer, rythmes, verset du jour, lecture libre, groupes. */
function NoKhatam({ openReader, onNewKhatam, onGroup }: Props) {
  const s = useStore();
  const f = s.gender !== 'm';
  const cur = s.khatam?.finishedOn ? s.khatam : null;
  // Un khatm partagé (les 30 juz répartis) n'est pas un khatm personnel : il ne compte pas ici.
  const mineH = s.history.filter((h) => h.kind !== 'shared');
  const doneCount = mineH.filter((h) => h.status === 'done').length + (cur ? 1 : 0);
  const pages = mineH.reduce((n, h) => n + (h.pages ?? (h.status === 'done' ? TOTAL_PAGES : 0)), 0) + (cur ? TOTAL_PAGES : 0);
  const ready = f ? 'Prête' : 'Prêt';
  const last = s.readerAbs ?? (s.bookmark ? absOf(s.bookmark.s, s.bookmark.n) : null);
  const rhythms: { id: Choice; days: number; title: string; sub: string; tag?: string }[] = [
    { id: '30', days: 30, title: '1 mois', sub: '≈ 20 pages par jour · 1 juz' },
    { id: '60', days: 60, title: '2 mois', sub: '≈ 10 pages par jour · ½ juz' },
    { id: '90', days: 90, title: '3 mois', sub: '≈ 7 pages par jour' },
  ];
  return (
    <>
      <div class="nk-hero">
        {doneCount > 0 && (
          <div class="nk-stat">
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z" /></svg>
            {doneCount} khatm{doneCount > 1 ? 's' : ''} terminé{doneCount > 1 ? 's' : ''} · {pages.toLocaleString('fr-FR')} pages lues
          </div>
        )}
        <h2>{doneCount > 0 ? `Machallah ! ${ready} pour le suivant ?` : `${ready} pour un nouveau khatm ?`}</h2>
        <p>Un nouveau khatm, à votre rythme. L'appli découpe le Coran en parts égales et vous rappelle chaque séance.</p>
        <button class="btn" onClick={() => onNewKhatam()}>Commencer un khatm</button>
      </div>
      <RecoverKhatam compact />

      <h3 class="nk-h">Quel rythme vous va ?</h3>
      <div class="nk-rhythms">
        {rhythms.map((r) => (
          <button class={`nk-r ${r.tag ? 'on' : ''}`} onClick={() => onNewKhatam(r.id)}>
            <span class="nk-days">{r.days} j</span>
            <span class="nk-txt"><b>{r.title}</b><small>{r.sub}</small></span>
            {r.tag && <span class="nk-tag">{r.tag}</span>}
          </button>
        ))}
        <button class="link nk-other" onClick={() => onNewKhatam('custom')}>Une autre durée →</button>
      </div>

      <DailyVerse openReader={openReader} />

      <button class="nk-row" onClick={() => (last !== null ? openReader(last) : openReader())}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6c-2-1.5-5-2-8-1.5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-13c-3-.5-6 0-8 1.5z" /><path d="M12 6v13" /></svg>
        <span class="nk-txt"><b>Lire librement</b><small>{last !== null ? `Reprendre à la page ${pageOf(last)} · ${SURAHS[posOf(last).s - 1][1]}` : 'Ouvrir le Coran'}</small></span>
        <span class="nk-chev" aria-hidden="true">›</span>
      </button>
      {!s.group && <GroupRow f={f} onGroup={onGroup} />}
    </>
  );
}

/** Verset du jour (texte tiré des fichiers de l'appli, jamais recopié). */
function DailyVerse({ openReader }: { openReader: Props['openReader'] }) {
  const ref = DAILY[Math.floor(Date.parse(todayISO()) / 86400000) % DAILY.length];
  const [text, setText] = useState<{ ar: string; fr: string } | null>(null);
  useEffect(() => {
    Promise.all([loadArabic('ar-hafs'), loadFrench()]).then(([ar, fr]) => setText({ ar: ar[ref[0] - 1][ref[1] - 1], fr: fr[ref[0] - 1][ref[1] - 1] })).catch(() => {});
  }, [ref[0], ref[1]]);
  return (
    <>
      {text && (
        <div class="nk-verse">
          <span class="nk-label">Verset du jour</span>
          <p class="nk-ar" lang="ar" dir="rtl">{text.ar}</p>
          <p class="nk-fr">{text.fr}</p>
          <div class="nk-foot">
            <span>{SURAHS[ref[0] - 1][1]} · {ref[0]}:{ref[1]}</span>
            <button class="link" onClick={() => openReader(absOf(ref[0], ref[1]))}>Lire la sourate</button>
          </div>
        </div>
      )}
    </>
  );
}

function GroupRow({ f, onGroup }: { f: boolean; onGroup: () => void }) {
  return (
    <button class="nk-row" onClick={onGroup}>
      <svg class="gold" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2" /><circle cx="17" cy="9" r="2.4" /><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><path d="M15.5 14c2.8 0 5 1.8 5 4.5" /></svg>
      <span class="nk-txt"><b>Lire avec {f ? 'vos sœurs' : 'vos frères'}</b><small>Créer ou rejoindre un groupe</small></span>
      <span class="nk-chev" aria-hidden="true">›</span>
    </button>
  );
}

/** Meilleure série de jours d'affilée depuis le début du khatm. */
function bestStreak(s: State, since: string) {
  const days = [...new Set(s.readDays ?? [])].filter((d) => d >= since).sort();
  let best = 0, run = 0, prev = '';
  for (const d of days) { run = prev && addDays(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  return best;
}

/** Groupe de lecture sur Aujourd'hui (18/12/2026) : carte simple, la lecture et les séances sont dans l'onglet Groupe. */
function GroupToday({ onGroup }: { onGroup: () => void }) {
  const s = useStore();
  const g = s.group!;
  const t = getTrack(s, 'group');
  const k = t?.khatam;
  if (!k) return null;
  const N = k.days;
  const day = currentDay(s, 'group');
  const go = () => { wantGroupView('group'); onGroup(); };
  const head = <div class="row"><span class="ts-lab">{day >= 1 && day <= N && !groupWaiting(s) ? `Groupe · Jour ${day} sur ${N}` : 'Groupe de lecture'}</span><span class="pill">{g.name}</span></div>;
  let main = '', sub = '', pct: number | null = null;
  if (groupWaiting(s)) { main = 'Le groupe attend un 2e membre'; sub = `Il commencera le jour où ${g.kind === 'guided' ? 'un membre' : g.gender === 'm' ? 'un frère' : 'une sœur'} le rejoindra`; }
  else if (day < 1) { main = day === 0 ? 'Le khatm du groupe commence demain' : `Le khatm du groupe commence dans ${1 - day} jours`; sub = `Le ${formatDate(k.start)}, in shaa Allah`; }
  else if (k.finishedOn || t!.done.length >= N) { main = 'Khatm du groupe terminé, machallah ✓'; }
  else {
    const cur = Math.min(day, N);
    const late = Array.from({ length: day > N ? N : cur - 1 }, (_, i) => i + 1).filter((d) => !t!.done.includes(d)).length;
    const todayDone = day <= N && t!.done.includes(cur);
    const [a, b] = portion(k, cur);
    const p = progressIn(groupKey(g.id), a, b);
    const sura = SURAHS[posOf(p.mark ?? a).s - 1][1];
    if (todayDone && !late) { main = 'Part du jour lue, machallah ✓'; sub = 'Demain, la suite avec le groupe'; }
    else {
      main = p.mark !== null && p.mark > a ? `${sura} · arrêtée p. ${pageOf(p.mark)}` : `${sura} · ${pagesRange(a, b)}`;
      sub = late ? `${late} jour${late > 1 ? 's' : ''} de retard · à la suite` : p.mark !== null && p.mark > a ? `Encore ${pagesLabel(Math.max(1, Math.round(pagesBetween(p.mark, b))))} aujourd'hui` : `Part du jour · ${pagesLabel(portionPages(a, b))}`;
      pct = p.pct;
    }
  }
  return (
    <button class="card today-shared ts-go" onClick={go}>
      {head}
      <div class="ts-main"><div><b>{main}</b>{sub && <small>{sub}</small>}</div><span class="ts-chev" aria-hidden="true">›</span></div>
      {pct !== null && <div class="mj-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>}
    </button>
  );
}

/** Khatm partagé sur Aujourd'hui : mes juz à lire (avec « Lire » et « J'ai lu mon juz »), juz passés à reprendre. */
function SharedToday({ openReader, onGroup }: Props) {
  const s = useStore();
  const live = useLive('sgroup');
  const g = s.sgroup!;
  const sh = g.share!;
  const f = sharedFacts(g, live);
  const head = <div class="row"><h3>{g.name}</h3><span class="pill">Khatm partagé</span></div>;
  if (sh.completedOn) return (
    <div class="card today-shared">{head}<p>Machallah, les 30 juz sont lus : le khatm du groupe est terminé ✓</p><button class="ghost" style="justify-self:start" onClick={onGroup}>Voir le groupe</button></div>
  );
  if (!live.online && !live.juz.length) return (
    <div class="card today-shared">{head}<p class="note">{sh.unread.length ? `Vos juz à lire : ${sh.unread.join(', ')}` : 'Chargement…'}</p></div>
  );
  if (!f.started) return (
    <div class="card today-shared">
      {head}
      <p class="ts-line">Choix des juz : <b>{30 - f.free.length} sur 30</b> pris.{f.mine.length ? ` Vos juz : ${f.mine.join(', ')}.` : ''}</p>
      {!f.mine.length && <button class="btn" onClick={onGroup}>Prendre mes juz</button>}
      {f.mine.length > 0 && <button class="link" onClick={onGroup}>Voir la grille</button>}
    </div>
  );
  const unread = f.mine.filter((n) => !f.get(n)?.done);
  // Carte simple (18/12/2026) : où j'en suis dans mon prochain juz ; la toucher ouvre le khatm partagé dans Groupe.
  const first = unread[0];
  const p = first ? progressIn(juzKey(g.id, sh.round, first), ...juzVerses(first)) : null;
  const begun = !!p && p.mark !== null && p.mark > juzVerses(first)[0];
  const go = () => { wantGroupView('sgroup'); onGroup(); };
  return (
    <>
      <Alerts f={f} isAdmin={false} female={g.gender !== 'm'} max={1} />
      <button class="card today-shared ts-go" onClick={go}>
        <div class="row"><span class="ts-lab">Khatm partagé</span><span class="pill">{g.name}</span></div>
        <div class="ts-main">
          <div>
            <b>{first ? (begun ? `Juz ${first} · arrêtée p. ${pageOf(p!.mark!)}` : `Juz ${first} à commencer`) : f.mine.length ? 'Vos juz sont lus, machallah ✓' : `${f.read} juz lus sur 30`}</b>
            <small>{unread.length > 1 ? (unread.length === 2 ? `Juz ${unread[1]} ensuite` : `Puis ${unread.length - 1} autres juz`) : ''}{unread.length > 1 ? ' · ' : ''}{f.read} juz lus sur 30{sh.deadline ? (f.today > sh.deadline ? ' · délai passé' : sh.deadline === f.today ? " · dernier jour aujourd'hui" : ` · fin le ${formatDate(sh.deadline, false)}`) : ''}</small>
          </div>
          <span class="ts-chev" aria-hidden="true">›</span>
        </div>
        {p && <div class="mj-bar" aria-hidden="true"><i style={{ width: `${p.pct}%` }} /></div>}
      </button>
    </>
  );
}
