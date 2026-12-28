# Architecture

## Vue d'ensemble

```
Tirelire/
├── packages/core/          cœur TypeScript pur (aucune dépendance à l'interface)
│   ├── src/model.ts        types du modèle, Ledger en mémoire, alive(), états de validité (D56)
│   ├── src/dates.ts        dates civiles AAAA-MM-JJ sans fuseau
│   ├── src/periods.ts      périodes de paie, périodicités
│   ├── src/money.ts        centimes : parsing et formatage français
│   ├── src/ids.ts          uuidv7, uuidv4 (identité d'un jeu de données), normalizeLabel, operationKey (`op_` + 16 hexadécimaux)
│   ├── src/balances.ts     positions reconstruites (composantes par compte, besoins, dotations, demande d'une période répartie par placement, non affecté, solde à régler, état d'une tirelire)
│   ├── src/plan.ts         plan de période : dotation déclarée, lissage décidé, priorités, virements
│   ├── src/forecast.ts     solde prévu d'une période à venir : opérations prévues en mémoire, mouvements et origines, manque
│   ├── src/shortfall.ts    manque d'une échéance, proposition de lissage, réponse (lissage retenu ou refus)
│   ├── src/csv.ts          décodage et parseur CSV
│   ├── src/importer.ts     profils d'import, lecture des lignes, clés, doublons
│   ├── src/matching.ts     virements internes, virements par compte, rapprochement (sélection des flux, saisies rapprochées, corrections), pipeline
│   ├── src/automations.ts  moteur d'automatismes, aperçu, actions groupées
│   ├── src/suboperations.ts  sous-opérations à tous les niveaux : parts par division, lignes comptées avec ce qui vaut pour elles, sous-opérations vivantes
│   ├── src/edit.ts         édition manuelle : verrouillage, division à parts d'un niveau, à tout niveau
│   ├── src/review.ts       bilan par catégorie, calibrage, provisions prévu vs payé
│   ├── src/charge-variable.ts  charge à montant variable : total de l'année, facture moyenne, l'année payée face au total
│   ├── src/revenu-reparti.ts  revenu réparti sur l'année : sa réserve, son versement et l'action du revenu, créés, suivis, arrêtés
│   ├── src/hlc.ts          horloge logique hybride
│   ├── src/schema.ts       définition des tables aux noms du domaine, colonnes obligatoires et énumérées (une source pour SQL, lecture, écriture, échange), format du fichier, décrit pour qui le fabrique dans `docs/format-depot-sqlite.md`
│   ├── src/store.ts        dépôt sql.js : état daté par ligne, refus d'une ligne incohérente, réception et conflits, refus d'un autre format et d'un autre jeu de données (D100)
│   ├── src/adresse.ts      l'adresse d'un service que l'application appelle : HTTPS, ou la machine même (C3)
│   ├── src/copilote.ts     le copilote (D103) : son réglage et son accord, gardés avec l'état de l'instance ; `sendToCopilot`, la seule fonction qui parle au service, à la seule adresse acceptée ; l'essai, un échange de la conversation, et leurs textes
│   ├── src/sync.ts         synchronisation par delta d'état : les messages, le direct, les paquets par fichier
│   ├── src/depots.ts       les règles des dépôts au relais : lire, déposer, demander, répondre
│   ├── src/relais.ts       le client du relais, le même pour l'application et la ligne de commande : les requêtes, leurs délais, l'enchaînement lire puis déposer
│   ├── src/chiffrement.ts  le chiffrement, le même pour l'enveloppe, le profil et les fichiers chiffrés : clés dérivées, AES-256-GCM par deux voies, compression, base64url
│   ├── src/enveloppe.ts    clé du jeu de données, ce qui en dérive, enveloppe chiffrée des trois voies
│   ├── src/identite.ts     l'identité d'une instance dans un groupe : ce qui dérive de son secret, signer, vérifier
│   ├── src/membres.ts      la liste des membres d'un groupe : la lire, la fondre, y entrer, et ce que vaut un message d'après elle
│   ├── src/entree.ts       entrer dans un groupe par approbation : inviter sans la clé, demander, approuver, refuser, commencer une liste, par texte et en direct
│   ├── src/trousseau.ts    le trousseau d'une passkey, au relais : ses rangs, le mettre à jour, le garder vivant sans la passkey, et où il en est
│   ├── src/entree-passkey.ts entrer dans un groupe par une passkey : montrer ce qu'elle retrouve, suivre les annonces, puis entrer
│   ├── src/annonces.ts     les appareils entrés par une passkey, que l'écran n'a pas encore montrés
│   ├── src/radier.ts       radier un membre ou changer la clé d'un groupe : l'annonce, la suivre, les clés gardées, par texte
│   ├── src/groupe.ts       ce que l'écran et la ligne de commande ont en commun pour un groupe : ses membres et ce qui est en cours, les mots de chaque geste, la synchronisation entière
│   ├── src/assistants.ts   ce qui se lit d'un LLM d'un groupe (`assistant`, dans le protocole), et ce qui attend de lui
│   ├── src/copie.ts        la copie d'avant : ce qu'un LLM a remplacé, gardé à côté du fichier, et comment elle voyage
│   ├── src/retour.ts       dire ce qu'un LLM a changé, montrer un retour en arrière et l'écrire
│   ├── src/llm.ts          ce que l'écran et la ligne de commande disent d'un LLM : l'autoriser, le radier, ce qu'il a changé, et le retour
│   ├── src/lignes.ts       ce qui se dit d'une ligne telle qu'elle voyage, pour la fusion et pour le retour
│   ├── src/relais-entree.ts la même chose par le relais : le salon de rencontre, et la liste commencée en prévenant l'ancien salon
│   ├── src/nombre.ts       les huit chiffres que l'on compare avant d'approuver
│   ├── src/texte-code.ts   les textes copiés d'un appareil à l'autre : invitation, demande, réponses
│   ├── src/cle-profil.ts   clé d'un profil, code de secours, ce qui se chiffre pour rester sur l'appareil
│   ├── src/fichier-chiffre.ts  le fichier que l'on enregistre, chiffré : le reconnaître, le fermer, l'ouvrir (`docs/format-fichier-chiffre.md`)
│   ├── src/relais-choisi.ts l'adresse du relais d'un jeu, ou le choix de s'en passer
│   ├── src/avant-groupe.ts un jeu d'avant le groupe : pourquoi il n'échange pas, et ce que sa mise à jour lit et écrit encore en `v: 1`
│   └── src/example.ts      jeu de données de l'analyse
├── apps/web/               PWA Svelte 5 + Vite
│   ├── src/lib/db.ts       ouverture du dépôt, persistance IndexedDB
│   ├── src/lib/base.ts     la base IndexedDB : l'ouvrir, en changer le numéro, et ce qu'elle refuse
│   ├── src/lib/profil.ts   le profil ouvert dans la page : où se range ce qui est à lui, chiffré par le cœur, et ce qu'une transaction vérifie avant tout
│   ├── src/lib/protection.ts  protéger ce qui est en clair, ouvrir un profil, en refaire la protection, en effacer un
│   ├── src/lib/fichierChiffre.ts  enregistrer un fichier, toujours chiffré : ce qui le ferme, et son nom
│   ├── src/lib/fichierDonne.svelte.ts  un fichier que l'utilisateur donne, chiffré ou en clair : ce qui l'ouvre, sinon le demander ; son écran est `FichierAOuvrir.svelte`
│   ├── src/lib/passkey.ts  la passkey de Tirelire : la créer, la demander, et le secret qu'elle rend ; le nom sous lequel la retrouver
│   ├── src/lib/verrou.svelte.ts  ce qui passe avant tout le reste : protéger au premier lancement, ouvrir ensuite, et de nouveau quand la page s'est verrouillée ; ses écrans sont dans `views/Protection.svelte`
│   ├── src/lib/veille.svelte.ts  quand la page se verrouille : les gestes, le temps passé, et ce qui attend qu'on l'ouvre
│   ├── src/lib/entrePages.ts  ce que se disent les pages qui tiennent le même profil : se verrouiller, relire sa protection et son délai
│   ├── src/lib/secretsNeufs.svelte.ts  se donner une passkey et un code neufs, au premier lancement ou pour refaire la protection
│   ├── src/lib/refaire.svelte.ts  refaire la protection ; ses écrans sont dans `SectionProtection.svelte`, la section « Protection » de Réglages
│   ├── src/lib/passkeyDIci.svelte.ts  la passkey de cet appareil dans ses jeux reliés : la faire entrer, tenir le trousseau à jour, et où il en est ; son secret, en mémoire seulement
│   ├── src/lib/arrivee.svelte.ts  retrouver ses jeux par la passkey : chercher au relais, entrer dans chacun, reprendre ; ses écrans sont `AilleursParPasskey.svelte` et `Arrivee.svelte`
│   ├── src/lib/state.svelte.ts  état réactif (ledger, asOf, plan dérivé, vue)
│   ├── src/lib/accesMachine.ts  la permission du navigateur d'accéder à la machine même (copilote)
│   ├── src/lib/copilote.ts  ce que l'application offre au copilote : la consigne, la liste, l'aide, les commandes et la validation ; se charge à son premier message
│   ├── src/lib/conversation.svelte.ts  la conversation avec le copilote (D103) : ses messages, ses lectures et ses propositions, en mémoire le temps de la page
│   ├── src/lib/enMots.ts  une ligne du fichier dite dans les mots de l'application : conflits de synchronisation, propositions du copilote
│   ├── src/lib/platform.ts     navigateur vs Android (enregistrer / partager un fichier)
│   ├── src/lib/FiltreEtat.svelte  interrupteurs de visibilité par état des écrans de cartes (D56)
│   ├── src/views/*.svelte  Plan, Operations, Import, Review, More, Accounts, Tirelires, Flows, Entries, Settings, Copilote (le réglage du copilote), Conversation (lui parler), Protection (protéger et ouvrir)
│   └── android/            projet Capacitor (icônes, signature, versions par variables d'environnement)
├── apps/relay/             relais HTTP minimal (Node), paquets chiffrés
├── apps/hebergement/       site pour hébergement mutualisé : PWA + relais PHP, .htaccess, .ovhconfig, assembleur, dépôt FTP
├── apps/ligne-de-commande/  l'archive livrée à un LLM extérieur (D105) : la ligne de commande en un programme, sa consigne, son assembleur
├── docs/                   analyse, décisions, formats d'import, format du fichier SQLite (`format-depot-sqlite.md`) et du fichier chiffré (`format-fichier-chiffre.md`), synchronisation, hébergement web, reprise
└── .github/workflows/ci.yml  tests, build web, archive de la ligne de commande, APK, releases
```

