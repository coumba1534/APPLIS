import { useState } from 'preact/hooks';
import { useStore, update, startKhatam, hasProgress, todayISO, addDays, daysBetween, formatDate, recoverable } from '../store';
import { ramadanStart, useConfig } from '../config';
import { portion, dayLabel, clampDays, MAX_DAYS, MIN_DAYS } from '../data/khatam';
import { refText } from '../data/quran';
import { toast } from '../ui';
import { BigSheet } from './BigSheet';
import { RamadanNote } from './RamadanNote';

type Choice = 'ramadan' | '30' | '60' | '90' | 'custom';

const CHOICES: { id: Choice; title: string; days: number | null }[] = [
  { id: 'ramadan', title: 'Ramadan', days: 30 },
  { id: '30', title: '1 mois', days: 30 },
  { id: '60', title: '2 mois', days: 60 },
  { id: '90', title: '3 mois', days: 90 },
  { id: 'custom', title: 'Personnalisé', days: null },
];

export type { Choice };
export function khatamName(choice: Choice, days: number) {
  if (choice === 'ramadan') return 'Ramadan';
  if (choice === '30') return "Khatm d'un mois";
  if (choice === '60') return 'Khatm de 2 mois';
  if (choice === '90') return 'Khatm de 3 mois';
  return `Khatm de ${days} jours`;
}

/** Fenêtre de création d'un khatam : durée (Ramadan, 1, 2, 3 mois ou personnalisée) et date de début. */
export function NewKhatam({ onClose, onStarted, preselect }: { onClose: () => void; onStarted: () => void; preselect?: Choice }) {
  const s = useStore();
  useConfig();
  // Le Ramadan n'est proposé que lorsqu'il approche (ou si c'est activé à distance).
  // Le Ramadan a son propre khatam (annoncé à l'approche) : il n'est plus proposé ici.
  const choices = CHOICES.filter((c) => c.id !== 'ramadan');
  const first: Choice = preselect && choices.some((c) => c.id === preselect) ? preselect : choices[0].id;
  const [choice, setChoice] = useState<Choice>(first);
  const [start, setStart] = useState(first === 'ramadan' ? ramadanStart() : todayISO());
  const [customDays, setCustomDays] = useState(45);
  const days = choice === 'custom' ? clampDays(customDays) : choices.find((c) => c.id === choice)!.days!;
  const end = addDays(start, days - 1);
  const [a, b] = portion(days, 1);
  const inProgress = !!s.khatam && !s.khatam.finishedOn && hasProgress(s);

  const t0 = todayISO(), t1 = addDays(t0, 1);
  const [other, setOther] = useState(start !== t0 && start !== t1);
  const pick = (c: Choice) => {
    setChoice(c);
    // Le Ramadan a sa date estimée ; les autres durées commencent aujourd'hui.
    setStart(c === 'ramadan' ? ramadanStart() : todayISO());
  };

  const go = () => {
    startKhatam({ kind: choice === 'ramadan' ? 'ramadan' : 'custom', name: khatamName(choice, days), start, days });
    // Khatm déjà commencé (date passée) : Aujourd'hui demande où l'on s'est arrêté.
    if (choice !== 'ramadan' && start < todayISO()) update({ askUpTo: true });
    toast('Nouveau khatm commencé, bismillah !');
    onStarted();
    onClose();
  };

  return (
    <BigSheet title="Nouveau khatm" okLabel="Annuler" onClose={onClose}>
      <div class="bs-stack">
        <p>Choisissez la durée. Le Coran est découpé en parts égales, en unités traditionnelles (juz, hizb, ½ hizb).</p>

        <div class="choices" role="group" aria-label="Durée">
          {choices.map((c) => (
            <button class="choice" aria-pressed={choice === c.id} onClick={() => pick(c.id)}>
              <b>{c.title}</b>
              <small>{c.days ? `${c.days} jours` : 'Vous choisissez'}</small>
            </button>
          ))}
        </div>

        <div class="card">
          {choice !== 'ramadan' && (
            <div class="field">Je commence
              <div class="seg3" role="group" aria-label="Date de début">
                <button aria-pressed={!other && start === t0} onClick={() => { setOther(false); setStart(t0); }}>Aujourd'hui</button>
                <button aria-pressed={!other && start === t1} onClick={() => { setOther(false); setStart(t1); }}>Demain</button>
                <button aria-pressed={other} onClick={() => setOther(true)}>Une autre date</button>
              </div>
            </div>
          )}
          {(choice === 'ramadan' || other) && (
            <label class="field">{choice === 'ramadan' ? '1er jour du Ramadan (estimation)' : 'Date de début'}
              <input type="date" value={start} onInput={(e) => { const v = (e.target as HTMLInputElement).value; if (v) setStart(v); }} />
            </label>
          )}
          {other && start < t0 && <p class="note">Date passée : vous indiquerez ensuite où vous vous êtes arrêté·e.</p>}
          {choice === 'custom' && (
            <>
              <label class="field">Durée en jours (de {MIN_DAYS} à {MAX_DAYS})
                <input type="number" min={MIN_DAYS} max={MAX_DAYS} value={customDays} onInput={(e) => { const v = parseInt((e.target as HTMLInputElement).value, 10); if (v > 0) setCustomDays(Math.min(MAX_DAYS, v)); }} />
              </label>
              <label class="field">ou date de fin
                <input type="date" value={end} min={start} onInput={(e) => { const v = (e.target as HTMLInputElement).value; if (v) setCustomDays(clampDays(daysBetween(start, v) + 1)); }} />
              </label>
            </>
          )}
          {choice === 'ramadan' && <p class="note">La date sera à ajuster selon l'annonce de la lune.</p>}
        </div>

        <div class="summary">
          <b>{days} jour{days > 1 ? 's' : ''} · {dayLabel(days)}</b>
          <span>Du {formatDate(start)} au {formatDate(end)}</span>
          <small>Jour 1 : de {refText(a)} à {refText(b)}</small>
        </div>

        {choice !== 'ramadan' && <RamadanNote start={start} days={days} />}
        {!inProgress && recoverable(s) && <p class="note warn">Le khatm arrêté « {recoverable(s)!.khatam.name} » ne pourra plus être récupéré.</p>}
        {inProgress && <p class="note warn">Votre khatm en cours ({s.done.length}/{s.khatam?.days} jours lus) sera gardé dans l'historique comme interrompu.</p>}

        <div class="actions">
          <button class="btn teal" onClick={go}>Commencer ce khatm</button>
        </div>
      </div>
    </BigSheet>
  );
}
