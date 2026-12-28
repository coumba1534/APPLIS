// Accueil (refait le 17/12/2026, maquette https://claude.ai/artifact/JNVpjuPLfgnudhEbiykgci) :
// bienvenue avec un verset, une question par écran (prénom, sœur/frère, durée, rythme, rappels, compte), puis « Bismillah ».
// Toujours en clair (beige), quel que soit le thème du téléphone. Versets tirés des fichiers de l'appli (ar-hafs.json, fr.json).
import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { update, getState, newId, todayISO, addDays, formatDate } from '../store';
import type { Gender } from '../store';
import { AccountForm } from './Account';
import { allProgrammes, sessionsFor } from '../data/programmes';
import { portion, dayLabel, clampDays, MAX_DAYS } from '../data/khatam';
import { loadArabic, loadFrench, refText, absOf, TOTAL_PAGES } from '../data/quran';
import { isAllah, isRabb } from '../data/divine';
import { khatamName } from './NewKhatam';
import { RamadanNote } from './RamadanNote';
import { askNotifications, notificationsSupported } from '../device';

type Step = 'welcome' | 'login' | 1 | 2 | 3 | 4 | 5 | 6 | 'done';
const LAST = 6;

/** Verset animé mot par mot, puis sa traduction (texte lu dans les fichiers de l'appli). */
function Verse({ s, n, delay = 0.4, size, arOnly = false }: { s: number; n: number; delay?: number; size?: number; arOnly?: boolean }) {
  const [t, setT] = useState<{ ar: string; fr: string } | null>(null);
  useEffect(() => {
    let live = true;
    Promise.all([loadArabic('ar-hafs'), loadFrench()]).then(([ar, fr]) => { if (live) setT({ ar: ar[s - 1][n - 1], fr: fr[s - 1][n - 1] }); }).catch(() => {});
    return () => { live = false; };
  }, [s, n]);
  const style = size ? `font-size:${size}px` : '';
  if (!t) return arOnly ? <div class="onb-ar" style={style}>&nbsp;</div> : null;
  const words = t.ar.split(' ');
  const step = arOnly ? 0.25 : 0.12;
  const after = delay + words.length * step + 0.2;
  const ar = (
    <div class="onb-ar" lang="ar" dir="rtl" style={style}>
      {words.map((w, i) => <><span class={isAllah(w) || isRabb(w) ? 'd' : ''} style={`animation-delay:${(delay + i * step).toFixed(2)}s`}>{w}</span>{' '}</>)}
    </div>
  );
  if (arOnly) return ar;
  return (
    <div class="onb-verse">
      {ar}
      <div class="onb-fr" style={`animation-delay:${after.toFixed(2)}s`}>{t.fr}</div>
      <div class="onb-ref" style={`animation-delay:${(after + 0.2).toFixed(2)}s`}>{refText(absOf(s, n))}</div>
    </div>
  );
}

const Star = ({ x, y, size, dur }: { x: string; y: string; size: number; dur: number }) => (
  <svg class="onb-star" style={`left:${x};top:${y};width:${size}px;height:${size}px;animation-duration:${dur}s`} viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
    <rect x="22" y="22" width="56" height="56" /><rect x="22" y="22" width="56" height="56" transform="rotate(45 50 50)" /><circle cx="50" cy="50" r="12" />
  </svg>
);