## Modèle (résumé)

| Objet | Rôle | Identité |
|---|---|---|
| `Account` | compte réel : `principal`, `courant`, `epargne` (D45) ; suivi d'un solde à régler (`tracksSettlement`, compte tiers) ; ouverture et clôture datées (D56) | UUID v7 |
| `Tirelire` | pot à solde unique, réparti sur les comptes ; déclare un placement voulu | UUID v7 |
| `Need` | besoin porté par une tirelire : `recurring`, `dueDate`, `goal`, `payout` (D48) ; priorité | UUID v7 |
| `Category` | classement des dépenses / revenus ; peut consommer un budget | UUID v7 |
| `PlannedFlow` | revenu, charge fixe, échéance payée par une tirelire, virement attendu ; périodicité ; sa seule sélection (compte, motif, tolérance, fenêtre, D24) ; verrouiller l'opération qui rapproche son occurrence | UUID v7 |
| `Operation` | ligne de relevé (`imported`) ou saisie (`manual`) ; état (non traitée / classée / verrouillée) ; transfert ; ce qu'elle rapproche (D88) : une opération prévue, désignée par son flux et sa date (`plannedFlowId`, `plannedDate`), ou une saisie (`resumedOperationId`) | clé déterministe ou UUID v7 |
| `SubOperation` | sous-opération (D88) : part (fixe, pourcentage, variable) du niveau qui la contient — l'opération, ou une sous-opération (`parentId`) —, catégorie, tirelire, renflouement, date propre (une part de lissage) ; se divise à son tour, sans limite de niveaux | UUID v7 |
| `ShortfallAnswer` | réponse au manque d'une échéance (D88, #184) : besoin, date de l'échéance, saisie du lissage retenu (absente pour un refus) ; une par échéance | `reponse:<besoin>:<date>` |
| `Automation` | sélection + action à champs facultatifs + rang (clé triable) + validité | UUID v7 |
| `ImportProfile` | colonnes, formats, correspondance des comptes | UUID v7 |
| `Settings` | coussin du compte principal, seuil de virement, siteId | clé/valeur |

