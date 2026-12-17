import { useState } from 'preact/hooks';
import { useStore, update, setRamadanSetup, currentDay, endDate, formatDate, setKhatamStart, stopTrial, stopKhatam, deleteHistoryItem, manualPause, pauseKhatam, resumePausedKhatam, isPaused, pauseEnd, leaveRamadan, addDays, recoverKhatam } from '../store';
import { RecoverKhatam } from './Recover';
import { ramadanEnd } from '../config';
import { ramadanStart } from '../config';
import { allProgrammes, sessionsFor, DEFAULT_CUSTOM, CUSTOM_ID, MAX_CUSTOM_SESSIONS, MOMENTS, customProgramme, sortByTime, CustomSession,
  RAMADAN_PROGRAMMES, RAMADAN_MOMENTS, RAMADAN_CUSTOM_ID, DEFAULT_RAMADAN_MOMENTS, ramadanCustom } from '../data/programmes';
import { portion, dayLabel, pagesLabel, portionPages, pageSpan, juzTitle } from '../data/khatam';
import type { Plan } from '../data/khatam';
import { toast } from '../ui';
import { RamadanBanner } from './RamadanBanner';
import { leaveGroup, useLive } from '../group';
import { programmeOf } from '../data/programmes';
import { timeFor } from '../device';
import { todayISO } from '../dates';
import { pagesRead } from './Today';
import { TOTAL_PAGES } from '../data/quran';

