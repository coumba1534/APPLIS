// Réglages (17/12/2026, maquette https://claude.ai/artifact/PHf1FP1DZMGj6TmT948ysR, version 2) :
// ouverts par la roue dentée en haut à droite (l'onglet Réglages disparaît de la barre du bas).
// Bandeau vert et or (profil + chiffres) qui ouvre Mon compte, cartes « Ma lecture au quotidien », « Apparence », « À propos ».
import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { useStore, update, currentDay, setReminderTime, activeTrackId, getTrack } from '../store';
import { setTheme } from '../theme';
import { pushActive, testPush } from '../push';
import { useConfig } from '../config';
import { programmeOf, sessionsFor } from '../data/programmes';
import { portion, pagesLabel } from '../data/khatam';
import { TOTAL_PAGES } from '../data/quran';
import { askNotifications, notificationPermission, notificationsSupported, notify, timeFor, isIOS, isStandalone } from '../device';
import { toast } from '../ui';
import { APP_NAME } from '../brand';
import { PrivacySheet, TestTools } from './Reminders';
import { ProfileCard } from './Profile';
import { LogOut, DeleteAccount } from './AccountPage';
import { streak, pagesRead } from './Today';

type View = 'main' | 'account' | 'times' | 'sources';

const P: Record<string, string> = {
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
  clock: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2',
  moon: 'M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z',
  book: 'M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5zM12 6.5v13',
  shield: 'M12 3.5 5 6v5.5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9V6z',
  aa: 'M3.5 18 8 6l4.5 12M5.2 13.8h5.6M15 12.6a3 3 0 0 1 5 .9V18m0-2.6c-.4 1.6-1.4 2.6-2.9 2.6-1.3 0-2.1-.8-2.1-1.8 0-1.4 1.3-2 3.3-2H20',
};
const Icon = ({ k }: { k: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={P[k]} /></svg>
);
const Chev = () => <svg class="st-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>;

function Row({ icon, tone, title, sub, end, onClick }: { icon: string; tone?: 'o'; title: string; sub?: ComponentChildren; end?: ComponentChildren; onClick?: () => void }) {
  const inner = (
    <>
      <span class={`st-tile${tone ? ` ${tone}` : ''}`}><Icon k={icon} /></span>
      <span class="st-tx"><b>{title}</b>{sub && <small>{sub}</small>}</span>
      {end}
    </>
  );
  return onClick ? <button class="st-row" onClick={onClick}>{inner}</button> : <div class="st-row">{inner}</div>;
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: () => void }) {
  return <input type="checkbox" class="switch" aria-label={label} checked={on} onChange={onChange} />;
}