Montants en centimes entiers signés (négatif = débit). Dates `AAAA-MM-JJ`. Suppression = `deletedAt`.
Dans le fichier, chaque table et chaque colonne porte le nom du domaine, la propriété en snake_case
(`tirelires`, `tirelire_id`, `planned_date`) ; le libellé normalisé d'une opération se recalcule
à la lecture (D58).

## Conventions de signe

- `operation.amount` : signe bancaire du compte porteur.
- Sous-opération : une part du niveau qui la contient (fixe, pourcentage du montant de ce niveau, ou
  variable = le reste, une par division), résolue par `resolveShares`, dans le signe de
  l'opération. Ce qu'elle ne porte pas (catégorie, tirelire, renflouement), elle le prend du niveau
  qui la contient, de proche en proche.
- Tout ce qui lit la ventilation lit les **lignes comptées** (`countedLines`, `linesByOperation`) :
  les sous-opérations qui ne se divisent plus, et le reste d'une division que ses parts ne couvrent
  pas, qui garde ce qui vaut pour le niveau divisé ; leur somme est le montant de l'opération, si
  bien qu'aucun euro ne compte deux fois. Une ligne sans tirelire reste sur le compte réel : c'est
  le non affecté (D29).
- Effet sur la tirelire (`lineEffects`, D19) : le montant d'une ligne comptée sur le compte de
  l'opération ; pour un virement interne, aussi son opposé sur le compte de contrepartie — la
  composante se déplace, le solde ne bouge pas.
