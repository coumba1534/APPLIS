# Planner du Ramadan (sœurs)

Deux PDF de 43 pages, fabriqués à partir du même dessin :

- `planner-imprimer.pdf` : A4, à imprimer et remplir au stylo ;
- `planner-tablette.pdf` : onglets cliquables à droite, sommaire et jours cliquables, flèches jour précédent / suivant ; à remplir dans GoodNotes, Notability ou Fichiers › Annoter.

Refaire les PDF : `python3 build.py && node pdf.mjs` (vérifie aussi que rien ne dépasse des pages).
`tpl/` : pages de la maquette (couverture, jour, menus, ftour, 10 nuits) ; les autres pages sont écrites dans `build.py`.
Versets tirés de `public/data` (liste `DAILY` : références seulement).