const Info = ({ lock, children }: { lock?: boolean; children: ComponentChildren }) => (
  <div class={`onb-info${lock ? ' green' : ''}`}>
    {lock
      ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
      : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M12 8v5M12 16.5v.5" /></svg>}
    <span>{children}</span>
  </div>
);

const DUR_LABEL: Record<string, string> = { '30': '1 mois', '60': '2 mois', '90': '3 mois' };

export function Onboarding({ onDone }: { onDone: () => void }) {
  const init = getState();
  const [step, setStep] = useState<Step>('welcome');
  const [name, setName] = useState(init.name);
  const [gender, setGender] = useState<Gender | null>(init.gender ?? null);
  const [prog, setProg] = useState(init.programmeId);
  const [dur, setDur] = useState<'30' | '60' | '90' | 'custom'>('60');
  // « J'ai déjà un khatm en cours » (commencé sur un mushaf papier, par exemple) : date de début passée.
  const [ongoing, setOngoing] = useState(false);
  const [customDays, setCustomDays] = useState(45);
  const [since, setSince] = useState(addDays(todayISO(), -7));
  const [email, setEmail] = useState(init.accountEmail);
  // « Je commence : Aujourd'hui · Demain · Une autre date » (28/12/2026) : jusqu'à 30 jours plus tard.
  const [when, setWhen] = useState<'today' | 'tomorrow' | 'other'>('today');
  const [later, setLater] = useState(addDays(todayISO(), 2));
  const days = dur === 'custom' ? clampDays(customDays) : Number(dur);
  const today = todayISO();
  const minStart = addDays(today, -(days - 1));
  const maxLater = addDays(today, 30);
  const start = ongoing ? (since < minStart ? minStart : since > today ? today : since)
    : when === 'tomorrow' ? addDays(today, 1)
    : when === 'other' ? (later <= today ? addDays(today, 1) : later > maxLater ? maxLater : later) : today;
  const f = gender !== 'm';
  const progs = allProgrammes().filter((p) => p.id !== 'custom');
  const chosen = progs.find((p) => p.id === prog) ?? progs[0];
  const sample = portion(days, 1);
  const first = sessionsFor(chosen, sample)[0];

  // Le khatm est créé dès que le compte existe : fermer l'appli sur l'écran « Bismillah » ne fait rien perdre.
  const commit = () => {
    update({
      onboarded: true, name: name.trim(), gender, programmeId: chosen.id, groupCode: '',
      khatam: { id: newId(), kind: 'custom', name: khatamName(dur, days), days, start },
      done: [], sessions: {}, catchPlan: null, askUpTo: ongoing && start < today,
    });
    setStep('done');
  };
  const allowReminders = async () => {
    if (notificationsSupported()) await askNotifications();
    setStep(6);
  };

  const num = typeof step === 'number' ? step : 0;
  const back = () => setStep(step === 'login' || step === 1 ? 'welcome' : ((num - 1) as Step));
  const top = (
    <div class="onb-top">
      <button class="onb-back" aria-label="Retour" onClick={back}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
      </button>
      {step !== 'login' && <div class="onb-prog"><i style={`width:${(num / LAST) * 100}%`} /></div>}
    </div>
  );
  const cta = (children: ComponentChildren) => <div class="onb-cta">{children}</div>;

  let body: ComponentChildren;
  if (step === 'welcome') {
    body = (
      <>
        <div class="onb-pat" /><Star x="64%" y="4%" size={140} dur={70} /><Star x="-14%" y="72%" size={160} dur={90} />
        <div class="onb-view">
          <div class="onb-hero onb-in">
            <img class="onb-logo" src="icons/icon-512.png" alt="Logo Khatm" />
            <p class="onb-brand">Khatm al-Qur'an</p>
            <p class="onb-tag">Lire le Coran en entier, à votre rythme, en solo ou ensemble.</p>
            <Verse s={54} n={17} delay={1} />
          </div>
          {cta(<>
            <button class="onb-btn p" onClick={() => setStep(1)}>Commencer</button>
            <button class="onb-btn s" onClick={() => setStep('login')}>J'ai déjà un compte</button>
          </>)}
        </div>
      </>
    );
  } else if (step === 'login') {
    body = (
      <div class="onb-view">{top}
        <div class="onb-grow onb-in">
          <h2 class="onb-q">Bon retour parmi nous</h2>
          <p class="onb-sub">Connectez-vous : votre khatm, vos groupes et vos réglages reviennent sur ce téléphone.</p>
          <AccountForm mode="login" female={f} onCreated={() => { setEmail(getState().accountEmail); setStep(1); }} />
        </div>
      </div>
    );
  } else if (step === 1) {
    body = (
      <div class="onb-view">{top}
        <div class="onb-grow onb-in">
          <h2 class="onb-q">Comment vous appelez-vous&nbsp;?</h2>
          <p class="onb-sub">Votre prénom apparaît dans l'appli et dans vos groupes.</p>
          <label class="onb-field">Prénom
            <input class="onb-inp" type="text" value={name} placeholder="Ex. Aminata ou Moussa" autocomplete="given-name" onInput={(e) => setName((e.target as HTMLInputElement).value)} />
          </label>
          <div class="onb-hello">{name.trim() ? `Assalamou alaykoum, ${name.trim()} 🤍` : ''}</div>
        </div>
        {cta(<button class="onb-btn p" disabled={!name.trim()} onClick={() => setStep(2)}>Continuer</button>)}
      </div>
    );
  } else if (step === 2) {
    body = (
      <div class="onb-view">{top}
        <div class="onb-grow onb-in">
          <h2 class="onb-q">Vous êtes…</h2>
          <p class="onb-sub">Pour vous proposer les bons groupes et les bonnes formules.</p>
          <div class="onb-pair">
            {([['f', 'أخت', 'Une sœur', 'Groupes de sœurs'], ['m', 'أخ', 'Un frère', 'Groupes de frères']] as const).map(([g, ar, t, s]) => (
              <button class="onb-ch gen" aria-pressed={gender === g} onClick={() => setGender(g)}>
                <span class="tick" /><span class="ic" lang="ar">{ar}</span><b>{t}</b><small>{s}</small>
              </button>
            ))}
          </div>
          <Info>Les groupes ne sont pas mixtes. Ce choix ne pourra pas être modifié.</Info>
        </div>
        {cta(<button class="onb-btn p" disabled={!gender} onClick={() => setStep(3)}>Continuer</button>)}
      </div>
    );
  } else if (step === 3) {
    body = (
      <div class="onb-view">{top}
        <div class="onb-grow onb-in">
          <h2 class="onb-q">En combien de temps&nbsp;?</h2>
          <p class="onb-sub">Le Coran est partagé en parts égales, une par jour.</p>
          <div class="onb-list">
            {([['30', 30], ['60', 60], ['90', 90]] as const).map(([id, d]) => (
              <button class="onb-ch row" aria-pressed={dur === id} onClick={() => setDur(id)}>
                <span><b>{DUR_LABEL[id]}</b><small>{d} jours</small></span>
                <span class="onb-big">≈ {Math.round(TOTAL_PAGES / d)}<small>pages / jour</small></span>
              </button>
            ))}
            {ongoing && (
              <button class="onb-ch row" aria-pressed={dur === 'custom'} onClick={() => setDur('custom')}>
                <span><b>Une autre durée</b><small>{dur === 'custom' ? `${days} jours · ${dayLabel(days)}` : 'Vous choisissez le nombre de jours'}</small></span>
              </button>
            )}
          </div>
          {!ongoing && (
            <div class="onb-when">
              <b>Je commence</b>
              <div class="onb-seg" role="group" aria-label="Date de début">
                <button aria-pressed={when === 'today'} onClick={() => setWhen('today')}>Aujourd'hui</button>
                <button aria-pressed={when === 'tomorrow'} onClick={() => setWhen('tomorrow')}>Demain</button>
                <button aria-pressed={when === 'other'} onClick={() => setWhen('other')}>Une autre date</button>
              </div>
              {when === 'other' && (
                <input class="onb-inp" type="date" aria-label="Date de début" value={start} min={addDays(today, 1)} max={maxLater}
                  onInput={(e) => { const v = (e.target as HTMLInputElement).value; if (v) setLater(v); }} />
              )}
              <p class="onb-small">{start === today ? 'Jour 1 aujourd\'hui' : `Jour 1 le ${formatDate(start)}`} · fin prévue le {formatDate(addDays(start, days - 1))}.</p>
            </div>
          )}
          <RamadanNote start={start} days={days} cls="onb-small onb-ram" />
          {!ongoing ? (
            <button class="onb-pill" onClick={() => setOngoing(true)}>J'ai déjà un khatm en cours</button>
          ) : (
            <div class="onb-card">
              <b>J'ai déjà un khatm en cours</b>
              <p>Commencé sur votre mushaf, par exemple ? Choisissez sa durée ci-dessus et sa date de début. À la fin de l'accueil, vous indiquerez où vous vous êtes arrêté{f ? 'e' : ''} : l'appli reprendra à la suite.</p>
              {dur === 'custom' && (
                <label class="onb-field">Durée en jours (1 à {MAX_DAYS})
                  <input class="onb-inp" type="number" min={1} max={MAX_DAYS} value={customDays} onInput={(e) => { const v = parseInt((e.target as HTMLInputElement).value, 10); if (v > 0) setCustomDays(Math.min(MAX_DAYS, v)); }} />
                </label>
              )}
              <label class="onb-field">Date de début
                <input class="onb-inp" type="date" value={start} min={minStart} max={today} onInput={(e) => { const v = (e.target as HTMLInputElement).value; if (v) setSince(v); }} />
              </label>
              <p class="onb-small">Fin prévue : {formatDate(addDays(start, days - 1))}.</p>
              <button class="onb-textbtn" onClick={() => { setOngoing(false); setWhen('today'); if (dur === 'custom') setDur('60'); }}>Non, je commence aujourd'hui</button>
            </div>
          )}
        </div>
        {cta(<button class="onb-btn p" onClick={() => setStep(4)}>Continuer</button>)}
      </div>
    );
  } else if (step === 4) {
    body = (
      <div class="onb-view">{top}
        <div class="onb-grow onb-in">
          <h2 class="onb-q">À quel rythme&nbsp;?</h2>
          <p class="onb-sub">Votre part du jour, répartie selon vos occupations.</p>
          <div class="onb-list">
            {progs.map((p) => (
              <button class="onb-ch" aria-pressed={p.id === chosen.id} onClick={() => setProg(p.id)}>
                <span class="tick" /><b class="sm">{p.name}</b><small>{p.forWho}</small>
                <span class="onb-dots">{sessionsFor(p, sample).map((x) => <i style={`flex:${Math.max(0.3, x.pages).toFixed(2)}`} />)}</span>
              </button>
            ))}
          </div>
        </div>
        {cta(<button class="onb-btn p" onClick={() => setStep(5)}>Continuer</button>)}
      </div>
    );
  } else if (step === 5) {
    body = (
      <div class="onb-view">{top}
        <div class="onb-grow onb-in">
          <h2 class="onb-q">Un rappel au bon moment</h2>
          <p class="onb-sub">Une notification à l'heure de chaque séance, rien de plus.</p>
          <div class="onb-lock">
            <div class="clock">{first.defaultTime.replace(/^0/, '')}</div>
            <div class="onb-notif"><img src="icons/icon-192.png" alt="" /><div><b>{first.label} · votre part du jour</b><span>Pages {first.pageFrom} à {first.pageTo}</span></div></div>
          </div>
          <Verse s={2} n={152} delay={0.9} />
        </div>
        {cta(<>
          <button class="onb-btn p" onClick={allowReminders}>Autoriser les rappels</button>
          <button class="onb-btn g" onClick={() => setStep(6)}>Plus tard</button>
        </>)}
      </div>
    );
  } else if (step === 6) {
    body = (
      <div class="onb-view">{top}
        <div class="onb-grow onb-in">
          <h2 class="onb-q">Gardez votre progression</h2>
          <p class="onb-sub">Changez de téléphone sans rien perdre : khatm, groupes et réglages.</p>
          {email
            ? <Info lock>Compte : {email} ✓</Info>
            : <AccountForm female={f} onCreated={commit} />}
          {!email && <Info lock>Votre e-mail sert seulement à retrouver votre compte. Pas de publicité, rien n'est partagé.</Info>}
        </div>
        {email && cta(<button class="onb-btn p" onClick={commit}>Continuer</button>)}
      </div>
    );
  } else {
    const resumes = ongoing && start < today;
    const tomorrow = addDays(today, 1);
    const startsLabel = resumes ? 'Votre khatm reprend aujourd\'hui' : start === today ? 'Votre khatm commence aujourd\'hui'
      : start === tomorrow ? 'Votre khatm commence demain' : `Votre khatm commence le ${formatDate(start)}`;
    body = (
      <>
        {Array.from({ length: 22 }, (_, i) => <i class="onb-spark" style={`left:${(i * 37) % 94 + 3}%;top:${(i * 53) % 92 + 3}%;animation-delay:${((i % 7) * 0.45).toFixed(2)}s`} />)}
        <div class="onb-view">
          <div class="onb-hero onb-in">
            <Verse s={1} n={1} delay={0.2} size={36} arOnly />
            <p class="onb-brand">{startsLabel}{name.trim() ? `, ${name.trim()}` : ''}</p>
            <div class="onb-chips">
              <span>{DUR_LABEL[dur] ?? `${days} jours`}</span>
              <span>≈ {Math.round(TOTAL_PAGES / days)} pages / jour</span>
              <span>{chosen.name}</span>
            </div>
            <Verse s={17} n={9} delay={1.6} />
          </div>
          {cta(<button class="onb-btn p" onClick={onDone}>{resumes ? 'Reprendre ma lecture' : start > today ? 'Ouvrir l\'appli' : 'Commencer ma lecture'}</button>)}
        </div>
      </>
    );
  }

  return <div class={`onb${step === 'done' ? ' fin' : ''}`} key={String(step)}>{body}</div>;
}
