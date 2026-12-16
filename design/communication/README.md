# Kit de lancement (01/12/2026)

Page publiée : https://claude.ai/artifact/652qvT8KmGHK6VQCniWwC9 (visuels, légendes à copier, 5 scénarios de vidéos).

- `visuels.html` : source des 8 images (statuts 1080×1920, posts carrés 1080×1080). Copier `public/icons/icon-512.png` en `logo.png` à côté, puis `node render.mjs "$PWD"` (Playwright) pour refaire les PNG.
- `kit.html` : la page du kit (légendes avec le lien actuel de l'appli : à remplacer par khatmalquran.app quand le domaine sera acheté).

## Vidéos (01/12/2026)

`videos/` : 6 MP4 verticaux sans musique (part du jour, groupe entre sœurs, Ramadan, installer, khatm déjà commencé : `node shots-continuer.mjs 142` puis `node render.mjs continuer`, 10/12/2026 ; rattrapage sur plusieurs jours : `node shots-rattrapage.mjs` puis `node render.mjs rattrapage`, 11/12/2026). Les captures (`shots/`) et `com/logo.png` (dans `design/communication/`, copie de `public/icons/icon-512.png`) sont à recréer avant le montage.
Pour les refaire : appli construite et servie sur http://localhost:4192/APPLIS/ (dossier `dist` servi sous `/APPLIS`), émulateur Firebase lancé (pour le groupe) ;
`node shots.mjs`, `node shots-groupe.mjs`, `node shots-ramadan.mjs` (captures dans `shots/`), puis `node render.mjs part|groupe|ramadan|installer` (montage `compose.html`, images puis ffmpeg).
Le montage utilise `design/communication/com/logo.png` (chemin `../com/logo.png` vu depuis `videos/`) : copier `public/icons/icon-512.png` à cet endroit. Le code du groupe montré dans la conversation est écrit dans `compose.html`.
