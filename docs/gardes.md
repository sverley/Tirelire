# Gardes des invariants et des contraintes

Chaque invariant ([`invariants.md`](invariants.md)) et chaque contrainte
([`contraintes.md`](contraintes.md)) est gardé par un harnais tant que c'est possible. Ce qui ne se
programme pas devient une vérification manuelle : demandée dans l'issue du besoin, constatée par le
porteur sur la version de dev après le passage en Ready de la PR, avant sa fusion, qui vaut
validation. Ce document tient la correspondance ; `packages/gardes` le relit.

Le vocabulaire est celui de [`glossaire.md`](glossaire.md).

Une entrée d'invariant garde la valeur que [`invariants.md`](invariants.md) écrit, sans la
recopier : son harnais échoue au-delà, ou sa vérification manuelle la constate.

## Ce qui est vérifié

- **À chaque `pnpm test`**, donc dans la CI : chaque identifiant des deux documents a son entrée ici,
  gardée par un harnais qui existe et tourne, une vérification manuelle décrite, ou un renvoi vers
  des entrées elles-mêmes gardées. Un identifiant ajouté sans garde fait échouer les tests, un
  harnais renommé aussi. Un titre ou un élément de liste qui s'ouvre sur un identifiant sans en avoir
  la forme est refusé plutôt qu'ignoré. Un test que nomme une ligne `Harnais` doit tourner dans l'un
  des fichiers cités : mis en commentaire, désactivé, seulement prévu, ou dans une suite désactivée,
  il compte comme absent. Chaque ligne `Harnais` cite son témoin rouge, ou porte « à faire » avec
  son issue. Un test qui se saute faute d'outil compte comme un test qui tourne, parce qu'en CI
  `TIRELIRE_STRICT` rend l'outil obligatoire.
- **Dans chaque lanceur local** : un harnais joué en local ne sort pas de la machine. Le script
  `test` de chaque paquet précharge `packages/gardes/sans-sortie.mjs`.
- **Au passage en Ready de chaque PR**, par le job « Validation » : la section « Invariants et
  contraintes » de l'issue que la PR ferme (`Close #n`) déclare les identifiants touchés et ceux dont
  le lien pourrait être masqué ; un fichier modifié qui répond aux `Chemins` d'une entrée impose de la
  déclarer, et la garde rougit en nommant l'entrée manquante et, dans le même passage, ses vérifications manuelles (#328) ; chaque vérification manuelle des
  entrées déclarées, et chaque garde retirée de ce document, figure dans la section avec sa consigne
  recopiée. Tant qu'il manque quelque chose, le job est rouge. Aucune case : la fusion vaut validation, et
  un changement de la PR ou de l'issue après le Ready est signalé en commentaire de la PR. La même vérification se joue en local, avant le Ready, hors ligne :
  `node packages/gardes/cli.mjs pr --corps-fichier <fichier>` (ou la variable `CORPS`), avec le corps
  de l'issue, sur les fichiers modifiés depuis `origin/main`, copie de travail comprise (#349). De
  l'issue, la garde ne lit que le corps, jamais ses commentaires.
- **La garde qui juge une PR est celle de `main`.** Le job « Validation » exécute la garde et le
  workflow de `main`, la branche par défaut, quelle que soit la base de la PR ; il juge le contenu de la PR : ce
  registre, les documents et les fichiers modifiés, tels que la PR les porte, et la section de
  l'issue qu'elle ferme. Il les lit par git dans le commit de la PR, sans l'extraire, et l'issue par
  l'API, avec le jeton du job : rien de la PR ne s'installe ni ne s'exécute, et ses permissions sont
  en lecture seule. Une PR qui modifie `packages/gardes/**` ou `.github/workflows/validation.yml` ne
  change donc pas le verdict rendu sur elle-même. Quand la garde de la
  base ne sait pas lire ce que la PR propose — ce registre absent, ou d'un format qu'elle ne
  reconnaît pas —, le job est rouge et le dit : c'est au porteur de trancher. `pnpm test`, lui, joue
  la garde que la PR propose.
- **La déclaration se lit comme GitHub l'affiche.** Les blocs de code et les commentaires HTML ne
  comptent pas ; les identifiants se lisent sans tenir compte de la casse ; une plage (`C1 à C3`)
  déclare chacun de ceux qu'elle couvre.
- **Ce que la garde ne vérifie pas** : qu'une règle ou une décision nouvelle ne contredit ni les
  autres, ni les documents fondateurs. C'est un jugement, et il revient à l'architecte et à l'auditeur (D78).

## Écrire une entrée

Le titre commence par l'identifiant (`## I7 · …`, `## C3 · …`) ; seul l'identifiant
compte, et un titre qui s'ouvre sur un identifiant sous une autre forme est refusé. Viennent ensuite, au choix :

- `Chemins :` suivi de motifs entre accents graves (`*` dans un dossier, `**` à travers les
  dossiers) : modifier un fichier qui y répond impose de déclarer l'entrée. C'est un plancher,
  volontairement étroit ; l'architecte ajoute ce qu'il ne voit pas.