- Solde à régler d'un compte tiers (`settlementBalance`) : positif = le compte principal lui doit.

## Calcul du plan (`computePlan`)

0. Deux dates (D52) : `asOf`, la période regardée, et `today`, jusqu'où les soldes sont connus.
   Pour une période à venir, le plan montre le **solde prévu** (`computeForecast`, `forecast.ts`,
   D88) de chaque compte réel et de chaque tirelire à la fin de la période : le solde réel à
   `today`, plus les opérations saisies à une date future et les opérations prévues qui comptent
   jusque-là. Les opérations prévues des flux (virements permanents enregistrés compris) s'ajoutent
   en mémoire au grand livre (`withPlannedOperations`), et les soldes se lisent avec les fonctions
   de `balances.ts` ; les dotations d'une tirelire (D29) y comptent comme des opérations prévues sur
   elle. Ce qui compte se décide par `flowOccurrencesThatCount` (`matching.ts`) : une occurrence
   rapprochée — son flux et sa date, `Operation.plannedFlowId` et `plannedDate` — ne compte plus ; une
   occurrence à confirmer, pour laquelle les calculs retiennent une opération qui se propose
   (`occurrenceProposals`, D12), non plus, et elle n'est pas « attendue, non reçue » ; sur un compte suivi, une occurrence dont la
   fenêtre (D12) se ferme sans être rapprochée avant la dernière opération importée de son compte (ou
   la date de lecture, si elle est antérieure ; `knownUntil`) non plus ; sur un compte sans suivi,
   chaque occurrence compte à sa date. Le même calcul fait le bloc « Attendus, non reçus » (`missingFlows`), seul
   endroit où une occurrence non reçue se signale, sauf celle à laquelle une opération répond hors de la
   fenêtre, dite à part (`outsideWindowFlows`, D12, #951). Un virement proposé mais non enregistré n'a pas
   de flux et ne compte pas. Les lignes d'une période à venir et leurs écarts de placement (étapes
   2 à 4) se calculent sur ce même grand livre prévu : la dotation qu'une tirelire reçoit dans son
   solde prévu est celle que sa ligne demande. Les occurrences de l'ordre permanent (étape 5) et le
   non affecté du compte principal se lisent sur le grand livre reçu. Chaque mouvement porte son
   origine (flux, dotation, libération, saisie…) ; un solde prévu négatif est un **manque**, daté
   et chiffré au point le plus bas de la période. Rien ne s'enregistre (I10). La période où l'on
   lit se lit sur le réel.
