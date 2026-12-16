import { useState } from 'preact/hooks';
import { update, getState, newId, todayISO, addDays, formatDate } from '../store';
import type { Gender } from '../store';
import { GenderChoice, RestoreForm, KeepCode, sendCode } from './Profile';
import { newCode } from '../backup';
import { ramadanStart } from '../config';
import { APP_NAME } from '../brand';
import { allProgrammes, sessionsFor } from '../data/programmes';
import { portion, dayLabel, pagesLabel, clampDays, MAX_DAYS } from '../data/khatam';
import { khatamName } from './NewKhatam';
import { askNotifications, notificationsSupported } from '../device';

export function Onboarding({ onDone }: { onDone: () => void }) {
  const init = getState();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(init.name);
  const [gender, setGender] = useState<Gender | null>(init.gender ?? null);
  const [restoring, setRestoring] = useState(false);
  // Code personnel donné dès l'accueil, pour que chacun puisse le garder dans son téléphone (16/12/2026).
  const [bcode] = useState(() => init.backupCode || newCode());
  const [prog, setProg] = useState(init.programmeId);
  const [code, setCode] = useState(init.groupCode);
  const [dur, setDur] = useState<'ramadan' | '30' | '60' | '90' | 'custom'>('30');
  // « J'ai déjà un khatm en cours » (commencé sur un mushaf papier, par exemple) : date de début passée.
  const [ongoing, setOngoing] = useState(false);
  const [customDays, setCustomDays] = useState(45);
  const [since, setSince] = useState(addDays(todayISO(), -7));
  const days = dur === 'ramadan' ? 30 : dur === 'custom' ? clampDays(customDays) : Number(dur);
  const today = todayISO();
  const minStart = addDays(today, -(days - 1));
  const start = ongoing ? (since < minStart ? minStart : since > today ? today : since) : today;
  const f = gender === 'f';
  const progs = allProgrammes().filter((p) => p.id !== 'custom');
  const chosen = progs.find((p) => p.id === prog) ?? progs[0];
  const sample = portion(days, 1);

  const commit = () => {
    update({
      onboarded: true, backupCode: bcode, name: name.trim(), gender, programmeId: prog, groupCode: code.trim().toUpperCase(),
      khatam: { id: newId(), kind: dur === 'ramadan' ? 'ramadan' : 'custom', name: khatamName(dur, days), days, start: dur === 'ramadan' ? ramadanStart() : start, ...(dur === 'ramadan' ? { followsConfig: true } : {}) },
      done: [], sessions: {}, catchPlan: null, askUpTo: ongoing && start < today,
    });
  };
  const finish = () => { commit(); onDone(); };
  const allowReminders = async () => {
    if (notificationsSupported()) await askNotifications();
    setStep(5);
  };

  const bodies = [
    <>
      <h1>Assalamou alaykoum 🌙</h1>
      <p>Bienvenue dans {APP_NAME} : lisez le Coran en entier, à votre rythme, et ensemble.</p>
      <label class="field">Votre prénom<input type="text" value={name} placeholder="Ex. Aminata ou Moussa" autocomplete="given-name" onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
      <div class="field">Vous êtes<GenderChoice value={gender} onChange={setGender} /></div>
      {!restoring
        ? <button class="link" style="justify-self:start" onClick={() => setRestoring(true)}>Vous avez déjà utilisé Khatm ? Retrouver ma progression</button>
        : <RestoreForm onCancel={() => setRestoring(false)} />}
      <p class="note">Pour les groupes : ils ne sont pas mixtes. Un groupe de sœurs n'accueille que des sœurs, un groupe de frères que des frères. Ce choix ne pourra pas être modifié.</p>
    </>,
    <>
      <h1>Quelle durée pour votre khatm ?</h1>
      <p>Le Coran est découpé en parts égales, une par jour. Vous pourrez aussi choisir une durée personnalisée dans l'onglet Programme.</p>
      {([['ramadan', 'Ramadan', 30], ['30', '1 mois', 30], ['60', '2 mois', 60], ['90', '3 mois', 90]] as const).filter(([id]) => id !== 'ramadan').map(([id, title, d]) => (
        <button class="choice" aria-pressed={dur === id} onClick={() => setDur(id)}>
          <b>{title} · {d} jours</b><small>{dayLabel(d)}</small>
        </button>
      ))}
      {ongoing && (
        <button class="choice" aria-pressed={dur === 'custom'} onClick={() => setDur('custom')}>
          <b>Une autre durée</b><small>{dur === 'custom' ? `${days} jours · ${dayLabel(days)}` : 'Vous choisissez le nombre de jours'}</small>
        </button>
      )}
      {!ongoing ? (
        <button class="link" style="justify-self:start" onClick={() => setOngoing(true)}>J'ai déjà un khatm en cours</button>
      ) : (
        <div class="card ongoing">
          <b>J'ai déjà un khatm en cours</b>
          <p>Commencé sur votre mushaf, par exemple ? Choisissez sa durée ci-dessus et sa date de début. À la fin de l'accueil, vous indiquerez où vous vous êtes arrêté{f ? 'e' : ''} : l'appli reprendra à la suite.</p>
          {dur === 'custom' && (
            <label class="field">Durée en jours (1 à {MAX_DAYS})
              <input type="number" min={1} max={MAX_DAYS} value={customDays} onInput={(e) => { const v = parseInt((e.target as HTMLInputElement).value, 10); if (v > 0) setCustomDays(Math.min(MAX_DAYS, v)); }} />
            </label>
          )}
          <label class="field">Date de début
            <input type="date" value={start} min={minStart} max={today} onInput={(e) => { const v = (e.target as HTMLInputElement).value; if (v) setSince(v); }} />
          </label>
          <p class="note">Fin prévue : {formatDate(addDays(start, days - 1))}.</p>
          <button class="link" style="justify-self:start" onClick={() => { setOngoing(false); if (dur === 'custom') setDur('30'); }}>Non, je commence aujourd'hui</button>
        </div>
      )}
    </>,
    <>
      <h1>Quel rythme vous convient ?</h1>
      <p>{dayLabel(days)}, réparties selon vos occupations.</p>
      {progs.map((p) => (
        <button class="choice" aria-pressed={p.id === prog} onClick={() => setProg(p.id)}>
          <b>{p.name}</b><small>{p.forWho} · {sessionsFor(p, sample).map((x) => pagesLabel(x.pages)).join(' + ')}</small>
        </button>
      ))}
    </>,
    <>
      <h1>Rejoindre votre groupe</h1>
      <p>Entrez le code d'invitation reçu de la personne qui gère le groupe, par exemple sur WhatsApp.</p>
      <label class="field">Code d'invitation<input type="text" value={code} placeholder="Ex. BA-1448" autocapitalize="characters" onInput={(e) => setCode((e.target as HTMLInputElement).value)} /></label>
      <p style="font-size:13px">Vous n'avez pas encore de code ? Continuez : vous pourrez l'ajouter plus tard dans l'onglet Groupe.</p>
    </>,
    <>
      <h1>Les rappels</h1>
      <p>Un rappel à l'heure de chaque séance de votre programme :</p>
      <div>{sessionsFor(chosen, sample).map((x) => <div class="setting"><div>{x.label}<small>{pagesLabel(x.pages)}</small></div><b>{x.defaultTime}</b></div>)}</div>
      <p style="font-size:13px">Vous pourrez changer les heures dans l'onglet Réglages.</p>
    </>,
    <>
      <h1>Votre code personnel</h1>
      <p>Il fait revenir toute votre progression si vous changez de téléphone ou réinstallez l'appli : khatm, réglages et groupe.</p>
      <div class="bcode">{bcode}</div>
      <KeepCode code={bcode} name={name} before={commit} after={onDone} />
      <button class="ghost" onClick={() => sendCode(bcode)}>Me l'envoyer (WhatsApp, Notes…)</button>
      <p class="note">Votre téléphone le gardera avec vos mots de passe et vous le proposera tout seul. Vous le retrouverez aussi dans « Mon profil » (onglet Réglages).</p>
    </>,
  ];

  return (
    <div class="overlay">
      <div class="inner">
        <div class="steps">{[0, 1, 2, 3, 4, 5].map((i) => <i class={i <= step ? 'on' : ''} />)}</div>
        <div class="grow">{bodies[step]}</div>
        <div class="actions">
          {step > 0
            ? <button class="link" onClick={() => setStep(step - 1)}>Retour</button>
            : <button class="link" onClick={finish}>Passer</button>}
          {step < 4
            ? <button class="btn teal" disabled={step === 0 && !gender} onClick={() => setStep(step + 1)}>Continuer</button>
            : step === 4
              ? <button class="btn teal" onClick={allowReminders}>Autoriser les rappels</button>
              : <button class="ghost" onClick={finish}>Plus tard</button>}
        </div>
      </div>
    </div>
  );
}