- Une ligne `Harnais` : un ou plusieurs chemins entre accents graves, un tiret cadratin, puis ce que
  le harnais garde. Pour un test précis, son nom vient en tête, entre guillemets, comme « positions
  et soldes (D19, D29) » pour I2 : c'est alors ce test, titre d'un `describe`, d'un `it` ou d'un
  `test` écrit en toutes lettres, qui doit exister et tourner dans l'un des fichiers cités, et non
  le seul fichier (tranché dans #59). Elle se termine par le témoin rouge, dans la même phrase ou
  dans la suite renfoncée : `Témoin rouge : « nom du test »` s'il existe, tourne, et échoue sur une
  version cassée du besoin ; `Témoin rouge : à bâtir (#123)` sinon, avec le numéro de l'issue qui le
  doit. Une ligne `Harnais` sans l'un ou l'autre est refusée (#66).
- Une ligne `Vérification manuelle` : un identifiant `VM-<entrée>-<nom>`, un tiret cadratin, puis ce
  qu'on fait, sur quoi, et ce qu'on doit constater. La consigne se proportionne à la PR : une
  PR qui ne touche que des tests, de l'outillage ou de la documentation ne déclenche ni manipulation
  de l'application ni construction de l'APK ; le compte rendu du codeur dit pourquoi l'application
  n'est pas atteinte.
- Une ligne `Couvert par` : des identifiants, un tiret cadratin, puis pourquoi. Déclarer l'entrée
  demande alors aussi les vérifications des entrées citées.
- Une ligne `À bâtir` : un harnais prévu (#38). Il ne garde rien tant qu'il n'existe pas ; une
  vérification manuelle tient sa place.

Retirer une vérification manuelle ou un harnais reste possible, mais l'issue de la PR qui le fait le
liste sous « Vérifications manuelles » (`VM-…` pour une vérification, `C9 · chemin` pour un
harnais), constaté et validé comme le reste.

## I2 · Une tirelire est un livre de compte

Chemins : `packages/core/src/balances.ts`, `packages/core/src/model.ts`, `packages/core/src/forecast.ts`

- **Harnais** · `packages/core/test/plan.test.ts` — « positions et soldes (D19, D29) » : une
  tirelire répartie sur plusieurs comptes, son solde égal à la somme de ses composantes, le solde
  bancaire égal aux composantes portées plus le non-affecté.
  Témoin rouge : « témoin rouge · un solde de tirelire qui ne compte que son compte de placement »
- **Harnais** · `packages/core/test/jour-ouverture-harnais.test.ts` — « une opération du jour d’ouverture compte dans le compte et dans la tirelire, le non affecté n’en bouge pas » :
  une opération datée du jour où ouvrent un compte et une tirelire compte dans les deux soldes, et le
  non affecté n'en bouge pas.
  Témoin rouge : « témoin rouge · un jour d’ouverture dont les opérations ne comptent pas »
- **Harnais** · `packages/core/test/soldes-tirelire-482-harnais.test.ts` — « [niveau 1] #482 · I2 : une tirelire a le même solde par ses composantes et par sa chronologie » :
  le solde par la somme des composantes égal au solde par la chronologie, au centime, chaque jour, pour
  chaque report, placement vide ou non, avec ou sans écriture, avant et après une libération qui se prend
  sur plusieurs comptes.
  Témoin rouge : « placement vide, report none : la libération de janvier rend 300 €, 200 € le 01/02 et le 10/03, non affecté 9 800 € »
- **Harnais** · `packages/core/test/solde-au-livre-1050-harnais.test.ts` — « [niveau 1] I2 · #1050 · à la date de lecture, la ligne d’une tirelire dit le solde de son livre, et la liste mène au solde prévu » :
  dans « Où j'en suis » et dans le plan, à chaque période et quel que soit le report, le solde d'une tirelire « au » jour de lecture est celui
  de son livre, et ce solde plus les mouvements listés fait le solde prévu, au centime, une opération d'une période finie encore attendue comprise (D29, D88, #1050).
  Témoin rouge : « témoin rouge · une ligne dont le départ se retrouve sans ce que l’attendu change à la libération »
- **Harnais** · `packages/core/test/attente-1099-harnais.test.ts` — « [niveau 1] I2 · #1099 · ce qui est en attente compte une fois et une seule dans le solde prévu, et jamais dans le réel » :
  ce que la banque annonce va au non affecté prévu de son compte, pour son montant ; une opération importée, une saisie ou une occurrence prévue qui la dit déjà dans le même calcul
  en écarte une seule par compte où elle compte — un virement, une sur chacun de ses deux comptes —, et rien de ce qui tombe après la fin du calcul n'en écarte ; ni un solde réel, ni une tirelire, ni ce que le budget demande n'en changent (D88, #1099).
  Témoin rouge : « témoin rouge · une opération déjà importée qui compterait encore »
- **À bâtir** · un même cas où un compte porte plusieurs tirelires et une tirelire se répartit sur
  plusieurs comptes (#38).

## I3 · Chaque usage tient seul

Les usages sont ceux de la description ; chaque ligne nomme le sien entre parenthèses, après le nom
de son test.

- **Vérification manuelle** · `VM-I3-independance` — Relire ce que la PR rend obligatoire (étape,
  écran, donnée) : aucun usage n'en exige un autre, comme importer pour budgéter ou créer une
  tirelire pour classer, et aucun n'est présenté comme la version réduite d'un autre.
- **Harnais** · `packages/core/test/assistant.test.ts` — « budget construit par l'assistant
  (D40) » (U1) : sans aucune opération, le budget se voit dès la période en cours.
  Témoin rouge : « témoin rouge · un budget ouvert aujourd’hui et ancré sur une occurrence à venir »
- **Harnais** · `packages/core/test/parcours-u1.test.ts` — « parcours U1 · de la base vide au plan, sans une seule opération » :
  d'une base vide, le budget écrit comme l'application l'écrit puis relu après redémarrage ; le plan
  de la période en cours se lit en entier — dotations, croisière de l'échéance et manque annoncé,
  marge, virement à faire — et le bilan ne fabrique aucun observé, sans une seule opération.
  Témoin rouge : « témoin rouge · un plan dont les dotations viennent de ce que les opérations montrent »
- **Vérification manuelle** · `VM-I3-u1-parcours` — Si la PR touche l'application, ou à la fin d'une
  version (`docs/versions.md`) : (U1) Sur une base vide, construire un budget avec l'assistant
  jusqu'au plan sans importer de relevé : aucun écran ne bloque ni n'insiste pour importer, et le
  plan se lit. Sinon, et notamment si elle ne touche que des tests, de l'outillage ou de la
  documentation : dire dans le compte rendu du codeur pourquoi l'application n'est pas atteinte.
- **Harnais** · `packages/core/test/flux-derives-besoin.test.ts` — (U2) le virement permanent
  enregistre le montant de l'ordre chez la banque et la ventilation proposée pour ce montant ;
  l'opération qui rapproche son occurrence prend ses parts, que le budget ait bougé ou non, et ce
  qu'elles n'absorbent pas reste non affecté ; un écart avec le budget se signale au-delà du pas
  d'arrondi, sans rien réécrire (#14, #393, D21, D60).
  Témoin rouge : « témoin rouge · une reprise ventilée par le budget du jour au lieu des parts de l’ordre »
- **Harnais** · `apps/web/test/navigateur/flux-derives-plan.test.ts` — (U2) à 375 px, l'écran Plan
  enregistre l'ordre, qui survit au rechargement.
  Témoin rouge : « témoin rouge · un Plan qui réécrit l’ordre au lieu d’enregistrer le fait bancaire »
- **Harnais** · `packages/core/test/parcours-u2.test.ts` — « parcours U2 · du budget aux ordres permanents enregistrés avec leur ventilation » :
  d'une base vide au plan, l'ordre proposé n'est écrit que si l'utilisateur le valide (I10), puis il
  survit au redémarrage comme fait bancaire — un par couple de comptes, libellé à recopier — avec la
  ventilation proposée pour son montant, et l'opération prévue de son occurrence place l'argent dans
  les tirelires de ses parts (#393).
  Témoin rouge : « témoin rouge · un ordre validé qui ne laisse aucune trace dans la base »
- **Vérification manuelle** · `VM-I3-u2-ordres` — Si la PR touche l'application, ou à la fin d'une
  version (`docs/versions.md`) : (U2) Construire un budget, puis valider la mise en place des
  virements permanents proposés : chaque ordre est enregistré, et sa ventilation sur les tirelires
  se lit dans le plan. Sinon, et notamment si elle ne touche que des tests, de l'outillage ou de la
  documentation : dire dans le compte rendu du codeur pourquoi l'application n'est pas atteinte.
- **Harnais** · `packages/core/test/import.test.ts` — « rapprochement » (U3) : virements
  « TIRELIRE … » reconnus par compte, sans ventilation d'office faute de flux dont ils rapprochent
  une occurrence — leur montant reste non affecté (D11, D21) —, occurrences de flux rapprochées quand
  libellé et montant concordent.
  Témoin rouge : « témoin rouge · un virement reconnu par son seul libellé, ventilé d’office »
- **Vérification manuelle** · `VM-I3-u3-rapprochement` — Si la PR touche l'application, ou à la fin
  d'une version (`docs/versions.md`) : (U3) Construire un budget avec l'assistant sans valider les
  virements permanents proposés, puis importer un relevé inventé du compte principal qui contient un
  virement vers un compte d'accueil, au libellé de la banque et d'un autre montant que celui que le
  plan propose ; s'il n'est pas reconnu, le désigner comme virement vers ce compte : l'écran
  Opérations propose d'en faire l'ordre permanent, au montant du virement et ventilé comme le plan le
  propose pour ce montant ; l'ordre enregistré, le virement en rapproche la première occurrence,
  avec ses parts, et l'écran Plan montre l'ordre enregistré et son écart avec ce que le budget
  demande ; dans un relevé importé ensuite, le virement du mois suivant, au même libellé et au même
  montant, en rapproche l'occurrence suivante sans rien demander. Sinon, et notamment si elle ne
  touche que des tests, de l'outillage ou de la documentation : dire dans le compte rendu du codeur
  pourquoi l'application n'est pas atteinte.
- **Harnais** · `packages/core/test/parcours-u3.test.ts` — « parcours U3 · du budget sans virement validé à l’ordre fait d’un virement importé » :
  d'une base vide, le budget de l'assistant écrit sans valider d'ordre ; un relevé du compte
  principal importé, dont le virement vers le compte d'accueil, au libellé de la banque et d'un autre
  montant, n'est reconnu vers aucun compte ; désigné, il reste non affecté ; l'ordre proposé, au
  montant du virement et ventilé comme le plan le propose pour ce montant, s'enregistre tel quel et
  le virement en rapproche la première occurrence, avec ses parts ; le plan signale son écart avec
  le budget sans le réécrire, et le virement du mois suivant rapproche l'occurrence suivante sans
  proposition — relu après chaque redémarrage (#434, #435).
  Témoin rouge : « témoin rouge · un ordre ventilé comme le budget le demande, et non comme le plan le propose pour le montant du virement »
- **Harnais** · `packages/core/test/parcours-v04.test.ts` — « parcours v0.4 · d’une base vide à une année de comptes, sur un plan qui porte des dépenses et des revenus irréguliers » :
  (U3) d'une base vide, une année de comptes sur un plan qui porte des dépenses et des revenus
  irréguliers : chaque montant compté une fois, deux relevés qui se recouvrent, le classement, les
  soldes, chaque tirelire comparée à ce qui a été dépensé, et aucune fausse alerte — relu après
  chaque redémarrage (#644).
  Témoin rouge : « témoin rouge · des attendus lus sans regarder jusqu’où va le relevé disent non reçu le loyer du 5 juillet »
- **Harnais** · `packages/core/test/parcours-v05.test.ts` — « parcours v0.5 · d’une base vide à une année de comptes tenue seul : quoi virer, douze relevés, ses tirelires, son bilan, sa sauvegarde » :
  (U3) d'une base vide, un utilisateur seul tient ses comptes toute une année : le plan et son matelas,
  l'ordre permanent proposé et enregistré, douze relevés classés, un virement manqué puis un virement
  cumulé réparti entre ses tirelires, une correction du plan acceptée et une refusée, une charge au-dessus
  du prévu prise au matelas, le solde de chaque tirelire à la fin de chaque mois, le bilan et le rapport
  de l'année, et la sauvegarde relue à l'identique dans une instance vierge — relu après chaque
  redémarrage (#819).
  Témoin rouge : « témoin rouge · une tirelire lue par les virements qu’elle a reçus perd la dotation de septembre, où le virement manque »
- **Harnais** · `packages/core/test/review.test.ts` — (U4) bilans par catégorie et des provisions
  tirés des opérations ; une proposition d'ajustement ne s'applique jamais seule.
  Témoin rouge : « témoin rouge · un bilan qui compte les dépenses ponctuelles dans la moyenne »
- **Vérification manuelle** · `VM-I3-u4-reconstruction` — Si la PR touche l'application, ou à la fin
  d'une version (`docs/versions.md`) : (U4) Sans budget, importer un historique inventé de plusieurs
  mois et reconstruire un budget depuis les opérations, dans les écrans Bilan et Opérations :
  « Séries repérées » propose les séries qui courent encore et range à part celles qui se sont
  arrêtées ; garder une série en fait un flux prévu qui ne reprend que les occurrences passées
  cochées, et dont la ventilation est celle que portent les opérations ou celle que l'on choisit,
  jamais supposée ; une fois des dépenses classées dans l'écran Opérations, « Tirelires proposées »
  propose un budget par catégorie et une échéance pour une charge trimestrielle ou annuelle gardée,
  chacune avec les opérations qui la fondent, et « Ce que vos revenus permettent » dit si elles
  tiennent dans les revenus gardés ; rien ne s'enregistre avant « Garder », et l'écran Plan montre
  ensuite les tirelires gardées, leurs besoins et les flux gardés, l'échéance hors des charges
  fixes. Sinon, et notamment si elle ne touche que des tests, de l'outillage ou de la
  documentation : dire dans le compte rendu du codeur pourquoi l'application n'est pas atteinte.
- **Harnais** · `packages/core/test/parcours-u4.test.ts` — « parcours U4 · des opérations importées au budget reconstruit » :
  (U4) d'une base vide, un historique du compte principal importé sans budget ; les séries repérées,
  celle qui s'est arrêtée à part ; trois séries gardées en flux, qui ne reprennent que les
  occurrences cochées et sans ventilation supposée ; des dépenses classées, puis un budget et une
  échéance proposés, qui ne tiennent pas dans le revenu gardé ; le budget baissé et gardé, puis
  l'échéance ; le Plan dit au centime ce que l'arbitrage annonçait, et l'import suivant reprend
  l'échéance et la ventile sur sa tirelire sans proposition — rien ne s'écrit à la lecture, relu
  après chaque redémarrage (#461).
  Témoin rouge : « témoin rouge · un flux gardé qui reprend aussi l’occurrence passée que l’utilisateur n’a pas cochée »
- **Harnais** · `packages/core/test/import.test.ts` — (U5) lecture des relevés, doublons exacts et
  probables.
  Témoin rouge : « témoin rouge · un import qui ne cherche les doublons que dans le fichier »
- **Harnais** · `packages/core/test/automations.test.ts` — (U5) moteur de règles de classement.
  Témoin rouge : « témoin rouge · un moteur de règles qui applique les rangs à l’envers »
- **Harnais** · `packages/core/test/parcours-u5.test.ts` — « parcours U5 · du relevé importé au bilan par catégorie, sans aucune tirelire » :
  d'une base vide, un relevé inventé importé, des catégories et des automatismes, le classement
  appliqué et relu après redémarrage ; le bilan par catégorie se lit et le plan ne réclame rien,
  sans qu'aucune tirelire, aucun besoin ni aucun budget n'existe jamais.
  Témoin rouge : « témoin rouge · un bilan qui ne compte que les opérations rattachées à une tirelire »
- **Harnais** · `apps/web/test/parcours-u5-39-harnais.test.ts` — « #39 [niveau 1] parcours U5 · par les écrans, de la base vide au bilan par catégorie, sans tirelire ni budget » :
  (U5) le même usage par les écrans, sans navigateur : depuis l'accueil d'une base vide, un relevé
  inventé importé ; un salaire et un achat classés dans des catégories créées sur place, avec un
  automatisme qui classe les achats semblables à l'import suivant ; depuis le Plan sans budget, le
  Bilan par catégorie se lit au centime, relu après un redémarrage, sans qu'aucune tirelire, aucun
  besoin ni aucun flux prévu n'existe jamais (#39).
  Témoin rouge : « [niveau 1] témoin rouge · un classement qui n’est retenu que s’il désigne une tirelire »
- **Vérification manuelle** · `VM-I3-u5-sans-tirelire` — Si la PR touche l'application, ou à la fin
  d'une version (`docs/versions.md`) : (U5) Sur une base vide, importer un relevé inventé, classer
  ses opérations et lire l'analyse par catégorie sans jamais créer de tirelire ni de budget : aucun
  écran ne l'exige, aucun ne reste vide faute d'en avoir. Sinon, et notamment si elle ne touche que
  des tests, de l'outillage ou de la documentation : dire dans le compte rendu du codeur pourquoi
  l'application n'est pas atteinte.
- **À bâtir** · (U6) le parcours complet, des revenus et des dépenses d'un couple répartis entre ses
  personnes à ce que chacune doit ou ce qu'on lui doit (#291, D88).
- **À bâtir** · (U7) le parcours complet, des dépenses communes d'une colocation, payées par chacun, à
  ce que chacun doit aux autres (#291, D88).
- **À bâtir** · (U8) le parcours complet, des dépenses d'un séjour entre amis, réparties entre les
  amis concernés, à ce que chacun doit aux autres (#291, D88).
- **À bâtir** · (U9) le parcours complet par la seule ligne de commande, sans écran : d'une base vide
  au budget et au plan, puis un relevé importé, classé et rapproché, chaque geste qui écrit proposé
  puis validé, ce que le moteur rend cité sans rien recalculer (#609).
- **Harnais** · `apps/web/test/parcours-u10-617-harnais.test.ts` — « parcours U10 · dans l’application, d’une base vide : le copilote lit et propose, l’utilisateur valide » :
  (U10) par les écrans, sans navigateur, un LLM simulé qui ne connaît que ce que les échanges lui ont
  porté : sans copilote, rien ne part ; renseigné, accepté et essayé, il aide à renseigner le compte
  principal, à examiner les comptes d'un relevé que l'utilisateur importe, à classer des dépenses
  semblables, à en tirer un flux, refusé puis validé, à faire un budget et à le changer ; à chaque
  proposition, rien ne s'écrit avant le geste, et « Valider » écrit ce qu'elle montre et rien d'autre ;
  ce qui est validé se relit dans les écrans, après un rechargement, se corrige sans le copilote et
  reste quand il est retiré ; seuls l'essai et les messages envoyés font partir une requête (#617).
  Témoin rouge : « témoin rouge · une application où une proposition s’écrit dès que le copilote la fait »
- **Vérification manuelle** · `VM-I3-u10-copilote` — Si la PR touche ce que le copilote lit, propose
  ou montre, ou à la fin de `v0.7` et de chaque version qui la suit (`docs/versions.md`) : (U10)
  avec un vrai LLM et des données inventées seulement, sur une base vide, constater qu'aucun bouton
  « Copilote » ne paraît ; importer un relevé inventé de plusieurs mois, renseigner le copilote,
  lire l'avertissement, l'accepter et l'essayer ; lui demander tour à tour d'examiner ses comptes,
  de classer des dépenses semblables, de faire un flux prévu d'une dépense qui revient chaque mois,
  de créer un budget puis d'en changer le montant : les montants de ses réponses sont ceux de ses
  lectures et des écrans, chaque proposition se comprend sans aide, rien ne change dans les écrans
  avant « Valider », une proposition refusée ne laisse rien, et ce qui est validé se retrouve et se
  modifie dans les écrans Opérations, Flux prévus et Tirelires. Dire quel LLM a servi, et ce qu'il a
  mal fait. Sinon, et notamment si elle ne touche que des tests, de l'outillage ou de la
  documentation : dire dans le compte rendu du codeur pourquoi le copilote n'est pas atteint.

## I4 · Simple par défaut, souple sur demande

Chemins : `apps/web/src/views/Wizard.svelte`

- **Harnais** · `apps/web/test/navigateur/assistant-simple.test.ts` — « parcours simple · de la base vide au plan, sans un seul réglage avancé » :
  d'une base vide, l'assistant s'ouvre depuis l'accueil en deux gestes au plus, chaque étape se
  franchit par son seul bouton primaire — aucun champ rempli, aucune liste dépliée, aucun détour par
  la Configuration — et le Plan qui suit dote des tirelires et réserve un montant non nul.
  Témoin rouge : « témoin rouge · un parcours simple qui exige un réglage pour avancer »
- **Harnais** · `apps/web/test/protection-909-harnais.test.ts` — au premier lancement, sans donnée déjà là, la protection
  se franchit par deux boutons primaires, avec une passkey ou sans, sans rien à remplir, et mène au Plan
  vide (D107, #909).
  Témoin rouge : « témoin rouge · un premier écran qui donne un champ à remplir »
- **Harnais** · `apps/web/test/plan-a-faire-1029-harnais.test.ts` — « [niveau 1] I4 · #1029 · l’ordre à poser se lit et se pose sans rien déplier » :
  sur le Plan, chaque ordre à créer, celui d'une base neuve compris, se montre sur sa carte entière, avec son montant et son bouton primaire,
  sans ligne ni repli, à côté de comptes en place repliés, et y reste une fois posé (#1029).
  Témoin rouge : « témoin rouge · un ordre à poser derrière le repli des comptes en place »
- **Vérification manuelle** · `VM-I4-simple` — Suivre l'usage simple que la PR touche (assistant,
  plan, saisie, import) : il aboutit sans ouvrir de réglage avancé, et ce que la PR ajoute pour un
  usage avancé reste replié ou hors de ce chemin.

## I5 · Inciter à tout utiliser

Chemins : `apps/web/src/App.svelte`, `apps/web/src/views/More.svelte`

- **Harnais** · `apps/web/test/navigateur/acces-fonctions.test.ts` — « inventaire des fonctions · chacune atteinte, nommée, et amorcée à vide » :
  l'inventaire couvre tous les écrans que le shell sait afficher ; chacun s'atteint depuis l'accueil
  en deux gestes au plus, par un point d'entrée qui le nomme et dit à quoi il sert ; et, sur une base
  vide, chaque écran porte son amorce — le bouton qui le remplit, ou l'écran par où commencer.
  Témoin rouge : « témoin rouge · une fonction sans point d entrée depuis l accueil »
- **Vérification manuelle** · `VM-I5-acces` — Pour chaque fonction que la PR ajoute ou déplace :
  dire d'où on l'atteint et en combien de gestes depuis l'accueil, et vérifier qu'un écran vide
  qu'elle touche dit ce qui le remplirait.

## I6 · Catégoriser en peu de clics

Chemins : `packages/core/src/automations.ts`, `apps/web/src/views/Operations.svelte`

Visée du porteur (#71), depuis l'écran Opérations, l'opération sous les yeux :
**2 gestes** pour catégoriser une opération et **3 gestes** avec une sous-catégorie ; automatiser
toutes les opérations semblables coûte un geste de plus, soit **3 gestes** et **4 gestes**. Un geste
est une frappe sur un bouton ou une ligne, un choix dans une liste, une case cochée.

Le harnais mesure à la visée plus **1 geste** de marge, accordée par le porteur : il fait échouer
à 4, 5, 5 et 6 gestes : c'est la valeur d'I6. Mesure de #71 : 3, 3, 4 et 4 gestes — la visée de 2
reste devant le produit, et le seuil interdit la hausse. Mesure de #81 (22 décembre 2026), le panneau
d'une opération écrivant au clic (D97) : 2, 2, 3 et 3 gestes, sans « Enregistrer ». Mesure de
#991 (29 décembre 2026), l'automatisme se gardant par la proposition des semblables (D97, D99) : 2, 2, 3
et 3 gestes sans semblable non traitée ; 2, 2, 4 et 4 avec, les semblables présentes classées du même
geste.

- **Harnais** · `packages/core/test/automations.test.ts` — une règle classe toutes les opérations
  semblables, se rejoue sans effet de bord, et son aperçu ne modifie rien.
  Témoin rouge : « témoin rouge · un aperçu de règle qui enregistre la règle d’essai »
- **Harnais** · `apps/web/test/navigateur/gestes-classement.test.ts` — « gestes de classement · catégoriser une opération, puis toutes les semblables » :
  le compte des gestes mesuré dans le navigateur, sur les quatre cas de la visée ci-dessus, chacun
  comparé à son seuil ; une opération remise à zéro par le harnais avant chaque mesure, et la
  sous-catégorie créée par l'interface.
  Témoin rouge : « témoin rouge · un classement qui coûte un geste de plus que le seuil »
- **Vérification manuelle** · `VM-I6-gestes` — Si la PR touche l'application : sur la version de
  dev, compter les gestes pour classer une opération importée, puis toutes les opérations
  semblables, et constater qu'aucun des deux nombres ne dépasse celui de `main`. Sinon, et notamment
  si elle ne touche que des tests, de l'outillage ou de la documentation : dire dans le compte rendu
  du codeur pourquoi l'application n'est pas atteinte.

## I7 · Les données restent en local

Chemins : `packages/core/src/sync.ts`, `packages/core/src/avant-groupe.ts`, `apps/web/src/lib/db.ts`, `apps/web/src/lib/profil.ts`, `apps/web/src/lib/protection.ts`, `apps/web/src/lib/passkey.ts`, `apps/web/src/lib/verrou.svelte.ts`, `apps/web/src/lib/veille.svelte.ts`, `apps/web/src/lib/entrePages.ts`, `apps/web/src/lib/secretsNeufs.svelte.ts`, `apps/web/src/lib/refaire.svelte.ts`, `apps/web/src/lib/SectionProtection.svelte`, `apps/web/src/views/Protection.svelte`, `packages/core/src/relais.ts`, `apps/web/src/lib/webrtc.ts`, `packages/core/src/copilote.ts`, `apps/web/src/lib/conversation.svelte.ts`, `packages/core/src/fichier-chiffre.ts`, `apps/web/src/lib/fichierChiffre.ts`, `apps/relay/**`, `apps/hebergement/serveur/**`, `apps/web/src/lib/Confirmer.svelte`, `apps/web/src/lib/AppareilsDuGroupe.svelte`, `apps/web/src/views/Sync.svelte`, `packages/core/src/entree.ts`, `packages/core/src/radier.ts`, `packages/core/src/groupe.ts`, `packages/core/src/trousseau.ts`, `packages/core/src/entree-passkey.ts`, `apps/web/src/lib/passkeyDIci.svelte.ts`, `apps/web/src/lib/arrivee.svelte.ts`, `apps/web/src/lib/AilleursParPasskey.svelte`, `apps/web/src/lib/Arrivee.svelte`, `packages/core/src/banque.ts`, `packages/core/src/secret-masque.ts`, `apps/web/src/lib/banque.svelte.ts`, `apps/web/src/lib/appelDeLaBanque.ts`, `apps/web/src/page-de-retour/**`, `apps/web/android/app/src/main/java/**`

- **Harnais** · `apps/web/test/navigateur/donnees-locales.test.ts` — « un parcours complet sans synchronisation
  ne fait sortir aucune donnée de l’appareil » : l'exemple chargé, un aller-retour par Opérations,
  Bilan, l'import d'un relevé inventé et l'export du fichier SQLite ne fait partir aucune requête
  réseau.
  Témoin rouge : « témoin rouge · une requête réseau partie pendant un parcours sans synchronisation »
- **Harnais** · `apps/web/test/navigateur/donnees-locales.test.ts` — « avec un relais renseigné, seuls des
  paquets chiffrés partent, et seulement après le remplissage et le clic explicites » : « Utiliser ce relais »,
  à la première invitation, vaut l'acceptation, l'avertissement affiché avant lui — l'adresse, la durée de garde, ce que le
  serveur voit et ne voit jamais — (#31) ; rien ne part avant, et ce
  qui part ensuite ne porte que `site`, un pseudonyme, et `envelope`, `{ format, v, kid, iv, blob }`, `blob` ne se
  relisant pas comme du JSON en clair (#673).
  Témoin rouge : « témoin rouge · un paquet envoyé au relais dont le contenu se relit en clair »
- **Harnais** · `apps/web/test/relier-31-harnais.test.ts` — sans navigateur : rien ne part, et l'invitation ne se montre pas, avant
  le choix du relais ; rien ne part de l'appareil qui rejoint avant « Rejoindre », le même avertissement affiché, ni après
  « Rejoindre sans relais » (#31).
  Témoin rouge : « témoin rouge · une requête partie avant « Rejoindre » »
- **Harnais** · `apps/web/test/copilote-614-harnais.test.ts` — le réglage du copilote (D103) : rien ne part
  sans accord pour l'adresse appelée, ni sans geste, et l'accord se demande après l'avertissement ;
  l'essai ne porte aucune donnée ; une nouvelle adresse redemande l'accord et n'a pas l'ancienne clé ; le
  réglage n'est ni dans le fichier, ni dans un paquet, ni dans une invitation, et la clé ne se remontre
  pas ; retirer le copilote, ou tout effacer, n'en laisse rien dans le navigateur (#614).
  Témoin rouge : « témoin rouge · un essai qui part avant l’accord »
- **Harnais** · `apps/web/test/navigateur/copilote-614-harnais.test.ts` — « [niveau 0] I7 · l’essai ne va qu’à l’adresse acceptée » :
  dans le navigateur, une seule requête part, sans cookie ni donnée, et une redirection n'est pas suivie
  (#614).
  Témoin rouge : « témoin rouge · un essai qui suit une redirection »
- **Harnais** · `packages/core/test/copilote-propose-615-harnais.test.ts` — rien de ce qui décrit
  l'instance n'est rendu au copilote : aucune lecture, aucune proposition ni aucun refus d'une commande de
  sa portée ne porte l'identité ou le nom d'une instance, une horloge, la proposition à redonner, une date de
  sauvegarde ou de synchronisation, la clé du jeu de données, son empreinte, son salon, l'adresse du
  relais, ni l'adresse, le modèle ou la clé du copilote renseigné (D103, #615).
  Témoin rouge : « témoin rouge · une lecture qui rend au copilote l’identité de l’instance »
- **Harnais** · `apps/web/test/copilote-616-harnais.test.ts` — « [niveau 0] I7 · #616 · ce qui part au copilote » :
  aucun échange sans message envoyé, ni sans accord ; un échange ne porte que la consigne et la liste, les
  messages, leurs notes et ce que les commandes ont rendu, sans rien de ce qui décrit l'instance ; interrompu,
  plus rien ne part, et ce qui a été dit ne part ni à un autre service, ni d'un autre jeu de données ; une
  réponse s'affiche comme du texte et ne charge rien ; rien de la conversation n'est gardé, ni dans le
  navigateur, ni dans le fichier, ni dans un paquet (D103, #616).
  Témoin rouge : « témoin rouge · un échange parti sans message »
- **Harnais** · `packages/core/test/synchroniser-562-harnais.test.ts` — par la ligne de commande, rien ne part
  vers le relais avant que la synchronisation proposée soit validée, même vers la machine ; validée, rien ne part
  qu'aux adresses que la proposition a dites, redirection comprise, et seulement `site`, un pseudonyme, et l'enveloppe
  chiffrée ; tout changement depuis la proposition la refuse sans requête ; aucune sortie, d'erreur comprise, ne
  porte la clé, le salon ni une invitation (#562).
  Témoin rouge : « témoin rouge · une synchronisation qui interroge le relais avant d’être validée »
- **Harnais** · `packages/core/test/copilote-cli-790-harnais.test.ts` — par la ligne de commande, rien ne part
  vers un copilote avant que l'essai proposé soit validé, même vers la machine, et chaque essai se valide ; l'essai ne
  va qu'à l'adresse que la proposition a dite, redirection comprise, sans aucune donnée ; une nouvelle adresse n'a ni
  l'accord ni l'ancienne clé ; aucune sortie, d'erreur comprise, ne porte la clé ; le réglage n'est ni dans le fichier,
  ni dans une copie, ni dans un paquet, ni dans une invitation ; le retirer, ou tout effacer, n'en laisse rien (D103, #790).
  Témoin rouge : « témoin rouge · un essai parti avant d’être validé »
- **Harnais** · `apps/web/test/relais-quitte-851-harnais.test.ts` — un relais qu'on vient de quitter ne
  reçoit plus rien et ne revient pas de lui-même : adresse changée pendant un échange, qu'il réponde ou
  échoue, avant ou après le nouveau ; relais arrêté ou autre geste pendant « Radier » ;
  demande d'entrer en attente au relais quitté. La coupure restée due après une radiation (#923) n'est
  pas visée (#851).
  Témoin rouge : « témoin rouge · une requête partie vers un relais quitté »
- **Harnais** · `apps/web/test/protection-909-harnais.test.ts` — un appareil protégé, l'écran
  verrouillé ne montre ni donnée, ni nom de jeu, ni date, et aucun événement ni refus ne l'ouvre ou n'y
  change rien ; à aucun moment la passkey, le code de secours, la clé du profil ni ce qui en dérive ne sont
  dans ce que le navigateur garde, un fichier enregistré, l'adresse, un message ou une requête (D107, #909).
  Témoin rouge : « témoin rouge · un écran verrouillé qui montre le nom d’un jeu »
- **Harnais** · `apps/web/test/code-gestionnaire-1072-harnais.test.ts` — « [niveau 0] I7 · #1072 · le code choisi d’emblée et son identifiant ne se gardent ni ne sortent » :
  la protection faite ou abandonnée, le formulaire quitte la page, et ni le code ni l'identifiant ne sont dans ce que le navigateur garde, dans
  l'adresse ou dans une requête (D107, #1072).
  Témoin rouge : « témoin rouge · un appareil qui garde le code affiché »
- **Vérification manuelle** · `VM-I7-ouvrir` — Si la PR touche la protection de l'appareil, son ouverture ou
  la passkey : sur Chrome Android et sur un ordinateur, ouvrir avec la passkey, appareil hors ligne ; sur
  l'ordinateur, ouvrir avec la passkey créée sur le téléphone ; quand un APK est construit, l'ouvrir par le
  code, rempli par le gestionnaire de mots de passe. Sinon, et notamment si elle ne touche que des tests, de
  l'outillage ou de la documentation : dire dans le compte rendu du codeur pourquoi ni la protection ni
  l'ouverture ne sont atteintes.
- **Harnais** · `packages/core/test/membres-932-harnais.test.ts` — « [niveau 0] #932 · I7 · le secret de l’identité ne sort pas » :
  sous aucune écriture, il ne paraît dans le fichier, le budget JSON, un message ouvert ou fermé, une erreur ni la sortie
  d'une commande (#932).
  Témoin rouge : « témoin rouge · un secret d’identité écrit dans le fichier »
- **Harnais** · `packages/core/test/avant-groupe-942-harnais.test.ts` — « [niveau 1] #942 · I7, I8 · sans liste, le cœur n’échange rien » :
  un jeu relié avant le groupe, tel que la `v0.5` l'a laissé, refuse par chaque entrée du cœur, relais, direct et paquet, avec le même texte,
  sans rien écrire ni envoyer, comme un jeu sans clé ; dans un groupe, l'invitation, la réponse, le paquet et le message d'une application
  d'avant se reconnaissent, et demandent de la mettre à jour (D16, #942).
  Témoin rouge : « témoin rouge · un jeu d’avant qui s’échange encore »
- **Harnais** · `packages/core/test/entree-933-harnais.test.ts` — « [niveau 0] #933 · I7 · ce que l’invitation et l’entrée laissent lire » :
  l'invitation ne porte pas la clé, et son secret, gardé à côté du fichier, n'en sort pas et s'oublie ; l'accueil ne se lit que par
  l'identité que l'hôte a vue et approuvée, seule à demander ; le relais ne voit rien qui nomme ou qui relie ; rien ne part
  avant l'accord (#933).
  Témoin rouge : « témoin rouge · un secret d’invitation écrit dans le fichier »
- **Harnais** · `packages/core/test/radier-923-harnais.test.ts` — « [niveau 0] #923 · I7 · ce que lisent le radié, l’assistant et le relais » :
  une radiation et une clé neuve vont ensemble ; le radié lit qu'il l'est et par qui, et ni une clé, ni un nom entré depuis, ni une
  donnée ; celui qu'il avait fait entrer n'a pas la clé neuve sans être approuvé ; seule l'annonce d'un `appareil` vaut ; aucune clé
  d'avant ne va à un assistant, dans un fichier, une erreur ni la sortie d'une commande (#923).
  Témoin rouge : « témoin rouge · une clé d’avant écrite dans le fichier »
- **Harnais** · `packages/core/test/groupe-cli-941-harnais.test.ts` — « [niveau 0] #941 · I7 · rien ne sort qui n’ait été demandé et validé » :
  par les commandes d'un groupe, au relais, par fichier et devant un relais qui refuse, aucune clé ni aucun secret dans une sortie, une
  erreur, une requête ou un fichier non demandé, et aucune requête sans validation ; un relais quitté ou arrêté où une réponse attendait ne
  redevient pas celui des données, même si la commande est tuée (#941).
  Témoin rouge : « témoin rouge · une commande qui pose la clé dans un fichier non demandé »
- **Harnais** · `packages/core/test/llm-926-harnais.test.ts`, `apps/web/test/llm-926-harnais.test.ts` — « [niveau 0] #926 · I7 · rien d’une clé, d’un secret ni d’une donnée dans la conversation, et rien avant l’avertissement » : par la commande et à l'écran, aucune invitation de LLM
  sans que l'avertissement — ce qu'il lira, son fournisseur, la copie en clair — ait été montré ; l'invitation, la demande et la réponse qui passent par la conversation ne portent ni clé, ni secret
  d'identité, ni donnée ; un LLM, un radié et un fichier sans groupe n'invitent ni ne défont (#926).
  Témoin rouge : « témoin rouge · une invitation qui porte la clé des données »
- **Harnais** · `packages/core/test/passkey-944-harnais.test.ts` — « [niveau 0] #944 · I7 · le trousseau ne se lit ni ne se fait sans le secret, et aucun secret ne sort » :
  le relais n'en voit qu'un salon et une enveloppe, que rien ne relie au jeu ; ni le secret de la passkey ni une clé privée qui en vient n'est dans ce
  que garde l'instance, une requête, un paquet, une erreur ou le fichier ; un trousseau fait sans lui, ou déplacé d'un rang, s'écarte ; aucune preuve fausse, abîmée, d'un autre
  jeu, d'un assistant ou d'une passkey radiée ne fait entrer, et une passkey ne fait entrer qu'un `appareil` (#944).
  Témoin rouge : « témoin rouge · le secret de la passkey gardé à côté du fichier »
- **Harnais** · `apps/web/test/groupe-925-harnais.test.ts`, `apps/web/test/navigateur/groupe-925-harnais.test.ts` — « [niveau 0] I7 · #925 · rien ne s’approuve ni ne se radie sans confirmer, et rien ne sort » :
  à l'écran, approuver et radier demandent à chaque fois la passkey ou le code du profil ; fenêtre annulée, mauvais code, autre profil ou autre
  demandeur entre-temps, rien ne s'approuve ; confirmer ne fait rien partir et ne garde rien ; ni la clé ni le secret d'une identité ne se voient ni ne
  partent, et celui d'une invitation s'oublie à son heure, sur tout écran ou à la réouverture ; dans le navigateur, de même (#925).
  Témoin rouge : « témoin rouge · un secret d’invitation gardé après son heure »
- **Harnais** · `apps/web/test/passkey-927-harnais.test.ts`, `apps/web/test/navigateur/passkey-927-harnais.test.ts` — « [niveau 0] I7 · #927 · rien ne part avant l’avertissement et la protection, et rien du secret ne sort ni ne se garde » :
  à l'écran, « J'ai déjà Tirelire ailleurs » ne demande rien au relais avant que l'adresse et son avertissement soient montrés, la passkey donnée et l'appareil
  protégé, ni à une adresse en `http://`, ni si l'on n'a rien voulu demander ; verrouillée, la page oublie la passkey, et rien n'arrive derrière l'écran ;
  son secret n'est ni dans ce que le navigateur garde, ni dans la page, son adresse et son histoire, ni au relais ; dans le navigateur, de même (#927).
  Témoin rouge : « témoin rouge · le secret de la passkey gardé par la page »
- **Harnais** · `packages/core/test/fichier-chiffre-940-harnais.test.ts` — « [niveau 0] #940 · I7 · ce qu’un fichier fermé laisse lire, et ce que la ligne de commande ne redit pas » :
  un fichier chiffré ne laisse lire que son format, sa version, ses sortes de serrures et l'empreinte de la clé du jeu ; sans clé,
  rien n'est rendu ; aucune clé ni aucun `iv` ne se répète ; un code de secours donné à la ligne de commande se refuse sans être
  redit, et rien de ce qu'un fichier chiffré portait ne paraît dans un refus (D107, #940).
  Témoin rouge : « témoin rouge · un fichier fermé qui dit ce qu’il porte »
- **Harnais** · `apps/web/test/fichiers-chiffres-905-harnais.test.ts` — « [niveau 0] I7 · #905 · tout ce que l’application enregistre est chiffré » :
  la copie de Réglages, celle d'avant la reprise du format 11, les données d'un format refusé et le brouillon de l'assistant sortent
  fermés par le code, par la passkey et par la clé du jeu, sans laisser lire une donnée, un code ni une clé, et sans requête ; si rien ne peut
  les fermer, rien ne sort ni ne se date (D107, #905). Une exception, que ce harnais ne garde pas : le fichier des automatismes, qui sort en
  clair une fois l'avertissement confirmé (D107, amendement #1014).
  Témoin rouge : « témoin rouge · un fichier enregistré en clair »
- **Harnais** · `apps/web/test/exporter-automatismes-1014-harnais.test.ts` — « [niveau 0] I7 · #1014 · d’un appareil protégé, seul le fichier des automatismes sort en clair, une fois averti » :
  l'avertissement se redemande à chaque export ; rien ne sort au bouton seul, ni après « Annuler », ni en quittant l'écran ; après « Enregistrer en clair »,
  le fichier ne porte que `format`, `version` et `automations`, et aucune requête ne part ; sur le même appareil, la copie de Réglages et le
  brouillon de l'assistant, entier ou réduit aux automatismes, sortent toujours chiffrés (D107, amendement #1014).
  Témoin rouge : « témoin rouge · un budget entier sorti à la place des automatismes »
- **Harnais** · `apps/web/test/verrouiller-906-harnais.test.ts` — « [niveau 0] I7 · #906 · verrouillée, rien ne se lit ni ne se fait sans la passkey ou le code » et
  « [niveau 0] I7 · #906 · la protection refaite, les anciens n’ouvrent plus » : le délai écoulé, l'heure reculée ou sur demande, la page cache
  tout, le geste qui la réveille ne fait rien d'autre, la caméra et le copilote s'arrêtent, et elle ne s'ouvre que par ce que l'appareil garde à
  cet instant ; un autre profil, ou un profil effacé, ne laisse rien voir du premier ; refaite, l'ancienne passkey et l'ancien code n'ouvrent
  plus l'appareil, et aucun secret n'est gardé en clair ni ne passe entre deux pages (D107, #906).
  Témoin rouge : « témoin rouge · une page dont le délai est écoulé et qui montre encore ses réglages »
- **Harnais** · `apps/web/test/sans-chiffrement-983-harnais.test.ts` — « [niveau 0] I7 · #983 · sans ce choix, rien ne s’ouvre, ne s’écrit ni ne sort en clair » :
  se servir de l'appareil sans chiffrement se choisit ; le choix refusé par le navigateur, ou devancé par une autre page qui protège, rien ne s'ouvre ; une clé
  de profil absente ou abîmée ne le vaut jamais, et un appareil protégé n'enregistre aucun fichier en clair ; protégé depuis une autre page, plus rien n'y
  reste en clair ; des données retrouvées par une passkey ne laissent ni profil ni secret (D107, #983).
  Témoin rouge : « témoin rouge · un appareil protégé qui garde encore un jeu en clair »
- **Harnais** · `apps/web/test/code-deja-1060-harnais.test.ts` — « [niveau 0] I7 · #1060 · le code donné protège seul, sans rien perdre, et ne se garde ni ne sort » :
  l'appareil protégé par un code que l'on a déjà s'ouvre par lui et par aucun autre, sous sa propre clé de profil ; le code n'est ni gardé, ni mis
  dans l'adresse, et rien ne part au relais ; un texte qui n'est pas un code, un refus du navigateur ou une autre page qui protège ne perdent
  rien, et rien ne dit de jeter ce code (D107, #1060).
  Témoin rouge : « témoin rouge · un appareil qui garde le code donné »
- **Harnais** · `packages/core/test/banque-1000-harnais.test.ts` — « [niveau 0] #1000 · I7 · vers la banque, rien sans validation, ni ailleurs, ni une donnée ; aucun secret ne paraît ni ne reste » :
  par la ligne de commande, rien ne part vers Enable Banking avant une proposition validée, ni ailleurs qu'à son adresse, redirection comprise ;
  aucune donnée de Tirelire n'en part ; ni la clé, ni le jeton, ni la session, ni le code ne paraissent dans une sortie ou une erreur ; rien de ce
  réglage n'est dans le fichier, une copie, un paquet, un dépôt ni une invitation ; retirer et « Tout effacer » n'en laissent rien, et la réponse d'une requête en cours ne fait rien revenir (D109, #1000).
  Témoin rouge : « témoin rouge · la clé de la banque écrite dans une copie »
- **Harnais** · `apps/web/test/banque-1004-harnais.test.ts` — « [niveau 0] I7 · #1004 · dans l’application, rien ne part vers la banque sans l’acceptation ni un geste, ni ailleurs, et rien n’en reste » :
  de l'application web, rien n'y part ; dans l'APK, rien avant l'acceptation, qui ne vaut que pour le site de retour qu'elle a nommé, ni sans un geste, une adresse reçue d'un lien comprise, hors la lecture à l'ouverture (#1011) ; tout passe par l'appel
  d'Android, à cette seule adresse, sans redirection suivie ni en-tête de présence ; ni la clé, ni un jeton, ni la session, ni le code ne paraissent à l'écran ni dans
  le fichier ; retirer et « Tout effacer » n'en laissent rien, et une réponse en attente ne fait rien écrire ni revenir (D109, #1004).
  Témoin rouge : « témoin rouge · un accord qui se finit dès que le lien arrive »
- **Harnais** · `apps/web/test/banque-1011-harnais.test.ts` — « [niveau 0] I7 · #1011 · à l’ouverture, rien ne part vers la banque sans l’accord à part, ni hors de ce qu’il couvre » :
  dans l'APK, à l'ouverture, rien ne part vers Enable Banking sans l'acceptation à part, ni verrouillé, ni dans l'application web, ni avant le délai, ni pour un
  compte jamais lu sur un geste, ni pour un autre jeu de données ; n'y part que la demande des opérations ; un geste, un aperçu, l'arrière-plan, le verrou,
  la coupure, le retrait et « Tout effacer » l'arrêtent sans que rien s'écrive (D109, #1011).
  Témoin rouge : « témoin rouge · une lecture à l’ouverture qui part »
- **Harnais** · `apps/web/test/banque-1004-retour-harnais.test.ts` — « [niveau 1] I7 · #1004 · la page de retour ne joint personne, ne garde rien et n’exécute que son script » :
  la page que le site sert après l'accord montre ce que porte son adresse comme du texte, et ne le rend qu'à l'application Android, sur un geste (D109, #1004).
  Témoin rouge : « témoin rouge · une page de retour qui charge un script d’ailleurs »
- **Harnais** · `packages/core/test/banque-1092-harnais.test.ts` — « [niveau 0] I7 · #1092 · le journal de la banque ne dit rien de privé, et reste à côté du fichier » :
  quoi que réponde le service, à chaque demande, acceptée ou refusée, sous un champ montrable comme sous tout autre, ni un nom, ni un numéro de compte, même partiel,
  ni un montant, une date ou un libellé d'opération, ni un texte du service, ni un secret n'entrent au journal des échanges ; il n'est ni dans le fichier,
  ni dans une sauvegarde, un paquet ou un budget JSON ; retirer toute la banque et « Tout effacer » l'emportent, même si une réponse arrive après (D109, #1092).
  Témoin rouge : « témoin rouge · une réponse gardée telle quelle au journal »
- **Harnais** · `packages/core/test/attente-1099-harnais.test.ts` — « [niveau 0] I7 · #1099 · ce qui est en attente à la banque reste à côté du fichier, sur l’appareil qui a lu » :
  une opération que la banque annonce sans l'avoir comptabilisée n'est ni dans le fichier, ni dans une sauvegarde, une invitation, un paquet, ce qui part au relais, un budget JSON
  ou le journal des échanges ; l'autre appareil n'en a rien, et remplacer les données l'efface (D88, D109, #1099).
  Témoin rouge : « témoin rouge · un budget JSON qui porterait ce qui est en attente »
- **Harnais** · `apps/web/test/attente-1099-harnais.test.ts` — « [niveau 0] I7 · #1099 · ce que la banque annonce est chiffré sur l’appareil, n’est dans aucune sauvegarde, et s’en va avec le lien ou les données » :
  dans l'APK protégé, elle se garde chiffrée comme le réglage de la banque, n'est pas dans la sauvegarde chiffrée une fois ouverte, ni dans un autre jeu de données ; d'autres données,
  « Tout effacer », un autre lien ou « Tout retirer » n'en laissent rien (D107, D109, #1099).
  Témoin rouge : « témoin rouge · la liste gardée en clair à côté »

## I8 · Synchroniser de pair à pair les instances qui partagent les clés

Chemins : `packages/core/src/sync.ts`, `packages/core/src/avant-groupe.ts`, `packages/core/src/depots.ts`, `packages/core/src/salons.ts`, `packages/core/src/store.ts`, `packages/core/src/hlc.ts`, `packages/core/src/relais.ts`, `apps/web/src/lib/webrtc.ts`, `apps/web/src/lib/jeux.ts`, `apps/web/src/views/Sync.svelte`, `apps/relay/**`, `apps/hebergement/serveur/**`, `packages/core/src/groupe.ts`, `packages/core/src/membres.ts`, `packages/core/src/entree.ts`, `packages/core/src/relais-entree.ts`, `packages/core/src/radier.ts`, `apps/web/src/lib/AppareilsDuGroupe.svelte`, `apps/web/src/lib/Confirmer.svelte`, `packages/core/bin/commandes.ts`, `packages/core/src/trousseau.ts`, `packages/core/src/entree-passkey.ts`, `apps/web/src/lib/passkeyDIci.svelte.ts`, `apps/web/src/lib/arrivee.svelte.ts`, `apps/web/src/lib/Arrivee.svelte`, `packages/core/src/annonces.ts`

- **Harnais** · `packages/core/test/sync.test.ts` — deux puis trois appareils convergent par le
  protocole, les lignes d'un tiers se propagent, l'échange par fichier ne porte que le delta.
  Témoin rouge : « témoin rouge · un échange par fichier qui repart toujours de zéro »
- **Harnais** · `apps/web/test/fichier-etat.test.ts` — « #196 · 1. le fichier ne grossit qu’avec
  les données » : cent modifications d'une ligne laissent le fichier à la taille d'une seule, une
  synchronisation ne le fait grossir que des lignes reçues.
  Témoin rouge : « témoin rouge · un fichier qui garde une trace de chaque modification »
- **Harnais** · `apps/web/test/fichier-etat.test.ts` — « #196 · 2. deux instances convergent » :
  créations, modifications et suppressions dans toutes les tables, réglages compris, en direct, par
  le relais et par fichier ; une ligne partagée supprimée d'un côté l'est partout et reste dans le
  fichier.
  Témoin rouge : « témoin rouge · une ligne partagée effacée au lieu d’être supprimée »
- **Harnais** · `apps/web/test/fichier-etat.test.ts` — « #196 · 3. trois instances convergent par
  relais » : deux instances qui ne se croisent jamais convergent par la troisième.
  Témoin rouge : « témoin rouge · une ligne partagée effacée au lieu d’être supprimée »
- **Harnais** · `apps/web/test/fichier-etat.test.ts` — « #196 · 4. une instance reste une
  instance » : deux instances nées du même fichier, et une sauvegarde restaurée, convergent sans
  perte.
  Témoin rouge : « témoin rouge · deux instances nées du même fichier dont une seule est entendue »
- **Harnais** · `apps/web/test/fichier-etat.test.ts` — « #196 · 5. un conflit se voit » : une ligne
  modifiée des deux côtés, suppression comprise, garde la même version partout et l'écartée se voit ;
  une ligne modifiée tour à tour n'est pas un conflit.
  Témoin rouge : « témoin rouge · une version écartée sans rien en dire »
- **Harnais** · `apps/web/test/navigateur/conflit-visible.test.ts` — « #196 · 5. un conflit se voit
  à l’écran » : après la synchronisation, l'écran montre le nom retenu et le nom écarté.
  Témoin rouge : « témoin rouge · un conflit tranché sans que l’écran en dise rien »
- **Harnais** · `apps/relay/server.test.mjs`, `apps/hebergement/relais.test.mjs` — relais Node et
  PHP : dépôt, puis retrait filtré par appareil.
  Témoin rouge : « témoin rouge · un relais qui rend à chaque appareil ce qu’il a lui-même déposé »
- **Harnais** · `packages/core/test/identite-parts-557-harnais.test.ts` — deux instances qui
  importent le même relevé, dont l'enchaînement ventile des opérations (le rapprochement d'un flux, la
  reprise d'une saisie, un automatisme), ou qui appliquent le même automatisme à la même opération,
  convergent par fichier et en direct, sans conflit, chaque ventilation acceptée par la vérification
  du cœur et sans part en double ; rien ne se réécrit après, et une part retirée puis établie de
  nouveau reprend son identité (#557).
  Témoin rouge : « témoin rouge · des parts établies sous un identifiant que chaque instance tire au hasard »
- **Harnais** · `packages/core/test/fusion-ventilation-568-harnais.test.ts` — deux instances qui
  écrivent sans se voir deux ventilations différentes du même niveau d'une opération convergent vers
  la plus récente, acceptée par la vérification du cœur, et la synchronisation montre chaque part de
  l'écartée qu'elle ne garde pas telle quelle ; trois instances de même ; deux niveaux différents se
  fusionnent chacun pour soi, et une ventilation écrite tour à tour n'est pas un conflit (#568).
  Témoin rouge : « témoin rouge · une ventilation fusionnée part par part »
- **Harnais** · `packages/core/test/conflits-montres-224-harnais.test.ts` — par le relais, en direct et par
  fichier, un échange interrompu avant que l'utilisateur ait vu le conflit n'a rien écrit, appris ni déposé, et
  le suivant le montre, par la même voie ou par une autre ; deux et trois instances convergent, que la lecture
  vienne tout de suite, plus tard ou après une interruption ; une donnée modifiée pendant la lecture reste, et
  le conflit qu'elle crée se montre à son tour ; en direct, l'échange attend jusqu'à dix minutes que les deux
  aient lu, et ce qui est écrit avant un échec est rendu, conflits compris (#224).
  Témoin rouge : « témoin rouge · un échange qui écrit avant de montrer »
- **Harnais** · `packages/core/test/besoin-revise-deux-fois-848-harnais.test.ts` — un besoin révisé, ou clos et
  rouvert par un autre geste, sur deux ou trois instances pour la même période reste un seul besoin : la
  dernière écrite est retenue et le conflit se montre, par fichier, en direct et par le relais, de même par
  la ligne de commande ; sur un seul appareil, réviser après avoir supprimé la version ouverte reprend la
  ligne supprimée (#848, #855).
  Témoin rouge : « témoin rouge · une version révisée sous un identifiant que chaque appareil tire au hasard »
- **Harnais** · `packages/core/test/besoin-arrete-ou-refait-855-harnais.test.ts` — un besoin révisé sur une
  instance et arrêté sur l'autre à la fin de la même période — par « arrêter », la date de fin du panneau, le
  versement d'une réserve ou une proposition acceptée — prend sur deux ou trois instances l'état du dernier geste,
  et le conflit se montre, par fichier, en direct et par le relais, de même par la ligne de commande ; arrêté des
  deux côtés, sans conflit ; défait et refait d'un côté, un seul besoin vaut à une date ; un fichier de la `v0.4`
  de même (#855).
  Témoin rouge : « témoin rouge · un arrêt qui n’écrit que la fin du besoin »
- **Harnais** · `packages/core/test/horloge-en-avance-604-harnais.test.ts` — avec une instance dont
  l'heure est très en avance, le compteur de l'horloge passe sa limite sans qu'aucune instance cesse
  d'échanger ou de rouvrir son fichier, l'ordre des écritures gardé, et l'appareil en avance est
  signalé, lui seul (#604).
  Témoin rouge : « témoin rouge · un compteur d’horloge sans limite »
- **Harnais** · `apps/web/test/jeu-de-donnees-671-harnais.test.ts` — par fichier, en direct et par le
  relais, rien ne s'écrit d'un paquet d'un autre jeu de données, ni dans le fichier ni dans ce que
  l'instance sait des autres : il est refusé, et au relais, c'est ce dépôt seul qui se passe, en le disant (#673) ; une instance vierge prend
  l'identité du jeu en y entrant (#740), en reçoit ensuite les lignes, puis les deux convergent
  (D100, #671).
  Témoin rouge : « témoin rouge · un paquet reçu sans regarder de quel jeu il vient »
- **Harnais** · `apps/web/test/cle-invitation-enveloppe-740-harnais.test.ts` — en direct, par le relais
  et par fichier, ce qui voyage ne s'ouvre qu'avec la clé courante du jeu, et rien ne s'y relit ; sans
  clé, avec une autre, abîmé, en clair ou d'une version plus récente, tout est refusé en le disant, sans
  rien en écrire — au relais, un dépôt abîmé ou d'une autre clé se passe, et ce qu'il portait revient (#673) ; recevoir ne prend jamais l'identité d'un jeu ; trois instances d'un même groupe
  convergent par chaque voie, et une clé différente fait repartir du nouveau salon (D16,
  D100, #740).
  Témoin rouge : « témoin rouge · une clé que toutes les instances ont, sans invitation »
- **Harnais** · `packages/core/test/demande-et-lignes-741-harnais.test.ts` — un paquet qui suppose connu ce
  que l'instance n'a pas ne s'écrit pas, et le trou d'un dépôt perdu se comble par le relais seul, par son
  auteur ou par une troisième instance ; ce qui attend ne s'oublie pas après un échange avec une instance qui
  ne l'a pas non plus ; trois instances, dont des dépôts se perdent et qui demandent en
  même temps, finissent dans le même état et ne déposent plus rien ; en direct, aucune n'annonce la
  synchronisation avant que l'autre ait reçu ce qu'elle attendait (#741).
  Témoin rouge : « témoin rouge · un paquet qui suppose connu ce qu’on n’a pas, et s’écrit quand même »
- **Harnais** · `packages/core/test/demande-et-lignes-741-harnais.test.ts` — un fichier restauré, ou ouvert
  ailleurs, donne une nouvelle instance : la ligne qui lui manquait finit par arriver, par le relais, en
  direct ou par fichier ; restaurer puis écrire ne perd rien, ni chez elle ni chez les autres, et ne montre
  aucun faux conflit ; un seul appareil perdu, sa sauvegarde ouverte sur un neuf, en relie un second (D58,
  #741).
  Témoin rouge : « témoin rouge · une sauvegarde restaurée sous l’identité d’avant »
- **Harnais** · `apps/web/test/changer-la-cle-742-harnais.test.ts` — au cœur, dans un groupe : après un changement de clé, une
  instance absente applique ce qui précède l'annonce, rien de ce qui la suit, prend la clé neuve sans geste, et
  retrouve tout, ce qu'elle n'avait pas envoyé compris ; l'instance radiée ne dépose plus rien ; deux changements à la
  fois se remettent ensemble sans perte ; l'ancienne clé n'ouvre plus rien, et rien de ce qu'elle ferme ne
  parvient ; l'annonce, où la nouvelle clé ne se lit pas, part même après un relais muet et une fermeture
  (D16, D100, #742).
  Témoin rouge : « témoin rouge · une clé changée sans que l’ancien salon l’apprenne »
- **Harnais** · `apps/hebergement/contrat-relais-673-harnais.test.mjs` — le même test sur le relais PHP et sur
  le relais Node : un dépôt reçoit un numéro qui se suit et ne ressert jamais, même envoyé avec cinquante
  autres, après un effacement, un redémarrage ou un arrêt brutal ; un salon vidé change de génération ;
  l'enveloppe se rend telle quelle ; un dépôt de plus de 90 jours ne se rend plus et quitte le disque, dans un
  salon abandonné aussi ; un refus ne change rien (#673, #603).
  Témoin rouge : « témoin rouge · un relais qui oublie son compteur en effaçant »
- **Harnais** · `apps/hebergement/effacer-limiter-913-harnais.test.mjs` — le même test sur le relais PHP et sur
  le relais Node : un salon qu'on fait effacer ne laisse sur le disque aucun dépôt, ceux d'avant ce contrat
  compris, garde sa génération et continue ses numéros ; un dépôt qui dépasserait 100 Mio dans un salon, 2 Gio au
  relais, ou 1 Gio en ouvrant un salon est refusé sans rien changer, et lire et effacer restent possibles ; un
  salon fermé ne garde que l'annonce et refuse pour toujours, l'annonce expirée comprise, dépôt et effacement (#913).
  Témoin rouge : « témoin rouge · un relais qui dit avoir effacé, et garde les dépôts d’avant ce contrat »
- **Harnais** · `apps/web/test/relais-effacer-913-harnais.test.ts` — un salon effacé à la demande, même pendant un
  échange, ne perd aucune ligne : les autres instances et un nouvel arrivant finissent dans le même état sans
  geste ; « Arrêter et effacer » efface puis arrête, et arrête quand même si le relais ne répond pas ou ne sait pas
  effacer ; « Radier » ferme l'ancien salon : il ne garde que l'annonce, que la
  personne écartée ne peut ni effacer ni remplacer, et un appareil gardé l'y apprend ; un relais plein se dit, et ce qui
  restait part ensuite (#913).
  Témoin rouge : « témoin rouge · un ancien salon prévenu, mais pas effacé »
- **Harnais** · `apps/web/test/contrat-du-relais-673-harnais.test.ts` — sans autre geste que synchroniser, les
  instances retrouvent ce qui leur manque : un autre relais, un relais vidé ou remis à une copie plus ancienne,
  des dépôts effacés avant d'être lus, un dépôt illisible, passé en le disant ; un dépôt trop récent arrête la
  lecture sans rien perdre ; le relais ne voit qu'un pseudonyme ; un serveur qui ne tient pas le contrat ne fait
  rien écrire ni déposer (#673, #601, #602).
  Témoin rouge : « témoin rouge · un salon vidé qui garde sa génération »
- **Harnais** · `packages/core/test/membres-932-harnais.test.ts` — entre les membres d'un groupe, par les trois voies, ce qui ne
  vient pas d'un membre qui écrit, ou a été changé, n'écrit rien et n'apprend rien, et aucune ligne ne part vers un
  inconnu ; deux listes se fondent en la même dans n'importe quel ordre ; ce qu'un inconnu avait déposé arrive une fois
  qu'il est connu, sans déposer sans fin ; restaurer garde l'identité ; trois instances, dont un assistant, convergent sans
  perte et tiennent la même liste ; l'exemple du document se recalcule avec une autre bibliothèque (#932).
  Témoin rouge : « témoin rouge · un inconnu pris pour un membre parce qu’il a la clé »
- **Harnais** · `packages/core/test/avant-groupe-942-harnais.test.ts` — « [niveau 1] #942 · I7, I8 · sans liste, le cœur n’échange rien » :
  un jeu relié avant le groupe, tel que la `v0.5` l'a laissé, refuse par chaque entrée du cœur, relais, direct et paquet, avec le même texte,
  sans rien écrire ni envoyer, comme un jeu sans clé ; dans un groupe, l'invitation, la réponse, le paquet et le message d'une application
  d'avant se reconnaissent, et demandent de la mettre à jour (D16, #942).
  Témoin rouge : « témoin rouge · un jeu d’avant qui s’échange encore »
- **Harnais** · `packages/core/test/entree-933-harnais.test.ts` — « [niveau 0] #933 · I8 · entrer par chaque voie, sans perte » : par
  le relais, en direct et par texte, qui est approuvé a tout et l'hôte reçoit le sien ; coupée à n'importe quelle requête, l'entrée
  se reprend ; commencer une liste ne laisse rien à moitié ; les appareils d'avant, et deux listes commencées, convergent (#933).
  Témoin rouge : « témoin rouge · un accueil oublié quand l’hôte se ferme avant de l’avoir remis »
- **Harnais** · `packages/core/test/entree-933-document-harnais.test.ts` — un programme écrit d'après `docs/synchronisation.md`
  seul, sans rien du cœur, entre dans un groupe et en ouvre les données (#933).
  Témoin rouge : « [niveau 1] témoin rouge · un programme qui dérive autrement la clé de l’accueil »
- **Harnais** · `packages/core/test/radier-923-harnais.test.ts` — « [niveau 0] #923 · I8 · ceux qui restent convergent, sans geste ni perte » :
  la clé changée, au relais, en direct ou par texte, chacun la suit et garde ce qu'il n'avait pas envoyé, coupé à n'importe quelle
  requête, absent pendant plusieurs changements, ignoré de l'annonce, ou après deux gestes à la fois ; rien de ce que dépose un radié
  n'empêche de le couper ; un salon fermé sans rien dire de la clé se dit et se répare (#923).
  Témoin rouge : « témoin rouge · une annonce effacée avant que l’absent la lise »
- **Harnais** · `packages/core/test/groupe-cli-941-harnais.test.ts` — « [niveau 0] #941 · I8 · par les seules commandes, entrer, échanger et radier sans perte » :
  au relais et par fichier, deux entrent, chacun modifie, l'un est radié, les autres convergent sans geste ; de même après deux radiations
  chacune de son côté ; tuée à chaque requête, ou entre le fichier et ce qui décrit l'instance, ou devant un fichier changé, une commande
  reprend sans ligne perdue ni appareil coupé (#941).
  Témoin rouge : « témoin rouge · un fichier réécrit sans ce qui décrit son instance »
- **Harnais** · `apps/web/test/groupe-925-harnais.test.ts` — « [niveau 0] I8 · #925 · par l’écran : entrer, échanger, radier, sans perte » :
  par le relais, en direct et par texte, qui est approuvé a tout, page rechargée ou hôte fermé compris ; refusé, rien n'est parti et tout est comme
  avant ; un membre radié, les autres convergent sans geste, relais muet ou absent compris ; le radié garde ses données, et les
  apporte s'il est approuvé de nouveau (#925).
  Témoin rouge : « témoin rouge · une radiation dont l’ancien salon reste ouvert »
- **Harnais** · `apps/web/test/groupe-925-harnais.test.ts` — « [niveau 0] I8 · #925 · l’application et la ligne de commande » : elles se font
  entrer l'une l'autre, par le relais et par fichier, au même nombre, convergent, et une radiation faite à l'écran se suit sans geste (#925).
  Témoin rouge : « témoin rouge · une session dont l’écriture n’arrive pas à l’écran »
- **Harnais** · `apps/web/test/passkey-927-harnais.test.ts` — « [niveau 0] I8 · #927 · par la passkey, tous les jeux arrivent entiers, et rien ne se perd » :
  par l'écran, un appareil neuf entre par la passkey et a tous les jeux, au centime ; relais muet, page verrouillée ou rechargée en chemin, l'entrée se
  reprend sans doubler, et ce qui a été écrit ici reste ; déjà protégé, il les range à côté, et un radié rentre avec ce qu'il a écrit ; la passkey d'ici entre
  sans geste dans chaque jeu relié ; radiée, seule ou avec un appareil, elle ne fait plus entrer et n'y revient pas (#927).
  Témoin rouge : « témoin rouge · un jeu dont le relais n’a plus toutes les données »
- **Harnais** · `apps/web/test/une-instance-965-harnais.test.ts` — « [niveau 1] #965 · I8 · un profil ne tient de chaque jeu qu’une instance » :
  par l'écran, quitter un jeu qui attend d'entrer dans des données, puis rejoindre par une nouvelle invitation, y revient, par le relais, en direct et par
  texte, et les données y arrivent ; si l'on y a écrit, il ne change pas ; si un autre jeu du profil tient ces données depuis, l'approbation n'y fait pas entrer, et
  l'écran mène à l'autre, qui ne change pas (D88, D100, #965).
  Témoin rouge : « témoin rouge · un jeu qui attend, et qu’une nouvelle invitation ne voit pas »
- **Harnais** · `packages/core/test/appareil-perdu-965-harnais.test.ts` — « [niveau 0] #965 · I8 · un jeu d’avant dont l’autre appareil est perdu commence son groupe, et l’appareil retrouvé y revient sans perte » :
  depuis ce que la `v0.5` a laissé, le groupe commence sans toucher à l'ancien salon, un appareil y entre et a tout, puis se radie ; l'appareil retrouvé, sa
  clé seulement changée ou son propre groupe commencé, revient avec ce qu'il avait écrit, et tous convergent (D16, #965).
  Témoin rouge : « témoin rouge · un appareil retrouvé que l’on refait à neuf »
- **Harnais** · `packages/core/test/radier-923-document-harnais.test.ts` — un programme écrit d'après `docs/synchronisation.md`
  seul, sans rien du cœur, lit une annonce et en vérifie l'auteur, qu'il ne connaissait pas (#923).
  Témoin rouge : « témoin rouge · un programme qui écrit autrement ce que signe une admission »
- **Harnais** · `packages/core/test/assistant-924-harnais.test.ts` — « [niveau 0] #924 · I8 · ce qui se lit d’un assistant » et
  « [niveau 0] #924 · I8 · la même copie et le même retour partout » : d'un assistant, seules ses lignes entrent, rien ne s'apprend des autres,
  et ce qu'il suppose et qui manque s'attend sans rien faire perdre ; il entre vierge ; ce qu'il remplace se garde du même trait que la réception, voyage par
  les trois voies, survit à la restauration et à sa radiation ; les appareils tiennent la même copie, proposent le même retour, et deux retours se
  composent dans n'importe quel ordre, l'absent de plusieurs mois compris (#924).
  Témoin rouge : « témoin rouge · une copie gardée après les lignes, et non du même trait »
- **Harnais** · `packages/core/test/assistant-924-document-harnais.test.ts` — un programme écrit d'après `docs/synchronisation.md`
  seul, sans rien du cœur, range une copie d'avant et propose le même retour en arrière (#924).
  Témoin rouge : « témoin rouge · un programme qui garderait trente jours ce qu’un assistant a remplacé »
- **Harnais** · `packages/core/test/llm-926-harnais.test.ts`, `apps/web/test/llm-926-harnais.test.ts` — « [niveau 0] #926 · I8 · un LLM entre, écrit, se défait et se radie, par les commandes » (U9),
  et le même parcours par l'écran et la ligne de commande : il entre par le relais ou par des textes, sous la nature que l'invitation a fixée ; un appareil qui ne l'a pas approuvé dit
  ce qu'il a changé et revient en arrière, comme la commande sur les mêmes données ; tous convergent ; radié, rien de lui n'entre plus, et l'on peut encore le défaire ; de deux LLM, un seul se défait ;
  ce qu'il a écrit d'après des données qui manquent attend, et se dit (#926).
  Témoin rouge : « témoin rouge · un retour qui rend à l’appareil son fichier d’avant, au lieu de l’écrire »
- **Harnais** · `packages/core/test/passkey-944-harnais.test.ts` — « [niveau 0] #944 · I8 · entré par la passkey, un appareil a tout, et tous le reconnaissent » :
  par le relais, en direct et par fichier, sans geste ; la clé changée une ou plusieurs fois, même par qui ignorait la passkey, il suit les annonces, et n'entre pas si l'une a
  expiré ; coupée à n'importe quelle requête, l'entrée se reprend sans doublon ; le radié et la copie restaurée rentrent avec ce qu'ils ont écrit ; la passkey radiée
  ne fait plus entrer, et ceux qu'elle a fait entrer restent (#944).
  Témoin rouge : « témoin rouge · une annonce effacée avant que le nouveau la suive »
- **Harnais** · `packages/core/test/passkey-944-harnais.test.ts` — « [niveau 0] #944 · I8 · le trousseau reste vivant sans le secret, et un radié ne le fausse ni ne l’arrête » :
  un appareil le redépose tel quel, disparu ou vieux de 30 jours, celui qui vient d'entrer compris ; après une radiation il change de rang, et ce que le radié efface, remplit, ferme ou
  redépose à l'ancien n'y change rien ; coupé à n'importe quelle requête, il s'ouvre ; un relais qui a tout perdu se dit et se répare, le secret donné (#944).
  Témoin rouge : « témoin rouge · un appareil qui oublie le trousseau »
- **Harnais** · `packages/core/test/passkey-944-document-harnais.test.ts` — un programme écrit d'après `docs/synchronisation.md`
  seul, sans rien du cœur, ouvre l'exemple figé, lit et dépose un trousseau, et fait entrer un appareil que l'application reconnaît (#944).
  Témoin rouge : « témoin rouge · un programme qui ferme le trousseau sans en dire le rang »
- **Harnais** · `packages/core/test/banque-1000-harnais.test.ts` — « [niveau 0] #1000 · I8 · lue par deux instances, la banque ne double rien » :
  relue, elle ne change rien ; deux instances qui la lisent, chacune par son accord et à des moments différents, convergent sur les opérations,
  les soldes et le plan d'une seule lecture, sans paire proposée (D09, D109, #1000).
  Témoin rouge : « témoin rouge · une référence du service qui entrerait dans le libellé »
- **Harnais** · `packages/core/test/banque-1011-harnais.test.ts` — « [niveau 0] #1011 · I8 · lue à l’ouverture, la banque ne double rien, et chaque doute reste à l’utilisateur » :
  un appareil lit seul, un deuxième reçoit, un troisième a importé le fichier des mêmes jours : chaque doute se propose partout, et accepté rend les
  soldes et le plan d'un seul relevé ; deux appareils qui lisent chacun à leur ouverture ont une seule lecture, sans paire ; la ligne de commande, de la même
  lecture, rend les mêmes opérations et les mêmes paires ; une écriture qui échoue se défait en entier (D88, D109, #1011).
  Témoin rouge : « témoin rouge · une lecture à l’ouverture qui répond « deux opérations » au doute »
- **Vérification manuelle** · `VM-I8-deux-instances` — Si la PR touche l'application ou le relais :
  faire entrer un second appareil par QR code, puis une session d'ordinateur sans appareil photo, en
  comparant à chaque fois le nombre des deux écrans avant d'approuver ; modifier des deux côtés :
  ils convergent en direct, puis par le relais quand ils ne sont pas ouverts ensemble, et
  l'avertissement sur le dépôt de données chiffrées paraît à la première mise en lien ; radier l'un
  des trois : il ne reçoit plus rien, et les deux autres continuent sans geste. Sinon, et notamment
  si elle ne touche que des tests, de l'outillage ou de la documentation : dire dans le compte rendu
  du codeur pourquoi ni l'application ni le relais ne sont atteints.
- **Harnais** · `apps/web/test/relier-31-harnais.test.ts`, `apps/web/test/navigateur/relier-en-direct-31-harnais.test.ts` — une
  seule invitation, et une approbation, relient deux instances, quels que soient leurs utilisateurs, et elles ont le même état : par le relais, même si celle qui invite s'est fermée, et celle-ci voit l'autre arriver sans geste, même si elle n'a rien à envoyer ; en
  direct, dans le navigateur, par deux textes, même quand la réponse tarde (#31).
  Témoin rouge : « témoin rouge · une invitation montrée avant que les données soient au relais »
- **Harnais** · `apps/web/test/plusieurs-jeux-299-harnais.test.ts` — deux jeux de données tenus par le même
  navigateur ne se mélangent par aucun geste : modifier, relier, synchroniser, changer la clé, sauvegarder,
  restaurer, charger l'exemple, tout effacer ou retirer l'un laisse à l'autre le même fichier et le même état
  gardé à côté ; une invitation pour un autre jeu l'ouvre à côté, ou lui donne la clé, une fois approuvé, s'il est déjà tenu, sans
  toucher à celui que l'on quitte, dont rien ne part (D88, D100, #299).
  Témoin rouge : « témoin rouge · un autre jeu qui prend la place du premier »
- **Harnais** · `packages/core/test/synchroniser-562-harnais.test.ts`, `apps/hebergement/synchroniser-562-harnais.test.mjs` — une
  ligne de commande et une application convergent sans perte par le relais PHP et par le relais Node, dans les deux
  sens : relais coupé en route, commande tuée en plein échange, clé changée de chaque côté, l'annonce faite même après un
  ancien relais muet, fichier remplacé par un plus ancien ; un fichier, ou ce qui décrit l'instance, changé pendant
  l'échange n'est pas écrasé (D58, #562).
  Témoin rouge : « témoin rouge · une synchronisation coupée qui retient sa lecture sans en écrire les lignes »
- **Harnais** · `packages/core/test/parcours-v06.test.ts` — « parcours v0.6 · la même année tenue sur deux appareils » :
  un second appareil vide rejoint par une invitation et rend les mêmes soldes, plan et rapport ; hors ligne, l'un
  importe un relevé et refuse une proposition, l'autre corrige une tirelire, les deux importent le même relevé suivant
  et renomment le même flux ; synchronisés, ils rendent les mêmes soldes au centime, le même plan et le même rapport,
  chaque opération une fois, le dernier nom donné, et la proposition refusée ne revient pas — par le relais, en
  direct et par fichier, quel que soit l'appareil qui commence, et coupés à chaque étape puis repris (#820).
  Témoin rouge : « témoin rouge · un relevé dont chaque appareil tire au hasard l’identité des opérations compte août deux fois »
- **Harnais** · `apps/web/test/compte-principal.test.ts` — le compte principal existe dans toute
  base, même vide, sous la même identité partout ; ce qui est renseigné l'emporte sur le défaut,
  quel que soit l'ordre de naissance des deux bases (#209).
  Témoin rouge : « témoin rouge · un défaut plus récent qui écrase ce qui est renseigné »

## I9 · Plusieurs distributions

Chemins : `.github/workflows/ci.yml`, `package.json`, `pnpm-lock.yaml`, `apps/web/package.json`, `apps/web/vite.config.ts`, `apps/web/capacitor.config.ts`, `apps/web/android/**`, `apps/hebergement/assembler.mjs`, `apps/ligne-de-commande/**`, `packages/core/package.json`, `packages/core/bin/tirelire.ts`, `packages/core/bin/machine-archive.ts`, `packages/core/src/lieu-archive.ts`, `packages/core/consigne-ligne-de-commande.txt`, `docs/cibles.md`

- **Harnais** · `packages/gardes/distributions.test.mjs` — « I9 · chaque cible active du catalogue se construit à chaque push sur main » :
  la valeur d'I9. Pour chaque cible active de `docs/cibles.md`, chaque commande de sa ligne
  « Construction » tourne quand le workflow est joué à blanc sur un push de `main`.
  Témoin rouge : « témoin rouge · un catalogue qui active l'APK sans que main la construise »
- **Harnais** · `.github/workflows/ci.yml`, `packages/gardes/distributions.test.mjs` — au passage
  en Ready de chaque PR, le web et le site d'hébergement se construisent ; l'APK Android ne se construit qu'à un tag
  `v*`, jamais sur une PR ni à une fusion : les cibles actives sont des webapps
  (`cibles.md`), et rien d'une autre distribution ne la bloque. Un fichier de workflow ne pouvant pas accueillir de test, le harnais le lit
  (tranché dans #69).
  Témoin rouge : « témoin rouge · une CI qui construit l'APK sur chaque PR et le site d'hébergement seulement après fusion »
- **Harnais** · `apps/hebergement/ligne-de-commande-612-harnais.test.mjs` — « I9 · chaque lecture de l’archive, sans rien installer, rend la même sortie et le même code que le clone (point 4) » :
  l'archive construite, ouverte hors de tout clone et lancée par `node` seul, sans réseau, rend chaque lecture
  à l'octet près comme le clone, propose les mêmes écritures, importe, fait et reçoit un paquet (D105) ; son
  dossier, que la mise à jour remplace, ne reçoit aucune donnée, et elle ne porte rien de la machine qui l'a
  construite (D84).
  Témoin rouge : « témoin rouge · une archive sans son module SQLite ne lit plus un fichier »
- **Vérification manuelle** · `VM-I9-apk` — Si la PR touche la construction de l'application (ses
  dépendances, Vite, Capacitor, le projet Android, les jobs de la CI qui construisent ou publient) :
  construire l'APK depuis la branche en local (`TIRELIRE_APK=1 pnpm build`, `npx cap sync android`,
  puis `./gradlew assembleRelease` dans `apps/web/android`). Sinon, et notamment si elle ne touche que des
  tests, de l'outillage ou de la documentation : dire dans le compte rendu du codeur pourquoi la construction
  n'est pas atteinte, et ce qui dépend de ce qu'elle change. L'APK n'est vérifié que par sa
  construction : son comportement réel n'est pas analysé tant que l'APK est de côté au catalogue
  des cibles (`cibles.md`). Ne pas poser de tag `v*` depuis la branche : il publierait une release.

## I10 · Proposer, et ne jamais faire de manière cachée

Chemins : `packages/core/src/plan.ts`, `packages/core/src/forecast.ts`, `apps/web/src/lib/conversation.svelte.ts`, `packages/core/src/copie.ts`, `packages/core/src/retour.ts`, `packages/core/src/llm.ts`, `packages/core/src/assistants.ts`, `apps/web/src/lib/RecuDUnLlm.svelte`, `apps/web/src/lib/LignesChangees.svelte`, `apps/web/src/lib/RetourEnArriere.svelte`, `apps/web/src/lib/AppareilsDuGroupe.svelte`

- **Harnais** · `packages/core/test/flux-derives-besoin.test.ts` — « I10 · calculer le plan ne modifie ni le budget, ni les flux, ni la base » :
  le plan de trois périodes calculé sur le budget de l'assistant, le registre lu et la base
  relue à l'identique ensuite.
  Témoin rouge : « témoin rouge · un plan qui réécrit un besoin en se calculant »
- **Harnais** · `packages/core/test/flux-derives-besoin.test.ts` — un budget qui monte ou baisse
  fait dire au plan l'ancien montant de l'ordre et le nouveau ; un écart se signale au-delà du pas
  d'arrondi, dans un sens comme dans l'autre, et un ordre plus demandé à tout montant ; un ordre qui
  diverge est signalé, jamais réécrit (#204, #393).
  Témoin rouge : « témoin rouge · un plan qui réécrit l’ordre chez la banque au lieu de le signaler »
- **Harnais** · `packages/core/test/assistant-924-harnais.test.ts` — « [niveau 0] #924 · I10 · dire, montrer, et n’écrire que ce qui a été montré » :
  ce qu'un assistant a changé se dit ; un retour en arrière se montre sans rien écrire, avec ce qu'il remet, retire et laisse, et pourquoi ; il écrit
  exactement cela, d'un trait, ou rien si les données ont changé ; ce que l'utilisateur a refait ou emploie reste (#924).
  Témoin rouge : « témoin rouge · un retour montré, puis écrit sans le recalculer »
- **Harnais** · `apps/web/test/llm-926-harnais.test.ts`, `packages/core/test/llm-926-harnais.test.ts` — « [niveau 0] #926 · I10 · l’écran dit ce qu’un LLM a changé, montre le retour, et n’écrit que lui » :
  à la réception, sur tout écran, et depuis la liste, chaque ligne avant et après ; un retour montre ce qu'il remet, retire et laisse, et « Confirmer » écrit cela, ou rien si les données ont
  changé, et montre le nouveau ; par la commande, de même (#926).
  Témoin rouge : « témoin rouge · un autre retour que celui qui est montré, écrit sans le dire »
- **Harnais** · `apps/web/test/listes-repliees-1027-harnais.test.ts` — « [niveau 1] I10 · #1027 · le geste d’un groupe mène à ses opérations, sans rien cocher ni écrire » :
  « Confirmer dans Opérations », depuis un groupe de virements du rapport, ouvre ses opérations ; à l'arrivée comme au retour, rien n'est coché ni écrit (D110, #1027).
  Témoin rouge : « témoin rouge · un virement confirmé à l’arrivée »
- **Harnais** · `apps/web/test/plan-a-faire-1029-harnais.test.ts` — « [niveau 1] I10 · #1029 · un écart signalé n’est jamais réduit à une ligne, et replier n’écrit rien » :
  un ordre à corriger, au-dessus ou au-dessous de ce que le budget demande, ou plus demandé, garde sa carte entière sur le Plan ; déplier,
  replier et changer de période n'écrivent rien (#1029).
  Témoin rouge : « témoin rouge · un écart signalé réduit à une ligne »
- **Harnais** · `apps/web/test/bilan-parties-1028-harnais.test.ts` — « [niveau 1] I10 · #1028 · lire un rapport n’écrit rien, et un modèle personnel garde sa composition » :
  ouvrir le rapport d'un modèle personnel, suivre les boutons de son en-tête et le lire par la commande `rapport` n'écrivent rien ; ses blocs
  restent les siens, dans son ordre (D101, #1028).
  Témoin rouge : « témoin rouge · un modèle personnel réordonné à la lecture »
- **Vérification manuelle** · `VM-I10-propositions` — Faire évoluer le budget (monter, baisser,
  retirer un besoin) : le plan propose chaque évolution d'ordre qui en découle, et aucun ordre
  enregistré ne change sans validation.
- **À bâtir** · les évolutions d'ordre proposées, acceptées ou non (#203 à #206).
- **Harnais** · `packages/core/test/copilote-propose-615-harnais.test.ts` — aucun appel du copilote
  n'écrit, et valider écrit la proposition montrée, ou rien : chaque commande de sa portée qui écrit rend la
  proposition de la ligne de commande et laisse les données de la page telles quelles, `--valider` est refusé
  sous toute forme, et valider écrit chaque valeur proposée et rien d'autre, ou rien si les données ont changé
  depuis (D103, #615).
  Témoin rouge : « témoin rouge · une commande appelée par le copilote qui écrit dans les données de la page »
- **Harnais** · `apps/web/test/copilote-616-harnais.test.ts` — « [niveau 0] I10 · #616 · seul le geste de valider écrit, et exactement ce qui est montré » :
  chaque ligne et chaque colonne que la proposition montre s'écrit, et rien d'autre ; ni « Refuser », ni un appel,
  ni un texte du copilote n'écrit ; refusée, remplacée, pendant une réponse ou sur des données changées depuis,
  elle ne s'écrit pas (D103, #616).
  Témoin rouge : « témoin rouge · une écriture que la proposition ne montrait pas »

## I11 · Les assistants font partie de la vie de l'application

Chemins : `apps/web/src/views/Wizard.svelte`, `apps/web/src/views/Tirelires.svelte`,
`apps/web/src/views/Flows.svelte`, `apps/web/src/views/Accounts.svelte`,
`packages/core/src/suggestions.ts`

- **Harnais** · `apps/web/test/navigateur/assistant-equivalent.test.ts` — sur un projet vierge,
  l'assistant parcouru jusqu'à sa validation (il n'écrit dans le projet qu'à elle), chaque étape qui
  sème une ligne (compte, revenu, charge fixe, budget courant, échéance, épargne) a cette ligne
  retrouvée, après la validation, dans l'écran de configuration ordinaire correspondant (Comptes,
  Flux prévus, Tirelires), avec un bouton d'édition (« Modifier », pour une tirelire semée sans
  placement comme pour toute autre) qui ouvre un champ éditable portant ce même nom.
  Témoin rouge : « témoin rouge · une ligne créée par l’assistant introuvable hors assistant »
- **Vérification manuelle** · `VM-I11-hors-assistant` — Pour une étape d'assistant que la PR ajoute
  et que le harnais ci-dessus ne couvre pas encore (nouvel assistant hors de « Construire mon
  budget » ; domaine assistant et exemple), ou pour l'adaptation proposée quand le train de vie ou
  le budget évolue (#17, #57, #203 à #206) : retrouver le même geste hors de l'assistant, dans l'usage courant, et constater que
  ce que l'assistant a créé se modifie ensuite depuis les écrans ordinaires.
- **À bâtir** · les deux assistants à venir (domaine assistant et exemple, `docs/domaines/`).

## I12 · Tout ce que fait l'application se fait aussi par la ligne de commande

Chemins : `packages/core/src/**`, `packages/core/bin/commandes.ts`, `apps/web/src/**/*.svelte`,
`apps/web/src/**/*.ts`

- **Harnais** · `packages/core/test/couverture-i12-harnais.test.ts` — chaque fonction que le cœur
  exporte est faite par une commande de la table ou déclarée interne avec sa raison, au seul endroit
  du code où elles se déclarent, jamais les deux, ni deux fois, ni sans que le cœur l'exporte ; une
  fonction qu'un fichier de l'interface appelle n'est déclarée interne que pour afficher ou saisir,
  ou pour la dette ou l'exception d'I12 ; un fichier de l'interface qui nomme le cœur sous une forme que le harnais
  ne lit pas le fait rougir.
  Témoin rouge : « témoin rouge · une fonction exportée sans décision »
- **Harnais** · `packages/core/test/fichier-chiffre-940-harnais.test.ts` — « [niveau 1] #940 · I12 · la ligne de commande reprend un fichier chiffré comme en clair » :
  un jeu, format 11 compris, et un budget se reprennent dans un fichier de travail relié au même jeu, avec ce qu'ils rendent en
  clair ; sinon, ou donnés l'un pour l'autre, ou comme fichier de travail, ils se refusent en disant quoi faire ; le fichier
  chiffré ne change pas d'un octet (D105, D107, #940).
  Témoin rouge : « témoin rouge · un fichier chiffré qui rend un autre jeu que le fichier en clair »
- **Harnais** · `apps/web/test/sans-chiffrement-983-harnais.test.ts` — « [niveau 1] C5 · I12 · #983 · une copie en clair se rouvre partout » :
  d'un appareil sans chiffrement, une copie sort en clair, se rouvre avec tout, et la ligne de commande y lit les soldes, le plan et les opérations de la
  référence publiée (D107, #983).
  Témoin rouge : « témoin rouge · une copie qui resterait chiffrée »
- **Harnais** · `apps/web/test/listes-repliees-1027-harnais.test.ts` — « [niveau 1] I12 · #1027 · les chiffres et les groupes du rapport sont ceux de la commande » :
  pour chaque bloc lu du rapport, le nombre et le ou les totaux que l'écran montre sont ceux de ses lignes et ceux que rend la commande `rapport` sur le même
  fichier, à la même date ; de même pour les virements à confirmer, par couple de comptes et par sens (D110, #1027).
  Témoin rouge : « témoin rouge · une commande dont un total n’est pas celui de l’écran »
- **Harnais** · `apps/web/test/plan-a-faire-1029-harnais.test.ts` — « [niveau 1] I12 · #1029 · ce que le Plan montre est ce que rend la commande `plan` » :
  la phrase des virements permanents, les cartes à faire et en place et le chiffre de chaque section sont ceux de la commande `plan` sur le même
  fichier, à la même date, pour la période en cours, une période à venir et un autre nombre de périodes (D89, D110, #1029).
  Témoin rouge : « témoin rouge · une commande dont un compte à faire est dit en place »
- **Harnais** · `apps/web/test/ou-j-en-suis-1030-harnais.test.ts` — « [niveau 1] I12 · #1030 · les chiffres des listes sont ceux des commandes situation et matelas » :
  le nombre, le ou les totaux, les lignes en manque et les nombres par état de chaque liste sont ceux que rendent ces commandes sur le même
  fichier, à la même date, pour la période en cours et la suivante (D89, D110, #1030).
  Témoin rouge : « témoin rouge · une commande dont un total n’est pas celui de l’écran »
- **Harnais** · `apps/web/test/bilan-parties-1028-harnais.test.ts` — « [niveau 1] I12 · #1028 · les parties et les deux nombres de l’écran sont ceux de la commande `rapport` » :
  les titres de partie, les deux listes de boutons et les deux nombres du titre sont ceux que rend la commande sur le même fichier, à la même
  date ; un bloc qui constate ne porte aucun point, et la somme des points à faire et à ajuster est le total (D89, D101, #1028).
  Témoin rouge : « témoin rouge · une commande qui ne compte pas les mêmes points à ajuster »
- **Harnais** · `apps/web/test/tirelires-en-dessin-1043-harnais.test.ts` — « [niveau 1] I12 · #1043 · ce que chaque tirelire a réuni est ce que rendent les commandes rapport et situation » :
  le retenu, le montant, la date et le manque de chaque échéance, en chiffres et en barre, dans le rapport et dans « Où j'en suis », et le besoin que l'accueil
  montre pour chaque tirelire, sont ceux que rendent ces commandes sur le même fichier, à la même date (D89, D104, #1043).
  Témoin rouge : « témoin rouge · une commande dont une échéance retient un centime de plus que l’écran »
- **Harnais** · `apps/web/test/soldes-dans-le-temps-1044-harnais.test.ts` — « [niveau 1] I12 · #1044 · la courbe d’un solde est celle de la commande situation » :
  les courbes des détails d’« Où j’en suis », leurs chiffres en texte et les points qu’elles dessinent, réels puis prévus, sont ceux que rend
  la commande `situation` sur le même fichier, à la même date, pour chaque période ; ni l’écran ni la commande n’écrivent (D89, I10, #1044).
  Témoin rouge : « témoin rouge · une commande dont un point prévu a un centime de plus que la courbe »
- **Harnais** · `apps/web/test/depenses-periode-1045-harnais.test.ts` — « [niveau 1] I12 · #1045 · les dépenses de la période en cours sont celles de la commande situation » :
  les lignes, leurs phrases, leurs barres et leur trait, le chiffre et ce qui reste à classer d’« Où j’en suis » sont ceux que rend la commande
  `situation` sur le même fichier, à la même date, pour chaque période ; ni l’écran ni la commande n’écrivent (D89, I10, #1045).
  Témoin rouge : « témoin rouge · une commande dont une ligne a un centime dépensé de plus que l’écran »
- **Harnais** · `apps/web/test/exporter-automatismes-1014-harnais.test.ts` — « [niveau 1] I12 · #1014 · le fichier de l’écran est celui de la commande `exporter-automatismes` » :
  d'un appareil protégé comme d'un appareil sans chiffrement, octet pour octet (#1014).
  Témoin rouge : « témoin rouge · la commande qui rend le budget entier »
- **Vérification manuelle** · `VM-I12-ligne-de-commande` — Pour un geste ou une lecture d'écran que
  la PR ajoute ou change : le refaire par la ligne de commande sur une copie du même fichier, à la
  même date de lecture, et constater le même résultat ; relire que la PR n'ajoute à l'interface aucun
  calcul que le cœur ne fasse pas (D89), et qu'elle ne déclare interne aucune fonction pour une raison
  qu'elle n'a pas. Sinon, et notamment si elle ne touche que des tests, de l'outillage ou de la
  documentation : dire dans le compte rendu du codeur pourquoi aucun geste d'écran n'est atteint.

## C1 · Aucun geste technique pour l'utilisateur

Chemins : `apps/web/src/**/*.svelte`, `apps/web/src/**/*.ts`, `apps/web/index.html`,
`apps/web/vite.config.ts`

- **Harnais** · `apps/web/test/c1-sans-geste-technique.test.ts` — « aucun fichier de apps/web/src ne
  porte un des motifs interdits » : les textes de l'interface, `.svelte` et `.ts` — un message se
  fabrique aussi dans un module — ne portent aucune des formes concrètes d'un geste technique
  (commande, terminal, adresse locale…).
  Témoin rouge : « témoin rouge · un texte d’interface qui invite à ouvrir un terminal »
- **Harnais** · `apps/web/test/c1-sans-geste-technique.test.ts` — « ni index.html ni le manifeste de
  vite.config.ts ne portent un des motifs interdits » : le titre de la page, et du manifeste PWA le
  nom, le nom court et la description — ce que le système écrit sous l'icône — s'affichent sans
  passer par `src`.
  Témoin rouge : « témoin rouge · un manifeste dont la description fait ouvrir un terminal »
- **Vérification manuelle** · `VM-C1-sans-geste` — Relire les textes que la PR ajoute à
  l'interface et à la documentation destinée à l'utilisateur : installer, mettre à jour,
  sauvegarder et synchroniser ne demandent ni commande, ni serveur à lancer, ni réglage réseau, ni
  adresse technique, sauf en voie avancée à côté d'une voie simple. Le harnais ci-dessus n'attrape
  que des motifs concrets, et ne lit que l'application elle-même — interface, page d'accueil,
  manifeste : la documentation destinée à l'utilisateur et l'esprit de C1 (une voie avancée
  tolérée, jamais seule) restent à la revue.

## C2 · L'essentiel ne dépend d'aucune capacité propre à une plateforme

Chemins : `apps/web/src/**/*.svelte`, `apps/web/src/**/*.ts`

- **Harnais** · `apps/web/test/c2-parcours-sans-camera.test.ts` — « aucun fichier essentiel ne fait
  appel à la caméra ou au QR code, hors Sync.svelte et webrtc.ts » : la caméra et le QR code ne
  servent qu'à la mise en relation directe (I8), jamais dans un usage.
  Témoin rouge : « témoin rouge · un écran essentiel qui dépend de BarcodeDetector »
- **Harnais** · `apps/web/test/groupe-925-harnais.test.ts` — « [niveau 1] C2 · #925 · sans relais, sans direct, sans appareil photo et sans passkey » :
  l'application invite comme elle rejoint par des textes copiés, approuve par le code de secours, et mène aux paquets ; un texte collé au mauvais
  endroit se dit, avec celui qu'il faut (#925).
  Témoin rouge : « témoin rouge · un texte au mauvais endroit que rien ne dit »
- **Harnais** · `apps/web/test/code-gestionnaire-1072-harnais.test.ts` — « [niveau 1] C2 · #1072 · sans passkey, ou sans vouloir d’elle, on se protège et on ouvre par un code que le gestionnaire garde et remplit » :
  dès le premier écran, sans passkey créée ni demandée, le code seul se choisit, et un formulaire visible, rempli et modifiable le donne au
  gestionnaire ; rempli à son tour, le champ du code ouvre, un code que l'on a déjà compris (D107, #1072).
  Témoin rouge : « témoin rouge · un formulaire en lecture seule, que les gestionnaires ignorent »
- **Vérification manuelle** · `VM-C2-equivalent` — Pour chaque capacité propre à une plateforme
  que la PR utilise (caméra, QR code, installation, partage, fichiers) : suivre le même parcours
  sans elle, sur un ordinateur sans caméra ou un navigateur qui ne l'offre pas, et constater qu'il
  aboutit.

## C3 · Une application web se sert depuis une adresse sûre

Chemins : `packages/core/src/relais.ts`, `packages/core/src/copilote.ts`, `packages/core/src/adresse.ts`, `apps/web/vite.config.ts`, `apps/relay/**`, `apps/hebergement/**`, `.github/workflows/**`

- **Harnais** · `apps/hebergement/verifier.sh`, `apps/hebergement/verifier.test.mjs` — après chaque
  dépôt — `main` à la racine de la recette, une version publiée en production (#233) —, le site en
  ligne redirige HTTP vers HTTPS, et le script échoue sinon (#78).
  La redirection se constate sur le site réel, par le script ; le harnais garde ce dont ce constat
  dépend — que le script sonde bien l'adresse en `http://`, relève où elle mène, et compte son échec
  (tranché dans #69, complété par #78).
  Témoin rouge : « témoin rouge · un script de vérification qui ne sonde plus l’adresse en http:// »
- **Harnais** · `apps/hebergement/apercu.test.mjs` — « #155 · les identifiants FTP restent hors de
  portée du code des PR » : tout job qui lit `secrets.OVH_FTP_*` déclare un environnement ; s'il
  peut tourner pour une PR, son workflow est lu sur `main` (`pull_request_target`), et il n'extrait
  que `main`, n'installe ni n'assemble rien, et reçoit le site en artefact ; un job de
  `pull_request_target` qui exécute le code de la PR n'a ni cache ni permission en écriture (#155).
  Lit les workflows comme le reste du fichier (#141). Ne constate pas la règle de l'environnement
  sur GitHub : c'est `VM-C3-depot-main`. Les identifiants étant au niveau du dépôt (#176), l'environnement
  reste déclaré sans rien protéger, et un workflow ajouté par une
  branche échappe à ce harnais, qui ne lit que ceux de `main` : risque accepté (#176).
  Témoin rouge : « témoin rouge · un aperçu qui dépose avec des identifiants que le code de la PR peut atteindre »
- **Harnais** · `apps/web/test/copilote-614-harnais.test.ts` — « [niveau 1] C3 · #614 · l’adresse du copilote » :
  une adresse de copilote en `http://` hors de la machine même est refusée, et rien ne s'enregistre (#614).
  Témoin rouge : « témoin rouge · une adresse de copilote en http:// enregistrée »
- **Vérification manuelle** · `VM-C3-https` — Si la PR touche l'application ou le relais : donner à
  l'application un relais en `http://` hors de `localhost`, constater qu'elle le refuse ou le signale,
  et que la PR ne fait rien charger en HTTP. Si elle ne touche que des tests, de l'outillage ou de la
  documentation : dire dans le compte rendu du codeur pourquoi ni l'application ni le relais ne sont atteints.
- **Vérification manuelle** · `VM-C3-depot-main` — Si la PR touche un workflow qui lit
  `secrets.OVH_FTP_*`, `apps/hebergement/apercu.sh` ou `apps/hebergement/deposer.sh` : constater que
  la PR porte l'étiquette « touche un workflow » ; dans Settings → Secrets and variables → Actions,
  constater que les secrets `OVH_FTP_*` sont au niveau du dépôt (#176) ;
  sur l'aperçu de la PR, constater que le dépôt a tourné avec les scripts de `main` et reste dans
  `<dossier>/pr-<numéro>` (#155) ; après la fusion, constater que `main` s'est déposé à la racine de
  la recette, vérifié en ligne, et que la production n'a pas été redéposée (#233).
- **Harnais** · `apps/web/test/relier-31-harnais.test.ts` — un relais en `http://` hors de `localhost` et `127.0.0.1`,
  `[::1]` comprise (#948), est refusé avant toute requête, en disant quoi corriger : saisi, déjà retenu, ou reçu dans une invitation, à laquelle on
  peut répondre sans lui (#31, #67).
  Témoin rouge : « témoin rouge · un relais en http:// pris tel quel »

## C4 · Les données d'un navigateur tiennent à son adresse, et peuvent s'effacer

Analyse (audit #73, puis #42) : la partie de C4 qui dépend de l'application — demander au
navigateur de rendre les données persistantes, savoir s'il l'a accordé et, tant qu'il ne l'a pas,
le dire — se garde dans le navigateur, sur le site construit, données de `main` écrites à leur
adresse comprises ; la vérification manuelle garde ce que le harnais ne rejoue pas : les données
d'une vraie version antérieure, retrouvées à la même adresse.

Chemins : `apps/web/src/lib/db.ts`, `apps/web/src/lib/base.ts`, `apps/web/src/lib/profil.ts`, `apps/web/src/lib/protection.ts`, `apps/web/src/lib/passkey.ts`, `apps/web/src/lib/verrou.svelte.ts`, `apps/web/src/lib/veille.svelte.ts`, `apps/web/src/lib/entrePages.ts`, `apps/web/src/lib/secretsNeufs.svelte.ts`, `apps/web/src/lib/refaire.svelte.ts`, `apps/web/src/lib/SectionProtection.svelte`, `apps/web/src/views/Protection.svelte`, `apps/web/src/lib/abri.ts`, `apps/web/src/lib/jeux.ts`, `apps/web/src/lib/champEnCours.ts`, `apps/web/src/lib/persistance.ts`, `apps/web/vite.config.ts`, `apps/hebergement/assembler.mjs`

- **Harnais** · `apps/web/test/navigateur/stockage-persistant.test.ts` — à chaque ouverture où
  les données ne sont pas persistantes, l'application demande au navigateur de les garder, sans
  geste ; elle distingue accordée, refusée et impossible, et le dit dans Réglages ; refusée ou
  impossible, l'accueil le signale sans rien bloquer, par son titre, et mène à une copie du fichier en
  un geste, deux quand d'autres signaux sont présents ;
  accordée, le signal disparaît ; la demande ne touche pas aux données déjà écrites (#42).
  Témoin rouge : « témoin rouge · une ouverture qui ne demande pas au navigateur de garder les données »
- **Harnais** · `apps/web/test/navigateur/une-seule-page-593-harnais.test.ts`, `apps/web/test/une-seule-page-593-harnais.test.ts` — deux pages du même navigateur ne s'écrasent
  pas, et aucune saisie enregistrée ne disparaît quand la main passe de l'une à l'autre : une seule
  se sert des données, l'autre le dit et n'écrit rien ; la main prise, elle relit tout, saisie faite
  juste avant comprise ; une page dépassée, figée ou sans verrou, est refusée et le dit (#593).
  Témoin rouge : « témoin rouge · la seconde page qui enregistre efface la saisie de la première »
- **Harnais** · `apps/web/test/enregistrement-refuse-594-harnais.test.ts`, `apps/web/test/navigateur/enregistrement-refuse-594-harnais.test.ts` — un enregistrement refusé
  par le navigateur, stockage plein compris, se dit à l'écran, laisse enregistrer une copie complète, et
  se rattrape sans perte dès que le navigateur accepte ; aucun geste qui enregistre avant d'agir ne reste
  bloqué ni ne perd ce qui n'est pas enregistré, et une page qui a perdu la main garde sa copie (#594).
  Témoin rouge : « témoin rouge · un enregistrement refusé que rien ne dit »
- **Harnais** · `apps/web/test/fermer-sans-perdre-675-harnais.test.ts`, `apps/web/test/navigateur/fermer-sans-perdre-675-harnais.test.ts` — recharger ou
  fermer aussitôt après une saisie, champ non quitté compris, ne la perd pas : la page suivante la montre,
  avec l'état de l'instance qui va avec ; rien de plus ancien ne revient, ni après un effacement ou un
  remplacement, ni d'une page qui a perdu la main ; ce qui ne peut pas être mis à l'abri à temps fait
  demander confirmation (#675).
  Témoin rouge : « témoin rouge · une saisie que rien ne met à l’abri quand la page se ferme »
- **Harnais** · `apps/web/test/plusieurs-jeux-299-harnais.test.ts` — ce que le navigateur tenait avant de tenir
  plusieurs jeux de données s'ouvre toujours, avec tout ce qui était gardé à côté, sous le verrou d'avant ; ce qui
  est saisi s'enregistre avant de quitter un jeu, et une saisie mise à l'abri dans l'un survit à l'usage d'un
  autre (#299).
  Témoin rouge : « témoin rouge · un jeu dont l’usage efface ce qu’un autre avait mis à l’abri »
- **Harnais** · `apps/web/test/profil-908-harnais.test.ts`, `apps/web/test/navigateur/profil-908-harnais.test.ts` — protéger
  ce que le navigateur garde n'en perd ni n'en change rien, saisie mise à l'abri comprise ; interrompu ou refusé, il
  laisse tout comme avant, et ce qui est saisi pendant ce temps se garde ou se dit ; sous un profil, rien n'est gardé en clair et les garanties ci-dessus tiennent ; un profil
  laisse intact ce qui est à un autre ; ce qui ne se déchiffre pas ne s'efface ni ne se remplace de soi-même (#908).
  Témoin rouge : « témoin rouge · une protection en deux temps, interrompue entre les deux, qui mélange le clair et le chiffré »
- **Harnais** · `apps/web/test/protection-909-harnais.test.ts` — protéger des données déjà là, par les écrans, n'en perd
  ni n'en change rien, saisie mise à l'abri et format plus ancien ou refusé compris ; refusé ou interrompu, rien n'a
  changé, et recommencer garde la même passkey et le même code ; deux pages ne font pas deux protections ; la valeur
  qui tire le secret des passkeys ne change pas ; un jeu ou une liste abîmés ne s'effacent ni ne se remplacent
  d'eux-mêmes (#909).
  Témoin rouge : « témoin rouge · une protection qui perd le jeu qui n’était pas ouvert »
- **Harnais** · `apps/web/test/verrouiller-906-harnais.test.ts` — « [niveau 0] C4 · #906 · ni se verrouiller ni refaire la protection ne perdent de donnée ni de saisie » :
  verrouillée, une saisie, un échange lancé et des modifications refusées se retrouvent, page fermée ou main rendue comprises, et tout se garde de
  nouveau si le navigateur a tout effacé ; refusée ou devancée par une autre page, l'ancienne protection vaut entière, et une page
  restée ouverte ne la remet jamais (D107, #906).
  Témoin rouge : « témoin rouge · une protection refaite en deux écritures, interrompue entre les deux »
- **Harnais** · `apps/web/test/sans-chiffrement-983-harnais.test.ts` — « [niveau 0] C4 · #983 · choisir, protéger et retirer ne perdent aucune donnée ni saisie » :
  choisir de se passer de chiffrement ne change pas un octet, format plus ancien et saisie à l'abri compris ; protéger ensuite, retirer le chiffrement, puis
  protéger de nouveau gardent chaque jeu, ses saisies à l'abri, son identité et son groupe ; refusé à n'importe quelle écriture, devant un jeu abîmé, des données en
  clair à côté ou une page figée, rien ne change ; une autre page enregistre d'abord, puis n'écrit plus sous l'ancien profil (D107, #983).
  Témoin rouge : « témoin rouge · un retrait qui perd le jeu qui n’était pas ouvert »
- **Harnais** · `apps/web/test/code-gestionnaire-1072-harnais.test.ts` — « [niveau 0] C4 · #1072 · le code que le gestionnaire garde est celui qui ouvrira » :
  quoi qu'un outil pose dans les champs du code neuf, annoncé ou non, ils portent à l'envoi le nom et le code affichés, et ce code
  ouvre (D107, #1072).
  Témoin rouge : « témoin rouge · un champ qui garde ce qu’un outil y pose »
- **Vérification manuelle** · `VM-C4-effacement` — Dans l'application web sur Chromium (la
  distribution vérifiée, une cible active de `cibles.md` ; ni l'APK ni Safari ne se vérifient ici) : ouvrir la version de la
  branche là où celle de `main` a des données, même adresse et même navigateur, et constater
  qu'elles sont toujours là. Si la PR change l'adresse, le chemin de base ou le nom de la base
  locale, l'utilisateur est prévenu et guidé pour les reprendre. Ce que Safari efface après sept
  jours sans visite ne se constate pas ici : Webapp · Safari sur iPhone et iPad n'est pas une cible
  active ([`cibles.md`](cibles.md)).

## C5 · Sans serveur, aucune sauvegarde n'est implicite

Chemins : `apps/web/src/lib/db.ts`, `apps/web/src/views/Settings.svelte`, `packages/core/src/fichier-chiffre.ts`, `apps/web/src/lib/fichierChiffre.ts`, `apps/web/src/lib/fichierDonne.svelte.ts`, `apps/web/src/lib/AilleursParPasskey.svelte`, `apps/web/src/lib/Arrivee.svelte`, `apps/web/src/lib/AppareilsDuGroupe.svelte`

- **Harnais** · `packages/core/test/store.test.ts` — « survit à un export / réouverture » : le
  fichier exporté se rouvre à l'identique.
  Témoin rouge : « témoin rouge · une sauvegarde qui rejoue les tables et en oublie une »
- **Vérification manuelle** · `VM-C5-sauvegarde` — Depuis l'accueil, trouver comment sauvegarder
  sans le chercher ; exporter, vider le navigateur, réimporter le fichier : tout revient.
- **Harnais** · `apps/web/test/navigateur/sauvegarde-evidente.test.ts` — Réglages et le signal de
  l'accueil disent la date de la dernière sauvegarde et celle de la dernière synchronisation, avec
  son moyen, ou « jamais » ; l'accueil rappelle la sauvegarde à faire par un seul signal, dont le titre
  se lit sans geste, qui ne bloque rien et se masque ; un geste, deux quand d'autres signaux sont
  présents, l'enregistre et la date aussitôt ; ces dates restent à l'instance, et remplacer les données
  oublie la sauvegarde (#41).
  Témoin rouge : « témoin rouge · des données jamais sauvegardées que l’accueil ne rappelle pas »
- **Harnais** · `apps/web/test/protection-909-harnais.test.ts` — la copie de chaque jeu se propose, dite chiffrée, avant
  que protéger ne change rien ; l'écran verrouillé dit ce qui reste possible, passkey et code perdus, et n'efface
  ce que l'appareil garde qu'une fois confirmé, protection abîmée ou plus récente comprise (#909).
  Témoin rouge : « témoin rouge · des données protégées sans que leur copie ait été proposée »
- **Harnais** · `apps/web/test/fichiers-chiffres-905-harnais.test.ts` — « [niveau 1] C5 · #905 · une copie se rouvre, et les écrans disent ce qui l’ouvre » :
  une copie se rouvre sans rien demander par ce que l'appareil tient, dont la clé d'un autre de ses jeux, et sinon par le code de l'appareil
  qui l'a enregistrée, avec les mêmes données ; celle d'avant de protéger s'ouvre par le code et la passkey reçus, même si une autre page a protégé
  l'appareil ; l'écran du code et l'écran verrouillé disent ce qui ouvre une copie (D107, #905).
  Témoin rouge : « témoin rouge · une copie que le code reçu n’ouvre pas »
- **Harnais** · `apps/web/test/sans-chiffrement-983-harnais.test.ts` — « [niveau 1] C5 · I12 · #983 · une copie en clair se rouvre partout » :
  d'un appareil sans chiffrement, une copie sort en clair, se rouvre avec tout, et la ligne de commande y lit les soldes, le plan et les opérations de la
  référence publiée (D107, #983).
  Témoin rouge : « témoin rouge · une copie qui resterait chiffrée »
- **Harnais** · `apps/web/test/verrouiller-906-harnais.test.ts` — « [niveau 1] C5 · #906 · les fichiers d’avant et d’après s’ouvrent par ce que l’écran en dit » :
  la protection refaite, un fichier d'après s'ouvre par les nouveaux et plus par les anciens ; un fichier d'avant s'ouvre ici sans rien demander,
  même après deux fois, et ailleurs par les anciens ; clés gardées ou protection abîmées, un fichier s'enregistre encore (D107, #906).
  Témoin rouge : « témoin rouge · un fichier d’après que l’ancien code ouvrirait encore »
- **Harnais** · `apps/web/test/passkey-927-harnais.test.ts` — « [niveau 1] C5 · #927 · l’écran dit ce qui manque, et ne promet pas une sauvegarde » :
  rien retrouvé, l'écran dit les causes et quoi faire, sans dire les données perdues ; un jeu que le relais n'a plus en entier se dit, et se redit dans Synchronisation
  jusqu'à ce que tout soit là ; ouvert par le code, sans relais ou le relais arrêté, il ne promet pas que la passkey fera tout retrouver (#927).
  Témoin rouge : « témoin rouge · un appareil sans relais, à qui l’on promettrait de retrouver ses données »
- **Harnais** · `apps/web/test/code-deja-1060-harnais.test.ts` — « [niveau 1] C5 · #1060 · la copie d’avant de protéger s’ouvre par le code donné » :
  avec des données, la copie se propose avant que rien ne change, est dite fermée par le code que l'on vient de donner, et s'ouvre par lui (D107, #1060).
  Témoin rouge : « témoin rouge · une copie que le code donné n’ouvre pas »

## C6 · Une application web ne compte pas sur l'arrière-plan

- **Couvert par** · I8 — la synchronisation directe entre instances ouvertes ensemble, et le relais
  pour les autres, sont la réponse à C6.

## C7 · Hors magasin, les systèmes alertent ou bloquent

Analyse (audit #73) : ce que C7 garde — l'avertissement ou le blocage qu'un
système affiche à l'installation d'une application native hors magasin — est un fait de l'appareil
et du système d'exploitation de qui installe, pas du code du dépôt ; aucun test lancé en CI n'ouvre
un vrai Android, Windows ou macOS pour constater l'écran qu'ils affichent. C'est pour cela que #38
la range dans les contraintes gardées « à la revue, quand une cible native est traitée » plutôt que
par un harnais : la revue reste manuelle tant qu'aucune cible native n'est active au catalogue des
cibles (`cibles.md` : APK Android, Application Apple, Application de bureau), et le redevient à
chaque cible native qui y devient active.

Chemins : `apps/web/android/**`, `apps/web/capacitor.config.ts`

- **Vérification manuelle** · `VM-C7-installation` — Si la PR touche une cible native ou sa
  distribution : écrire le geste d'installation qu'elle demande sur chaque système concerné, et
  vérifier qu'une voie sans ce geste reste offerte, l'application web installée depuis une
  instance, tant qu'aucun magasin n'est en place.

## C8 · Les instances ne sont pas toutes à la même version

Chemins : `packages/core/src/schema.ts`, `packages/core/src/model.ts`, `packages/core/src/store.ts`, `packages/core/src/sync.ts`, `packages/core/src/avant-groupe.ts`, `packages/core/src/fichier-chiffre.ts`

- **Harnais** · `apps/web/test/fichier-etat.test.ts` — « #196 · 6. un fichier étranger au format
  est refusé » : un fichier d'un format antérieur, une base sans le marqueur de Tirelire ou ce qui
  n'est pas une base ne s'ouvre pas, et reste intact.
  Témoin rouge : « témoin rouge · un fichier antérieur ouvert sans lire son format »
- **Harnais** · `apps/web/test/fichier-etat.test.ts` — « #196 · 7. une instance d’un autre format
  est refusée sans perte » : en direct, par fichier et par le relais, un paquet d'un autre format
  arrête la synchronisation en le disant, et rien n'est écrit.
  Témoin rouge : « témoin rouge · un paquet étranger appliqué avant d’être refusé »
- **Harnais** · `packages/core/test/versions-differentes-43-harnais.test.ts` — entre trois versions
  successives, ce qu'une version ne comprend pas (table, colonne, réglage, champ JSON) se garde, se
  retransmet et survit à ses modifications, en direct, par le relais et par fichier, d'une version à
  l'autre et quand elle se met à jour ; une version plus ancienne se lit ; un `format_min` au-delà de la
  version de l'application se refuse avant toute écriture, en disant quel appareil mettre à jour ; une
  sauvegarde se rouvre avec tout ; une ventilation d'une version plus récente ne se redécoupe pas (D100,
  #43).
  Témoin rouge : « témoin rouge · une version plus ancienne qui écarte ce qu’elle ne comprend pas »
- **Harnais** · `packages/core/test/reprise-version-precedente-818-harnais.test.ts`, `apps/web/test/reprise-version-precedente-818-harnais.test.ts` — un fichier au format 11, celui de la
  `v0.4`, s'ouvre, dans l'application et par la ligne de commande, avec les mêmes opérations, soldes et
  plan, sans être modifié ; ce que cette version tenait dans le navigateur aussi, sur un geste, et reste
  tel quel sinon ; un fichier d'un autre format, ou qui ne respecte pas le sien, est refusé (D30, #818).
  Témoin rouge : « témoin rouge · une reprise qui perd une opération de la version précédente »
- **Harnais** · `packages/core/test/formats-publies-821-harnais.test.ts`, `apps/web/test/formats-publies-821-harnais.test.ts` — chaque format publié que
  cette version doit lire s'ouvre avec les chiffres d'alors, lignes comprises, par le fichier, le paquet, le
  budget JSON et ce que tenait le navigateur ; un format changé sans sa référence, ou une référence publiée
  retouchée ou retirée, rougit en disant quoi faire ; un format plus récent est refusé avant toute écriture
  (D30, D91, #821).
  Témoin rouge : « témoin rouge · un format publié dont une opération ne se relit plus »
- **Harnais** · `packages/core/test/membres-932-harnais.test.ts` — « [niveau 1] #932 · C8 · l’ancien et le nouveau protocole » : une
  instance qui tient une liste n'échange qu'en `v: 2`, et refuse un message `v: 1` avant toute écriture en disant quoi faire ;
  sans liste, elle n'échange rien (#932, #942).
  Témoin rouge : « [niveau 0] témoin rouge · un message v 1 lu par une instance qui tient une liste »
- **Harnais** · `packages/core/test/avant-groupe-942-harnais.test.ts` — « [niveau 0] #942 · C8 · la mise à jour, depuis les états que la v0.5 laisse » :
  des appareils que le code de la `v0.5` a reliés, par un relais, sans relais, avec un ancien salon encore à prévenir, ou dont la clé a été
  remplacée ailleurs, entrent dans un groupe, et tout ce qui avait été saisi de part et d'autre, déposé ou non, s'y retrouve ; l'ancien salon
  est lu, puis fermé par l'annonce `v: 1` qu'écrivait la `v0.5` ; un fichier `.tirelire` fermé avec la clé d'avant s'ouvre encore (#942).
  Témoin rouge : « témoin rouge · ce qui attendait dans l’ancien salon n’est pas lu »
- **Harnais** · `packages/core/test/entree-933-harnais.test.ts` — « [niveau 1] #933 · C8 · les deux versions de l’invitation, et l’annonce que lit un appareil d’avant » :
  chacun des deux parcours demande la bonne mise à jour devant l'invitation de l'autre, et la nouvelle ne
  porte pas la clé ; l'annonce qui ferme l'ancien salon reste en `v: 1` (#933).
  Témoin rouge : « [niveau 0] témoin rouge · une annonce signée, qu’un appareil d’avant ne lit pas »
- **Harnais** · `packages/core/test/assistant-924-harnais.test.ts` — « [niveau 0] #924 · C8 · ce qui vient d’une version plus récente » :
  ce que cette version ne comprend pas d'une ligne qu'un assistant a changée se garde, voyage et se remet tel quel ; ce qu'elle ne sait pas défaire
  reste, et se dit (#924).
  Témoin rouge : « témoin rouge · une copie qui ne porte que ce que cette version comprend »
- **Harnais** · `apps/web/test/groupe-925-harnais.test.ts` — « [niveau 0] C8 · #925 · un appareil d’avant le groupe, relié à deux autres » :
  mis à jour le premier ou le dernier, il ne s'échange plus rien, l'écran dit pourquoi, et chacun, approuvé, apporte tout ce qu'il avait
  écrit ; l'invitation, la réponse et le paquet d'avant se refusent en demandant la mise à jour (#925).
  Témoin rouge : « témoin rouge · un appareil mis à jour qui n’apporte pas ce qu’il avait écrit »
- **Harnais** · `packages/core/test/groupe-925-cli-harnais.test.ts` — « [niveau 1] C8 · #925 · 2 à 4 et 26. un jeu d’avant, par la ligne de commande » :
  de même par les commandes : elles se refusent sans rien écrire ni envoyer, et la première invitation, validée, lit d'abord ce qui attendait (#925).
  Témoin rouge : « témoin rouge · une commande qui sert encore sur un jeu d’avant »
- **Harnais** · `packages/core/test/fichier-chiffre-940-harnais.test.ts` — « [niveau 1] #940 · C8 · ce qui a été fermé se rouvre, et une enveloppe plus récente se refuse » :
  un jeu et un budget chiffrés de référence, et un exemplaire figé, s'ouvrent par chacune des serrures, avec les lignes et les
  chiffres des références en clair ; un champ ou une sorte de serrure inconnus s'ignorent ; une enveloppe plus récente se refuse
  en demandant la mise à jour (D30, D107, #940).
  Témoin rouge : « témoin rouge · une référence chiffrée qu’une serrure n’ouvre plus »
- **Harnais** · `apps/web/test/fichiers-chiffres-905-harnais.test.ts` — « [niveau 1] C8 · #905 · ce que la v0.5 a enregistré en clair s’ouvre sur un appareil protégé » :
  un fichier en clair de la `v0.5` s'ouvre avec ses chiffres, et l'application dit une fois qu'il est lisible ; la référence chiffrée rend les
  mêmes par le code, la passkey et la clé du jeu ; un budget en clair entre dans l'assistant, sans avertissement (D30, D107, #905).
  Témoin rouge : « témoin rouge · une référence dont une opération manque »
- **Vérification manuelle** · `VM-C8-deux-versions` — Si la PR change le schéma, le modèle ou le
  protocole : synchroniser une instance construite depuis `main` avec une instance de la branche,
  dans les deux sens, en modifiant des deux côtés : rien ne se perd, ou l'écart est signalé
  clairement.

## C9 · Une seule interface, du téléphone à l'ordinateur

Chemins : `apps/web/src/**/*.svelte`, `apps/web/src/app.css`

- **Harnais** · `apps/web/test/navigateur/mise-en-page.test.ts` — à 320 et 375 px, le document ne défile pas
  en largeur et aucun libellé ne recouvre son montant (D54).
  Témoin rouge : « témoin rouge · une page dont une ligne insécable déborde de l’écran »
- **Harnais** · `apps/web/test/navigateur/ergonomie.test.ts` — cibles de 44 px, texte de 12 px, contraste de
  4,5:1, aucun champ caché sous la barre d'onglets (D55).
  Témoin rouge : « témoin rouge · un écran aux cibles de 20 px et au texte gris pâle »
- **Harnais** · `apps/web/test/panneaux-edition.test.ts`, `apps/web/test/revealed.test.ts` — un
  formulaire s'ouvre sous la ligne qu'il modifie et vient dans le champ de vision.
  Témoin rouge : « témoin rouge · un panneau écrit en tête de document, hors extrait et sans titre »
- **Harnais** · `apps/web/test/navigateur/panneaux-nommes.test.ts` — un panneau d'édition nomme ce qu'il
  modifie, lisible à 375 px (D59).
  Témoin rouge : « témoin rouge · un panneau intitulé « Modifier » tout court, qui suit la frappe »
- **Vérification manuelle** · `VM-C9-telephone` — Sur un vrai téléphone, dans l'application web
  ouverte ou installée depuis Chrome sur Android (une cible active de `cibles.md` ; l'APK ne se
  vérifie pas) : les écrans que la PR touche restent lisibles et atteignables au pouce, bord à bord,
  clavier logiciel ouvert, avec les polices du système.
- **Vérification manuelle** · `VM-C9-ordinateur` — Sur un ordinateur à grand écran, à la souris
  puis au clavier seul : les écrans que la PR touche s'utilisent sans geste tactile.
- **À bâtir** · étendre les gardes à la souris, au clavier et au grand écran (#38).