export function Programme({ onNewKhatam, openReader }: { onNewKhatam: () => void; openReader: (abs?: number) => void }) {
  const s = useStore();
  const k = s.khatam;
  const N = k?.days ?? 30;
  const day = currentDay(s);
  const sample = portion(k ?? N, Math.min(Math.max(day, 1), N));
  const progs = allProgrammes();
  const trial = !!k?.plannedStart && k.plannedStart !== k.start;
  const finished = !!k?.finishedOn;
  /** Un khatam personnel en cours : on ne peut pas en commencer ou en reprendre un autre. */
  const active = !!k && !finished;
  const notStarted = !!k && day < 1;
  const [pausing, setPausing] = useState(false);
  const [pending, setPending] = useState<{ id: string; action: 'resume' | 'delete' } | null>(null);
  const [stopping, setStopping] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [changing, setChanging] = useState(false);
  const r = s.ramadan;
  const live = useLive('rgroup');
  const rDay = currentDay(s, 'ramadan');
  const paused = isPaused(s);
  /** Khatam du Ramadan rejoint et pas encore terminé : l'onglet montre d'abord son rythme et son calendrier. */
  const rOn = !!r && !r.khatam.finishedOn;
  const rSample = portion(29, Math.min(Math.max(rDay, 1), 29));
  const rMoments = r?.moments ?? DEFAULT_RAMADAN_MOMENTS;
  const rProgs = [...RAMADAN_PROGRAMMES, ramadanCustom(rMoments)];
  const rChosen = r?.programme ?? RAMADAN_PROGRAMMES[0].id;

  const chooseProgramme = (id: string) => {
    if (id === CUSTOM_ID && !s.customProgramme.length) update({ customProgramme: DEFAULT_CUSTOM.map((x) => ({ ...x })) });
    update({ programmeId: id });
    toast(id === CUSTOM_ID ? 'Programme personnalisé choisi' : `${progs.find((p) => p.id === id)?.name} choisi`);
  };

  const ramadanSummary = r && (
    <div class="card ramadan-card">
      <div class="row"><h3>🌙 {r.khatam.name}</h3><span class="pill">{r.khatam.finishedOn ? 'Terminé' : rDay < 1 ? 'À venir' : rDay > 29 ? 'Rattrapage' : `Jour ${rDay}/29`}</span></div>
      <p>29 jours · environ 21 pages par jour · {r.done.length}/29 jours lus</p>
      <p class="note">Du {formatDate(r.khatam.start)} au {formatDate(addDays(r.khatam.start, 28))}. Rattrapage possible jusqu'au {formatDate(ramadanEnd())}, dernier jour du Ramadan.</p>
    </div>
  );

  const ramadanRhythm = rOn && (<>
    <h2>Mon rythme du Ramadan</h2>
    <p class="note">La lecture du jour (environ 21 pages) est découpée en séances.</p>
    <div class="progs">
      {rProgs.map((p) => (
        <button class="prog" aria-pressed={p.id === rChosen} onClick={() => { setRamadanSetup({ programme: p.id, ...(p.id === RAMADAN_CUSTOM_ID && !r!.moments ? { moments: DEFAULT_RAMADAN_MOMENTS } : {}) }); toast(`${p.name} choisi`); }}>
          <b>{p.name}</b><small>{p.forWho}</small>
          <div class="chips">{sessionsFor(p, rSample).map((x) => <span>{x.label} · {pagesLabel(x.pages)}</span>)}</div>
        </button>
      ))}
    </div>
    {rChosen === RAMADAN_CUSTOM_ID && <RamadanEditor moments={rMoments} />}
  </>);

  const ramadanQuit = rOn && (
    <div class="card">
      {!leaving && <button class="link stop-link" onClick={() => setLeaving(true)}>Quitter le khatm du Ramadan</button>}
      {leaving && (
        <div class="confirm">
          <p><b>Votre progression sera perdue.</b> {r!.done.length > 0
            ? `Vous avez lu ${r!.done.length} jour${r!.done.length > 1 ? 's' : ''} sur 29, et ce khatm ne pourra pas être repris là où vous en êtes : seulement recommencé depuis le début.`
            : 'Il ne pourra pas être repris là où vous en êtes.'}{s.khatam && !s.khatam.finishedOn ? ' Votre khatm personnel reprendra dès demain.' : ''}{s.rgroup ? ` Vous quitterez aussi le groupe « ${s.rgroup.name} ».` : ''}</p>
          <div class="actions-row">
            <button class="btn danger-fill" onClick={async () => {
              // Dans un groupe du Ramadan, quitter le khatm du Ramadan, c'est aussi quitter le groupe.
              if (s.rgroup) {
                try { await leaveGroup('rgroup', live.members.map((m) => ({ uid: m.uid, name: m.name, joinedOn: m.joinedOn }))); }
                catch { toast('Impossible pour le moment : vérifiez la connexion.'); return; }
              }
              leaveRamadan(); setLeaving(false); toast('Khatm du Ramadan quitté');
            }}>Quitter quand même</button>
            <button class="ghost" onClick={() => setLeaving(false)}>Annuler</button>
          </div>
        </div>
      )}
    </div>
  );

  // Pendant le Ramadan (khatam rejoint, mois commencé) : seul le khatam du Ramadan est affiché.
  const ramadanMode = rOn && rDay >= 1;

  return (
    <>
      {!r && <RamadanBanner always />}
      {ramadanMode ? (<>
        <h2>Khatm du Ramadan</h2>
        {ramadanSummary}
        <h2>Calendrier du Ramadan · 29 jours</h2>
        <div class="card pg-card"><Calendar N={29} done={r!.done} day={rDay} openReader={openReader} /></div>
        {active && (
          <div class="card">
            <h3>{k!.name} · en pause</h3>
            <p class="note">Votre khatm personnel est en pause pendant le Ramadan. Il reprendra le {formatDate(addDays(pauseEnd(s) ?? ramadanEnd(), 1))}, là où vous l'avez laissé.</p>
          </div>
        )}
        {ramadanRhythm}
        {ramadanQuit}
      </>) : (<>
        {r && (<>
          <h2>Khatm du Ramadan</h2>
          {ramadanSummary}
          {ramadanRhythm}
          {ramadanQuit}
        </>)}

        {!k ? (
          <div class="card">
            <h3>Aucun khatm en cours</h3>
            <p>Choisissez une durée et commencez à lire le Coran du début à la fin.</p>
            <button class="btn teal" onClick={onNewKhatam}>Commencer un khatm</button>
            <RecoverKhatam compact />
          </div>
        ) : (<>
          <Hero s={s} k={k} N={N} day={day} finished={finished} paused={paused} rOn={!!r} />
          <div class="card pg-card">
            <p class="pg-lab">Calendrier · {N} jours</p>
            <Calendar N={N} plan={k} done={s.done} day={day} openReader={openReader} dated={!r && !paused && !finished} />
          </div>
        </>)}

        {/* Pas de khatm (ou khatm terminé, en pause) : pas de programme, il dépend de la durée du khatm (10/12/2026). */}
        {k && !finished && !paused && (<>
        <div class="card pg-card">
          <p class="pg-lab">{rOn ? 'Mon rythme habituel' : 'Mon rythme'}</p>
          {rOn && <p class="note">Il s'appliquera à votre khatm personnel après le Ramadan.</p>}
          {(() => {
            const prog = programmeOf(s, 'personal');
            const list = sessionsFor(prog, sample);
            return (<>
              <div class="pg-rh"><h3>{prog.name}</h3><small>{list.length} séance{list.length > 1 ? 's' : ''} · {pagesLabel(portionPages(sample[0], sample[1]))}</small></div>
              <ul class="pg-ses">
                {list.map((x) => <li key={x.index}><div><b>{x.label}</b><small>{pagesLabel(x.pages)}</small></div><span class="dc-time">{timeFor(prog.id, x.index, x.defaultTime).replace(/^0/, '')}</span></li>)}
              </ul>
            </>);
          })()}
          <button class="dc-ghost pg-chg" aria-expanded={changing} onClick={() => setChanging(!changing)}>{changing ? 'Fermer' : 'Changer de rythme'}</button>
          {changing && (
            <div class="pg-opts" role="radiogroup" aria-label="Rythme de lecture">
              {progs.map((p) => {
                const ss = sessionsFor(p, sample);
                return (
                  <button class="pg-op" role="radio" aria-checked={p.id === s.programmeId} onClick={() => chooseProgramme(p.id)}>
                    <span class="pg-rad" />
                    <b>{p.name}</b>
                    <small>{p.forWho}</small>
                    <span class="pg-dots">{ss.map((x) => <i style={{ flex: Math.max(x.pages, 0.5) }} />)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        {s.programmeId === CUSTOM_ID && <CustomEditor sample={sample} />}
        </>)}

        {k && (<>
          <div class="card pg-card">
            <p class="pg-lab">Gérer mon khatm</p>
            {notStarted && !trial && (
              <div class="setting">
                <div>{k.kind === 'ramadan' ? '1er jour du Ramadan' : 'Date de début'}<small>{k.kind === 'ramadan' ? "Date estimée, à ajuster selon l'annonce de la lune" : 'Modifiable jusqu\'au premier jour'}</small></div>
                <input type="date" value={k.start} aria-label="Date de début" onChange={(e) => { const v = (e.target as HTMLInputElement).value; if (v) { setKhatamStart(v); toast(`Début : ${formatDate(v)}`); } }} />
              </div>
            )}
            {notStarted && k.kind === 'ramadan' && k.start !== ramadanStart() && !trial && (
              <button class="link" onClick={() => { setKhatamStart(ramadanStart()); toast('Date annoncée remise'); }}>Remettre la date annoncée</button>
            )}
            {trial && !finished && (
              <div class="setting"><div>Mode essai<small>Commencé aujourd'hui, prévu le {formatDate(k.plannedStart!)}</small></div>
                <button class="ghost" onClick={() => { stopTrial(); toast('Retour à la date prévue'); }}>Arrêter l'essai</button></div>
            )}
            {finished && <button class="btn teal" onClick={onNewKhatam}>Commencer un nouveau khatm</button>}
            {manualPause(s) && (
              <div class="setting"><div>Khatm en pause<small>Depuis le {formatDate(k.pausedSince!)}</small></div>
                <button class="btn teal" onClick={() => { resumePausedKhatam(); toast('Bismillah, on reprend !'); }}>Reprendre</button></div>
            )}
            {active && !pausing && !stopping && (
              <div class="pg-rows">
                {!paused && day >= 1 && day <= N && <button class="pg-row" onClick={() => setPausing(true)}><PauseIcon /><span>Mettre en pause <em>· voyage, maladie…</em></span><Chevron /></button>}
                <button class="pg-row red" onClick={() => setStopping(true)}><StopIcon /><span>Arrêter ce khatm</span><Chevron /></button>
              </div>
            )}
            {pausing && (
              <div class="confirm">
                <p>Mettre « {k.name} » en pause ? Le calendrier s'arrête et la date de fin recule d'autant. Pas de rappels pendant la pause : vous reprendrez là où vous en êtes, depuis Aujourd'hui.</p>
                <div class="actions-row">
                  <button class="btn teal" onClick={() => { pauseKhatam(); setPausing(false); toast('Khatm en pause'); }}>Mettre en pause</button>
                  <button class="ghost" onClick={() => setPausing(false)}>Annuler</button>
                </div>
              </div>
            )}
            {active && stopping && (
              <div class="confirm">
                <p>Arrêter « {k.name} » ? Il ne restera pas dans l'historique. En cas d'erreur, vous pourrez le reprendre pendant 15 jours, tant que vous ne commencez pas un nouveau khatm. Pour vous arrêter un moment, choisissez plutôt « Mettre en pause ».</p>
                <div class="actions-row">
                  <button class="btn danger-fill" onClick={() => { stopKhatam(false); setStopping(false); toast('Khatm arrêté\nDisponible encore 15 jours', { label: 'Annuler', run: () => { recoverKhatam(); toast('Khatm repris'); } }); }}>Arrêter ce khatm</button>
                  <button class="ghost" onClick={() => setStopping(false)}>Annuler</button>
                </div>
              </div>
            )}
          </div>
        </>)}
      </>)}

      {s.history.length > 0 && (
        <>
          <div class="card pg-card">
            <p class="pg-lab">Historique</p>
            {s.history.map((h) => {
              const asking = pending?.id === h.id ? pending.action : null;
              return (
                <div class="hist-item" key={h.id}>
                  <div class="hist">
                    <div><b>{h.name}</b><small>{h.days} jours{h.prolonged ? ` (prolongé de ${h.prolonged} jour${h.prolonged > 1 ? 's' : ''})` : ''} · du {formatDate(h.start, false)}</small></div>
                    <span class={`pill ${h.status === 'done' ? '' : 'late'}`}>{h.status === 'done' ? `Terminé le ${formatDate(h.end, false)}` : h.endedHere ? `Terminé ici · ${h.pages ?? 0} pages` : h.pages !== undefined ? `Arrêté · ${h.pages} pages` : `Interrompu · ${h.doneDays}/${h.days}`}</span>
                  </div>
                  {!asking && (
                    <div class="hist-actions">
                      <button class="pg-del" onClick={() => setPending({ id: h.id, action: 'delete' })}>Supprimer</button>
                    </div>
                  )}
                  {asking === 'delete' && (
                    <div class="confirm">
                      <p>Supprimer « {h.name} » de l'historique ? Cette action est définitive.</p>
                      <div class="actions-row">
                        <button class="btn danger-fill" onClick={() => { deleteHistoryItem(h.id); setPending(null); toast('Supprimé de l\'historique'); }}>Supprimer</button>
                        <button class="ghost" onClick={() => setPending(null)}>Annuler</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

/** Calendrier d'un khatam en pastilles : lu, aujourd'hui, en retard, à venir. Toucher un jour montre ses pages (17/12/2026). */
function Calendar({ N, plan, done: doneDays, day, openReader, dated }: { N: number; plan?: Plan; done: number[]; day: number; openReader?: (abs?: number) => void; dated?: boolean }) {
  const [sel, setSel] = useState(Math.min(Math.max(day, 1), N));
  const d = Math.min(sel, N);
  const [a, b] = portion(plan ?? N, d);
  const [p1, p2] = pageSpan(a, b);
  const st = doneDays.includes(d) ? 'Lu' : d === day ? "Aujourd'hui" : d < day ? 'En retard' : 'À venir';
  const date = dated && d >= day && day >= 1 ? formatDate(addDays(todayISO(), d - day)) : '';
  const jt = juzTitle(a, b);
  return (<>
    <div class="pg-cal">
      {Array.from({ length: N }, (_, i) => {
        const n = i + 1, done = doneDays.includes(n);
        const cls = done ? 'lu' : n === day ? 'auj' : n < day ? 'late' : '';
        return <button class={`pg-d ${cls}${n === d ? ' sel' : ''}`} aria-label={`Jour ${n} · ${done ? 'lu' : n === day ? "aujourd'hui" : n < day ? 'en retard' : 'à venir'}`} aria-pressed={n === d} onClick={() => setSel(n)}>{n}</button>;
      })}
    </div>
    <div class="pg-leg"><span><i class="lu" />Lu</span><span><i class="auj" />Aujourd'hui</span><span><i class="late" />En retard</span><span><i />À venir</span></div>
    <div class="pg-det">
      <div><b>Jour {d} · {st}</b><small>{date ? `${date} · ` : ''}{jt ? `${jt} · ` : ''}p. {p1}–{p2}</small></div>
      {openReader && <button onClick={() => openReader(a)}>Lire p. {p1}</button>}
    </div>
  </>);
}

/** Avancée du khatm : jour, anneau, frise du début à la fin, chiffres clés. */
function Hero({ s, k, N, day, finished, paused, rOn }: { s: ReturnType<typeof useStore>; k: NonNullable<ReturnType<typeof useStore>['khatam']>; N: number; day: number; finished: boolean; paused: boolean; rOn: boolean }) {
  const pages = pagesRead(s, 'personal', day);
  const pct = Math.round((pages / TOTAL_PAGES) * 100);
  const C = 2 * Math.PI * 26;
  const late = !finished && !paused && day >= 1 ? Array.from({ length: Math.min(day - 1, N) }, (_, i) => i + 1).filter((x) => !s.done.includes(x)).length : 0;
  const left = Math.max(0, N - day);
  const head = finished ? 'Terminé' : paused ? 'En pause' : day < 1 ? 'À venir' : day > N ? 'Période finie' : null;
  const pos = Math.min(100, Math.max(0, ((Math.min(Math.max(day, 1), N) - 0.5) / N) * 100));
  return (
    <div class="card pg-card pg-hero">
      <div>
        {head ? <h2 class="pg-big">{head}</h2> : <h2 class="pg-big">Jour {day} <span>sur {N}</span></h2>}
        <p>{dayLabel(N)}</p>
      </div>
      <span class="pg-ring" role="img" aria-label={`${pct} % du Coran lu`}>
        <svg width="62" height="62" viewBox="0 0 62 62"><circle cx="31" cy="31" r="26" fill="none" stroke="var(--teal-soft)" stroke-width="6" /><circle cx="31" cy="31" r="26" fill="none" stroke="var(--teal)" stroke-width="6" stroke-linecap="round" stroke-dasharray={C} stroke-dashoffset={C * (1 - Math.min(100, pct) / 100)} /></svg>
        <b>{pct}%</b>
      </span>
      <div class="pg-tl">
        <div class="pg-tlb"><i style={{ width: `${pct}%` }} />{!finished && !paused && day >= 1 && day <= N && <em style={{ left: `${pos}%` }} />}</div>
        <div class="pg-tll"><span>{short(k.start)}</span>{!finished && !paused && day >= 1 && day <= N && <span>Aujourd'hui</span>}<span>{short(endDate(k))}</span></div>
      </div>
      <div class="pg-chips">
        <span>{s.done.length} jour{s.done.length > 1 ? 's' : ''} lu{s.done.length > 1 ? 's' : ''}</span>
        <span>{pages} pages</span>
        {late > 0 ? <span class="late">{late} jour{late > 1 ? 's' : ''} de retard</span> : !finished && !paused && day >= 1 && day <= N ? <span class="s">{left ? `Fin dans ${left} jour${left > 1 ? 's' : ''}` : 'Dernier jour'}</span> : null}
      </div>
      {(k.pauses?.length || k.pausedSince || rOn) ? <p class="note pg-note">{k.pauses?.length || k.pausedSince ? 'Date de fin : pauses comprises.' : 'Date de fin : pause du Ramadan comprise.'}</p> : null}
      {paused && (manualPause(s)
        ? <p class="note pg-note">En pause depuis le {formatDate(k.pausedSince!)} : la date de fin recule chaque jour de pause.</p>
        : <p class="note pg-note">En pause pendant le Ramadan : il reprend le {formatDate(addDays(pauseEnd(s)!, 1))}.</p>)}
    </div>
  );
}

const short = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const Chevron = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>;
const PauseIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M10 9v6M14 9v6" /></svg>;
const StopIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M9 9h6v6H9z" /></svg>;

/** Rythme personnalisé du Ramadan : les moments choisis, à parts égales. Les heures se règlent dans l'onglet Réglages. */
function RamadanEditor({ moments }: { moments: string[] }) {
  const set = (next: string[]) => setRamadanSetup({ moments: next });
  return (
    <div class="card">
      <h3>Mes moments du Ramadan</h3>
      <p class="note">La lecture du jour est partagée à parts égales entre vos moments, rangés dans l'ordre de la journée. Les heures des rappels se règlent dans Réglages (roue dentée en haut à droite).</p>
      {moments.map((m, i) => (
        <div class="crow crow-r" key={i}>
          <select class="cname" aria-label={`Moment ${i + 1}`} value={m} onChange={(e) => set(moments.map((x, j) => (j === i ? (e.target as HTMLSelectElement).value : x)))}>
            {RAMADAN_MOMENTS.map((o) => <option value={o.label} disabled={o.label !== m && moments.includes(o.label)}>{o.label}</option>)}
          </select>
          <small class="cpages" style="grid-column:auto;margin-top:0">{pagesLabel(21 / moments.length)}</small>
          <button class="rm-btn" aria-label={`Retirer le moment ${i + 1}`} disabled={moments.length <= 1} onClick={() => set(moments.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <div class="actions-row">
        <button class="ghost" disabled={moments.length >= 6} onClick={() => { const o = RAMADAN_MOMENTS.find((x) => !moments.includes(x.label)); if (o) set([...moments, o.label]); }}>+ Ajouter un moment</button>
      </div>
    </div>
  );
}

/** Éditeur du programme personnalisé : un moment et une heure par séance. Les parts sont calculées. */
function CustomEditor({ sample }: { sample: [number, number] }) {
  const s = useStore();
  const list: CustomSession[] = s.customProgramme.length ? s.customProgramme : DEFAULT_CUSTOM;
  const set = (next: CustomSession[]) => update({ customProgramme: sortByTime(next) });
  const patch = (i: number, p: Partial<CustomSession>) => set(list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const sizes = sessionsFor(customProgramme(), sample);
  const known = (label: string) => MOMENTS.some((m) => m.label === label);
  return (
    <div class="card">
      <h3>Mes séances</h3>
      <p class="note">Choisissez le moment et l'heure de chaque séance. La portion du jour est partagée automatiquement à parts égales, selon la durée de votre khatm.</p>
      {list.map((x, i) => (
        <div class="crow" key={i}>
          <select class="cname" aria-label={`Moment de la séance ${i + 1}`} value={known(x.label) ? x.label : '__autre'}
            onChange={(e) => {
              const v = (e.target as HTMLSelectElement).value;
              if (v === '__autre') patch(i, { label: 'Ma séance' });
              else patch(i, { label: v, time: MOMENTS.find((m) => m.label === v)!.time });
            }}>
            {MOMENTS.map((m) => <option value={m.label}>{m.label}</option>)}
            <option value="__autre">Autre…</option>
          </select>
          <input type="time" value={x.time} aria-label={`Heure de rappel de la séance ${i + 1}`} onChange={(e) => patch(i, { time: (e.target as HTMLInputElement).value })} />
          <button class="rm-btn" aria-label={`Retirer la séance ${i + 1}`} disabled={list.length <= 1} onClick={() => set(list.filter((_, j) => j !== i))}>✕</button>
          {!known(x.label) && (
            <input type="text" class="cother" value={x.label} maxLength={32} aria-label={`Nom de la séance ${i + 1}`} placeholder="Nom de la séance"
              onInput={(e) => patch(i, { label: (e.target as HTMLInputElement).value })} />
          )}
          <small class="cpages">{sizes[i] ? `${pagesLabel(sizes[i].pages)} · ${Math.round(100 / list.length)} % de la portion` : ''}</small>
        </div>
      ))}
      <div class="actions-row">
        <button class="ghost" disabled={list.length >= MAX_CUSTOM_SESSIONS} onClick={() => {
          const used = new Set(list.map((x) => x.label));
          const m = MOMENTS.find((x) => !used.has(x.label)) ?? MOMENTS[MOMENTS.length - 1];
          set([...list, { label: m.label, time: m.time }]);
        }}>+ Ajouter une séance</button>
      </div>
      <p class="note">Les séances sont rangées dans l'ordre de la journée.</p>
    </div>
  );
}
