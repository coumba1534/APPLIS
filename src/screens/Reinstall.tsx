// Mise à jour qui demande de réinstaller l'appli (18/12/2026, à sa demande) : les autres mises à jour s'appliquent
// seules à l'ouverture (src/update.ts) ; seules l'icône et le nom de l'écran d'accueil ne changent, sur iPhone,
// qu'en réinstallant. Pour le demander : augmenter INSTALL_REV et écrire la raison dans REINSTALL_WHY.
// Sur iPhone, une appli réinstallée repart avec un stockage vide : elle enregistre alors la révision actuelle.
// Android met l'icône à jour tout seul : rien à demander.
import { useState } from 'preact/hooks';
import { createPortal } from 'preact/compat';
import { BigSheet } from './BigSheet';
import { useStore, todayISO } from '../store';
import { isIOS, isStandalone } from '../device';
import { toast } from '../ui';

export const INSTALL_REV = 1;
const REINSTALL_WHY = "L'icône de Khatm a changé.";
const KEY = 'khatm-install-rev';
const LATER = 'khatm-reinstall-plus-tard';

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* stockage bloqué */ } };

/** À l'ouverture : true si cette installation est plus ancienne que la révision demandée. */
function needsReinstall(): boolean {
  const have = Number(read(KEY));
  if (!have) { write(KEY, String(INSTALL_REV)); return false; } // nouvelle installation ou premier passage
  if (have >= INSTALL_REV) return false;
  if (!(isIOS() && isStandalone()) && read('khatm-reinstall-test') !== '1') { write(KEY, String(INSTALL_REV)); return false; }
  return read(LATER) !== todayISO();
}

export function Reinstall() {
  const s = useStore();
  const [open, setOpen] = useState(needsReinstall);
  if (!open || !s.onboarded) return null;
  const url = location.origin + location.pathname;
  const later = () => { write(LATER, todayISO()); setOpen(false); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast('Adresse copiée'); } catch { toast(url); }
  };
  const f = s.gender !== 'm';
  return createPortal(
    <BigSheet compact label="Réinstaller l'appli" onClose={later}>
      <div class="cfs reinstall">
        <h3>Une mise à jour demande de réinstaller l'appli</h3>
        <div class="cfs-tx">
          <p>{REINSTALL_WHY} Sur iPhone, ce changement n'apparaît qu'en réinstallant l'appli. Cela prend une minute.</p>
          {s.accountEmail
            ? <p class="ri-ok">✓ {f ? 'Vous êtes connectée' : 'Vous êtes connecté'} ({s.accountEmail}) : votre lecture et vos groupes reviendront.</p>
            : <p class="ri-warn">Créez d'abord votre compte (roue dentée › Mon compte) : sans lui, votre lecture serait perdue.</p>}
          <ol class="ri-steps">
            <li>Appuyez longuement sur l'icône Khatm de l'écran d'accueil, puis « Supprimer l'app ».</li>
            <li>Ouvrez Safari à l'adresse <b>{url.replace(/^https?:\/\//, '')}</b>.</li>
            <li>Touchez Partager, puis « Sur l'écran d'accueil ».</li>
            <li>Ouvrez Khatm, puis « J'ai déjà un compte » et connectez-vous.</li>
          </ol>
        </div>
        <button class="btn teal" onClick={copy}>Copier l'adresse</button>
        <button class="cfs-no" onClick={later}>Plus tard</button>
      </div>
    </BigSheet>,
    document.body,
  );
}
