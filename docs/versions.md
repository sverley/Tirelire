# Versions

Le travail est tiré et ordonné par les versions (D87). Chacune livre un outil utilisable, auquel la
suivante ajoute. Une version garantit un usage, nouveau ou prolongé (description,
section « Usages »), sur un ensemble de cibles (`docs/cibles.md`) ; elle se travaille quand sa case
de la matrice des cibles devient « prioritaire », et peut être prévue avant. Le socle, lui, ne
garantit aucun usage : il intègre les contraintes structurelles de tous les usages et de toutes les
cibles actives, par incréments, chacun placé juste avant la première version d'usage qui l'exerce
(D87). Le premier est `v0.0 · Données sûres`.

Les versions `v0.x` sont des bêtas ; `v1`, la première version publique, pose le verrou du format
(D91, D30). Le socle est `v0.0`, les versions d'usage `v0.1` à `v0.8` ; U6, U7 et U8
viennent après `v1` (porteur, 25 décembre 2026, #300). U9 n'aura pas de version à lui : « L'utilisation cli llm est conservée au
fur et a mesure car tu l'utilises pour valider aussi. Tout ce qui est du llm interne ou de chose non
nécessaire à un jalon est reporté au jalon qui le concerne » (porteur, 22/12, #609) ; ce que la
ligne de commande ajoute se range dans le jalon de la version qu'elle sert.

Une version se termine quand son critère de fin est atteint et que le porteur a fait ses
vérifications manuelles ; elle se publie alors par le tag de son nom (D83). Une version livrée ne
régresse pas : ce que son critère de fin tient vert le reste à chaque PR.

Sur GitHub, un jalon du même nom regroupe toutes les tâches nécessaires à la version, quel que soit
leur domaine (D86) ; c'est la version qui ordonne leur traitement. Les tâches restent sur GitHub :
ce catalogue ne les liste pas.

Une entrée donne l'usage, les cibles, le critère de fin et le tag ; à partir de `v0.5`, elle donne
aussi l'objectif, ce que l'utilisateur sait faire avec cette version. L'ordre des entrées est
l'ordre de travail : une version prévue attend que les précédentes soient publiées (D87).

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

## v0.5 · Tenir ses comptes seul, sur un poste

- **Objectif** · un assistant comptable pour un particulier, un utilisateur, un seul appareil. Toute
  l'année, il construit son budget, sait quoi virer, importe ses relevés, les classe, suit ses
  tirelires, lit son bilan et corrige son plan.
- **Usage** · U1, U2 et U3, prolongés ; U5 · Import seul.
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur.
- **Fin** · quatre conditions :
  1. **les tests de validation** sont verts : le parcours U5 d'I3, au cœur
     (`packages/core/test/parcours-u5.test.ts`) et par les écrans
     (`apps/web/test/parcours-u5-39-harnais.test.ts`), et le parcours de la version
     (`packages/core/test/parcours-v05.test.ts`), qui tient sur une année et un exemple inventé,
     d'une base vide : un budget et son matelas, les
     virements permanents enregistrés, un virement cumulé réparti entre les tirelires de son compte,
     douze relevés importés et classés, une charge au-dessus du
     prévu absorbée par le matelas, chaque tirelire suivie mois par mois — son solde, ce qu'elle a
     reçu, ce qu'elle a payé —, une proposition d'ajustement acceptée et une refusée, un rapport
     dont les totaux sont ceux des opérations, et une sauvegarde relue à l'identique ;
  2. **les données réelles**, hors du dépôt (D84, et « Confronter l'outil aux classeurs du porteur »
     dans `docs/methodes.md`) : le budget du porteur et une année de ses relevés passent par les
     gestes de l'outil ; les soldes, l'année de chaque tirelire, les totaux par catégorie et la marge
     de chaque mois de ses classeurs sont retrouvés, ou chaque écart est expliqué ; aucun manque ne
     s'annonce à tort ;
  3. **le porteur**, sur chacune des deux cibles, a fait `VM-I3-u1-parcours`, `VM-I3-u2-ordres`,
     `VM-I3-u3-rapprochement` et `VM-I3-u5-sans-tirelire` ;
  4. **la reprise des fichiers** (D30) : un fichier enregistré par la `v0.4` s'ouvre dans la `v0.5`, et
     rend les mêmes soldes, le même plan et les mêmes opérations
     (`packages/core/test/reprise-version-precedente-818-harnais.test.ts` et
     `apps/web/test/reprise-version-precedente-818-harnais.test.ts`, au registre sous C8).
- **Tag** · `v0.5`.

## v0.6 · Ses comptes sur tous ses appareils

- **Objectif** · le même utilisateur retrouve les mêmes comptes sur son téléphone et son ordinateur,
  modifie sur l'un ou l'autre, même hors ligne, et ne perd rien. Un appareil entre dans le groupe par
  approbation ou par la passkey, un LLM par approbation, et chacun se radie sans toucher aux autres
  (porteur : « Tout en v0.6 »). Ce que chaque appareil protégé garde, comme ce que l'on en enregistre, ne se lit
  pas sans sa passkey ou son code (porteur : « Dès la v0.6 ») ; l'utilisateur peut choisir de se passer de
  protection, averti de ce que cela veut dire, et changer d'avis (D107, #983).
- **Usage** · ceux de la `v0.5`, sur plusieurs instances d'un même utilisateur (I8).
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur ; Relais PHP seul.
- **Fin** · quatre conditions :
  1. **les tests de validation** sont verts : les harnais d'I8 au registre, dont le parcours de la
     version (`packages/core/test/parcours-v06.test.ts`) : deux instances reliées tiennent ensemble
     l'année de la `v0.5`, lue au 31 août, chacune modifie sans voir l'autre, puis les deux rendent
     les mêmes soldes, le même plan et le même rapport ; ceux de la protection de l'appareil et des
     fichiers (D107), au registre sous I7, C4 et C5, dont celui des écrans qui protègent et ouvrent
     (`apps/web/test/protection-909-harnais.test.ts`, au registre aussi sous I4) et celui des fichiers
     chiffrés, au cœur et par la ligne de commande (`packages/core/test/fichier-chiffre-940-harnais.test.ts`,
     au registre sous I7, C8 et I12) et par l'application
     (`apps/web/test/fichiers-chiffres-905-harnais.test.ts`, au registre sous I7, C5 et C8), et celui de la page qui se
     verrouille et de la protection refaite (`apps/web/test/verrouiller-906-harnais.test.ts`, au registre sous I7, C4 et C5), et celui de l'appareil sans
     chiffrement (`apps/web/test/sans-chiffrement-983-harnais.test.ts`, au registre sous I7, I12, C4 et C5), celui du code de secours que l'on a déjà, donné pour protéger l'appareil
     (`apps/web/test/code-deja-1060-harnais.test.ts`, au registre sous I7 et C5), celui du code que le gestionnaire de mots de passe garde et remplit
     (`apps/web/test/code-gestionnaire-1072-harnais.test.ts`, au registre sous I7, C2 et C4), et celui du fichier des
     automatismes, seul à sortir en clair d'un appareil protégé (`apps/web/test/exporter-automatismes-1014-harnais.test.ts`, au registre sous I7 et I12) ; ceux des appareils et des LLM de confiance :
     entrer (`packages/core/test/entree-933-harnais.test.ts` et
     `packages/core/test/entree-933-document-harnais.test.ts`, au registre sous I7, I8 et C8), radier
     (`packages/core/test/radier-923-harnais.test.ts` et
     `packages/core/test/radier-923-document-harnais.test.ts`, au registre sous I7 et I8),
     faire l'un et l'autre par la ligne de commande (`packages/core/test/groupe-cli-941-harnais.test.ts`, au
     registre sous I7 et I8), et à l'écran, avec elle, les appareils d'avant compris
     (`apps/web/test/groupe-925-harnais.test.ts`, au registre sous I7, I8, C2 et C8,
     `apps/web/test/navigateur/groupe-925-harnais.test.ts`, sous I7, et
     `packages/core/test/groupe-925-cli-harnais.test.ts`, sous C8), mettre à jour des appareils reliés par la `v0.5`
     (`packages/core/test/avant-groupe-942-harnais.test.ts`, au registre sous I7, I8 et C8), même quand celui qui
     en a changé la clé est perdu (`packages/core/test/appareil-perdu-965-harnais.test.ts`, au registre sous I8), ne
     tenir de chaque jeu qu'une instance (`apps/web/test/une-instance-965-harnais.test.ts`, au registre sous I8),
     entrer par une passkey, au cœur (`packages/core/test/passkey-944-harnais.test.ts`, au registre sous I7 et I8, et
     `packages/core/test/passkey-944-document-harnais.test.ts`, sous I8),
     et par l'application (`apps/web/test/passkey-927-harnais.test.ts`, au registre sous I7, I8 et C5, et
     `apps/web/test/navigateur/passkey-927-harnais.test.ts`, sous I7),
     revenir en arrière sur ce qu'un LLM a changé (`packages/core/test/assistant-924-harnais.test.ts` et
     `packages/core/test/assistant-924-document-harnais.test.ts`, au registre sous I8, I10 et C8), l'autoriser,
     lire ce qu'il a changé et le défaire, par l'écran et par la ligne de commande (`apps/web/test/llm-926-harnais.test.ts` et
     `packages/core/test/llm-926-harnais.test.ts`, au registre sous I7, I8 et I10 ; #921) ;
  2. **les données réelles**, hors du dépôt : l'année du porteur, reçue sur un second appareil,
     y rend au centime les mêmes soldes, plan et rapport que sur le premier, avant et après des
     modifications faites des deux côtés ; les chiffres sont les mêmes avant et après avoir protégé
     chaque appareil, dans une copie chiffrée rouverte sur l'autre, et par la ligne de commande ;
  3. **le porteur**, entre un téléphone et un ordinateur protégés, a fait `VM-I8-deux-instances`, l'un
     entrant par approbation. Il a aussi :
     - radié un appareil, un troisième continuant sans geste ;
     - approuvé un LLM, qui modifie ; fait un retour en arrière sur l'autre appareil que celui qui l'a
       approuvé ; puis radié ce LLM ;
     - fait entrer un appareil neuf par la passkey ;
     - ouvert hors ligne avec la passkey, sur chacune des deux webapps ; ouvert sur l'ordinateur avec la
       passkey créée sur le téléphone ; ouvert l'APK par le code, rempli par le gestionnaire ;
  4. **les fichiers de la version précédente** (D30, #821) : un fichier enregistré en clair par la `v0.5` s'ouvre sur
     un appareil protégé, et rend les mêmes chiffres ; un budget JSON en clair s'y reprend aussi
     (`packages/core/test/formats-publies-821-harnais.test.ts` et
     `apps/web/test/formats-publies-821-harnais.test.ts`, au registre sous C8).
- **Tag** · `v0.6`.

## v0.7 · Se faire aider

- **Objectif** · l'application propose un budget d'après l'historique, et un LLM que l'utilisateur
  renseigne l'aide à examiner et à classer ses comptes ; rien ne s'écrit sans sa validation.
- **Usage** · U4 · Budget reconstruit depuis l'historique ; U10 · Un LLM aide dans l'application.
- **Cibles** · Webapp · Chromium sur Android ; Webapp · Chromium sur ordinateur.
- **Fin** · quatre conditions :
  1. **les tests de validation** sont verts : les parcours d'I3 d'U4
     (`packages/core/test/parcours-u4.test.ts`) et d'U10
     (`apps/web/test/parcours-u10-617-harnais.test.ts`) ;
  2. **les données réelles**, hors du dépôt : d'une année de relevés du porteur, le budget proposé
     se compare à celui qu'il a écrit ; chaque charge régulière y est retrouvée, ou son absence est
     expliquée. Le copilote ne s'y essaie pas : ses vérifications n'emploient que des données
     inventées ;
  3. **le porteur** a fait `VM-I3-u4-reconstruction` et `VM-I3-u10-copilote` sur chacune des deux
     cibles ;
  4. **les fichiers de la version précédente** (D30, #821) : un fichier chiffré enregistré par la `v0.6` s'ouvre, et
     rend les mêmes chiffres
     (`packages/core/test/formats-publies-821-harnais.test.ts` et
     `apps/web/test/formats-publies-821-harnais.test.ts`, au registre sous C8).
- **Tag** · `v0.7`.

## v0.8 · La banque synchronisée

- **Objectif** · les opérations de la banque arrivent d'elles-mêmes : l'application Android les lit à son ouverture,
  par Enable Banking, les importe et le dit ; les autres appareils les reçoivent, sans doublon entre eux. L'import de
  fichier reste la voie de tous.
- **Usage** · U3 · Budget sans virements validés, puis import, et U5 · Import seul, prolongés : « La v0.8 doit inclure
  la synchro automatique à partir de enablebanking » (porteur, 29 décembre 2026).
- **Cibles** · APK Android, pour la seule lecture de la banque, par l'exception de `docs/cibles.md` ; Webapp ·
  Chromium sur Android et Webapp · Chromium sur ordinateur, qui reçoivent ce qu'il a lu ; Relais PHP seul ; Ligne de
  commande sur ordinateur, qui lit sur validation.
- **Fin** · quatre conditions :
  1. **les tests de validation** sont verts : ceux de la ligne de commande
     (`packages/core/test/banque-1000-harnais.test.ts`, au registre sous I7 et I8), celui du journal des échanges
     (`packages/core/test/banque-1092-harnais.test.ts`, au registre sous I7), ceux des opérations en attente
     (`packages/core/test/attente-1099-harnais.test.ts`, au registre sous I7 et I2, et
     `apps/web/test/attente-1099-harnais.test.ts`, au registre sous I7), ceux de l'APK
     (`apps/web/test/banque-1004-harnais.test.ts` et `apps/web/test/banque-1004-retour-harnais.test.ts`, au registre
     sous I7), et ceux de la lecture à l'ouverture (`apps/web/test/banque-1011-harnais.test.ts`, au registre sous I7, et
     `packages/core/test/banque-1011-harnais.test.ts`, au registre sous I8), parcours de la version compris : un
     appareil lit seul une banque simulée, un second reçoit, un troisième a importé le fichier des mêmes jours, et les
     paires acceptées rendent les soldes d'un seul relevé ;
  2. **les données réelles**, hors du dépôt (D84) : sur un compte du porteur déjà importé par fichier, chaque
     opération lue retrouve la sienne, ou l'écart est expliqué ; relue plusieurs jours de suite, sur un geste et à
     l'ouverture, la banque ne double rien ;
  3. **le porteur**, sur l'APK d'une version forcée, a mis en place sa banque, donné l'accord et fini le retour, lu
     une première fois, accepté la lecture à l'ouverture, constaté qu'elle importe et le dit, retrouvé les opérations
     sur la webapp, puis coupé la lecture ;
  4. **les fichiers de la version précédente** (D30, #821) : un fichier enregistré par la `v0.7` s'ouvre, et rend les
     mêmes chiffres (`packages/core/test/formats-publies-821-harnais.test.ts` et
     `apps/web/test/formats-publies-821-harnais.test.ts`, au registre sous C8).
- **Tag** · `v0.8`.

## v1 · Format figé

- **Usage** · aucun en propre : la première version publique, qui pose le verrou du format (D30,
  D91).
- **Cibles** · les cibles actives quand elle se travaille (`docs/cibles.md`).
- **Fin** · les bêtas `v0.0` à `v0.8` sont publiées, et l'usage inversé (U4), l'import de sources
  diverses (U3, U5) et la synchronisation entre plateformes ont été exercés ; le signal sur la
  sûreté des données ne dit plus qu'un fichier peut ne plus s'ouvrir à la version suivante (#41,
  point 10) ; hors du dépôt, les fichiers du porteur enregistrés par la `v0.8` s'ouvrent avec les mêmes
  chiffres ; la référence de son format — un fichier, un paquet, un budget JSON et les chiffres qu'elle en
  rend — est gardée pour toujours, et toute version suivante la relit (#821,
  `packages/core/test/formats-publies-821-harnais.test.ts`) ; ce qu'elle exige au-delà —
  migration, harnais des formats publiés — se spécifie quand elle se travaille.
- **Tag** · `v1`.
