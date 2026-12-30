// Page d'installation : ce qu'on voit en ouvrant le lien de Khatm dans Safari ou Chrome, tant que l'appli
// n'est pas installée sur l'écran d'accueil (choix A, validé le 26/11/2026 : pas d'usage dans le navigateur).
// Sur iPhone, l'appli du navigateur et l'appli installée n'ont pas les mêmes données : on installe d'abord.
import { useEffect, useState } from 'preact/hooks';
import { isIOS, canPromptInstall, onInstallAvailable, promptInstall } from '../device';
import { useConfig, ramadanVisible, ramadanName, daysToRamadan } from '../config';

/** Lune qui grandit : `f` = part éclairée, de 0 à 1. */
function Lune({ f, lit, dark }: { f: number; lit: string; dark: string }) {
  const r = 10, k = 1 - 2 * f;
  const d = `M12 2 A10 10 0 0 1 12 22 A${Math.abs(k * r)} 10 0 0 ${k > 0 ? 0 : 1} 12 2Z`;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r={r} fill={dark} />{f > 0 && <path d={d} fill={lit} />}</svg>;
}

const ICONS = {
  part: <svg viewBox="0 0 24 24"><path d="M4 6h10M4 12h10M4 18h7" /><path d="m15 17 2 2 4-4" /></svg>,
  rappel: <svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>,
  groupe: <svg viewBox="0 0 24 24"><circle cx="9" cy="9" r="3.2" /><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6" /><circle cx="17" cy="8" r="2.5" /><path d="M16 13.6c2.4 0 4 1.4 4.5 4" /></svg>,
  mushaf: <svg viewBox="0 0 24 24"><path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z" /><path d="M12 6.5v13" /></svg>,
};

const STARS = Array.from({ length: 40 }, () => ({ left: Math.random() * 100, top: Math.random() * 70, o: 0.25 + Math.random() * 0.6 }));

