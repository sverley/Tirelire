# Versions

Le travail est tiré et ordonné par les versions (D87). Chacune livre un outil utilisable, auquel la
suivante ajoute. Une version garantit un usage, nouveau ou prolongé (description,
section « Usages »), sur un ensemble de cibles (`docs/cibles.md`) ; elle se travaille quand sa case
de la matrice des cibles devient « prioritaire », et peut être prévue avant. Le socle, lui, ne
garantit aucun usage : il intègre les contraintes structurelles de tous les usages et de toutes les
cibles actives, par incréments, chacun placé juste avant la première version d'usage qui l'exerce
(D87). Le premier est `v0.0 · Données sûres`.

Les versions `v0.x` sont des bêtas ; `v1`, la première version publique, pose le verrou du format
(D91, D30). Le socle est `v0.0`, les versions d'usage `v0.1` à `v0.9` ; U6, U7 et U8 n'ont pas
encore de version (#300). U9 n'aura pas de version à lui : « L'utilisation cli llm est conservée au
fur et a mesure car tu l'utilises pour valider aussi. Tout ce qui est du llm interne ou de chose non
nécessaire à un jalon est reporté au jalon qui le concerne » (porteur, 22/12, #609) ; ce que la
ligne de commande ajoute se range dans le jalon de la version qu'elle sert.

Une version se termine quand son critère de fin est atteint et que le porteur a fait ses
vérifications manuelles ; elle se publie alors par le tag de son nom (D83). Une version livrée ne
régresse pas : ce que son critère de fin tient vert le reste à chaque PR.

Sur GitHub, un jalon du même nom regroupe toutes les tâches nécessaires à la version, quel que soit
leur domaine (D86) ; c'est la version qui ordonne leur traitement. Les tâches restent sur GitHub :
ce catalogue ne les liste pas.

Une entrée donne l'usage, les cibles, le critère de fin et le tag. L'ordre des entrées est l'ordre
de travail : une version prévue attend que les précédentes soient publiées (D87).

## v0.0 · Données sûres

- **Usage** · aucun : ce qu'une version d'usage qui porte de vraies données ne peut éviter d'avoir
  avant elle.
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur : les cibles
  actives où ses contraintes s'exercent.
- **Contraintes intégrées** · données locales (I7), leur persistance (C4), leur sauvegarde (C5), le
  fichier d'état (D58).
- **Fin** · les harnais et vérifications manuelles d'I7, C4 et C5 sont tenus sur ces cibles ; les
  issues de conception de la version sont fermées, et ce qu'elles demandent de vérifier est tenu —
  pour la synchro, ce qui la garde possible en attendant son codage réel.
- **Tag** · `v0.0`.

## v0.1 · Budget seul sur la webapp

- **Usage** · U1 · Budget seul.
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur.
- **Fin** · le parcours U1 d'I3 (`packages/core/test/parcours-u1.test.ts`) est vert, et le porteur a
  fait `VM-I3-u1-parcours` sur chacune des deux cibles.
- **Tag** · `v0.1`.

## v0.2 · Budget et virements permanents

- **Usage** · U2 · Budget et virements permanents.
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur.
- **Fin** · le parcours U2 d'I3 (`packages/core/test/parcours-u2.test.ts`) est vert, et le porteur a
  fait `VM-I3-u2-ordres` sur chacune des deux cibles.
- **Tag** · `v0.2`.

## v0.3 · Budget puis import

- **Usage** · U3 · Budget sans virements validés, puis import.
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur.
- **Fin** · le parcours U3 d'I3 (`packages/core/test/parcours-u3.test.ts`) est vert, et le porteur a
  fait `VM-I3-u3-rapprochement` sur chacune des deux cibles.
- **Tag** · `v0.3`.

## v0.4 · Faire ses comptes

- **Usage** · U3 · Budget sans virements validés, puis import, prolongé : « V0.4 c'est faire ses
  comptes en tenant compte des budget et dépenses prévisibles mêmes irrégulières » (porteur, 22
  décembre 2026).
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur.
- **Fin** · trois conditions :
  1. le parcours de la version (`packages/core/test/parcours-v04.test.ts`) est vert : sur une année
     et un exemple inventé, un plan qui porte des dépenses irrégulières (une charge à montant
     variable tous les deux mois, un prélèvement dix mois sur douze, une échéance annuelle, une
     dépense unique) et des revenus irréguliers (un revenu ponctuel, un revenu saisonnier), des
     relevés importés et classés, des soldes justes, chaque tirelire comparée à ce qui a été
     dépensé, et aucune fausse alerte ;
  2. le porteur fait ses comptes avec son plan et ses relevés, et les chiffres de ses classeurs sont
     retrouvés, ou chaque écart est expliqué ; cette confrontation se joue hors du dépôt (D84, D102) ;
  3. le porteur a fait `VM-I3-u3-rapprochement` sur chacune des deux cibles.
- **Tag** · `v0.4`.

## v0.5 · Tenir son plan sur l'année

- **Usage** · U1 et U2, prolongés : mettre son plan à jour, y prévoir de quoi absorber les aléas
  des charges, et savoir quoi virer.
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur.
- **Fin** · à préciser quand elle se travaille.
- **Tag** · `v0.5`.

## v0.6 · Bilan et ajustement

- **Usage** · U3, prolongé : lire un rapport à son goût, et ajuster son plan d'après les écarts.
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur.
- **Fin** · à préciser quand elle se travaille.
- **Tag** · `v0.6`.

## v0.7 · Import seul

- **Usage** · U5 · Import seul.
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur.
- **Fin** · le parcours U5 d'I3 est vert, au cœur (`packages/core/test/parcours-u5.test.ts`) et par
  les écrans (`apps/web/test/parcours-u5-39-harnais.test.ts`), et le porteur a fait
  `VM-I3-u5-sans-tirelire` sur chacune des deux cibles.
- **Tag** · `v0.7`.

## v0.8 · Un LLM dans l'application

- **Usage** · U10 · Un LLM aide dans l'application.
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur.
- **Fin** · le parcours U10 d'I3 est vert — son harnais reste à bâtir (dette d'I3 au registre) —,
  et le porteur a fait la vérification manuelle d'U10 que ce harnais ajoute au registre, sur chacune
  des deux cibles.
- **Tag** · `v0.8`.

## v0.9 · Budget reconstruit

- **Usage** · U4 · Budget reconstruit depuis l'historique. En dernier : « refaire le plan d'après les
  comptes n'est pas une fonction nécessaire rapidement, c'est du bonus » (porteur, 22 décembre 2026).
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur.
- **Fin** · le parcours U4 d'I3 (`packages/core/test/parcours-u4.test.ts`) est vert, et le porteur a
  fait `VM-I3-u4-reconstruction` sur chacune des deux cibles.
- **Tag** · `v0.9`.

## v1 · Format figé

- **Usage** · aucun en propre : la première version publique, qui pose le verrou du format (D30,
  D91).
- **Cibles** · les cibles actives quand elle se travaille (`docs/cibles.md`).
- **Fin** · les bêtas `v0.0` à `v0.9` sont publiées, et l'usage inversé (U4), l'import de sources
  diverses (U3, U5) et la synchronisation entre plateformes ont été exercés ; le signal sur la
  sûreté des données ne dit plus qu'un fichier peut ne plus s'ouvrir à la version suivante (#41,
  point 10) ; ce qu'elle exige au-delà — migration, harnais des formats publiés — se spécifie quand
  elle se travaille.
- **Tag** · `v1`.
