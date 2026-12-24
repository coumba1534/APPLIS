# Planner du Ramadan (sœurs)

Deux PDF de 43 pages, fabriqués à partir du même dessin :

- `planner-imprimer.pdf` : A4, à imprimer et remplir au stylo ;
- `planner-tablette.pdf` : onglets cliquables à droite, sommaire et jours cliquables, flèches jour précédent / suivant ; à remplir dans GoodNotes, Notability ou Fichiers › Annoter.

Refaire les PDF : `python3 build.py && node pdf.mjs && python3 fields.py` (`pdf.mjs` vérifie que rien ne dépasse et note la place de chaque case, rond et ligne ; `fields.py` en fait de vrais champs du PDF : cases à cocher et champs texte, car l'iPhone ne reconnaît pas seul les cases dessinées). Une ligne d'écriture sans hauteur propre se marque `data-line="1"`, un rond ou une goutte dessinés autrement `data-cb`.
`tpl/` : pages de la maquette (couverture, jour, menus, ftour, 10 nuits) ; les autres pages sont écrites dans `build.py`.
Versets tirés de `public/data` (liste `DAILY` : références seulement).
