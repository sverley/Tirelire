# Format du budget JSON

Aucune donnée réelle ici : seulement la forme du fichier, et l'exemple inventé de l'application (D84).

Le budget JSON est un fichier qui **définit** les parties du budget qu'il contient, sans les
opérations : comptes, tirelires et leurs besoins, flux prévus — ordres permanents enregistrés
compris —, catégories et réglages du budget (D93, #378) ; et les automatismes, qui classent les
opérations (D23, D39, #761). Ce n'est pas un second stockage : le
fichier SQLite reste la vérité (D08, D58). Il est aussi le **brouillon de l'assistant** : la
validation n'applique au projet que la différence entre le fichier et l'état que l'assistant a lu
(voir « La différence et son application »). Il ne porte ni opération, ni sous-opération, ni
réponse à un manque, ni profil d'import, ni ce qui décrit une instance
(`siteId`), ni l'identité du jeu de données (`dataset_id`), ni ce qui décrit une session de l'assistant (l'étape en cours, les étapes garnies).
Le format est libre de changer jusqu'à `v1`, comme celui du fichier (D30, D91) : une version que
l'application ne lit pas est refusée en le disant. Chaque version du format a sa référence, qu'un test relit :
`format-depot-sqlite.md`, « Les références des formats publiés », dit comment en écrire une et lesquelles restent (#821).

Un budget peut aussi être enveloppé : enregistré par l'application, sur un appareil protégé, dans un fichier chiffré, `.tirelire` (D107). Son format
n'en change pas, ni sa version : l'enveloppe a la sienne, et ce qu'elle porte est ce que décrit ce document, octet pour octet.
En clair, il se reprend toujours. Le budget réduit à `automations`, que l'écran Automatismes enregistre, sort, lui, en clair même
d'un appareil protégé (D107, amendement #1014).

## Forme générale

Un objet JSON, encodé en UTF-8 :

| Clé | Obligatoire | Forme |
| --- | --- | --- |
| `format` | oui | `"tirelire-budget"` |
| `version` | oui | `12`, la version écrite, ou `11`, celle des `v0.5` et `v0.6`, lue de même : seul le numéro diffère, et aucun de ses automatismes ne porte `userLabel` ; les versions 1 à 10 sont refusées (la version 6 porte le solde initial d'une tirelire par compte, #483 ; la version 7 rend facultatif, ensemble, le solde initial d'un compte, #535 ; la version 8 porte les mois d'un flux mensuel qui n'en a pas tous, #513 ; la version 9 porte les reports d'une tirelire en liste, #680 ; la version 10 porte le matelas, #756 ; la version 11 porte les automatismes, #761 ; la version 12 porte, dans leur action, le libellé de l'utilisateur, #1052) |
| `accounts`, `tirelires`, `needs`, `categories`, `planned_flows`, `automations` | non | une liste de lignes : présente, la table entière ; absente, la table n'est pas définie |
| `settings` | non | un objet, une clé par réglage : présente, le réglage est défini ; absente, il ne l'est pas |

Aucune autre clé n'est acceptée. Les noms de tables et de colonnes sont ceux du fichier SQLite
(D42, D58). Chaque valeur s'écrit en JSON natif :

- **montant** : un nombre entier de centimes, signé (`-60000` pour −600,00 €) ;
- **date** : un texte `AAAA-MM-JJ` qui existe au calendrier ;
- **booléen** : `true` ou `false` ;
- **horodatage** : un texte `AAAA-MM-JJTHH:MM:SS.mmmZ`, en UTC, la forme du fichier SQLite ;
- **objet JSON** (placement, solde initial d'une tirelire, report, rythme, tolérance, sélection, action) : un objet ou une liste, pas un texte ;
- une colonne facultative absente ou `null` prend sa valeur par défaut : vide, sauf ce que dit sa
  ligne dans les tables ci-dessous (un report absent vaut illimité).

## Les parties, chacune définie entièrement

Les **parties** sont les six tables et chaque clé de `settings`. Une partie présente **se définit
entièrement** : une table présente dit toutes les lignes de cette table, et une ligne qu'elle ne
nomme pas n'existe pas dans l'état qu'elle définit — une liste vide définit une table vide. Sans la clé
`automations`, les automatismes du projet ne changent pas et aucune opération ne se reclasse ; une liste
vide les retire tous. Une
table ou une clé de réglage absente **n'est pas définie** et ne change pas. Le fichier peut donc être
simple — une seule table, quelques colonnes — ou complet — toutes les tables, toutes les colonnes.

Le fichier **se lit seul**, sans le projet : format, version, colonnes, valeurs, identifiants et
références entre ses propres lignes, ses lignes retirées comprises. Une référence vers une table qu'il
ne définit pas se vérifie à l'application, contre le projet.

## Les identifiants et les références

Chaque ligne a un identifiant (`id`), unique dans sa table, qui se garde tel quel dans le projet.
**Absent, il se déduit du nom** (`name`) et de la table : le début de la table — `acc-` pour
`accounts`, `env-` pour `tirelires`, `need-` pour `needs`, `cat-` pour `categories`, `flow-` pour
`planned_flows`, `auto-` pour `automations` —, puis le nom sans accent, en minuscules, chaque suite d'autres caractères devenue
un tiret (« Taxe foncière » donne `flow-taxe-fonciere` dans `planned_flows`). Le même nom donne
toujours le même identifiant ; deux lignes de même nom sans identifiant dans une même table sont
refusées. Une ligne sans identifiant ni nom est refusée.

Les lignes se désignent par ces identifiants : le besoin sa tirelire (`tirelire_id`), le flux son
compte (`account_id`), son compte de contrepartie, et, dans son action, ses catégories
(`categoryId`) et ses tirelires (`tirelireId`), le placement et le solde initial d'une tirelire leurs comptes (`accountId`), la catégorie
sa parente et sa tirelire par défaut, l'automatisme le compte de sa sélection (`accountId`), et les
catégories et les tirelires de son action. Une référence vers une
table que le fichier définit désigne une de ses lignes ; vers une table qu'il ne définit pas, une
ligne du projet.

Le **compte principal** du fichier, le seul de genre `principal`, est celui du projet, au lieu d'en
créer un second (D40) : quel que soit son identifiant dans le fichier, il devient `acc-principal`,
et ce qui le désigne dans le fichier désigne le compte principal du projet. Il ne se retire jamais :
une table `accounts` qui ne le nomme pas laisse celui du projet tel quel, et un compte principal
retiré dans le fichier est refusé.

## Les lignes retirées

Une **ligne retirée** est une ligne supprimée par suppression logique : le fichier SQLite la garde,
avec sa date de suppression, et une autre ligne peut encore la désigner — un ordre permanent
enregistré, la tirelire d'une de ses parts ou son compte (D58, D60). Le budget JSON la dit comme le
fichier SQLite, avec ses mots (D42) : la ligne s'écrit entière, comme une ligne vivante, avec sa
colonne `deleted_at`, l'horodatage de sa suppression. Une ligne sans `deleted_at` est vivante.

- **Ce que le fichier écrit porte.** Dans chaque table qu'il définit, ses lignes vivantes et, de proche
  en proche, chaque ligne retirée de cette table qu'une ligne qu'il porte désigne ; aucune autre ligne
  retirée. Une table qu'il ne définit pas n'y gagne aucune ligne.
- **Ce que la lecture accepte et refuse.** `deleted_at` s'accepte sur une ligne de chacune des six
  tables. Une ligne retirée se vérifie comme une ligne vivante : colonnes, valeurs, identifiant, et ses
  références, qui désignent une ligne du fichier, vivante ou retirée, dans une table qu'il définit. Une
  ligne vivante peut désigner une ligne retirée du fichier. Sont refusés, en nommant la ligne et la
  colonne : un `deleted_at` qui n'est pas un horodatage de cette forme ; le compte principal retiré.
- **Ce que la différence et l'application en font** : voir « La différence et son application ».

## La différence et son application

L'assistant, complet ou partiel, garde **l'état lu** : les parties qu'il couvre, telles qu'il les a
lues dans le projet à son ouverture. **Pour un import, l'état lu est le projet du moment.**

**La différence.** Le cœur compare le fichier à l'état lu et en tire, partie par partie, les lignes
ajoutées, les lignes modifiées avec leurs colonnes changées, les lignes retirées, et les réglages
changés. Une partie que le fichier ne définit pas n'a pas de différence. L'état lu porte aussi les
lignes que le projet a retirées. Une ligne retirée du fichier :

- que l'état lu porte vivante est un retrait, exactement comme si le fichier ne la nommait pas ;
- que l'état lu porte déjà retirée ne fait aucune différence, quelles que soient ses colonnes ; une
  ligne absente du fichier que l'état lu porte retirée n'en fait pas non plus ;
- que l'état lu ne porte pas, ni vivante ni retirée, **entre retirée**, entière, avec la date de
  suppression que le fichier lui donne : ce n'est pas l'ajout d'une ligne vivante.

Une ligne vivante du fichier se diffère comme une ligne que l'état lu ne porte pas vivante.

**L'ordre des automatismes** (#761) est celui de leur liste, le premier au rang 1. Un automatisme que le
fichier met à une autre place, parmi ceux que l'état lu porte aussi, est modifié : la différence dit sa
place avant et après, jamais sa clé. Si son numéro reste le même, parce qu'un autre est entré ou parti
devant lui, elle dit avant ou après quel automatisme il est passé. En ajouter ou en retirer un n'en dit pas un autre modifié. Un
automatisme que le projet a déplacé aussi depuis l'état lu est un conflit.

**L'application**, au projet du moment : les ajouts et les modifications s'écrivent, ligne entière ;
un retrait est la suppression logique de la ligne (D58) ; une ligne qui entre retirée s'écrit entière,
avec sa date de suppression, sauf si le projet du moment la porte déjà retirée. Un automatisme ajouté ou
déplacé prend une clé de rang (D31) entre celles de ses voisins, juste après celui qui le précède dans le
fichier ; les autres gardent la leur, sauf quand deux automatismes du projet partageaient la même. Ce que le projet a
changé depuis l'état lu, et que la différence ne touche pas, reste tel quel. Ainsi, pour un import,
appliquer donne au projet, pour chaque partie définie, exactement les lignes du fichier.

**Les opérations.** Quand la différence ajoute, modifie, déplace ou retire un automatisme, la validation
les rejoue tous sur les opérations, dans la même suite d'écritures : une opération verrouillée ne change
jamais (D22), les autres repartent de ce que l'import a établi (D33), et un automatisme retiré défait ce
qu'il avait posé. Avant la validation, chaque opération qui changera se lit avec son classement avant et
après, sur le projet tel que la validation le laissera (D23, I10) ; ce que le résumé dit du Plan les compte
reclassées.

**Les conflits.** Une ligne que la différence touche et que le projet a changée depuis l'état lu —
modifiée, ajoutée ou retirée de part et d'autre — est un conflit. La règle est celle de la
synchronisation (D58) : la version la plus récente, celle de
l'application, est retenue, et le conflit est rendu avec la ligne, la version retenue et l'écartée.
Un réglage changé des deux côtés l'est de même. La différence et les conflits se lisent avant
d'appliquer (I10).

**Tout ou rien.** Le projet qui résulterait de l'application passe par la même vérification qu'un
fichier ouvert (D58) : valeurs obligatoires, énumérations, montants en centimes entiers, dates,
forme des objets JSON, une seule part variable par placement, références, identifiants répétés, un
seul compte principal. Une ligne que l'application retire reste dans le fichier, avec sa date de
suppression : qu'une autre ligne la désigne — opération, sous-opération, réponse, automatisme, profil
d'import, flux, tirelire, besoin, catégorie —, qu'elle existe déjà ou que le même budget l'écrive, ne
fait jamais refuser ; la différence dit ce qui la désigne. Une référence vers une ligne que le projet
qui en résulte ne porte ni vivante ni supprimée refuse le tout. Une seule faute refuse le tout ; le refus nomme le premier problème — la partie, la
ligne, la colonne — et dit combien d'autres il y a. Rien n'est écrit. Une ligne qui entre retirée est
présente dans le projet qui en résulte : une ligne qui la désigne n'y fait pas faute.

**Écrire un état.** Le cœur écrit en version 12 les parties choisies d'un projet, toutes par défaut :
ses lignes vivantes et les lignes retirées qu'elles désignent (« Les lignes retirées »), sans les
colonnes vides, et ses réglages ; les automatismes, dans leur ordre, sans leur clé de rang. Relire ce qu'il a écrit redonne les mêmes lignes, colonne pour
colonne, retirées comprises.

## Les tables

### `accounts`

Les comptes bancaires du foyer.

| Colonne | Obligatoire | Forme et sens |
| --- | --- | --- |
| `id` | non | identifiant de la ligne ; absent, déduit du nom |
| `name` | oui | texte : le nom du compte |
| `kind` | oui | `principal`, `courant` ou `epargne` ; un seul `principal` |
| `bank` | non | texte : la banque |
| `account_number` | non | texte : numéro de compte ou IBAN, qui sert à reconnaître le compte à l'import |
| `opening_balance` | non | montant : le solde initial, au début du jour d'ouverture (glossaire, « Solde initial ») ; donné avec `opening_date`, 0 compris, le solde est saisi ; absent ou `null` avec elle, il ne l'est pas, et tant que le compte ne porte pas d'opération importée, son solde est inconnu (#535). L'une sans l'autre refuse la ligne |
| `opening_date` | non | date : le jour d'ouverture, celui du solde initial ; une opération de ce jour-là compte dans le solde. Donnée avec `opening_balance`, ou absente avec lui |
| `tracks_settlement` | non | booléen : suivre un solde à régler avec le compte principal (D04, D45) |
| `settlement_threshold` | non | montant : en dessous, aucun virement de règlement n'est proposé |
| `settlement_direction` | non | `both`, `toThird` ou `fromThird` : le sens permis des règlements |
| `active_from` | non | date : ouverture réelle du compte (D56) |
| `active_to` | non | date : clôture réelle du compte (D56) |
| `deleted_at` | non | horodatage : la ligne est retirée, depuis ce moment (« Les lignes retirées ») ; absent, elle est vivante |

### `tirelires`

| Colonne | Obligatoire | Forme et sens |
| --- | --- | --- |
| `id` | non | identifiant de la ligne ; absent, déduit du nom |
| `name` | oui | texte : le nom de la tirelire |
| `placement` | oui | liste de `{ "accountId": <compte>, "share": <part> }` : où l'argent est placé (D38) ; une part est `{ "kind": "fixed", "amount": <montant> }`, `{ "kind": "percent", "pct": <nombre> }` ou `{ "kind": "variable" }`, une seule variable |
| `opening_balances` | oui | liste de `{ "accountId": <compte>, "amount": <montant> }`, comme le placement : le solde initial de la tirelire, au début de son jour d'ouverture (glossaire, « Solde initial »), par compte (D19) ; chaque montant, non nul, est une composante sur son compte, au plus un par compte ; la liste vide est un solde initial nul. Un compte inconnu, ou nommé deux fois, refuse la ligne, comme un placement mal formé |
| `opening_date` | oui | date : le jour d'ouverture, celui de ce solde ; une écriture de ce jour-là compte dans le solde |
| `rollover` | non | liste, jamais vide : les reports d'une période à l'autre, chacun `{ "mode": "none" }`, `{ "mode": "unlimited" }` ou `{ "mode": "capped", "months": <entier> }` ; le premier, sans date, vaut depuis l'ouverture ; chacun des suivants porte `"from"`, le jour d'où il vaut, `AAAA-MM-JJ`, en ordre strictement croissant ; absent, illimité |
| `deleted_at` | non | horodatage : la ligne est retirée, depuis ce moment (« Les lignes retirées ») ; absent, elle est vivante |

### `needs`

Les besoins d'une tirelire.

| Colonne | Obligatoire | Forme et sens |
| --- | --- | --- |
| `id` | non | identifiant de la ligne ; absent, déduit du nom |
| `tirelire_id` | oui | la tirelire qui porte le besoin |
| `kind` | oui | `recurring` (un montant par rythme), `dueDate` (une échéance à provisionner), `goal` (un objectif, une mensualité), `payout` (une tirelire qui verse au budget, D48) ou `buffer` (un matelas, D98 : un seul en vigueur à la fois par tirelire) |
| `name` | non | texte : le nom du besoin |
| `amount` | non | montant : celui du besoin, ou la cible d'un objectif ; obligatoire et positif pour un matelas, le montant pour l'année, qui est aussi son plafond |
| `periodicity` | non | rythme `{ "interval": <entier ≥ 1>, "unit": "day" \| "week" \| "month" \| "year", "anchorDate": <date> }` (D47) ; obligatoire pour un matelas, `"interval": 12` et `"unit": "month"` |
| `monthly_amount` | non | montant : la mensualité d'un objectif ; pour un matelas, absent, sa part est le douzième du montant, ou `0`, sa part est arrêtée |
| `priority` | oui | entier : l'ordre de financement, le plus petit servi en premier (D06) |
| `active_from` | non | date : début de validité (D50) |
| `active_to` | non | date : fin de validité (D50) |
| `deleted_at` | non | horodatage : la ligne est retirée, depuis ce moment (« Les lignes retirées ») ; absent, elle est vivante |

### `categories`

| Colonne | Obligatoire | Forme et sens |
| --- | --- | --- |
| `id` | non | identifiant de la ligne ; absent, déduit du nom |
| `name` | oui | texte : le nom de la catégorie |
| `parent_id` | non | la catégorie parente, sans cycle |
| `tirelire_id` | non | la tirelire par défaut des opérations de cette catégorie |
| `nature` | oui | `expense` ou `income` |
| `deleted_at` | non | horodatage : la ligne est retirée, depuis ce moment (« Les lignes retirées ») ; absent, elle est vivante |

### `planned_flows`

Les flux prévus : revenus, charges fixes, échéances et virements, dont les ordres permanents
enregistrés.

| Colonne | Obligatoire | Forme et sens |
| --- | --- | --- |
| `id` | non | identifiant de la ligne ; absent, déduit du nom |
| `name` | oui | texte : le nom du flux |
| `kind` | oui | `income`, `fixedCharge`, `dueDate` ou `transfer` |
| `amount` | oui | montant signé : positif crédite `account_id`, négatif le débite ; pour un ordre permanent, ce que la banque exécute (D60) |
| `account_id` | oui | le compte du flux |
| `counterpart_account_id` | non | le compte de contrepartie d'un virement |
| `periodicity` | oui | rythme, comme pour `needs`, qui peut porter en plus `"months": [<mois>, …]` : les mois où tombe un flux mensuel qui n'a pas d'occurrence tous les mois (D47) — de 1 à 11 entiers de 1 à 12, distincts, en ordre croissant, seulement avec `"interval": 1` et `"unit": "month"` ; sans elle, tous les mois. L'ancrage n'est une occurrence que si son mois y est |
| `date_window_days` | oui | entier : la fenêtre, en jours, autour de la date attendue (D12) |
| `amount_tolerance` | non | objet `{ "abs": <montant>, "pct": <nombre> }`, chaque clé facultative |
| `label_pattern` | non | texte : expression régulière qui reconnaît le libellé à l'import |
| `variable` | non | booléen : un montant variable, dont l'occurrence n'est jamais rapprochée sans confirmation (D12) |
| `active_from` | non | date : début de validité |
| `active_to` | non | date : fin de validité |
| `action` | non | objet : ce que le flux fait de l'opération qui rapproche une occurrence (D24), la forme « action » des automatismes du fichier SQLite — `categoryId`, `tirelireId` (celle qu'une échéance vide), `allocation` (une liste de parts, une seule variable, D27) et `state`, `reconcile` (le défaut) ou `lock` (D22, D23), chacun facultatif ; ni `oneOff` ni `userLabel`. Une part fixe d'`allocation` s'écrit dans le sens d'`amount`, négative pour un flux qui débite ; pour un ordre permanent (`transfer`), l'autre signe se lit de même (D60) |
| `kept` | non | objet `{ "amount": <montant>, "parts": [{ "tirelireId": <tirelire>, "amount": <montant> }] }`, `parts` facultatif : l'ordre permanent gardé tel quel, et ce que le budget demandait alors (#205) |
| `buffer_tirelire_id` | non | la tirelire dont le matelas couvre cette charge fixe (D98) ; seulement pour un `fixedCharge` |
| `deleted_at` | non | horodatage : la ligne est retirée, depuis ce moment (« Les lignes retirées ») ; absent, elle est vivante |

### `automations`

Les automatismes de classement (glossaire, D23) : une sélection et une action, appliquées sans geste aux
opérations que la sélection retient. **L'ordre de la liste est leur rang** (D23, D31) : le premier est au
rang 1, et l'emporte, champ par champ, quand plusieurs retiennent la même opération. La clé `rank` du
fichier SQLite ne s'écrit pas ici, et y est refusée comme une colonne inconnue. Un motif de libellé peut
dire où l'on achète : le fichier le porte en clair.

L'écran Automatismes (« Exporter les automatismes ») et la ligne de commande (`exporter-automatismes`) enregistrent le budget réduit
à cette partie : `format`, `version` et `automations`, sans autre clé. Repris, il remplace tous les automatismes (#1014).

| Colonne | Obligatoire | Forme et sens |
| --- | --- | --- |
| `id` | non | identifiant de la ligne ; absent, déduit du nom |
| `name` | non | texte : le nom de l'automatisme ; sans `id` ni `name`, la ligne est refusée |
| `selection` | oui | objet : les opérations retenues, la forme « sélection » du fichier SQLite — `labelPattern`, `accountId`, `amountMin`, `amountMax`, `dateFrom`, `dateTo`, chacun facultatif ; tous les critères renseignés doivent être remplis |
| `action` | oui | objet : ce qu'il fait de ces opérations, la forme « action » du fichier SQLite — `categoryId`, `tirelireId`, `allocation` (une liste de parts, une seule variable, D27), `oneOff` (dépense exceptionnelle), `userLabel` (le libellé de l'utilisateur qu'il donne aux opérations importées, un texte sans espace autour, sur une ligne, #1052) et `state`, chacun facultatif. Sans `state`, il ne change pas l'état de l'opération, qui reste non traitée si rien d'autre ne la classe ; `reconcile` la dit classée, `lock` la verrouille (D22) |
| `valid_from` | non | date : le premier jour des opérations qu'il peut retenir |
| `valid_to` | non | date : le dernier jour des opérations qu'il peut retenir |
| `deleted_at` | non | horodatage : la ligne est retirée, depuis ce moment (« Les lignes retirées ») ; absent, elle est vivante |

```json
"automations": [
  {
    "name": "Courses",
    "selection": { "labelPattern": "SUPERMARCHE INVENTE", "amountMax": -1 },
    "action": { "categoryId": "cat-alim", "state": "reconcile" }
  }
]
```

### `settings`

Les réglages du budget, un objet. `siteId` décrit une instance et est refusé (D58).

| Clé | Obligatoire | Forme et sens |
| --- | --- | --- |
| `periodStartDay` | non | entier de 1 à 31 : le jour où commence la période (D44) |
| `principalCushion` | non | montant : le coussin à laisser sur le compte principal |
| `transferThreshold` | non | montant : en dessous, un écart de placement est « à surveiller » (D20) |
| `orderRounding` | non | montant positif : le pas d'arrondi des ordres permanents (D60) |

## Exemple complet

Le budget de l'exemple embarqué, sans ses opérations ni ses automatismes. Lu sur un projet vierge, il donne au 6 septembre
2026 le plan de l'exemple privé de ses opérations.

```json
{
  "format": "tirelire-budget",
  "version": 12,
  "accounts": [
    {
      "id": "acc-principal",
      "name": "Compte courant",
      "kind": "principal",
      "opening_balance": 257236,
      "opening_date": "2026-01-27"
    },
    {
      "id": "acc-livret",
      "name": "Livret A",
      "kind": "epargne",
      "opening_balance": 253000,
      "opening_date": "2026-01-27"
    },
    {
      "id": "acc-enfants",
      "name": "Carte enfants",
      "kind": "courant",
      "opening_balance": 0,
      "opening_date": "2026-08-27",
      "tracks_settlement": true,
      "settlement_threshold": 1000,
      "settlement_direction": "both"
    },
    {
      "id": "acc-marie",
      "name": "Compte de Marie",
      "kind": "courant",
      "opening_balance": 0,
      "opening_date": "2026-08-27",
      "tracks_settlement": true,
      "settlement_threshold": 1000,
      "settlement_direction": "both"
    },
    {
      "id": "acc-livret-jeune",
      "name": "Livret jeune",
      "kind": "epargne",
      "opening_balance": 0,
      "opening_date": "2026-01-27",
      "active_to": "2026-06-30"
    }
  ],
  "tirelires": [
    {
      "id": "env-tf",
      "name": "Taxe foncière",
      "placement": [
        {
          "accountId": "acc-livret",
          "share": {
            "kind": "variable"
          }
        }
      ],
      "opening_balances": [
        {
          "accountId": "acc-livret",
          "amount": 20000
        }
      ],
      "opening_date": "2026-01-28"
    },
    {
      "id": "env-auto",
      "name": "Assurance auto",
      "placement": [
        {
          "accountId": "acc-livret",
          "share": {
            "kind": "variable"
          }
        }
      ],
      "opening_balances": [
        {
          "accountId": "acc-livret",
          "amount": 51500
        }
      ],
      "opening_date": "2026-01-28"
    },
    {
      "id": "env-vac",
      "name": "Vacances",
      "placement": [
        {
          "accountId": "acc-livret",
          "share": {
            "kind": "variable"
          }
        }
      ],
      "opening_balances": [
        {
          "accountId": "acc-livret",
          "amount": 120000
        }
      ],
      "opening_date": "2026-01-28"
    },
    {
      "id": "env-precaution",
      "name": "Épargne de précaution",
      "placement": [
        {
          "accountId": "acc-livret",
          "share": {
            "kind": "variable"
          }
        },
        {
          "accountId": "acc-principal",
          "share": {
            "kind": "fixed",
            "amount": 50000
          }
        }
      ],
      "opening_balances": [
        {
          "accountId": "acc-livret",
          "amount": 60000
        },
        {
          "accountId": "acc-principal",
          "amount": 50000
        }
      ],
      "opening_date": "2026-01-28"
    },
    {
      "id": "env-alim",
      "name": "Alimentation",
      "placement": [
        {
          "accountId": "acc-principal",
          "share": {
            "kind": "variable"
          }
        }
      ],
      "opening_balances": [],
      "opening_date": "2026-01-28",
      "rollover": [
        {
          "mode": "none"
        }
      ]
    },
    {
      "id": "env-essence",
      "name": "Essence",
      "placement": [
        {
          "accountId": "acc-principal",
          "share": {
            "kind": "variable"
          }
        }
      ],
      "opening_balances": [],
      "opening_date": "2026-01-28",
      "rollover": [
        {
          "mode": "none"
        }
      ]
    },
    {
      "id": "env-divers",
      "name": "Divers et sorties",
      "placement": [
        {
          "accountId": "acc-principal",
          "share": {
            "kind": "variable"
          }
        }
      ],
      "opening_balances": [],
      "opening_date": "2026-01-28",
      "rollover": [
        {
          "mode": "none"
        }
      ]
    },
    {
      "id": "env-enfants",
      "name": "Enfants et loisirs",
      "placement": [
        {
          "accountId": "acc-enfants",
          "share": {
            "kind": "variable"
          }
        }
      ],
      "opening_balances": [],
      "opening_date": "2026-08-28",
      "rollover": [
        {
          "mode": "unlimited"
        }
      ]
    },
    {
      "id": "env-sante",
      "name": "Santé",
      "placement": [
        {
          "accountId": "acc-principal",
          "share": {
            "kind": "variable"
          }
        }
      ],
      "opening_balances": [],
      "opening_date": "2026-01-28",
      "rollover": [
        {
          "mode": "none"
        }
      ]
    }
  ],
  "needs": [
    {
      "id": "need-tf",
      "tirelire_id": "env-tf",
      "kind": "dueDate",
      "amount": 120000,
      "periodicity": {
        "interval": 12,
        "unit": "month",
        "anchorDate": "2026-10-15"
      },
      "priority": 10
    },
    {
      "id": "need-auto",
      "tirelire_id": "env-auto",
      "kind": "dueDate",
      "amount": 60000,
      "periodicity": {
        "interval": 12,
        "unit": "month",
        "anchorDate": "2027-03-05"
      },
      "priority": 10
    },
    {
      "id": "need-matelas",
      "tirelire_id": "env-auto",
      "kind": "buffer",
      "amount": 6000,
      "periodicity": {
        "interval": 12,
        "unit": "month",
        "anchorDate": "2026-08-28"
      },
      "priority": 15
    },
    {
      "id": "need-vac",
      "tirelire_id": "env-vac",
      "kind": "dueDate",
      "amount": 240000,
      "periodicity": {
        "interval": 12,
        "unit": "month",
        "anchorDate": "2027-07-01"
      },
      "priority": 10
    },
    {
      "id": "need-essence",
      "tirelire_id": "env-essence",
      "kind": "recurring",
      "amount": 20000,
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-08-28"
      },
      "priority": 20
    },
    {
      "id": "need-enfants",
      "tirelire_id": "env-enfants",
      "kind": "recurring",
      "amount": 20000,
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-08-28"
      },
      "priority": 20
    },
    {
      "id": "need-sante",
      "tirelire_id": "env-sante",
      "kind": "recurring",
      "amount": 10000,
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-08-28"
      },
      "priority": 20
    },
    {
      "id": "need-divers-avant",
      "tirelire_id": "env-divers",
      "kind": "recurring",
      "amount": 30000,
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-01-28"
      },
      "priority": 40,
      "active_to": "2026-08-27"
    },
    {
      "id": "need-divers",
      "tirelire_id": "env-divers",
      "kind": "recurring",
      "amount": 25000,
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-08-28"
      },
      "priority": 40,
      "active_from": "2026-08-28"
    },
    {
      "id": "need-alim",
      "tirelire_id": "env-alim",
      "kind": "recurring",
      "amount": 90000,
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-08-28"
      },
      "priority": 20,
      "active_to": "2026-10-27"
    },
    {
      "id": "need-alim-apres",
      "tirelire_id": "env-alim",
      "kind": "recurring",
      "amount": 95000,
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-10-28"
      },
      "priority": 20,
      "active_from": "2026-10-28"
    },
    {
      "id": "need-piano",
      "tirelire_id": "env-enfants",
      "kind": "recurring",
      "name": "Cours de piano",
      "amount": 4500,
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-10-28"
      },
      "priority": 20,
      "active_from": "2026-10-28"
    },
    {
      "id": "need-precaution",
      "tirelire_id": "env-precaution",
      "kind": "goal",
      "amount": 600000,
      "monthly_amount": 30000,
      "priority": 30,
      "active_to": "2026-12-27"
    },
    {
      "id": "need-precaution-apres",
      "tirelire_id": "env-precaution",
      "kind": "goal",
      "amount": 1200000,
      "monthly_amount": 80000,
      "priority": 30,
      "active_from": "2026-12-28"
    }
  ],
  "categories": [
    {
      "id": "cat-salaire",
      "name": "Salaire",
      "nature": "income"
    },
    {
      "id": "cat-loyer",
      "name": "Loyer perçu",
      "nature": "income"
    },
    {
      "id": "cat-alloc",
      "name": "Allocations",
      "nature": "income"
    },
    {
      "id": "cat-alim",
      "name": "Alimentation",
      "tirelire_id": "env-alim",
      "nature": "expense"
    },
    {
      "id": "cat-courses",
      "name": "Courses",
      "parent_id": "cat-alim",
      "tirelire_id": "env-alim",
      "nature": "expense"
    },
    {
      "id": "cat-marche",
      "name": "Marché",
      "parent_id": "cat-alim",
      "tirelire_id": "env-alim",
      "nature": "expense"
    },
    {
      "id": "cat-sante",
      "name": "Santé",
      "tirelire_id": "env-sante",
      "nature": "expense"
    },
    {
      "id": "cat-enfants",
      "name": "Enfants",
      "tirelire_id": "env-enfants",
      "nature": "expense"
    },
    {
      "id": "cat-carburant",
      "name": "Carburant",
      "tirelire_id": "env-essence",
      "nature": "expense"
    },
    {
      "id": "cat-sorties",
      "name": "Sorties",
      "tirelire_id": "env-divers",
      "nature": "expense"
    },
    {
      "id": "cat-vacances",
      "name": "Vacances",
      "tirelire_id": "env-vac",
      "nature": "expense"
    },
    {
      "id": "cat-logement",
      "name": "Logement",
      "nature": "expense"
    },
    {
      "id": "cat-assurance",
      "name": "Assurances",
      "nature": "expense"
    },
    {
      "id": "cat-abos",
      "name": "Abonnements",
      "nature": "expense"
    },
    {
      "id": "cat-transfert",
      "name": "Virement interne",
      "nature": "expense"
    }
  ],
  "planned_flows": [
    {
      "id": "flow-salaire",
      "name": "Salaire",
      "kind": "income",
      "amount": 340000,
      "account_id": "acc-principal",
      "action": { "categoryId": "cat-salaire" },
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-01-28"
      },
      "date_window_days": 3,
      "amount_tolerance": {
        "pct": 10
      },
      "label_pattern": "VIR(EMENT)? .*SALAIRE",
      "variable": true,
      "active_to": "2026-10-27"
    },
    {
      "id": "flow-salaire-apres",
      "name": "Salaire",
      "kind": "income",
      "amount": 355000,
      "account_id": "acc-principal",
      "action": { "categoryId": "cat-salaire" },
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-10-28"
      },
      "date_window_days": 3,
      "amount_tolerance": {
        "pct": 10
      },
      "label_pattern": "VIR(EMENT)? .*SALAIRE",
      "variable": true,
      "active_from": "2026-10-28"
    },
    {
      "id": "flow-loyer",
      "name": "Loyer locatif",
      "kind": "income",
      "amount": 70000,
      "account_id": "acc-principal",
      "action": { "categoryId": "cat-loyer" },
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-02-05"
      },
      "date_window_days": 5,
      "label_pattern": "LOYER"
    },
    {
      "id": "flow-caf",
      "name": "Allocations",
      "kind": "income",
      "amount": 10000,
      "account_id": "acc-principal",
      "action": { "categoryId": "cat-alloc" },
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-02-05"
      },
      "date_window_days": 5,
      "label_pattern": "CAF"
    },
    {
      "id": "flow-credit",
      "name": "Crédit immobilier",
      "kind": "fixedCharge",
      "amount": -95000,
      "account_id": "acc-principal",
      "action": { "categoryId": "cat-logement" },
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-02-05"
      },
      "date_window_days": 3,
      "label_pattern": "ECHEANCE PRET",
      "active_to": "2026-12-05"
    },
    {
      "id": "flow-assur-hab",
      "name": "Assurance habitation",
      "kind": "fixedCharge",
      "amount": -4500,
      "account_id": "acc-principal",
      "action": { "categoryId": "cat-assurance" },
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-02-10"
      },
      "date_window_days": 3,
      "buffer_tirelire_id": "env-auto"
    },
    {
      "id": "flow-internet",
      "name": "Internet et mobiles",
      "kind": "fixedCharge",
      "amount": -7500,
      "account_id": "acc-principal",
      "action": { "categoryId": "cat-abos" },
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-02-12"
      },
      "date_window_days": 3
    },
    {
      "id": "flow-electricite",
      "name": "Électricité",
      "kind": "fixedCharge",
      "amount": -15000,
      "account_id": "acc-principal",
      "action": { "categoryId": "cat-logement" },
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-02-15"
      },
      "date_window_days": 4,
      "amount_tolerance": {
        "pct": 30
      },
      "variable": true
    },
    {
      "id": "flow-vir-livret",
      "name": "Virement Livret A",
      "kind": "transfer",
      "amount": -60000,
      "account_id": "acc-principal",
      "counterpart_account_id": "acc-livret",
      "periodicity": {
        "interval": 1,
        "unit": "month",
        "anchorDate": "2026-01-28"
      },
      "date_window_days": 5,
      "amount_tolerance": {
        "pct": 20
      },
      "label_pattern": "TIRELIRE LIVRET A",
      "action": {
        "allocation": [
          { "tirelireId": "env-tf", "share": { "kind": "fixed", "amount": -10000 } },
          { "tirelireId": "env-auto", "share": { "kind": "fixed", "amount": -5000 } },
          { "tirelireId": "env-vac", "share": { "kind": "fixed", "amount": -15000 } },
          { "tirelireId": "env-precaution", "share": { "kind": "variable" } }
        ]
      }
    },
    {
      "id": "flow-tf",
      "name": "Taxe foncière (prélèvement)",
      "kind": "dueDate",
      "amount": -120000,
      "account_id": "acc-principal",
      "action": { "tirelireId": "env-tf" },
      "periodicity": {
        "interval": 12,
        "unit": "month",
        "anchorDate": "2026-10-15"
      },
      "date_window_days": 5,
      "label_pattern": "DGFIP|TAXE FONC"
    }
  ],
  "settings": {
    "periodStartDay": 28,
    "principalCushion": 60000,
    "transferThreshold": 1000,
    "orderRounding": 1000
  }
}
```
