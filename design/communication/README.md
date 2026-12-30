# Kit de lancement (01/12/2026)

Page publiée : https://claude.ai/artifact/652qvT8KmGHK6VQCniWwC9 (visuels, légendes à copier, 7 vidéos).

- `visuels.html` : source des 8 images (statuts 1080×1920, posts carrés 1080×1080). Copier `public/icons/icon-512.png` en `logo.png` à côté, puis `node render.mjs "$PWD"` (Playwright) pour refaire les PNG.
- `kit.html` : la page du kit (légendes avec le lien khatmalquran.app).

## Vidéos (01/12/2026, refaites le 23/12/2026 avec l'appli actuelle)

`videos/` : 7 MP4 verticaux sans musique : part du jour, groupe entre sœurs, Ramadan, installer, khatm déjà commencé, rattrapage, **signaler un problème** (23/12/2026), et la **vidéo de lancement** (30 s, 30/12/2026, faite des captures existantes : `node render.mjs lancement`).

Pour les refaire :
1. Appli construite et servie sur http://localhost:4192/APPLIS/ (dossier `dist` copié dans `<site>/APPLIS`, `python3 -m http.server 4192` dans `<site>`).
2. Émulateur Firebase lancé (groupe, khatm déjà commencé, signaler) : `npx firebase emulators:start --only auth,firestore --project demo-khatm`, base vidée avant `shots-groupe.mjs`.
3. Captures dans `videos/shots/` (outils communs : `lib.mjs`, téléphone iPhone 13 en français, `testMode` coupé, rappels simulés) :
   `node shots-part.mjs`, `node shots-groupe.mjs`, `node shots-freres.mjs` (visuel « entre frères »), `node shots-ramadan.mjs`, `node shots-continuer.mjs 142`, `node shots-rattrapage.mjs`, `node shots-installer.mjs`, `node shots-signaler.mjs`.
   Chaque script note l'endroit des touches dans `shots/taps.js` ; `shots-groupe.mjs` écrit le code du groupe dans `shots/code.js` (repris dans la conversation WhatsApp).
4. Copier `public/icons/icon-512.png` en `design/communication/com/logo.png`, puis `node render.mjs lancement|part|groupe|ramadan|continuer|rattrapage|installer|signaler` (montage `compose.html`, images puis ffmpeg).

Les statuts 1, 2, 3 et 3 bis (`visuels.html`) montrent les vraies captures de `videos/shots/` : refaire les captures avant `node render.mjs "$PWD"`.
Anciens scripts (`shots.mjs`, ancienne interface) : remplacés par `shots-part.mjs`.
