import { render } from 'preact';
import { App } from './app';
import { InstallPage } from './screens/InstallPage';
import { ActionPage, actionParams } from './screens/ActionPage';
import { isStandalone } from './device';
import './styles.css';
import './nozoom';
import './keyboard';
import { applyTheme } from './theme';
import { startUpdates } from './update';

applyTheme();

// Dans Safari ou Chrome, tant que l'appli n'est pas installée : seulement la page d'installation (choix A).
// `khatm-navigateur` = '1' (outils de test) permet d'utiliser l'appli dans le navigateur.
const inBrowser = (() => { try { return localStorage.getItem('khatm-navigateur') === '1'; } catch { return false; } })();
// Lien d'un e-mail du compte (vérifier l'adresse, nouveau mot de passe) : sa propre page, appli installée ou non.
const action = actionParams();
const install = !!action || (!isStandalone() && !inBrowser);
render(action ? <ActionPage {...action} /> : install ? <InstallPage /> : <App />, document.getElementById('app')!);

// Écran d'ouverture « Khatm al-Qur'an » : visible au moins 1,2 seconde, jamais plus de 2 (sécurité dans index.html).
declare global { interface Window { __splashAt?: number; hideSplash?: () => void } }
const shown = Date.now() - (window.__splashAt ?? Date.now());
// Juste après un rechargement de mise à jour (`?maj=`), l'écran d'ouverture a déjà été vu : plus court.
const updated = new URLSearchParams(location.search).has('maj');
window.setTimeout(() => window.hideSplash?.(), install ? 0 : Math.max(0, (updated ? 1000 : 3000) - shown));

// Service worker (hors connexion) et mises à jour appliquées à l'ouverture : src/update.ts.
startUpdates();