export function InstallPage() {
  useConfig();
  const [ios, setIos] = useState(() => !/android/i.test(navigator.userAgent));
  const [, refresh] = useState(0);
  const [away, setAway] = useState(true);
  useEffect(() => onInstallAvailable(() => refresh((x) => x + 1)), []);
  // Le bouton du bas s'efface en haut de page et une fois arrivé aux étapes.
  useEffect(() => {
    const f = () => {
      const cta = document.querySelector('.ip-hero .ip-cta')?.getBoundingClientRect();
      const inst = document.getElementById('installer')?.getBoundingClientRect();
      setAway(!cta || cta.bottom > 0 || !inst || inst.top < window.innerHeight);
    };
    f();
    window.addEventListener('scroll', f, { passive: true });
    return () => window.removeEventListener('scroll', f);
  }, []);
  const toSteps = (e: Event) => {
    e.preventDefault();
    document.getElementById('installer')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const n = daysToRamadan();
  const showRamadan = ramadanVisible() && n > 0;
  const appleMobile = isIOS();

  return (
    <div class="ip">
      <section class="ip-hero">
        <div class="ip-stars" aria-hidden="true">{STARS.map((s) => <i style={{ left: `${s.left}%`, top: `${s.top}%`, opacity: s.o }} />)}</div>
        <div class="ip-in">
          <div class="ip-brand"><img src="icons/icon-192.png" alt="" />Khatm al-Qur'an</div>
          {showRamadan && (
            <div class="ip-rband"><span>🌙</span><div><b>{ramadanName()} dans {n} jour{n > 1 ? 's' : ''}</b><small>Faites votre khatm du Ramadan, seul ou en groupe : le Coran en entier en 29 nuits.</small></div></div>
          )}
          <h1>Lisez le Coran <em>en entier</em>, à votre rythme.</h1>
          <p class="ip-sub">Votre part du jour, prête chaque matin. Un rappel au bon moment. Vos proches à vos côtés, jusqu'au khatm.</p>
          <div class="ip-moons" aria-hidden="true">
            {Array.from({ length: 30 }, (_, i) => <span style={{ animationDelay: `${(i * 0.035).toFixed(2)}s` }}><Lune f={Math.min(1, (i + 1) / 15)} lit={i < 6 ? '#D9A441' : 'rgba(241,217,166,.28)'} dark="rgba(244,234,214,.08)" /></span>)}
            <div class="ip-lbl">Une lune de plus à chaque jour lu, jusqu'au khatm</div>
          </div>
          <a class="ip-cta" href="#installer" onClick={toSteps}>Installer Khatm al-Qur'an sur votre écran d'accueil<small>gratuit · 3 gestes · 30 secondes</small></a>
          <div class="ip-free">Sans publicité · sans abonnement · marche sans internet</div>
        </div>
      </section>

      <section class="ip-show">
        <div class="ip-in">
          <h2>Une vraie appli, <em>sur votre écran d'accueil</em>.</h2>
          <p class="ip-lead">Une icône, un écran plein, des rappels : une fois installée, Khatm s'ouvre et se comporte comme les applis que vous connaissez.</p>
          <div class="ip-notif"><img src="icons/icon-192.png" alt="" /><div><b>Après Fajr · Jour 12</b>Pages 111 à 115. Bismillah !</div></div>
          <div class="ip-phone" aria-label="Aperçu de l'appli Khatm">
            <div class="ip-scr">
              <div class="ip-top"><b>Assalamou alayki, Aïcha</b><span>Jour 12 sur 60</span></div>
              <div class="ip-body">
                <div class="ip-night">
                  <div class="ip-r"><b>Mon khatm · 2 mois</b><small>12 / 60</small></div>
                  <div class="ip-bar"><i /></div>
                  <div class="ip-mini">{Array.from({ length: 10 }, (_, i) => <Lune f={Math.min(1, (i + 3) / 12)} lit={i < 2 ? '#D9A441' : 'rgba(241,217,166,.3)'} dark="rgba(244,234,214,.1)" />)}</div>
                  <small>Encore 48 jours · courage !</small>
                </div>
                <div class="ip-card">
                  <b>Aujourd'hui · pages 111 à 120</b>
                  <div class="ip-chk on"><i>✓</i>Après Fajr · pages 111 à 115</div>
                  <div class="ip-chk"><i />Avant de dormir · pages 116 à 120</div>
                </div>
                <div class="ip-card">
                  <b>Les sœurs du quartier · 9 sur 12 à jour</b>
                  <div class="ip-chk on"><i>✓</i>Aïcha · jour 12 lu</div>
                  <div class="ip-chk on"><i>✓</i>Mariam · jour 12 lu</div>
                  <div class="ip-chk"><i />Fatou · pas encore aujourd'hui</div>
                </div>
              </div>
              <div class="ip-nav"><span class="on">Aujourd'hui</span><span>Lire</span><span>Programme</span><span>Groupe</span></div>
            </div>
          </div>
          <div class="ip-feats">
            <div class="ip-feat"><div class="ip-ic">{ICONS.part}</div><div><b>Votre part du jour, toute prête</b><span>Le Coran découpé sur la durée que vous choisissez : un mois, deux mois, un an…</span></div></div>
            <div class="ip-feat"><div class="ip-ic">{ICONS.rappel}</div><div><b>Un rappel au bon moment</b><span>Après Fajr, avant de dormir : vous choisissez, l'appli vous le rappelle.</span></div></div>
            <div class="ip-feat"><div class="ip-ic">{ICONS.groupe}</div><div><b>En groupe, entre sœurs ou entre frères</b><span>Avancez ensemble, voyez qui a lu aujourd'hui. Avec un oustaz ou une oustaza, chacun dans sa section.</span></div></div>
            <div class="ip-feat"><div class="ip-ic">{ICONS.mushaf}</div><div><b>Le mushaf de Médine, même sans réseau</b><span>Page par page ou en continu, avec la traduction de Hamidullah.</span></div></div>
          </div>
        </div>
      </section>

      <section class="ip-install" id="installer">
        <div class="ip-in">
          <h2>Installez-la en <em>30 secondes</em>.</h2>
          <div class="ip-box">
            <div class="ip-tabs" role="tablist">
              <button role="tab" aria-selected={ios} onClick={() => setIos(true)}>iPhone</button>
              <button role="tab" aria-selected={!ios} onClick={() => setIos(false)}>Android</button>
            </div>
            {ios ? (
              <ol class="ip-steps">
                <li><div class="ip-st"><span>Dans <b>Safari</b>, touchez <b>Partager</b>.</span>
                  <div class="ip-shot"><span class="ip-ui hl"><svg viewBox="0 0 24 24"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" /><path d="M6 11H5v10h14V11h-1" /></svg>Partager</span></div>
                  <small>Vous ne le voyez pas ? Touchez d'abord ⋯ en bas à droite. Lien ouvert dans WhatsApp, Instagram ou Facebook : ⋯ › « Ouvrir dans Safari ».</small></div></li>
                <li><div class="ip-st"><span>Choisissez <b>Sur l'écran d'accueil</b>.</span>
                  <div class="ip-shot"><span class="ip-ui hl"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M12 8v8M8 12h8" /></svg>Sur l'écran d'accueil</span></div></div></li>
                <li><div class="ip-st"><span>Le nom <b>Khatm al-Qur'an</b> est déjà écrit : touchez <b>Ajouter</b>. C'est fait !</span></div></li>
              </ol>
            ) : (
              <ol class="ip-steps">
                {canPromptInstall() && (
                  <li><div class="ip-st"><span>Touchez simplement ce bouton :</span>
                    <button class="ip-cta small" onClick={() => void promptInstall()}>Installer Khatm al-Qur'an sur votre écran d'accueil</button></div></li>
                )}
                <li><div class="ip-st"><span>Dans <b>Chrome</b>, touchez le menu <b>⋮</b> en haut à droite.</span>
                  <div class="ip-shot"><span class="ip-ui hl">⋮</span></div>
                  <small>Chrome propose parfois « Installer » tout seul en bas de l'écran : touchez-le, c'est encore plus rapide.</small></div></li>
                <li><div class="ip-st"><span>Choisissez <b>Installer l'application</b> (ou <b>Ajouter à l'écran d'accueil</b>).</span>
                  <div class="ip-shot"><span class="ip-ui hl"><img src="icons/icon-192.png" alt="" />Installer l'application</span></div></div></li>
                <li><div class="ip-st"><span>Confirmez avec <b>Installer</b>. C'est fait !</span></div></li>
              </ol>
            )}
            <div class="ip-done">
              <img src="icons/icon-192.png" alt="" />
              <b>Ouvrez Khatm al-Qur'an depuis son icône</b>
              <span>Choisissez votre rythme, autorisez les rappels : votre khatm commence. Bismillah !</span>
            </div>
          </div>
          {!appleMobile && !/android/i.test(navigator.userAgent) && (
            <p class="ip-desk">Sur ordinateur : dans Chrome ou Edge, touchez l'icône d'installation à droite de la barre d'adresse. Sur Mac avec Safari : Fichier › Ajouter au Dock.</p>
          )}
          <div class="ip-trust"><span>Gratuit</span><span>Sans publicité</span><span>Sans abonnement</span><span>Hors connexion</span><span>Se met à jour toute seule</span></div>
        </div>
      </section>

      <section>
        <div class="ip-in ip-qa">
          <details><summary>Et pendant le Ramadan ?</summary><p>À l'approche du Ramadan, l'appli vous propose le khatm du Ramadan : le Coran en entier en 29 nuits, seul ou en groupe. Votre khatm habituel se met en pause pendant le mois, puis reprend tout seul après l'Aïd.</p></details>
          <details><summary>Comment l'avoir sur mon téléphone ?</summary><p>Khatm s'installe depuis cette page, sur l'écran d'accueil, en 3 gestes. Elle s'ouvre et fonctionne comme une appli, et se met à jour toute seule.</p></details>
          <details><summary>Ça marche sans internet ?</summary><p>Oui. Après la première ouverture, le Coran, la traduction et votre programme restent sur le téléphone. Internet sert seulement aux groupes, à la sauvegarde et aux rappels.</p></details>
          <details><summary>C'est vraiment gratuit ?</summary><p>Oui, entièrement : pas de publicité, pas d'abonnement. Un simple compte (votre e-mail) garde votre progression si vous changez de téléphone.</p></details>
          <details><summary>Et mes données ?</summary><p>Votre progression reste sur votre téléphone. Seul ce qui sert aux groupes et à la sauvegarde (chiffrée) est envoyé. <a href="confidentialite.html">Tout est expliqué ici.</a></p></details>
          <p class="ip-foot">Une question ? khatmalquran.app@gmail.com</p>
        </div>
      </section>

      <div class={`ip-sticky ${away ? 'away' : ''}`}><a class="ip-cta" href="#installer" onClick={toSteps}>Installer Khatm al-Qur'an sur votre écran d'accueil</a></div>
    </div>
  );
}