export function Settings({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const config = useConfig();
  const [view, setView] = useState<View>('main');
  const [perm, setPerm] = useState(notificationPermission());
  const [privacy, setPrivacy] = useState(false);

  const id = activeTrackId(s);
  const t = id ? getTrack(s, id) : null;
  const hasSessions = !!t && !t.khatam.finishedOn;
  const prog = programmeOf(s, id ?? 'personal');
  const N = t?.khatam.days ?? 30;
  const day = Math.min(Math.max(id ? currentDay(s, id) : 1, 1), N);
  const sessions = sessionsFor(prog, portion(t?.khatam ?? N, day));
  const times = sessions.map((x) => timeFor(prog.id, x.index, x.defaultTime));

  // Chiffres du bandeau : khatms terminés, pages lues (historique + lectures en cours), jours d'affilée.
  const mineH = s.history.filter((h) => h.kind !== 'shared');
  const done = mineH.filter((h) => h.status === 'done').length + (s.khatam?.finishedOn ? 1 : 0);
  let pages = mineH.reduce((n, h) => n + (h.pages ?? (h.status === 'done' ? TOTAL_PAGES : 0)), 0);
  if (s.khatam) pages += s.khatam.finishedOn ? TOTAL_PAGES : pagesRead(s, 'personal', currentDay(s, 'personal'));
  if (s.ramadan && !s.ramadan.khatam.finishedOn) pages += pagesRead(s, 'ramadan', currentDay(s, 'ramadan'));
  const n = streak(s);

  const back = () => (view === 'main' ? onClose() : setView('main'));
  const titles: Record<View, string> = { main: 'Réglages', account: 'Mon compte', times: 'Heures des séances', sources: 'Sources du texte' };

  let reminders: ComponentChildren;
  if (!notificationsSupported()) {
    reminders = <Row icon="bell" title="Rappels" sub={isIOS() && !isStandalone()
      ? 'Ajoutez d\'abord l\'appli à l\'écran d\'accueil, puis ouvrez-la depuis son icône.'
      : 'Ce navigateur ne permet pas les notifications.'} />;
  } else if (perm === 'denied') {
    reminders = <Row icon="bell" title="Rappels bloqués" sub={isIOS() ? 'Pour les activer : Réglages de l\'iPhone › Notifications › Khatm' : 'Pour les activer : réglages du téléphone › Applications › Khatm › Notifications'} />;
  } else if (perm !== 'granted') {
    reminders = <Row icon="bell" title="Rappels" sub="Pas encore autorisés" end={
      <button class="st-pill" onClick={() => askNotifications().then((p) => { setPerm(p); toast(p === 'granted' ? 'Rappels autorisés' : 'Rappels non autorisés'); })}>Autoriser</button>} />;
  } else {
    reminders = <Row icon="bell" title="Rappels des séances" sub={pushActive() ? 'Même quand l\'appli est fermée' : 'À l\'heure de chaque séance'}
      end={<Switch on={s.reminders.sessions} label="Rappels des séances" onChange={() => update({ reminders: { ...s.reminders, sessions: !s.reminders.sessions } })} />} />;
  }

  return (
    <div class="st" role="dialog" aria-label={titles[view]}>
      <div class="st-in" key={view}>
        <div class="st-bar">
          <button class="st-back" aria-label="Retour" onClick={back}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </button>
          <h2>{titles[view]}</h2>
          <span />
        </div>

        {view === 'main' && (
          <>
            <button class="st-band" onClick={() => setView('account')}>
              <span class="st-who">
                <span class="st-medal" aria-hidden="true">
                  <svg viewBox="0 0 58 58"><g fill="#D9B26A"><rect x="13" y="13" width="32" height="32" rx="4" /><rect x="13" y="13" width="32" height="32" rx="4" transform="rotate(45 29 29)" /></g><circle cx="29" cy="29" r="15" fill="#F3ECDF" /></svg>
                  <b>{(s.name.trim()[0] ?? '•').toUpperCase()}</b>
                </span>
                <span class="st-tx"><b>{s.name || 'Mon compte'}</b>
                  <small>{[s.gender === 'f' ? 'Une sœur' : s.gender === 'm' ? 'Un frère' : '', s.accountEmail || 'Pas encore de compte'].filter(Boolean).join(' · ')}</small></span>
                {!s.accountEmail && <span class="st-dot" aria-label="Compte à créer" />}
                <Chev />
              </span>
              <span class="st-kpis">
                <span><b>{done}</b>khatm{done > 1 ? 's' : ''} terminé{done > 1 ? 's' : ''}</span>
                <span><b>{pages.toLocaleString('fr-FR')}</b>pages lues</span>
                <span><b>{n}</b>jour{n > 1 ? 's' : ''} d'affilée</span>
              </span>
              <svg class="st-wave" viewBox="0 0 304 10" preserveAspectRatio="none" aria-hidden="true">
                <path d={Array.from({ length: 19 }, (_, i) => `M${i * 16} 5 q4 -5 8 0 t8 0`).join(' ')} fill="none" stroke="#D9B26A" stroke-width="1" />
              </svg>
            </button>

            <div class="st-sec">Ma lecture au quotidien</div>
            <div class="st-box">
              {reminders}
              {hasSessions && (
                <Row icon="clock" title="Heures des séances" onClick={() => setView('times')} end={<Chev />}
                  sub={<span class="st-hrs">{times.map((x) => <span>{x.replace(/^0/, '')}</span>)}</span>} />
              )}
              {hasSessions && perm === 'granted' && (
                <Row icon="moon" title={`Si je n'ai pas fini`} sub="Un rappel vers 21 h s'il reste des pages"
                  end={<Switch on={s.reminders.lateEvening} label="Rappel du soir" onChange={() => update({ reminders: { ...s.reminders, lateEvening: !s.reminders.lateEvening } })} />} />
              )}
            </div>

            <div class="st-sec">Apparence</div>
            <div class="st-box pad">
              <div class="st-themes" role="radiogroup" aria-label="Apparence">
                {([['light', 'Clair', '#FBF8F2', '#1F5C52'], ['dark', 'Sombre', '#12201D', '#6FC1AE'], ['auto', 'Auto', 'linear-gradient(90deg,#FBF8F2 50%,#12201D 50%)', '#B8862F']] as const).map(([k, label, bg, fg]) => (
                  <button role="radio" aria-checked={(s.theme ?? 'auto') === k} onClick={() => setTheme(k)}>
                    <span class="st-sample" style={`background:${bg}`}><i style={`background:${fg};width:80%`} /><i style={`background:${fg};opacity:.5;width:55%`} /></span>{label}
                  </button>
                ))}
              </div>
              {(s.theme ?? 'auto') === 'auto' && <p class="note">Comme le téléphone : sombre si le téléphone est en mode sombre.</p>}
            </div>

            <div class="st-sec">À propos</div>
            <div class="st-box">
              <Row icon="book" tone="o" title="Sources du texte" sub="Mushaf de Médine, traduction Hamidullah" onClick={() => setView('sources')} end={<Chev />} />
              <Row icon="shield" tone="o" title="Confidentialité" sub="Ce que l'appli garde, et où" onClick={() => setPrivacy(true)} end={<Chev />} />
            </div>
            {config.testMode && <div class="st-test"><TestTools /></div>}
            <p class="st-ver"><img src="icons/icon-192.png" alt="" />Khatm al-Qur'an</p>
          </>
        )}

        {view === 'account' && (
          <div class="st-account">
            <p class="st-intro">Il garde votre progression d'un téléphone à l'autre.</p>
            <ProfileCard />
            {s.accountEmail && <LogOut />}
            {s.accountEmail && <DeleteAccount />}
          </div>
        )}

        {view === 'times' && (
          <>
            <p class="st-intro">Programme « {prog.name} ». Touchez une heure pour la changer.</p>
            <div class="st-box">
              {sessions.map((x) => (
                <Row icon="clock" title={x.label} sub={x.detail ? `${x.detail} · ${pagesLabel(x.pages)}` : pagesLabel(x.pages)}
                  end={<input type="time" class="st-time" aria-label={`Heure du rappel ${x.label}`} value={timeFor(prog.id, x.index, x.defaultTime)}
                    onChange={(e) => { const v = (e.target as HTMLInputElement).value; setReminderTime(prog.id, x.index, v); toast(`Rappel réglé à ${v}`); }} />} />
              ))}
            </div>
            <p class="st-intro" style="margin-top:10px">Pour changer de programme : onglet Programme.</p>
            {perm === 'granted' && (pushActive()
              ? <button class="st-line" onClick={() => testPush(60).then((ok) => toast(ok ? 'Rappel de test dans une minute : fermez l\'appli pour le voir arriver' : "Le rappel de test n'a pas pu être programmé"))}>Rappel de test (dans 1 minute)</button>
              : <button class="st-line" onClick={() => notify(APP_NAME, 'Ceci est un rappel de test. Bismillah !').then(() => toast('Rappel de test envoyé'))}>Envoyer un rappel de test</button>)}
          </>
        )}

        {view === 'sources' && (
          <div class="st-box">
            <Row icon="book" tone="o" title="Mushaf de Médine" sub="Écriture officielle : Complexe du Roi Fahd (KFGQPC)" />
            <Row icon="book" tone="o" title="Autres écritures" sub="The Noble Qur'an Encyclopedia" />
            <Row icon="book" tone="o" title="Traduction" sub="Muhammad Hamidullah (tanzil.net)" />
            <Row icon="aa" tone="o" title="Noms des sourates" sub="Police de quran.com (licence MIT)" />
          </div>
        )}
      </div>
      {privacy && <PrivacySheet onClose={() => setPrivacy(false)} />}
    </div>
  );
}
