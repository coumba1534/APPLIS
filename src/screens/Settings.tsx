// Réglages (17/12/2026, maquette https://claude.ai/artifact/PHf1FP1DZMGj6TmT948ysR, version 2) :
// ouverts par la roue dentée en haut à droite (l'onglet Réglages disparaît de la barre du bas).
// Bandeau vert et or (profil + chiffres) qui ouvre Mon compte, cartes « Ma lecture au quotidien », « Apparence », « À propos ».
import { useEffect, useState } from 'preact/hooks';
import { useEdgeBack, BackIcon } from './EdgeBack';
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
import { TestTools } from './Reminders';
import { GenderChoice } from './Profile';
import { AccountForm } from './Account';
import { emailVerified, resendVerification, resetPassword, ACCOUNT_ERRORS, lastSyncAt, syncInfo, forceSync } from '../backup';
import { BUILD } from '../update';
import { LogOutSheet, DeleteAccountSheet } from './AccountPage';
import { streak, pagesRead } from './Today';

type View = 'main' | 'account' | 'times' | 'sources' | 'privacy' | 'report';

const P: Record<string, string> = {
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
  clock: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2',
  moon: 'M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z',
  book: 'M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5zM12 6.5v13',
  shield: 'M12 3.5 5 6v5.5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9V6z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.8-3.6 3.8-5.8 7.5-5.8s6.7 2.2 7.5 5.8',
  mail: 'M5.5 5.5h13a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM4 7l8 6 8-6',
  lock: 'M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM8 11V8a4 4 0 0 1 8 0v3',
  key: 'M8 10a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM11 11l8.5-8.5M16 6l2.5 2.5M14 8l2 2',
  out: 'M14 4.5h4.5v15H14M10 8l-4 4 4 4M6 12h9',
  trash: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13',
  flag: 'M5.5 21V4.5M5.5 5h11l-2 4 2 4h-11',
  aa: 'M3.5 18 8 6l4.5 12M5.2 13.8h5.6M15 12.6a3 3 0 0 1 5 .9V18m0-2.6c-.4 1.6-1.4 2.6-2.9 2.6-1.3 0-2.1-.8-2.1-1.8 0-1.4 1.3-2 3.3-2H20',
};
const Icon = ({ k }: { k: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={P[k]} /></svg>
);
const Chev = () => <svg class="st-chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>;

function Row({ icon, tone, title, sub, end, onClick }: { icon: string; tone?: 'o' | 'red'; title: string; sub?: ComponentChildren; end?: ComponentChildren; onClick?: () => void }) {
  const inner = (
    <>
      <span class={`st-tile${tone ? ` ${tone}` : ''}`}><Icon k={icon} /></span>
      <span class="st-tx"><b>{title}</b>{sub && <small>{sub}</small>}</span>
      {end}
    </>
  );
  return onClick ? <button class="st-row" onClick={onClick}>{inner}</button> : <div class="st-row">{inner}</div>;
}

function Medal({ name, big }: { name: string; big?: boolean }) {
  return (
    <span class={`st-medal${big ? ' big' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 58 58"><g fill="#D9B26A"><rect x="13" y="13" width="32" height="32" rx="4" /><rect x="13" y="13" width="32" height="32" rx="4" transform="rotate(45 29 29)" /></g><circle cx="29" cy="29" r="15" fill="#F3ECDF" /></svg>
      <b>{(name.trim()[0] ?? '•').toUpperCase()}</b>
    </span>
  );
}

/** « Synchronisée … » : dernière fois que cet appareil a vu la version en ligne (aide à comprendre un souci). */
function syncLabel() {
  const t = lastSyncAt();
  if (!t) return 'Votre progression est sauvegardée toute seule';
  const min = Math.floor((Date.now() - t) / 60000);
  return `Synchronisée sur vos appareils · ${min < 1 ? "à l'instant" : `il y a ${min} min`}`;
}

/** État de la synchronisation de cet appareil + « Synchroniser maintenant » (30/12/2026, pour comprendre un souci). */
function SyncRow() {
  const [, tick] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => { const t = window.setInterval(() => tick((x) => x + 1), 5000); return () => window.clearInterval(t); }, []);
  const i = syncInfo();
  const ago = (t: number) => { const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
  return (
    <div class="st-box pad st-sync">
      <b>Synchronisation</b>
      <p>{i.err ? `Souci : ${i.err}` : i.at ? `À jour · vérifiée ${ago(i.at)}` : 'Pas encore vérifiée sur cet appareil'}</p>
      <small>Version {BUILD} · appareil {i.dev}{i.base ? ` · copie du ${ago(i.base)}` : ''}</small>
      <button class="btn ghost wide" disabled={busy} onClick={async () => { setBusy(true); await forceSync(); setBusy(false); tick((x) => x + 1); toast(syncInfo().err ? 'La synchronisation n\'a pas pu se faire' : 'Synchronisé'); }}>
        {busy ? 'Un instant…' : 'Synchroniser maintenant'}
      </button>
    </div>
  );
}

/** Mon compte : prénom, e-mail (vérifiée ?), sœur/frère, mot de passe, se déconnecter, supprimer. */
function AccountView() {
  const s = useStore();
  const [verified, setVerified] = useState<boolean | null>(null);
  const [sent, setSent] = useState<'' | 'wait' | 'ok' | 'err'>('');
  const [ask, setAsk] = useState<'' | 'out' | 'del'>('');
  useEffect(() => { if (s.accountEmail) void emailVerified().then(setVerified); }, [s.accountEmail]);
  useEffect(() => { if (ask) document.querySelector('.st-confirm')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [ask]);
  const g = s.gender === 'f' ? 'Une sœur' : s.gender === 'm' ? 'Un frère' : '';
  return (
    <>
      <div class="st-me">
        <Medal name={s.name} big />
        <b>{s.name || 'Mon compte'}</b>
        <small>{s.accountEmail ? syncLabel() : 'Pas encore de compte'}</small>
      </div>
      {s.accountEmail && <SyncRow />}
      {s.accountEmail && verified === false && (
        <div class="st-verify" role="status">
          <span class="st-verify-ic" aria-hidden="true"><Icon k="mail" /></span>
          <div>
            <b>Vérifiez votre adresse e-mail</b>
            <p>Touchez le bouton de l'e-mail reçu de Khatm : c'est votre adresse qui vous permet de retrouver votre lecture sur un nouveau téléphone.</p>
            {sent === 'ok' ? <p class="st-verify-sent">E-mail envoyé à {s.accountEmail}. Regardez aussi dans les indésirables.</p>
              : <button class="st-verify-btn" disabled={sent === 'wait'} onClick={async () => { setSent('wait'); setSent((await resendVerification()) ? 'ok' : 'err'); }}>
                {sent === 'wait' ? 'Un instant…' : 'Renvoyer l\'e-mail'}</button>}
            {sent === 'err' && <p class="st-verify-err">L'e-mail n'est pas parti : vérifiez votre connexion, ou réessayez dans une heure.</p>}
          </div>
        </div>
      )}
      {!s.accountEmail && (
        <>
          <div class="st-sec">Créer mon compte</div>
          <div class="st-box pad st-form">
            <p class="st-p">Pour retrouver votre khatm, vos groupes et vos réglages sur un nouveau téléphone.</p>
            <AccountForm replaceWarning female={s.gender !== 'm'} />
          </div>
        </>
      )}
      <div class="st-sec">Mon profil</div>
      <div class="st-box">
        <label class="st-row">
          <span class="st-tile"><Icon k="user" /></span>
          <span class="st-tx"><b>Prénom</b></span>
          <input class="st-inline" type="text" value={s.name} autocomplete="given-name" maxLength={30} aria-label="Prénom"
            onChange={(e) => { update({ name: (e.target as HTMLInputElement).value.trim() }); toast('Prénom enregistré'); }} />
        </label>
        {s.accountEmail && (
          <Row icon="mail" title="E-mail" sub={<>
            <span class="st-mail">{s.accountEmail}</span>
            {verified === true && <span class="st-ok">Adresse vérifiée ✓</span>}
            {verified === false && <span class="st-warn">Pas encore vérifiée</span>}
          </>} />
        )}
        {g ? <Row icon="lock" title={g} sub="Les groupes ne sont pas mixtes : ce choix ne peut pas être modifié." />
          : <div class="st-row col"><b class="st-q">Vous êtes…</b><GenderChoice value={null} onChange={(x) => { update({ gender: x }); toast('Enregistré'); }} /></div>}
      </div>
      {s.accountEmail && (
        <>
          <div class="st-sec">Sécurité</div>
          <div class="st-box">
            <Row icon="key" title="Changer mon mot de passe" sub="Un lien vous est envoyé par e-mail" end={<Chev />}
              onClick={async () => { const r = await resetPassword(s.accountEmail!); toast(r === 'ok' ? 'E-mail envoyé pour changer le mot de passe' : ACCOUNT_ERRORS[r]); }} />
            <Row icon="out" tone="o" title="Se déconnecter" sub="Votre progression reste dans votre compte" onClick={() => setAsk('out')} end={<Chev />} />
            <Row icon="trash" tone="red" title="Supprimer mon compte" onClick={() => setAsk('del')} end={<Chev />} />
          </div>
          {ask === 'out' && <LogOutSheet onClose={() => setAsk('')} />}
          {ask === 'del' && <DeleteAccountSheet onClose={() => setAsk('')} />}
        </>
      )}
    </>
  );
}

/** « Signaler un problème » : texte libre, envoyé avec quelques informations pour comprendre (src/report.ts). */
function ReportView({ onDone }: { onDone: () => void }) {
  const s = useStore();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const ok = text.trim().length >= 3;
  const send = async () => {
    setBusy(true);
    try {
      const { sendReport } = await import('../report');
      await sendReport(text);
      setSent(true);
    } catch (e) {
      toast((e as Error)?.message === 'offline' ? "Pas de connexion : le message n'est pas parti. Réessayez plus tard." : "Le message n'est pas parti. Réessayez dans un instant.");
    }
    setBusy(false);
  };
  if (sent) return (
    <div class="st-box pad st-report">
      <b>Merci, message bien reçu 🤍</b>
      <p class="note">{s.accountEmail ? `Si besoin, nous vous répondrons à ${s.accountEmail}.` : 'Il nous aide à améliorer l\'appli.'}</p>
      <button class="btn" onClick={onDone}>Revenir aux réglages</button>
    </div>
  );
  return (
    <>
      <p class="st-intro">Dites-nous ce qui s'est passé : sur quel écran, ce que vous avez touché, ce que vous attendiez.</p>
      <div class="st-box pad st-report">
        <textarea rows={7} maxLength={3000} placeholder="Par exemple : en touchant « J'ai lu ce juz », rien ne se passe…" value={text}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} aria-label="Votre message" />
        <p class="note">Envoyé avec : votre prénom{s.accountEmail ? ', l\'e-mail de votre compte (pour vous répondre)' : ''}, la version de l'appli, le modèle de téléphone et l'état de votre lecture (jour, groupes). Rien d'autre.</p>
        <button class="btn" disabled={!ok || busy} onClick={send}>{busy ? 'Un instant…' : 'Envoyer'}</button>
      </div>
    </>
  );
}

/** Confidentialité : même texte que la page publique public/confidentialite.html. */
function PrivacyView() {
  const [html, setHtml] = useState('');
  useEffect(() => {
    fetch('confidentialite.html', { cache: 'no-cache' }).then((r) => r.text())
      .then((t) => setHtml(new DOMParser().parseFromString(t, 'text/html').getElementById('privacy')?.innerHTML ?? ''))
      .catch(() => setHtml('<p>Page indisponible sans connexion.</p>'));
  }, []);
  return <div class="st-box pad privacy" dangerouslySetInnerHTML={{ __html: html.replace(/<h1>.*?<\/h1>/, '') }} />;
}

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: () => void }) {
  return <input type="checkbox" class="switch" aria-label={label} checked={on} onChange={onChange} />;
}

export function Settings({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const config = useConfig();
  const [view, setView] = useState<View>('main');
  const [perm, setPerm] = useState(notificationPermission());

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

  useEffect(() => { document.querySelector('.st')?.scrollTo(0, 0); }, [view]);

  // Glisser depuis le bord gauche pour revenir, comme sur iPhone (sur cette page seulement, pas sur toute l'appli).
  const { inner, handlers } = useEdgeBack(back);
  const titles: Record<View, string> = { main: 'Réglages', account: 'Mon compte', times: 'Heures des séances', sources: 'Sources du texte', privacy: 'Confidentialité', report: 'Signaler un problème' };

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
    reminders = <Row icon="bell" title="Rappels des séances" sub="À l'heure de chaque séance"
      end={<Switch on={s.reminders.sessions} label="Rappels des séances" onChange={() => update({ reminders: { ...s.reminders, sessions: !s.reminders.sessions } })} />} />;
  }

  return (
    <div class="st st-soft" role="dialog" aria-label={titles[view]} {...handlers}>
      <div class="st-in" key={view} ref={inner}>
        <div class="st-bar">
          <button class="st-back" aria-label="Retour" onClick={back}><BackIcon /></button>
          <h2>{titles[view]}</h2>
          <span />
        </div>

        {view === 'main' && (
          <>
            <button class="st-band" onClick={() => setView('account')}>
              <span class="st-who">
                <Medal name={s.name} />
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
              <Row icon="flag" tone="o" title="Signaler un problème" sub="Une erreur, quelque chose d'étrange : dites-le-nous" onClick={() => setView('report')} end={<Chev />} />
              <Row icon="book" tone="o" title="Sources du texte" sub="Mushaf de Médine, traduction Hamidullah" onClick={() => setView('sources')} end={<Chev />} />
              <Row icon="shield" tone="o" title="Confidentialité" sub="Ce que l'appli garde, et où" onClick={() => setView('privacy')} end={<Chev />} />
            </div>
            {config.testMode && <div class="st-test"><TestTools /></div>}
            <p class="st-ver"><img src="icons/icon-192.png" alt="" />Khatm al-Qur'an</p>
          </>
        )}

        {view === 'account' && <AccountView />}
        {view === 'privacy' && <PrivacyView />}
        {view === 'report' && <ReportView onDone={() => setView('main')} />}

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
    </div>
  );
}
