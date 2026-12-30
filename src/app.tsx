import { useEffect, useRef, useState } from 'preact/hooks';
import { registerOpener, stopFollow } from './follow';
import { useStore, currentDay, update, syncRamadanStart, closeRamadanIfOver, ramadanActive, isCurrentSeason, canJoinRamadan, joinRamadan, rgroupWaiting } from './store';
import { todayISO } from './dates';
import { loadConfig, useConfig, ramadanJoinOpen, ramadanStart } from './config';
import { absOf, juzOf, pageOf } from './data/quran';
import { portion } from './data/khatam';
import { Toast, icons, toast } from './ui';
import { Today, streak } from './screens/Today';
import { Reader, ReaderTarget } from './screens/Reader';
import { Programme } from './screens/Programme';
import { Group, setPendingCode } from './screens/Group';
import { startGroupSync, setNoticeHandler, leaveGroup } from './group';
import { startPush } from './push';
import { startBackup } from './backup';
import type { Notice } from './group';

// Lien d'invitation …/APPLIS/#K7M4QX : on ouvre l'onglet Groupe sur ce code.
const inviteCode = (() => {
  const m = location.hash.match(/^#([A-Za-z0-9]{6})$/);
  if (!m) return '';
  history.replaceState(null, '', location.pathname + location.search);
  setPendingCode(m[1].toUpperCase());
  return m[1];
})();
import { Onboarding } from './screens/Onboarding';
import { Finale } from './screens/Finale';
import { RamadanWelcome } from './screens/RamadanWelcome';
import { RamadanFinale } from './screens/RamadanFinale';
import { NewKhatam } from './screens/NewKhatam';
import type { Choice } from './screens/NewKhatam';
import { startReminders } from './device';
import { Settings } from './screens/Settings';
import { BigSheet } from './screens/BigSheet';
import { Reinstall } from './screens/Reinstall';
import { FollowAskSheet } from './screens/FollowAsk';
import { createPortal } from 'preact/compat';

type Tab = 'today' | 'read' | 'plan' | 'group';
const TABS: [Tab, string][] = [['today', "Aujourd'hui"], ['read', 'Lire'], ['plan', 'Programme'], ['group', 'Groupe']];

/** « Jeudi 17 décembre » : en petites lettres dorées au-dessus du salam (Aujourd'hui, 17/12/2026). */
const todayLabel = () => new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const hijriLabel = () => {
  try {
    const p = new Intl.DateTimeFormat('fr-FR-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(new Date());
    const g = (t: string) => p.find((x) => x.type === t)?.value || '';
    const m = g('month');
    return g('day') && m ? `${g('day')} ${m.charAt(0).toUpperCase() + m.slice(1)} ${g('year')}` : '';
  } catch { return ''; }
};

export function App() {
  const s = useStore();
  // À chaque ouverture, on arrive sur Aujourd'hui (sauf lien d'invitation : onglet Groupe). Lire garde la dernière lecture.
  // L'accueil reste affiché jusqu'au bout (écran « Bismillah »), même une fois le khatm créé.
  const [welcome, setWelcome] = useState(!s.onboarded);
  useEffect(() => { if (!s.onboarded) setWelcome(true); }, [s.onboarded]);
  const [tab, setTabState] = useState<Tab>(() => (inviteCode && s.onboarded ? 'group' : 'today'));
  useEffect(() => { document.documentElement.dataset.tab = tab; }, [tab]);
  /** Message d'un groupe (demande acceptée ou refusée, retrait), affiché en haut de l'écran. */
  const [notice, setNotice] = useState<Notice | null>(null);
  const dayStartJuz = () => (s.khatam ? juzOf(portion(s.khatam, Math.min(Math.max(currentDay(s), 1), s.khatam.days))[0]) : 1);
  const [target, setTargetState] = useState<ReaderTarget>(() => s.readerTarget ?? { mode: 'juz', juz: dayStartJuz() });
  const [newOpen, setNewOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  /** Durée déjà choisie en ouvrant « Nouveau khatm » (rythme touché sur Aujourd'hui). */
  const [newChoice, setNewChoice] = useState<Choice | undefined>(undefined);
  const openNew = (c?: unknown) => { setNewChoice(typeof c === 'string' ? (c as Choice) : undefined); setNewOpen(true); };
  const config = useConfig();
  /** 'bookmark' : on ouvre Lire depuis « Reprendre au marque-page » ; 'resume' : on reprend où on en était. */
  const [start, setStart] = useState<'resume' | 'bookmark'>('resume');
  const setTab = (t: Tab) => { setTabState(t); update({ lastTab: t }); };
  const setTarget = (t: ReaderTarget) => { setTargetState(t); update({ readerTarget: t }); };
  // Position de lecture changée ailleurs (« J'ai lu jusqu'à… ») : l'onglet Lire s'ouvrira là.
  useEffect(() => {
    if (s.readerTarget && JSON.stringify(s.readerTarget) !== JSON.stringify(target)) setTargetState(s.readerTarget);
  }, [s.readerTarget]);
  const [readerTitle, setReaderTitle] = useState<[string, string]>(['Lire', '']);
  const N = s.khatam?.days ?? 0;
  // Écran de fin : affiché une fois, quand on valide le dernier jour d'un khatam (personnel ou du Ramadan).
  const finishedIds = () => [s.khatam, s.ramadan?.khatam].filter((k) => k?.finishedOn).map((k) => k!.id);
  const [finaleSeen, setFinaleSeen] = useState<string[]>(finishedIds);

  useEffect(() => { const id = startReminders(); return () => clearInterval(id); }, []);
  useEffect(() => { setNoticeHandler(setNotice); startGroupSync(); startPush(); startBackup(); }, []);
  // Lien d'invitation ouvert alors que l'appli l'est déjà : on va sur l'onglet Groupe avec ce code.
  const [inviteKey, setInviteKey] = useState(0);
  useEffect(() => {
    const onHash = () => {
      const m = location.hash.match(/^#([A-Za-z0-9]{6})$/);
      if (!m) return;
      history.replaceState(null, '', location.pathname + location.search);
      setPendingCode(m[1].toUpperCase());
      setInviteKey((k) => k + 1);
      setTab('group');
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // Dans un groupe du Ramadan, on fait le khatm du Ramadan : il démarre tout seul au 1er jour (puis l'accueil du Ramadan s'ouvre).
  // Pas avant la 2e personne (30/12/2026) : seule, ce n'est pas encore un groupe ; arrivée plus tard, les nuits passées sont à rattraper.
  useEffect(() => {
    if (s.rgroup && isCurrentSeason(s.rgroup.season) && !rgroupWaiting(s) && canJoinRamadan(s)) joinRamadan();
  });
  // Toujours seule après la 20e nuit (plus personne ne peut rejoindre) : le groupe est fermé, avec un mot doux.
  const closing = useRef(false);
  useEffect(() => {
    const g = s.rgroup;
    if (!g || closing.current || !rgroupWaiting(s) || g.role !== 'admin' || ramadanJoinOpen() || todayISO() < ramadanStart()) return;
    closing.current = true;
    leaveGroup('rgroup', []).then(
      () => toast(`Personne n'a rejoint « ${g.name} » : le groupe est fermé.${s.ramadan ? ' Votre khatm du Ramadan continue.' : ''}`),
      () => { closing.current = false; });
  });
  // Réglages à distance : à l'ouverture et chaque fois qu'on revient dans l'appli.
  useEffect(() => {
    loadConfig();
    const onVisible = () => { if (document.visibilityState === 'visible') loadConfig(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  // La date du Ramadan peut changer (annonce de la lune) : les khatams concernés suivent.
  useEffect(() => { syncRamadanStart(); closeRamadanIfOver(); }, [config.ramadan.start, config.ramadan.days]);
  // Changement de jour, l'appli restée ouverte ou en arrière-plan (22/12/2026, revue : après minuit, Aujourd'hui
  // restait sur la veille) : la date est vérifiée chaque minute et au retour dans l'appli ; si elle a changé, tout l'écran
  // est recalculé (part du jour, retard, date de l'en-tête).
  const [, setDay] = useState(todayISO());
  useEffect(() => {
    const check = () => setDay((d) => { const now = todayISO(); if (now !== d) closeRamadanIfOver(); return now; });
    const id = window.setInterval(check, 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', check); };
  }, []);
  // Fin du Ramadan : vérifiée à l'ouverture et quand on revient dans l'appli.
  useEffect(() => {
    closeRamadanIfOver();
    const onVisible = () => { if (document.visibilityState === 'visible') closeRamadanIfOver(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);
  // Hauteur de l'en-tête, pour coller la barre d'outils de lecture juste en dessous.
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = header.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--top-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const day = currentDay(s);
  // Salam accordé : alayki pour une femme, alayka pour un homme.
  const hello = `Assalamou ${s.gender === 'f' ? 'alayki' : s.gender === 'm' ? 'alayka' : 'alaykoum'}${s.name ? `, ${s.name}` : ''}`;
  const titles: Record<Tab, [string, string]> = {
    today: [hello, ramadanActive(s) ? `Jour ${Math.min(currentDay(s, 'ramadan'), 29)} · ${s.ramadan!.khatam.name}` : s.khatam?.pausedSince && !s.khatam.finishedOn ? 'Votre khatm est en pause' : !s.khatam || s.khatam.finishedOn ? (s.gender === 'm' ? 'Prêt pour un nouveau khatm' : 'Prête pour un nouveau khatm') : day >= 1 && day <= N ? (s.khatam.kind === 'ramadan' ? `Jour ${day} du Ramadan` : `Jour ${day} sur ${N}`) : s.khatam.name],
    read: readerTitle,
    plan: [ramadanActive(s) ? s.ramadan!.khatam.name : s.khatam && !s.khatam.finishedOn ? s.khatam.name : 'Mon programme', 'Mon khatm'],
    group: s.group || s.sgroup || s.rgroup ? [(s.rgroup ?? s.group ?? s.sgroup)!.name, 'Mon groupe'] : ['Mon groupe', 'Ensemble'],
  };

  /** Ouvre Lire : au verset demandé (début de la portion du jour), sinon au marque-page. */
  const openReader = (abs?: number) => {
    stopFollow(false);
    if (abs !== undefined) {
      update({ readerAbs: abs });
      setTarget(s.reader.layout === 'page' ? { mode: 'page', page: pageOf(abs) } : { mode: 'juz', juz: juzOf(abs) });
      setStart('resume');
    } else {
      const b = s.bookmark;
      setTarget(b ? { mode: 'juz', juz: juzOf(absOf(b.s, b.n)) } : { mode: 'juz', juz: dayStartJuz() });
      setStart('bookmark');
    }
    setTab('read');
  };

  registerOpener(openReader);
  const n = streak(s);
  return (
    <div class={`app tab-${tab}${tab === 'today' || tab === 'plan' || tab === 'group' ? ' soft' : ''}`}>
      <header class="top" ref={header}>
        {tab === 'today'
          ? <div class="top-today salam-first"><b>{titles.today[0]}</b><small>{todayLabel()}{hijriLabel() && <span class="hj">{hijriLabel()}</span>}</small></div>
          : tab === 'plan' || tab === 'group' ? <div class="top-today"><small>{titles[tab][1]}</small><b>{titles[tab][0]}</b></div>
          : <div><b>{titles[tab][0]}</b><small>{titles[tab][1]}</small></div>}
        <div class="top-right">
          {n > 0 && <span class="streak" title={`${n} jour${n > 1 ? 's' : ''} d'affilée`} aria-label={`${n} jour${n > 1 ? 's' : ''} d'affilée`}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="#D9A04A" aria-hidden="true"><path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-6 1-9.5z" /></svg>{n}
          </span>}
          {/* Réglages (17/12/2026 : l'onglet Réglages devient cette roue dentée ; Mon compte est dedans). */}
          <button class={`theme-btn${s.accountEmail ? '' : ' dot'}`} aria-label="Réglages" onClick={() => setAccountOpen(true)}>
            <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
          </button>
        </div>
      </header>
      <main>
        {notice?.type === 'accepted' && (
          <div class="card notice-card accepted">
            <p>{`Bienvenue dans le groupe « ${notice.groupName} », bismillah !`}</p>
            <button class="ghost" style="justify-self:start" onClick={() => setNotice(null)}>Fermer</button>
          </div>
        )}
        {notice && notice.type !== 'accepted' && createPortal(
          // Fin d'un groupe ou demande refusée (18/12/2026) : signalé tout de suite, dans une feuille qui monte du bas.
          <BigSheet compact label="Message du groupe" onClose={() => setNotice(null)}>
            <div class="cfs">
              <h3>{notice.type === 'deleted' ? (notice.shared ? 'Khatm partagé supprimé' : 'Groupe supprimé')
                : notice.type === 'removed' ? (s.gender === 'm' ? 'Retiré du groupe' : 'Retirée du groupe') : 'Demande non acceptée'}</h3>
              <div class="cfs-tx"><p>{notice.type === 'deleted'
                ? `L'admin a supprimé ${notice.shared ? 'le khatm partagé' : 'le groupe'} « ${notice.groupName || 'sans nom'} ». Vos autres lectures continuent.`
                : notice.type === 'removed' ? `L'admin vous a ${s.gender === 'm' ? 'retiré' : 'retirée'} du groupe « ${notice.groupName || 'sans nom'} ». Vos autres lectures continuent.`
                : `Votre demande pour rejoindre « ${notice.groupName || 'ce groupe'} » n'a pas été acceptée. Vous pouvez en rejoindre un autre ou créer le vôtre.`}</p></div>
              <button class="btn teal" onClick={() => setNotice(null)}>J'ai compris</button>
            </div>
          </BigSheet>,
          document.body,
        )}
        {!welcome && <Reinstall />}
        {s.onboarded && !welcome && tab !== 'read' && <FollowAskSheet />}
        {tab === 'today' && <Today openReader={openReader} onNewKhatam={openNew} onGroup={() => { setTab('group'); window.scrollTo(0, 0); }} />}
        {tab === 'read' && <Reader target={target} setTarget={setTarget} onTitle={setReaderTitle} start={start} />}
        {tab === 'plan' && <Programme onNewKhatam={openNew} openReader={openReader} />}
        {tab === 'group' && <Group key={inviteKey} />}
      </main>
      <nav class="tabs" aria-label="Navigation">
        {TABS.map(([id, label]) => (
          <button aria-current={tab === id ? 'page' : undefined} onClick={() => { if (id === 'read' && tab === 'read') return; stopFollow(); setStart('resume'); setTab(id); window.scrollTo(0, 0); }}>{icons[id]}{label}</button>
        ))}
      </nav>
      {(!s.onboarded || welcome) && <Onboarding onDone={() => { setWelcome(false); setTab('today'); }} />}
      {[s.ramadan?.khatam, s.khatam].filter((k) => k?.finishedOn && !finaleSeen.includes(k.id)).slice(0, 1).map((k) => (k!.kind === 'ramadan' && k!.id === s.ramadan?.khatam.id
        ? <RamadanFinale khatam={k!} onClose={() => setFinaleSeen([...finaleSeen, k!.id])} onNewKhatam={openNew} />
        : <Finale khatam={k!} onClose={() => setFinaleSeen([...finaleSeen, k!.id])} />))}
      {s.onboarded && s.ramadan && !s.ramadan.welcomed && <RamadanWelcome />}
      {newOpen && <NewKhatam preselect={newChoice} onClose={() => setNewOpen(false)} onStarted={() => { setTab('today'); window.scrollTo(0, 0); }} />}
      {accountOpen && <Settings onClose={() => setAccountOpen(false)} />}
      <Toast />
    </div>
  );
}