1. Période contenant `asOf` ; revenus et charges fixes = occurrences des flux dans la période.
2. Par besoin (D28) : part du solde de la tirelire qui lui revient (ordre des priorités), croisière,
   dotation. La dotation est déclarée, quel que soit le solde (D29, D96) : la croisière, plus la part
   d'un lissage décidé datée dans la période ; pour un versement, sa part déclarée (D48). La part du
   solde est une lecture : elle dit quel besoin a sa cible et lequel porte un déficit, négative du
   montant de celui-ci. Le plancher d'une échéance est ce qu'elle demande (D06, D88).
   Rien ne se lisse d'office : ce qui ne sera pas réuni à temps est un **manque**, le solde prévu
   négatif de la tirelire à la date de l'échéance (`dueDateShortfalls`), annoncé avec la proposition
   de le lisser tant que l'échéance n'a pas de réponse (#184).
3. Lecture du financement (D06) : planchers par priorité, puis dotations, dans la limite de
   revenus − charges fixes. Une dotation reste acquise même non couverte ; le plan le dit.
4. Écarts de placement (D20) : composantes hors du compte de placement, marquées « à faire »
   au-dessus du seuil, « à surveiller » en dessous. La position voulue a pour somme le solde de la
   tirelire : sans part « le reste », le surplus reste où il est ; en déficit, aucune part ne se place,
   et ce que la tirelire porte encore revient combler ses comptes négatifs (D38, #586). Sur une période
   à venir, l'écart est la seule demande de la période, répartie par placement sur le solde de la
   tirelire (`periodDemand`, D52), un déficit compté comme zéro : ni position lue, ni virement supposé
   fait.
   Dans la période où l'on lit, une tirelire qui a un paiement à venir lit ses écarts comme si ce
   paiement était fait, avec une date limite (`retours-echeance.ts`, D20, #590).
5. Virements : un par couple de comptes (D21), détaillé par tirelire, plus règlements des tiers
   et surplus des comptes d'accueil dans la période où l'on lit ; avec suivi des opérations, les
   occurrences des ordres permanents du compte dans la période, chacune lue sur son flux et nommée
   par lui (`flowOccurrences`, D12).
   Dès que le budget a une tirelire, les ordres permanents d'un compte (`standingOrderFlows`)
   se comparent à ce qu'il demande, montant et parts fixes, au-delà du pas d'arrondi
   (`PlanTransfer.bankOrder`, D60) ; le plan propose l'ordre et sa ventilation
   (`PlanTransfer.proposal`, `proposedOrderAllocation`), que `standingTransferFlow` enregistre à la
   validation. L'opération prévue d'une occurrence prend la ventilation de l'action du flux.
6. Marge = revenus − charges fixes − financé ; avertissements (coussin, réductions, règlements bloqués).

## États d'une opération (D22)

`untreated` (aucune règle ne l'a vue) → `reconciled`, *classée* (par une règle ou par l'import,
reclassée à chaque passage) → `locked` (vérité, plus aucune règle ne l'atteint). Toute modification
manuelle verrouille (`edit.ts`) ; seul l'utilisateur déverrouille, à l'unité ou par action groupée.

## Moteur d’automatismes (`automations.ts`, D23)

Les règles se rejouent du rang le plus élevé au rang 1 sur les opérations non verrouillées : chaque
champ renseigné écrase, les champs vides laissent en place, le rang tranche. Le calcul repart de ce
que l'import a établi (D33), jamais de rien. `previewAutomations` donne l'avant/après sans écrire ;
`applyBulkAction` fait la même chose sur une sélection, avec en plus le déverrouillage (D26). Une
règle ou une action groupée qui écrit la ventilation la remplace à tous ses niveaux par une seule
division ; une ventilation que l'import a établie et qu'aucune règle n'écrit reste entière.

## Sous-opérations (D88)

Une opération se divise en sous-opérations (`SubOperation`, table `sub_operations`), chacune
pouvant se diviser à son tour, sur autant de niveaux qu'on veut. Une sous-opération est vivante si
elle n'est pas supprimée et que chaque niveau qui la contient l'est aussi (`liveSubOperations`).
`editDivision` remplace une division, celle de l'opération ou d'une sous-opération, verrouille
l'opération (D22), n'écrit que les sous-opérations qui changent et retire, avec une sous-opération,
tout ce qu'elle contient. À la réception (`LedgerStore.receive`), une sous-opération restée sous un
niveau retiré par une autre instance est retirée à son tour, datée de la suppression de ce niveau.

## Rapprochement (D88)

Une opération en rapproche au plus une autre : une opération prévue, désignée par son flux et sa date
(`plannedFlowId`, `plannedDate`), ou une saisie (`resumedOperationId`) ; le fichier refuse le reste
(`operations.reprise`). L'opération rapprochée ne compte plus : les soldes, réels et prévus, et les
totaux lisent `countedOperations` (`model.ts`), par `indexLedger` et `accountBalance` ; une
occurrence rapprochée sort du solde prévu et d'« Attendus, non reçus » (`flowOccurrences`).

- La sélection d'un flux, la seule (D24, `proposeMatches`) : compte, motif de libellé, tolérance de
  montant, fenêtre de ses occurrences ; automatique selon D12 amendée (libellé reconnu par le motif, exactement ou souplement ; sans motif, rien d'office), proposée sinon ; hors de la seule tolérance, le motif reconnu propose encore, sans compter parmi les candidats (D12, #512) ; une dispute dont le mieux noté n'a pas de libellé reconnu n'a aucun candidat qui se distingue (D12, #539). Une occurrence
  qu'une saisie corrige ou masque est rapprochée par cette saisie.
- `applyMatch` : le rapprochement d'une occurrence (ou de la saisie qui la corrige), l'opération
  classée, verrouillée si l'action du flux le demande (`PlannedFlow.action`), avec la ventilation de
  cette action si l'opération n'en a pas (`flowVentilation`, par `actionAllocation`, le calcul des
  automatismes) ; ce que ses parts n'absorbent pas reste non affecté.
- `entryCandidates`, `resumeEntry` : les saisies non rapprochées du même compte et du même sens, les
  plus proches en date puis en montant, rapprochées sur validation, avec leur ventilation.
- `correctPlannedOperation` : corriger une opération prévue, ou la masquer (montant nul), par une
  saisie verrouillée qui la rapproche ; un virement corrigé a ses deux côtés.
- `resumptionOf` dit ce qu'une opération rapproche et l'écart ; `undoResumption` défait le
  rapprochement.
- `removalBlockers` : une saisie rapprochée ne se supprime pas tant que le rapprochement tient ;
  l'interface supprime par `supprimerOperations` (`apps/web/src/lib/suppression.ts`), qui propose de
  défaire d'abord le rapprochement.

## Pipeline d'import (`runPipeline`)

lecture (profil) → clés et doublons (`prepareImport`) → insertion → virements internes appariés,
seulement ceux dont la destination est connue (D11, `pairInternalTransfers`) → virements par compte
(libellé de l'ordre ou TIRELIRE, reconnus sans ventilation) → rapprochement automatique des occurrences
sûres (D12) → second appariement, pour ce que les étapes précédentes ont fait connaître → moteur de
règles → file de tri (interface). Les autres paires de virement interne se proposent sur l'écran
Opérations (`proposeInternalTransfers`), et le rapport d'import les compte. Une opération dont le libellé
désigne un compte du foyer se propose aussi comme virement avec lui (D11, `transferDoubts`), et le
rapport la compte.
Le rapport d'import compte aussi les rapprochements faits d'office et, derrière le bouton « Détails »,
nomme chacun : l'opération, le flux et l'occurrence qu'elle rapproche (`autoMatchedList` de `PipelineReport`).

## Dépôt et synchronisation

`LedgerStore` (sql.js) : le fichier est un état (D58). `upsert`, `remove` et `setSetting`
réécrivent la ligne entière avec une nouvelle horloge ; `receive` fusionne des lignes venues d'une
autre instance, la plus récente gagne, et rend l'écartée d'un conflit sans la garder. Ce qui décrit l'instance
(`InstanceState`) n'est pas dans le fichier : `apps/web/src/lib/db.ts` le garde à côté. Le navigateur tient plusieurs jeux de données
(`apps/web/src/lib/jeux.ts`, #299) : dans une même base IndexedDB, chacun a son fichier, son instance, sa marque, ses
abris (`abri.ts`) et le verrou d'une seule page (`uneSeulePage.ts`) ; le premier garde les noms d'avant #299. La liste
des jeux, avec leurs noms, s'écrit dans la transaction qui en crée, en renomme ou en retire un. Le nom de l'appareil et
l'installation sont communs à tous. Un appareil protégé (#908) garde tout cela par profil, chiffré avec sa clé :
`profil.ts` dit où, et `db.ts`, `jeux.ts` et `abri.ts` suivent le même chemin avec ou sans profil ; `protection.ts` chiffre
ce qui est en clair en une transaction, celle qui change le numéro de la base (`base.ts`), que la version précédente
n'ouvre plus. `verrou.svelte.ts` le fait faire au premier lancement, et ouvrir ensuite, avant que la page ne lise un jeu
(#909) ; la passkey est demandée par `passkey.ts`. Le délai écoulé (`veille.svelte.ts`) ou sur demande, la page se
verrouille : ses écrans restent montés, cachés en entier, et l'ouvrir les rend tels quels (#906). Une protection refaite
referme la même clé de profil : chaque page relit donc ce que l'appareil en garde à l'entrée de chaque transaction. Ce que l'application enregistre d'un jeu ou d'un budget sort chiffré par
`fichierChiffre.ts`, et ce qu'on lui donne s'ouvre par `fichierDonne.svelte.ts` (#905). Un fichier ouvert
sans lui, ou restauré, donne une nouvelle instance (`instanceApresRemplacement`).
`sync.ts` : delta d'état par deux messages, `demande` et `lignes`, transport abstrait ; `depots.ts` : quand
un relais les reçoit et les rend, ce qui s'applique, attend, se demande et se répond ; `relais.ts` : le client qui lui parle, pour l'application
et pour la commande `synchroniser` ; sous l'enveloppe chiffrée
d'`enveloppe.ts`, avec la clé du jeu, et signée (`identite.ts`, `membres.ts`), dans un groupe, où l'on entre par approbation (`entree.ts`, `relais-entree.ts`) ou par une passkey (`trousseau.ts`, `entree-passkey.ts`), et que l'on quitte radié (`radier.ts`), où un LLM n'est cru que de ce qu'il écrit (`assistants.ts`) et où l'on y revient (`copie.ts`, `retour.ts`, et `llm.ts` pour les mots) ; l'application et la ligne de commande passent
toutes deux par `groupe.ts` (#941, #925), qui refuse d'échanger un jeu relié avant le groupe ; `AppareilsDuGroupe.svelte` montre la liste et radie, `Confirmer.svelte`
demande la passkey ou le code avant d'approuver ou de radier ; `RecuDUnLlm.svelte` dit ce qu'une réception apporte d'un LLM, `LignesChangees.svelte` le détail,
`RetourEnArriere.svelte` le retour (#926) ; `passkeyDIci.svelte.ts` fait entrer la passkey de l'appareil dans ses jeux reliés, et `arrivee.svelte.ts` les fait retrouver par elle (#927) ; fichier JSON, WebRTC,
relais Node (`apps/relay`) et relais PHP servi avec la PWA (`apps/hebergement`). Détail :
`docs/synchronisation.md`.

## Vérification

- `pnpm test` : les tests vitest du cœur (périodes, plan, positions et invariants, besoins,
  report, états et filtre, dépôt, fusion, import, rapprochement, règles, ventilation à parts,
  bilan, sync, sous-opérations), plus les gardes de navigateur de `apps/web/test/navigateur/`, sur le harnais commun
  `apps/web/test/harnais.ts`.
- `pnpm typecheck`, `pnpm build`.
- Scénarios navigateur joués avec Playwright pendant le développement (exemple → import CSV → tri → bilan ; synchronisation WebRTC et relais entre deux contextes).
