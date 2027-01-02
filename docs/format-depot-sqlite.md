# Format du fichier Tirelire (dépôt SQLite)

Ce document décrit le fichier que l'application ouvre, pour qu'on puisse en fabriquer un hors de
l'application — reprendre un budget tenu ailleurs (chantier 3) — sans lire le code. Il sert qui
fabrique un fichier pour la webapp sur Chromium, Android et ordinateur ; le relais PHP n'est pas
concerné. L'utilisateur, lui, n'en a pas besoin : l'application écrit ce fichier toute seule.

Il ne dit pas ce qui fait refuser un fichier ni ce que l'ouverture complète : D58, dans
`docs/decisions.md`, en tient la liste, et la commande `verifier-fichier` (section « Vérifier un
fichier ») rend le verdict sur la machine, chaque problème nommé. Un test de `packages/core` confronte
les tableaux de colonnes, de réglages et de clés de `meta` au format, joue l'exemple minimal et
recalcule la clé d'exemple : ce document ne vieillit pas en silence.

Les mots sont ceux du glossaire (`docs/glossaire.md`).

## Ce qu'est le fichier

Le fichier est une base SQLite, un **état** (D58) : des tables, une ligne par fait, et rien qui
garde ce qu'une ligne a remplacé. Il porte :

- les tables du format, décrites ci-dessous : `accounts`, `tirelires`, `needs`, `categories`,
  `planned_flows`, `operations`, `sub_operations`, `shortfall_answers`, `adjustment_answers`,
  `distinct_pairs`, `automations`, `import_profiles`, `report_templates` ;
- `settings`, les réglages du foyer ;
- `meta`, qui dit que c'est un fichier Tirelire, de quelle version du format et de quel jeu de données ;
- `extra_rows`, les lignes venues d'une version plus récente (« Ce qui se garde »).

Chaque table du format porte en plus une colonne `extra`, ce que la ligne a d'une version plus récente, et
une colonne `hlc`, l'horloge de la ligne ; `settings` aussi (voir « Les conventions »).

Ce que ce document ne décrit pas fait refuser un fichier de cette version, ou d'une plus ancienne : une
table ou une colonne hors de ce qui suit, un réglage ou un champ JSON inconnu, une clé de `meta` autre que
celles de la table `meta`. Un fichier s'ouvre en entier ou il est refusé ; l'application n'en écarte jamais
une partie. Dans un fichier d'une version plus récente, que cette version peut lire, ces noms se gardent.

### La version du format

La version du format décrite ici est **20** : `meta` la porte sous la clé `format_version`, écrite
comme le texte `20`, avec le marqueur `format` valant `tirelire` (table `meta`). Avant `v1`, le
format peut changer d'une version à la suivante. L'application ouvre tel quel un fichier au format 20, convertit
un fichier au format 19 ou 18, qu'aucune version n'a publiés (#1098, #1052), au format 17, celui des `v0.5` et `v0.6`, ou au format 11, celui de la `v0.4`, et refuse en le disant les
autres formats plus anciens, jusqu'au 10 et de 12 à 16, faute de conversion (D30, D91 ; voir « La reprise du
format 19 », « La reprise du format 18 », « La reprise du format 17 » et « La reprise du format 11 »). Ce document
décrit la version 20, et un test le tient juste. La
version 9 porte le solde initial d'une tirelire par compte (#483) ; la version 10 porte un solde
initial de compte non saisi, `opening_balance` et `opening_date` vides ensemble (#535) ; la version 11
porte les mois d'un flux mensuel qui n'en a pas tous, `months` (#513) ; la version 12 porte l'identité
du jeu de données, `dataset_id` dans `meta`, et n'a plus de table `devices` (#671, #484) ; la version 13
porte les modèles de rapport de l'utilisateur, `report_templates` (#630) ; la version 14 porte les reports
d'une tirelire en liste, datés après le premier (#680), et admet dans `adjustment_answers` le refus de
trois propositions de plus (#748) ; la version 15 porte le matelas, le genre de besoin `buffer`, la charge
fixe qui s'y rattache, `buffer_tirelire_id`, et ses deux propositions, `bufferFull` et `bufferSpent`
(#756) ; la version 16
garde à part la catégorie et la sous-catégorie que propose la source, `suggested_category` et
`suggested_subcategory`, et la forme « colonnes » d'un profil d'import porte `tirelire` et
`transferAccount` (#487) ; elle garde aussi la date de comptabilisation d'une opération importée,
`posting_date`, `resumed_operation_id` peut y désigner une opération importée (#577), et
`distinct_pairs` y garde les paires d'opérations dites distinctes (#578) ; la version 17 garde ce qu'une
version plus récente a écrit et qu'elle ne comprend pas : `format_min` dans `meta`, la colonne `extra` de
chaque table et la table `extra_rows` (#43) ; un fichier de la version 16 est refusé ; la version 18 garde le
libellé que l'utilisateur donne à une opération importée, `user_label` (#1026) ; la version 19 porte dans l'action
d'un automatisme le libellé de l'utilisateur qu'il donne, `userLabel` (#1052) ; la version 20 garde les étiquettes et le numéro de chèque que
donne la source, `suggested_tags` et `check_number`, la forme « colonnes » d'un profil d'import y porte `tags`, `checkNumber` et
`accountBank`, et la forme « comptes », les comptes que l'utilisateur ignore (#1098).

**Trois nombres** disent quelle version lit quoi (D100). Ils sont dans `packages/core/src/schema.ts`, et
une version qui change le format les change là :

- `FORMAT_VERSION`, la version du format qui s'écrit : elle monte à chaque changement du format ;
- `FORMAT_MIN`, la plus ancienne version du format qui suffit pour lire **et modifier** ce qui est écrit
  sans rien fausser. Ajouter une table, une colonne facultative, un réglage ou un champ JSON facultatif ne la change pas, si
  l'ignorer ne fausse aucun montant. Ajouter une valeur à une énumération, rendre une colonne obligatoire,
  changer un sens la relève ;
- `OLDEST_READ`, la plus ancienne version du format qui se lit sans conversion.

Avant `v1`, un changement du format monte les trois ensemble : aucun format antérieur ne se lit tel quel, et
les formats 19, 18, 17 et 11 se convertissent (D30). À partir de `v1`,
`OLDEST_READ` ne bouge plus.

Le fichier porte le premier, `format_version`, et le sien, `format_min` : le plus grand entre `FORMAT_MIN` de
la version qui l'écrit et ceux des paquets qu'il a reçus. Il ne baisse jamais. À l'ouverture :

- `format_min` au-delà de la version de l'application : refusé, en demandant de mettre à jour l'application ;
- `format_version` égal à 19, à 18, à 17 ou à 11 : converti ;
- `format_version` au-dessous de `OLDEST_READ`, 19, 18, 17 et 11 exceptés : refusé, comme une version antérieure ;
- sinon, le fichier s'ouvre, d'une version plus grande aussi, et s'écrit ensuite dans la version qui l'a ouvert.

### La reprise du format 19

Aucune version numérotée n'a publié le format **19** : seules des versions de développement de la `v0.7` l'écrivent, et des
données ouvertes avec elles y sont (#1098). Un fichier de ce format se reprend comme un fichier au format 17 (ci-dessous),
sans rien perdre ni ajouter : `suggested_tags` et `check_number` sont vides partout, aucun profil d'import ne porte `tags`,
`checkNumber` ni `accountBank`, et aucun compte n'y est ignoré ; un fichier au format 19 qui porte l'un d'eux ne respecte pas
son format, et est refusé en le nommant. Les libellés que donnent ses automatismes restent. Son paquet de synchronisation suit
la même règle que celui du format 17.

### La reprise du format 18

Aucune version numérotée n'a publié le format **18** : seules des versions de développement de la `v0.7` l'écrivent, et des
données ouvertes avec elles y sont (#1052). Un fichier de ce format se reprend comme un fichier au format 17 (ci-dessous),
sans rien perdre ni ajouter : `user_label` garde ce qu'il porte, aucun automatisme n'a de `userLabel`, et ce que le format 20 ajoute est vide ; un fichier au
format 18 qui en porte un ne respecte pas son format, et est refusé en le nommant. Son paquet de synchronisation suit la même règle
que celui du format 17.

### La reprise du format 17

Les `v0.5` et `v0.6` écrivent le format **17**. Un fichier de ce format se vérifie d'abord en entier contre lui, comme
un fichier au format 11 (ci-dessous) ; il se convertit ensuite, et ce qui en sort se vérifie au format décrit ici. Rien ne se
perd ni ne s'ajoute : chaque ligne, effacée ou non, garde son identifiant, son horloge et ses valeurs, `user_label` est
vide partout, aucun automatisme ne porte `userLabel` (#1052), ce que le format 20 ajoute est vide (#1098), et le jeu garde son identité, `dataset_id`. Aucune paire n'entre dans `distinct_pairs`.

L'appareil garde de même son identité, son groupe et ce qu'il sait des autres : deux appareils d'un même groupe,
repris chacun de son côté, se synchronisent ensuite sans nouvelle invitation. D'ici là, un paquet de synchronisation du
format 17 est refusé en le disant, et rien n'est écrit (D30).

Le fichier choisi ne change jamais. L'application convertit ce qu'elle tenait elle-même quand l'utilisateur le demande,
et l'enregistre d'un trait ; sans ce geste, tout reste tel quel, et une copie au format 17 s'enregistre. Une lecture par la
ligne de commande convertit en mémoire, et `remplacer-donnees --par-fichier` écrit un nouveau fichier. Un fichier chiffré
qui porte ce format s'ouvre par chacune de ses serrures, et se convertit de même.

### La reprise du format 11

La `v0.4` écrit le format **11**. Un fichier de ce format se vérifie d'abord
en entier contre lui, tables, colonnes, valeurs et liens : un fichier qui ne le respecte pas est refusé, en
nommant la table, la ligne et la colonne. Il se convertit ensuite, et ce qui en sort se vérifie au format
décrit ici, où aucun automatisme ne porte `userLabel`, et où ce que le format 20 ajoute est vide. Chaque ligne, effacée ou non, garde son identifiant, son horloge et ses valeurs, sauf :

- `tirelires.rollover` : le report, un seul alors, devient une liste d'un report ;
- `operations.suggested_category` : un texte « A / B », où ` / ` n'est qu'une fois entre deux noms, se sépare en
  `suggested_category` et `suggested_subcategory` ; tout autre texte reste entier, et ce qui se montre ne
  change pas ;
- la table `devices` ne se garde pas : la liste des appareils n'est plus dans le fichier (#484). C'est la seule perte.

La conversion ajoute deux choses. Le jeu reçoit une identité, `dataset_id`, neuve : les appareils qui se
synchronisaient sous la `v0.4` se relient de nouveau, par une invitation. Et chaque paire d'opérations importées qui
se ressemblent entre dans `distinct_pairs` : sous la `v0.4`, toutes comptaient, et rien n'y dit lesquelles
seraient la même. Une paire dite distincte se défait dans l'écran Opérations.

Le fichier choisi ne change jamais. L'application convertit ce qu'elle tenait elle-même quand l'utilisateur le
demande, et l'enregistre d'un trait ; une lecture par la ligne de commande convertit en mémoire, et
`remplacer-donnees --par-fichier` écrit un nouveau fichier. Un paquet de synchronisation du format 11 reste refusé.

Quand le format change, la conversion depuis le dernier format publié s'ajoute, et celles qui
existent mènent au nouveau ; aucune ne se retire sans raison (D30).

### Les références des formats publiés

Une **référence** garde, pour un numéro de format, ce qu'une version en a écrit et ce qu'elle en rendait : un projet
inventé (D84) qui porte tout ce que le format a, et les chiffres que la ligne de commande en tirait à une date fixe. Un
test relit chaque référence due avec le code du moment, et rougit au premier écart (D30, C8, #821). Elles sont dans
`packages/core/test/formats-publies/`, une par numéro, et deux versions au même format ont la même :

- `fichier-<n>/`, pour le format du fichier : le fichier en texte SQL (`*.sqlite` ne se versionne pas), l'état de
  l'instance qui le tenait, un paquet et sa clé inventée, les chiffres (`lectures.json`) et la description du format
  (`format.json`) ;
- `budget-<n>/`, pour la version du budget JSON : le budget, les chiffres d'une base vide où il est appliqué, et la
  description de ce qu'il porte ;
- `enveloppe-<n>/`, pour la version du fichier chiffré (`format-fichier-chiffre.md`, #940) : un jeu (`jeu.tirelire`) et un budget
  (`budget.tirelire`), ceux des deux autres références, fermés chacun par un code, une passkey et une clé de jeu inventés, et ces
  trois secrets (`cles.json`), qui dit aussi de quels formats ils sont. Le test les ouvre par chacune des trois serrures, et y
  retrouve les lignes et les chiffres des références en clair. Ce sont les seuls `*.tirelire` qui se versionnent (D84).

`publies.ts` dit, et lui seul, quel format chaque version numérotée a publié — celui du fichier, du budget JSON et, depuis qu'il y
en a une, de l'enveloppe des fichiers chiffrés ; la `v0.5` et les précédentes n'en ont publié aucune —, à partir de laquelle une référence reste due, à
partir de laquelle rien ne se retire, et l'empreinte de chaque fichier publié.

**Quand le format change**, dans la même PR :

1. monter `FORMAT_VERSION`, ou `BUDGET_JSON_VERSION` ; une table, une colonne, une valeur, un champ JSON ou un réglage
   ajouté ou retiré sous le même numéro fait rougir le test. Une table du budget change souvent les deux ;
2. ajouter au projet, dans `projet-invente.mjs`, ce que le format a de nouveau ; le test nomme ce que le fichier ne porte
   pas ;
3. écrire la référence du nouveau numéro, depuis `packages/core` :

   ```sh
   node --experimental-transform-types --no-warnings --import ./bin/resolution-ts.mjs test/formats-publies/ecrire-reference.mjs
   ```

   Tant qu'aucune version n'a publié ce format, elle se réécrit de même ;
4. faire ouvrir au code les fichiers des références dues : un test rougit tant que la conversion manque.

**Quand l'enveloppe des fichiers chiffrés change**, c'est de même : monter `SEALED_FILE_VERSION` (`src/fichier-chiffre.ts`), et
écrire sa référence avec le même outil.

**Quand une version se publie**, la PR qui la prépare ajoute à `publies.ts` sa ligne, version de l'enveloppe (`enveloppe`)
comprise, et, si un de ses formats est nouveau, les
empreintes que l'outil affiche. La référence ne change plus alors d'un seul octet. Une règle de calcul changée exprès ne
réécrit pas les chiffres d'alors : l'écart s'inscrit dans `ecarts.ts`, avec l'issue qui l'a voulu.

**Celles des formats 18 et 19**, que rien n'a publiés, restent aussi, tant que le code reprend ces formats (#1052, #1098) :
`publies.ts` ne les nomme pas, et un test à part relit chacune.

**Celles qui restent** : celle du format du code, et celle de tout format publié depuis la `v0.5`. Avant `v1`, une
référence ne part que si le code cesse d'ouvrir ce format, pour une raison dite dans l'issue qui le décide (D30, #876) :
`publies.ts` l'inscrit alors dans `retirees`, avec la version qui cesse de l'ouvrir, l'issue et la raison. À partir de
`v1`, aucune ne part. Le fichier d'une référence due s'ouvre toujours. Son paquet et son budget JSON se lisent si leur
version est celle du code ; d'une autre, ils peuvent être refusés en le disant avant `v1`, et se lisent à partir de `v1`
(D30).

### Ce qui se garde

Une version plus ancienne garde ce qu'une plus récente a écrit et qu'elle ne comprend pas (D100) : dans le
fichier qu'elle ouvre comme dans un paquet qu'elle reçoit.

- **Dans la colonne `extra`** de la ligne : un objet JSON, nom de colonne → valeur, un texte ou un nombre. Y vont une
  colonne inconnue, et une colonne JSON connue dont un champ est inconnu : `extra` porte alors sa valeur entière,
  telle que reçue, et la colonne ce que cette version en comprend. `extra` est vide quand il n'y a rien à garder. Il
  ne porte jamais `id`, `hlc` ni `extra`.
- **Dans la table `extra_rows`** : une ligne d'une table inconnue ; un réglage inconnu, sous le nom de table
  `settings` ; une clé de `meta` inconnue, sous `meta`. Cette dernière ne voyage pas et n'a pas d'horloge.

Ce rangement est propre au fichier : dans un paquet, une ligne porte sa table et toutes ses colonnes à plat, et
rien n'y dit ce que l'émetteur en comprenait. Les lignes gardées comptent dans ce que l'instance sait, voyagent, et
se comparent dans un conflit comme les autres.

À l'ouverture, ce qui est gardé et dont le nom est devenu connu reprend sa place, sans changer ni l'horloge ni la
valeur de la ligne. Une valeur gardée qui ne passe pas la vérification — hors de sa forme, ou qui désigne une ligne
absente — reste gardée : le fichier s'ouvre, et `verifier-fichier` la nomme, avec sa table, sa ligne et sa colonne.

Modifier une ligne garde son `extra`. Une colonne JSON se modifie champ par champ : les champs inconnus restent, ceux des
éléments de liste conservés compris. Un élément est conservé s'il désigne les mêmes lignes ; parmi plusieurs
qui désignent les mêmes, un élément inchangé se retrouve d'abord lui-même, et les autres se suivent dans l'ordre ; un
élément qui n'en désigne aucune l'est s'il est inchangé.

## Les conventions

Chacune est dite ici une fois ; les tableaux de colonnes n'y renvoient que par le type.

- **Montants** : des entiers en centimes, signés (D89). Sur une opération et sur un flux prévu,
  positif = crédit du compte, négatif = débit. Un solde d'ouverture est dans le même sens : positif
  si le compte ou la tirelire est approvisionné. Un montant n'a jamais de décimale.
- **Dates** : un texte `AAAA-MM-JJ`, un jour qui existe au calendrier (`2026-09-15`), sans heure ni
  fuseau.
- **Horodatages** : un texte `AAAA-MM-JJTHH:MM:SS.mmmZ`, en UTC, tel que l'écrit
  `Date.prototype.toISOString` (`2026-09-15T08:30:00.000Z`). Seule
  `deleted_at` en porte.
- **Booléens** : l'entier `0` ou `1`.
- **Suppression logique** : rien ne disparaît physiquement. Une ligne supprimée reste dans la table,
  sa colonne `deleted_at` posée à l'horodatage de la suppression ; une ligne vivante a `deleted_at`
  vide. Le compte principal ne se supprime pas.
- **L'horloge de chaque ligne** : `hlc` est l'horloge logique hybride de la dernière écriture de la
  ligne, qui porte l'instance qui l'a écrite (D58) — `AAAAAAAAAAAAA:CCCC:instance`, treize chiffres
  de millisecondes, quatre hexadécimaux de compteur, puis l'identifiant de l'instance. Elle décide,
  à la synchronisation, de la ligne la plus récente. **Un fichier fabriqué peut la laisser vide** :
  colonne absente, `NULL` ou texte vide. L'instance qui l'ouvre date alors la ligne, et la ligne
  devient une ligne de cette instance. Une horloge présente qui ne se lit pas fait refuser le fichier.
- **Les deux familles d'identifiants** (D09) : tout ce que l'utilisateur crée porte un UUID v7 ; une
  opération importée d'un relevé porte une clé déterministe, `op_` suivi de 16 hexadécimaux (section
  « La clé d'une opération importée »). La version qui succède à un flux (#676) ou à un besoin (#848)
  a elle aussi un identifiant calculé, `flow_` ou `need_` suivi de 16 hexadécimaux, de la ligne
  remplacée et du jour où elle s'ouvre : deux instances qui corrigent la même ligne pour la même
  période écrivent la même version, et la fusion montre le conflit au lieu de la compter deux fois (D58).
  Un besoin et le jour où sa suite s'ouvre désignent une seule ligne, vivante ou supprimée (#855) :
  réviser reprend la ligne supprimée, et arrêter le besoin à la fin de la période en cours écrit cette
  ligne supprimée, `deleted_at` valant ce jour à minuit UTC.
  **Le fichier admet comme identifiant d'une ligne créée tout
  texte non vide, unique dans sa table** : l'application écrit des UUID v7, mais un fichier fabriqué
  peut en choisir d'autres, comme les identifiants lisibles de l'exemple minimal. Trois identifiants
  de ligne sont imposés : celui du compte principal, `acc-principal`, celui d'une réponse à un
  manque, `reponse:<besoin>:<échéance>`, et celui d'une réponse à une proposition d'ajustement,
  `ajustement:<proposition>:<besoin, tirelire ou période>` ; dans `settings`, la clé est le nom du
  réglage.

## Les tables

Chaque table est décrite par un tableau de ses colonnes, dans l'ordre. Les colonnes du tableau :

- **Type** : le type SQLite de la colonne, `TEXT` ou `INTEGER`.
- **Obligatoire** : `oui` si la colonne ne se laisse jamais vide.
- **Peut manquer** : `oui` si un fichier fabriqué peut ne pas avoir la colonne du tout, ce qui vaut
  vide ; `non` si elle doit y être.
- **Origine** : qui écrit la colonne, dans les mots de D58. **Saisie** : l'utilisateur la renseigne.
  **Importée** : elle vient d'une ligne de relevé. **Établie** : l'application la pose d'elle-même.
- **Valeurs admises** : la liste des valeurs d'une colonne énumérée ou booléenne ; pour une date ou
  un horodatage, sa forme ; pour une colonne JSON, le nom de sa forme, décrite plus bas.
- **Désigne** : pour une référence, la table dont la colonne porte l'identifiant d'une ligne ;
  cette ligne doit être dans le fichier.

### Table `accounts`

Les comptes réels que le budget suit : le compte principal, les comptes d'accueil, les comptes tiers
(glossaire). Le compte principal naît avec toute base ; un fichier fabriqué peut le renseigner. Une
contrainte de la table, `accounts.principal` : le genre `principal` et l'identifiant `acc-principal`
vont ensemble, et la ligne du compte principal n'a pas de `deleted_at`. Une autre,
`accounts.solde_initial` : `opening_balance` et `opening_date` sont vides ensemble ou remplies
ensemble (#535).

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | texte | — | Identifiant du compte. |
| `name` | TEXT | oui | non | saisie | texte | — | Nom du compte. |
| `kind` | TEXT | oui | non | saisie | `principal`, `courant`, `epargne` | — | Nature du compte et rien d'autre (D45). `principal` : le compte par lequel tout transite, un seul ; `epargne` : livret, PEL, assurance-vie, qui héberge des tirelires ; `courant` : tout autre compte courant. |
| `bank` | TEXT | non | oui | saisie | texte | — | La banque. |
| `account_number` | TEXT | non | oui | saisie | texte | — | Numéro de compte ou IBAN, qui sert à attribuer à ce compte les lignes d'un relevé (D18). |
| `opening_balance` | INTEGER | non | oui | saisie | entier | — | Solde initial du compte, au début du jour `opening_date` (glossaire, « Solde initial »), en centimes ; 0 est un solde saisi. Vide, avec `opening_date`, le solde initial n'est pas saisi : chaque opération du compte compte, en partant de zéro, et tant que le compte ne porte aucune opération importée, son solde est inconnu (#535). Le compte principal naît ainsi (D40). |
| `opening_date` | TEXT | non | oui | saisie | date `AAAA-MM-JJ` | — | Date du solde d'ouverture : on peut commencer à suivre un compte ouvert depuis dix ans. Vide avec `opening_balance`, et seulement avec lui. |
| `tracks_settlement` | INTEGER | non | oui | saisie | `0`, `1` | — | Suivre un solde à régler avec le compte principal (D04, D45) : un compte tiers. |
| `settlement_threshold` | INTEGER | non | oui | saisie | entier | — | En dessous de ce montant, en centimes, aucun virement de règlement n'est proposé. |
| `settlement_direction` | TEXT | non | oui | saisie | `both`, `toThird`, `fromThird` | — | Sens autorisé des virements de règlement : dans les deux sens, vers le compte tiers, ou depuis lui. |
| `active_from` | TEXT | non | oui | saisie | date `AAAA-MM-JJ` | — | Ouverture réelle du compte (D56), distincte de `opening_date`. |
| `active_to` | TEXT | non | oui | saisie | date `AAAA-MM-JJ` | — | Clôture réelle du compte (D56) : clore n'est pas supprimer, le compte garde ses opérations. |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `tirelires`

Les tirelires : chacune est une somme réservée à un usage précis, avec son propre solde, répartie sur
un ou plusieurs comptes réels (glossaire). Les besoins qui la font vivre sont dans `needs`.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | texte | — | Identifiant de la tirelire. |
| `name` | TEXT | oui | non | saisie | texte | — | Nom de la tirelire. |
| `placement` | TEXT | oui | non | saisie | JSON, forme « placement » | — | Où l'argent de la tirelire devrait dormir (D20, D38) : une répartition entre comptes. Une liste vide ne produit aucun écart. |
| `opening_balances` | TEXT | oui | non | saisie | JSON, forme « solde initial » | — | Solde initial de la tirelire, au début du jour `opening_date` (glossaire, « Solde initial »), par compte (D19) : chaque montant est une composante sur son compte. Le solde initial est leur somme ; une liste vide est un solde initial nul. |
| `opening_date` | TEXT | oui | non | saisie | date `AAAA-MM-JJ` | — | Date du solde d'ouverture. |
| `rollover` | TEXT | non | oui | saisie | JSON, forme « report » | — | Sort de l'excédent en fin de période (D05, D29). Absent, le report est illimité. |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `needs`

Les besoins qu'une tirelire porte (D28) : ce qu'elle doit financer, et à quel rythme. Une tirelire
en porte plusieurs, et un seul matelas en vigueur à la fois (D98) : l'application le refuse à la
déclaration, mais ni la table ni l'ouverture ne le vérifient, et deux instances qui en déclarent un
chacune avant de se synchroniser gardent les deux. Une contrainte de la table,
`needs.buffer` : un matelas a un `amount` positif, une `periodicity` de douze mois (`interval` 12,
`unit` `month`), et un `monthly_amount` vide ou nul.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | texte | — | Identifiant du besoin. |
| `tirelire_id` | TEXT | oui | non | saisie | texte | `tirelires` | La tirelire qui porte le besoin. |
| `kind` | TEXT | oui | non | saisie | `recurring`, `dueDate`, `goal`, `payout`, `buffer` | — | `recurring` : un montant par période ; `dueDate` : un montant pour chaque échéance du rythme ; `goal` : une mensualité jusqu'à une cible facultative ; `payout` : une tirelire à l'envers, qui verse une dotation au budget (D48) ; `buffer` : un matelas, de quoi absorber les aléas des charges de la tirelire (D98). |
| `name` | TEXT | non | oui | saisie | texte | — | Libellé du besoin (« Taxe foncière ») ; sans lui, le nom de la tirelire, ou « Matelas » pour un matelas. |
| `amount` | INTEGER | non | oui | saisie | entier | — | En centimes. `recurring` : le montant par période ; `dueDate` : le montant de l'échéance ; `goal` : la cible, facultative ; `payout` : le montant versé pour la périodicité ; `buffer` : le montant pour l'année, positif, qui est aussi le plafond. |
| `periodicity` | TEXT | non | oui | saisie | JSON, forme « rythme » | — | `recurring` : 1 (mensuel) ou 12 (annuel) avec ancrage ; `dueDate` : l'échéance (intervalle et ancrage) (D47) ; `buffer` : douze mois. |
| `monthly_amount` | INTEGER | non | oui | saisie | entier | — | `goal` : la mensualité, en centimes ; `buffer` : vide, la part est le douzième du montant ; `0`, la part est arrêtée. |
| `priority` | INTEGER | oui | non | saisie | entier | — | Ordre de financement : le plus petit est servi en premier. |
| `active_from` | TEXT | non | oui | saisie | date `AAAA-MM-JJ` | — | Premier jour de validité du besoin (D50), bornes incluses. |
| `active_to` | TEXT | non | oui | saisie | date `AAAA-MM-JJ` | — | Dernier jour de validité du besoin (D50). |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `categories`

Les catégories qui classent les sous-opérations, en arbre.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | texte | — | Identifiant de la catégorie. |
| `name` | TEXT | oui | non | saisie | texte | — | Nom de la catégorie. |
| `parent_id` | TEXT | non | oui | saisie | texte | `categories` | La catégorie qui la contient ; vide pour une catégorie de premier niveau. Une catégorie n'est pas son propre ancêtre. |
| `tirelire_id` | TEXT | non | oui | saisie | texte | `tirelires` | Tirelire par défaut de la catégorie (D32). |
| `nature` | TEXT | oui | non | saisie | `expense`, `income` | — | Dépense ou revenu. |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `planned_flows`

Les flux prévus (glossaire) : des opérations attendues — salaire, charge fixe, échéance de provision,
virement interne —, décrites par un montant, un rythme et une sélection qui reconnaît l'opération
bancaire qui réalise chaque occurrence (D12, D24), et une action, celle d'un automatisme, qui la
classe (D24). Un flux de virement du compte principal vers un compte d'accueil est un ordre
permanent (D57, D60). Une contrainte de la table, `planned_flows.action` : l'état de l'action vaut
`reconcile` ou `lock`, jamais `none` ni `unlock`, et l'action ne porte pas `oneOff` (D22, D23). Une autre,
`planned_flows.buffer` : `buffer_tirelire_id` n'est posé que sur un flux de genre `fixedCharge` (D98).

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | texte | — | Identifiant du flux. |
| `name` | TEXT | oui | non | saisie | texte | — | Nom du flux. |
| `kind` | TEXT | oui | non | saisie | `income`, `fixedCharge`, `dueDate`, `transfer` | — | `income` : un revenu attendu ; `fixedCharge` : un prélèvement ou virement fixe, non couvert par une tirelire ; `dueDate` : une échéance payée depuis une tirelire ; `transfer` : un virement interne attendu entre deux comptes suivis. |
| `amount` | INTEGER | oui | non | saisie | entier | — | Montant signé, en centimes : positif = crédit sur `account_id`, négatif = débit. Sur un ordre permanent, ce qu'il exécute chez la banque. |
| `account_id` | TEXT | oui | non | saisie | texte | `accounts` | Le compte du flux. |
| `counterpart_account_id` | TEXT | non | oui | saisie | texte | `accounts` | `transfer` : le compte de contrepartie. |
| `periodicity` | TEXT | oui | non | saisie | JSON, forme « rythme d'un flux » | — | Le rythme des occurrences (D47). |
| `date_window_days` | INTEGER | oui | non | saisie | entier | — | Fenêtre de ses occurrences, en jours autour de la date attendue (D12). |
| `amount_tolerance` | TEXT | non | oui | saisie | JSON, forme « tolérance » | — | Tolérance sur le montant de l'opération qui réalise une occurrence. |
| `label_pattern` | TEXT | non | oui | saisie | texte | — | Motif de libellé, une expression régulière insensible à la casse ; sans lui, aucun libellé n'est reconnu. |
| `variable` | INTEGER | non | oui | saisie | `0`, `1` | — | Montant variable : tolérance large, son occurrence n'est jamais rapprochée sans confirmation (D12). |
| `active_from` | TEXT | non | oui | saisie | date `AAAA-MM-JJ` | — | Premier jour de validité du flux. |
| `active_to` | TEXT | non | oui | saisie | date `AAAA-MM-JJ` | — | Dernier jour de validité du flux. |
| `action` | TEXT | non | oui | saisie | JSON, forme « action » | — | Ce que le flux fait de l'opération qui rapproche une occurrence (D24) : sa catégorie, sa tirelire — celle qu'une échéance vide —, sa ventilation, son état. |
| `kept` | TEXT | non | oui | saisie | JSON, forme « garde » | — | Sur un ordre permanent gardé tel quel (#205, D20) : ce que le budget demandait au geste. Absent : l'écart de l'ordre est à faire. |
| `buffer_tirelire_id` | TEXT | non | oui | saisie | texte | `tirelires` | La tirelire dont le matelas couvre cette charge fixe (D98) : son montant prévu reste payé par le budget, et ce qui le dépasse se prend sur la tirelire quand une opération rapproche l'occurrence. |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `operations`

Les opérations : un montant, une date, un compte. Une ligne de relevé importée, ou une saisie à la
main, passée ou future. Les opérations prévues, produites par les flux, ne sont jamais enregistrées
(glossaire). Les colonnes d'une opération sont importées, saisies ou établies (D58) ; le libellé
normalisé ne se stocke pas, il se recalcule à la lecture. Une contrainte de la table,
`operations.reprise` : `planned_flow_id` et `planned_date` vont ensemble, et une opération en
rapproche au plus une autre (D88). Une autre, `operations.libelle` : `user_label` est vide, ou c'est un texte d'au moins
un caractère, sans espace en tête ni en fin, sans retour à la ligne ni tabulation, différent de `label`, sur une
opération dont `origin` vaut `imported` ; « pas de libellé de l'utilisateur » ne s'écrit donc que par la colonne vide
(#1026). Une troisième, `operations.source` : `suggested_tags` et `check_number` sont vides sur une saisie, et
`check_number` n'est jamais un texte vide (#1098). Les colonnes d'une opération saisie à la main sont toutes saisies.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | texte | — | Identifiant de l'opération : la clé `op_…` d'une opération importée, un UUID v7 d'une saisie. |
| `account_id` | TEXT | oui | non | importée ou saisie | texte | `accounts` | Le compte de l'opération. |
| `origin` | TEXT | oui | non | établie | `imported`, `manual` | — | Comment la ligne est née ; elle ne se lit pas dans la forme de l'identifiant (D58). |
| `date` | TEXT | oui | non | importée ou saisie | date `AAAA-MM-JJ` | — | Date de l'opération. |
| `posting_date` | TEXT | non | oui | importée | date `AAAA-MM-JJ` | — | Date de comptabilisation que donne le relevé, quand elle diffère de `date` (#577). |
| `label` | TEXT | oui | non | importée ou saisie | texte | — | Libellé de l'opération, tel que la source le donne. |
| `user_label` | TEXT | non | oui | saisie | texte | — | Le libellé que l'utilisateur donne à une opération importée, à la main ou par un automatisme (#1052), à côté de celui de la source (`label`), qui ne change pas. Vide : l'opération se nomme par `label`. |
| `details` | TEXT | non | oui | importée ou saisie | texte | — | Libellé complet fourni par la banque, quand il diffère du libellé. |
| `amount` | INTEGER | oui | non | importée ou saisie | entier | — | Montant signé, en centimes : négatif = débit du compte. |
| `state` | TEXT | oui | non | établie | `untreated`, `reconciled`, `locked` | — | État de traitement (D22) : `untreated`, qu'aucun automatisme n'a vue ; `reconciled`, classée par un automatisme, reclassée à chaque passage ; `locked`, de la vérité, qu'aucun automatisme ne réécrit. |
| `one_off` | INTEGER | non | oui | saisie | `0`, `1` | — | Dépense exceptionnelle : comptée dans les soldes, exclue des moyennes du bilan. |
| `suggested_category` | TEXT | non | oui | importée ou saisie | texte | — | La catégorie que propose la source (banque, Linxo), à confirmer ; seule, sans sa sous-catégorie. |
| `suggested_subcategory` | TEXT | non | oui | importée ou saisie | texte | — | La sous-catégorie que propose la source, à confirmer. |
| `suggested_tags` | TEXT | non | oui | importée | JSON, forme « étiquettes » | — | Les étiquettes que donne la source, telles que lues, sur une opération importée (#1098). Elles se montrent, et rien d'autre ne les lit. |
| `check_number` | TEXT | non | oui | importée | texte | — | Le numéro de chèque que donne la source, tel que lu, zéros de tête compris, sur une opération importée (#1098). Il se montre, et rien d'autre ne le lit. |
| `planned_flow_id` | TEXT | non | oui | établie | texte | `planned_flows` | L'opération prévue rapprochée (D88), désignée par son flux… |
| `planned_date` | TEXT | non | oui | établie | date `AAAA-MM-JJ` | — | … et par sa date. |
| `resumed_operation_id` | TEXT | non | oui | établie | texte | `operations` | La saisie rapprochée (D88), qui annonçait le même mouvement, ou, sur une opération importée, l'opération importée d'une autre source qui est la même (#577). Elle ne compte plus. |
| `transfer_account_id` | TEXT | non | oui | établie | texte | `accounts` | Virement interne : le compte de contrepartie. |
| `transfer_operation_id` | TEXT | non | oui | établie | texte | `operations` | Virement interne : l'opération de contrepartie. |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

Pour une opération importée, un fichier fabriqué écrit `origin` `imported`, `state` `untreated` et
l'identifiant que calcule la section « La clé d'une opération importée ».

### Table `sub_operations`

Les sous-opérations (glossaire, D88) : les parts d'une opération, sur autant de niveaux qu'on veut.
Elles la ventilent entre tirelires et catégories, ou la divisent dans le temps (lissage). Une
sous-opération est saisie par l'utilisateur ou établie à sa place par un automatisme ; le fichier ne
les distingue pas. Ce qu'une sous-opération ne porte pas — catégorie, tirelire, renflouement —, elle
le prend du niveau qui la contient. Une opération sans aucune sous-opération vaut une sous-opération
variable sans classement.

Un virement interne dont les deux lignes sont dans le fichier, l'une désignant l'autre
(`transfer_operation_id`, posé d'un côté ou des deux), n'a qu'une répartition entre les tirelires (D19,
#857) : les parts d'une seule de ses deux lignes, qui valent pour les deux comptes, à la date de cette ligne ; les
tirelires que porte l'autre ne se lisent pas, ses catégories si. Quand les deux portent des tirelires, l'application lit
celles de la ligne verrouillée (`state` = `locked`), puis de celle qui rapproche une occurrence ou une
saisie, puis de toute autre ; à rang égal, celles du débit. Un fichier fabriqué les pose sur une seule.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | texte | — | Identifiant de la sous-opération : la clé `part_…` d'une part que l'application établit (section « L'identité d'une part établie »), un UUID v7 d'une part que l'utilisateur saisit ou décide. |
| `operation_id` | TEXT | oui | non | saisie ou établie | texte | `operations` | L'opération dont elle fait partie, à tout niveau. |
| `parent_id` | TEXT | non | oui | saisie ou établie | texte | `sub_operations` | La sous-opération qui la contient, de la même opération ; vide, c'est l'opération elle-même. |
| `category_id` | TEXT | non | oui | saisie ou établie | texte | `categories` | La catégorie de la part. |
| `tirelire_id` | TEXT | non | oui | saisie ou établie | texte | `tirelires` | La tirelire de la part. |
| `share` | TEXT | oui | non | saisie ou établie | JSON, forme « part » | — | La part, dans le niveau qui la contient (D27). |
| `replenishment` | TEXT | non | oui | saisie | `internal`, `external` | — | La sous-opération renfloue la tirelire (D49) : `internal`, l'argent était déjà chez le foyer ; `external`, un cadeau, un remboursement, une vente. |
| `date` | TEXT | non | oui | établie | date `AAAA-MM-JJ` | — | Date propre d'une part de lissage (D88) : elle compte à cette date dans la tirelire et la catégorie, alors que le compte réel bouge à la date de l'opération. |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `shortfall_answers`

Les réponses de l'utilisateur au manque d'une échéance (glossaire, D88) : une par échéance, qui garde
soit le lissage retenu, soit le refus. Une contrainte de la table, `shortfall_answers.id` :
l'identifiant d'une réponse est `reponse:<besoin>:<échéance>`, avec l'identifiant du besoin et la date
de l'échéance, si bien que deux instances qui répondent à la même échéance écrivent la même ligne.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | `reponse:<besoin>:<échéance>` | — | Identifiant de la réponse. |
| `need_id` | TEXT | oui | non | établie | texte | `needs` | Le besoin dont l'échéance manque. |
| `due_date` | TEXT | oui | non | établie | date `AAAA-MM-JJ` | — | Date de l'échéance à laquelle la réponse répond. |
| `operation_id` | TEXT | non | oui | établie | texte | `operations` | La saisie du lissage retenu ; vide pour un refus. |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `adjustment_answers`

Les réponses de l'utilisateur aux propositions d'ajustement que le réel tire du budget (glossaire,
D96) : une par proposition et par ce qu'elle concerne — le besoin pour la provision à sa cible
(`provisionAtTarget`), l'objectif atteint (`goalReached`), le versement (`payoutAdjustment`), l'échéance
payée à un autre montant (`dueDateAdjustment`), le matelas plein (`bufferFull`) et le matelas entamé
(`bufferSpent`) ; la tirelire pour le déficit (`deficitCatchUp`), le besoin
récurrent que les dépenses contredisent (`recurringAdjustment`) et le placement que l'argent ne suit pas
(`placementAdjustment`) ; la période lue pour la marge sous le coussin (`cushionCut`). Pour
`recurringAdjustment`, `dueDateAdjustment` et `placementAdjustment`, seul un refus s'enregistre : les accepter
corrige le budget, sans réponse, et une réponse `accepted` y serait sans effet. Pour `placementAdjustment`,
`refused` ne dit pas un refus (#930) : l'utilisateur a répondu à la question « à quoi sert cet argent ? » —
« je vais les virer », ou « à autre chose », qui écrit en plus une saisie sans la désigner ici —, et la question
ne se repose pas tant que la réponse date du premier jour de la période précédente ou d'après. Une contrainte de la table,
`adjustment_answers.id` : l'identifiant d'une réponse est `ajustement:<proposition>:<sujet>`, où le sujet est
`tirelire_id` pour `deficitCatchUp`, `recurringAdjustment` et `placementAdjustment`, `period_start` pour
`cushionCut`, et `need_id` pour les autres, si bien que deux instances qui répondent à la même
proposition écrivent la même ligne. Un fichier sans cette table s'ouvre sans réponse à une
proposition d'ajustement.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | `ajustement:<proposition>:<sujet>` | — | Identifiant de la réponse. |
| `kind` | TEXT | oui | non | établie | `provisionAtTarget`, `goalReached`, `payoutAdjustment`, `deficitCatchUp`, `cushionCut`, `recurringAdjustment`, `dueDateAdjustment`, `placementAdjustment`, `bufferFull`, `bufferSpent` | — | La proposition à laquelle elle répond. |
| `need_id` | TEXT | non | oui | établie | texte | `needs` | Le besoin concerné ; pour un déficit, le besoin qui le porte, s'il y en a un. |
| `tirelire_id` | TEXT | non | oui | établie | texte | `tirelires` | La tirelire en déficit, ou celle dont le réel contredit la dotation ou le placement. |
| `period_start` | TEXT | non | oui | établie | date `AAAA-MM-JJ` | — | Le premier jour de la période lue, pour la marge sous le coussin. |
| `response` | TEXT | oui | non | saisie | `accepted`, `refused` | — | Acceptée ou refusée ; pour `placementAdjustment`, `refused` dit que la question a sa réponse, sans changement de placement. |
| `magnitude` | INTEGER | oui | non | établie | entier | — | L'ampleur de la proposition au geste, en centimes : la proposition revient quand la sienne la dépasse, sans le signe, de plus que le pas d'arrondi des ordres, ou change de signe. Signée pour `recurringAdjustment`, la dotation proposée moins celle du budget, et pour `dueDateAdjustment`, le montant payé moins le montant déclaré : négative pour une baisse. Pour `placementAdjustment`, l'écart de placement, positif. |
| `date` | TEXT | oui | non | établie | date `AAAA-MM-JJ` | — | La date de lecture au geste. |
| `operation_id` | TEXT | non | oui | établie | texte | `operations` | La saisie d'une acceptation écrite comme un lissage ; vide pour un refus ou une acceptation écrite comme une nouvelle version d'un besoin. |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `distinct_pairs`

Les paires d'opérations importées que l'utilisateur a dites distinctes (glossaire, « Réponse » ; D88,
#578), que l'import sait l'être, ou que la reprise d'un fichier au format 11 a dites telles (#818) : deux opérations qui se ressemblent et ne sont pas la même, chacune des lignes
d'un même mouvement ayant sa paire. Aucune ne se propose plus au
rapprochement de l'autre. Deux contraintes de la table : `distinct_pairs.ordre`, l'identifiant de la
première opération vient avant celui de la seconde dans l'ordre du texte, si bien qu'une opération ne fait
pas une paire avec elle-même ; `distinct_pairs.id`, l'identifiant d'une paire est
`distinctes:<première>:<seconde>`, si bien que deux instances qui répondent à la même paire écrivent la
même ligne. Un fichier sans cette table s'ouvre sans paire distincte.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | `distinctes:<première>:<seconde>` | — | Identifiant de la paire. |
| `first_operation_id` | TEXT | oui | non | établie | texte | `operations` | La première des deux opérations, dans l'ordre du texte de leurs identifiants. |
| `second_operation_id` | TEXT | oui | non | établie | texte | `operations` | La seconde. |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique : la paire n'est plus dite distincte. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `automations`

Les automatismes de classement (glossaire, D23) : une sélection et une action, appliquées sans geste
aux opérations que la sélection retient. Les flux prévus, qui sont aussi des automatismes, sont dans
`planned_flows`.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | texte | — | Identifiant de l'automatisme. |
| `name` | TEXT | non | oui | saisie | texte | — | Nom de l'automatisme. |
| `selection` | TEXT | oui | non | saisie | JSON, forme « sélection » | — | Les opérations qu'il retient : tous les critères renseignés doivent être remplis (D23, D36). |
| `action` | TEXT | oui | non | saisie | JSON, forme « action » | — | Ce qu'il fait des opérations retenues (D23). |
| `rank` | TEXT | oui | non | saisie | texte | — | Clé de rang triable (D31) : les automatismes s'appliquent de la clé la plus petite à la plus grande dans l'ordre lexicographique, l'identifiant départageant les égalités ; la plus grande, en tête de liste, au rang 1, écrit en dernier et l'emporte. |
| `valid_from` | TEXT | non | oui | saisie | date `AAAA-MM-JJ` | — | Premier jour des opérations que l'automatisme peut retenir. |
| `valid_to` | TEXT | non | oui | saisie | date `AAAA-MM-JJ` | — | Dernier jour des opérations que l'automatisme peut retenir : archivé, il ne sélectionne plus rien après. |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `import_profiles`

Les profils d'import : comment lire un relevé CSV d'une source — l'encodage, le séparateur, les
colonnes, le format des dates (`docs/formats-import.md` décrit les relevés).

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | texte | — | Identifiant du profil. |
| `name` | TEXT | oui | non | saisie | texte | — | Nom du profil. |
| `source` | TEXT | oui | non | saisie | `bank`, `linxo`, `other` | — | La source du relevé, pour la date de bascule et les doublons entre sources. |
| `encoding` | TEXT | oui | non | saisie | `auto`, `utf-8`, `windows-1252` | — | L'encodage du relevé. |
| `delimiter` | TEXT | oui | non | saisie | `auto`, `;`, `,`, `<tabulation>`, `\|` | — | Le séparateur du relevé ; `<tabulation>` est le caractère tabulation. |
| `header_row` | INTEGER | oui | non | saisie | entier | — | Indice, à partir de 0, de la ligne d'en-tête ; les lignes avant sont ignorées. |
| `columns` | TEXT | oui | non | saisie | JSON, forme « colonnes » | — | Quelle colonne du relevé porte quoi. |
| `date_format` | TEXT | oui | non | saisie | `DMY`, `YMD`, `MDY` | — | L'ordre jour, mois, année des dates du relevé. |
| `debit_positive` | INTEGER | non | oui | saisie | `0`, `1` | — | Quand débit et crédit sont en colonnes séparées : le débit est-il exprimé en positif ? |
| `account_map` | TEXT | oui | non | saisie | JSON, forme « comptes » | — | Valeur de la colonne compte du relevé → compte de Tirelire, ou vide si l'utilisateur l'ignore. |
| `account_id` | TEXT | non | oui | saisie | texte | `accounts` | Le compte cible quand le relevé n'a pas de colonne compte. |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `report_templates`

Les modèles de rapport de l'utilisateur (glossaire, « Modèle de rapport » ; D101), une ligne par modèle. Ceux que
l'application fournit n'y sont pas. Une ligne est d'une sorte ou de l'autre, ce que tient la contrainte
`report_templates.sorte` : elle porte `follows`, et le modèle est lié, ou `blocks`, et il est personnel —
jamais les deux, ni aucun ; `description` ne va qu'avec `blocks`.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `id` | TEXT | oui | non | établie | texte | — | Identifiant du modèle. |
| `name` | TEXT | oui | non | saisie | texte | — | Son nom. |
| `follows` | TEXT | non | oui | établie | texte | — | Modèle lié : l'identifiant du modèle de l'application qu'il suit, comme `general`. Il ne désigne pas une ligne du fichier et ne se vérifie pas : si l'application ne fournit pas ce modèle, le rapport le dit. |
| `description` | TEXT | non | oui | saisie | texte | — | Modèle personnel : la phrase qui dit à quoi il répond. |
| `blocks` | TEXT | non | oui | saisie | JSON, forme « blocs » | — | Modèle personnel : ses blocs, dans l'ordre. |
| `scope` | TEXT | non | oui | saisie | JSON, forme « périmètre » | — | Ce que le rapport lit ; vide, tout le projet. |
| `deleted_at` | TEXT | non | oui | établie | horodatage `AAAA-MM-JJTHH:MM:SS.mmmZ` | — | Suppression logique. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `settings`

Les réglages du foyer, une ligne par clé (section « Les réglages »). Elle se synchronise, comme les
tables du format. Sa colonne `hlc` suit la même convention.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `key` | TEXT | oui | non | saisie | la clé d'un réglage | — | Le nom du réglage ; unique dans la table. |
| `value` | TEXT | non | oui | saisie | JSON | — | La valeur du réglage, en JSON (`28`). Vide, le réglage prend sa valeur par défaut. |
| `extra` | TEXT | non | oui | établie | JSON | — | Ce que la ligne a d'une version plus récente (« Ce qui se garde ») ; un fichier fabriqué ne la remplit pas. |
| `hlc` | TEXT | non | oui | établie | horloge | — | L'horloge de la ligne. |

### Table `extra_rows`

Les lignes venues d'une version plus récente que cette version ne comprend pas (« Ce qui se garde »). Un fichier fabriqué
n'en a pas besoin : la table peut manquer. Sa clé est le couple `table`, `id`.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `table` | TEXT | oui | non | établie | texte | — | La table d'où vient la ligne ; `settings` pour un réglage, `meta` pour une clé de `meta`. |
| `id` | TEXT | oui | non | établie | texte | — | L'identifiant de la ligne ; la clé, pour un réglage ou une clé de `meta`. |
| `data` | TEXT | oui | non | établie | JSON | — | Ses colonnes, un objet nom → valeur ; `{"value": …}` pour un réglage ou une clé de `meta`. |
| `hlc` | TEXT | oui | non | établie | horloge | — | L'horloge de la ligne ; un texte vide pour une clé de `meta`. |

### Table `meta`

Le marqueur, les deux versions du format et l'identité du jeu de données. Elle ne se synchronise pas et ne
porte que les quatre clés ci-dessous. Elle ne peut pas manquer : sans elle, le fichier n'est pas reconnu comme un fichier
Tirelire. Ses deux colonnes, `key` et `value`, doivent y être : une table `meta` à laquelle l'une manque
fait refuser le fichier, la colonne nommée.

| Colonne | Type | Obligatoire | Peut manquer | Origine | Valeurs admises | Désigne | Sens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `key` | TEXT | oui | non | établie | `format`, `format_version`, `format_min`, `dataset_id` | — | Le nom de la clé ; unique dans la table. |
| `value` | TEXT | non | non | établie | texte | — | Sa valeur : sans celle de `format` ou de `format_version`, le fichier n'est pas reconnu ; sans `format_min`, c'est `format_version` qui vaut ; sans celle de `dataset_id`, l'ouverture la complète. |

| Clé de `meta` | Valeur | Sens |
| --- | --- | --- |
| `format` | `tirelire` | Le marqueur : ce qui distingue un dépôt Tirelire de toute autre base. |
| `format_version` | `20` | La version du format que ce document décrit, écrite comme le texte `20`. |
| `format_min` | `20` | La plus ancienne version qui peut lire et modifier ce fichier, un entier écrit en texte ; absente, `format_version`. Un fichier fabriqué peut l'omettre. |
| `dataset_id` | un UUID v4 en minuscules, comme `3f2b8c1e-7a4d-4e6b-9c05-1d2e3f4a5b6c` | L'identité du jeu de données (glossaire, D100), tirée à sa création et gardée par toutes ses copies. |

**Un fichier fabriqué peut omettre `dataset_id`** : clé absente, `NULL` ou texte vide. L'ouverture la
tire alors, et le fichier la garde ensuite. Ouvert ainsi sur deux appareils, il y devient deux jeux de
données, qui ne se synchronisent pas : ouvrez-le sur un seul, puis reliez un autre appareil vide à
celui-ci. Une identité présente d'une autre forme fait refuser le fichier.

## Les formes JSON

Une colonne JSON se lit comme un objet, une liste ou une table. Une forme n'admet aucun champ qui ne
soit pas listé. Dans les tableaux, `[]` désigne chaque élément d'une liste et `{}` la valeur associée
à chaque clé d'une table ; « Seulement si » dit quand un champ n'existe que pour une valeur du champ
qui choisit la forme. Chaque forme est suivie d'exemples que l'application accepte dans sa colonne.
Les identifiants qu'une forme porte désignent une ligne présente du fichier, comme une colonne.

### Forme « part »

La part d'une sous-opération dans le niveau qui la contient, ou d'un compte dans un placement (D27,
D38) : un montant fixe, un pourcentage du montant du niveau, ou la part variable, le reste, jamais
négatif. Une seule part variable par ventilation, et par placement. Colonne : `sub_operations.share`,
et le champ `share` des formes « placement » et « action ».

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `kind` | oui | `fixed`, `percent` ou `variable` | — | — |
| `amount` | oui | montant entier en centimes, dans le signe de l'opération | — | `kind = fixed` |
| `pct` | oui | nombre : 50 est la moitié | — | `kind = percent` |

```json
{ "kind": "fixed", "amount": 12000 }
```

```json
{ "kind": "percent", "pct": 25 }
```

```json
{ "kind": "variable" }
```

### Forme « placement »

Le placement d'une tirelire : une composante par compte. Colonne : `tirelires.placement`.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `[].accountId` | oui | identifiant d'un compte | `accounts` | — |
| `[].share` | oui | forme « part » : la part du solde de la tirelire qui devrait se trouver sur ce compte | — | — |

```json
[{ "accountId": "acc-livret", "share": { "kind": "variable" } }]
```

```json
[
  { "accountId": "acc-livret", "share": { "kind": "fixed", "amount": 50000 } },
  { "accountId": "acc-principal", "share": { "kind": "variable" } }
]
```

### Forme « solde initial »

Le solde initial d'une tirelire, par compte (D19, #483) : au plus un élément par compte, chacun un
montant non nul. Colonne : `tirelires.opening_balances`.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `[].accountId` | oui | identifiant d'un compte, au plus une fois dans la liste | `accounts` | — |
| `[].amount` | oui | montant entier non nul en centimes : ce qui est déjà de côté sur ce compte | — | — |

```json
[]
```

```json
[
  { "accountId": "acc-livret", "amount": 40000 },
  { "accountId": "acc-principal", "amount": 5000 }
]
```

### Forme « report »

Ce que devient l'excédent d'une tirelire en fin de période (D29). Une liste, jamais vide, d'éléments.
Le premier vaut depuis l'ouverture de la tirelire, et ne porte pas de date ; chacun des suivants porte
la sienne, `from`, en ordre strictement croissant. Le report d'une période est le dernier dont la date
est au plus tard son premier jour. Colonne : `tirelires.rollover`.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `[].mode` | oui | `none`, `unlimited` ou `capped` | — | — |
| `[].months` | oui | nombre entier de mois, au moins 0 | — | `mode = capped` |
| `[].from` | non | date `AAAA-MM-JJ`, le jour d'où ce report vaut ; absente du premier élément, présente dans chacun des suivants | — | `mode = none` |
| `[].from` | non | date `AAAA-MM-JJ`, le jour d'où ce report vaut ; absente du premier élément, présente dans chacun des suivants | — | `mode = unlimited` |
| `[].from` | non | date `AAAA-MM-JJ`, le jour d'où ce report vaut ; absente du premier élément, présente dans chacun des suivants | — | `mode = capped` |

```json
[{ "mode": "none" }]
```

```json
[{ "mode": "unlimited" }, { "from": "2026-07-01", "mode": "capped", "months": 3 }]
```

### Forme « rythme »

Un rythme (D47) : tous les `interval` `unit`, à partir de la date d'ancrage. Colonne :
`needs.periodicity`.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `interval` | oui | nombre entier d'au moins 1 : le nombre d'unités entre deux occurrences | — | — |
| `unit` | oui | `day`, `week`, `month` ou `year` | — | — |
| `anchorDate` | oui | date `AAAA-MM-JJ` d'une occurrence | — | — |

```json
{ "interval": 1, "unit": "month", "anchorDate": "2026-10-05" }
```

### Forme « rythme d'un flux »

Le rythme d'un flux prévu (D47) : comme la forme « rythme », et, pour un flux mensuel qui ne tombe pas
tous les mois, les mois qui portent une occurrence. Colonne : `planned_flows.periodicity`.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `interval` | oui | nombre entier d'au moins 1 : le nombre d'unités entre deux occurrences | — | — |
| `unit` | oui | `day`, `week`, `month` ou `year` | — | — |
| `anchorDate` | oui | date `AAAA-MM-JJ` de référence du rythme, qui fixe ses dates ; une occurrence, sauf si `months` ne porte pas son mois | — | — |
| `months` | non | liste de 1 à 11 mois, des entiers de 1 à 12, distincts, en ordre croissant : les mois qui portent une occurrence ; absente, tous les mois | — | un rythme mensuel d'intervalle 1 |

Tous les mois s'écrivent sans `months` : une liste vide ou de douze mois est refusée, comme une liste sur
un rythme d'une autre unité ou d'un autre intervalle.

```json
{ "interval": 1, "unit": "month", "anchorDate": "2026-10-05" }
```

```json
{ "interval": 1, "unit": "month", "anchorDate": "2026-10-05", "months": [1, 2, 3, 4, 5, 6, 7, 10, 11, 12] }
```

### Forme « tolérance »

La tolérance sur le montant d'un flux : un écart absolu, un écart en pourcentage, ou les deux.
Colonne : `planned_flows.amount_tolerance`.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `abs` | non | montant entier en centimes | — | — |
| `pct` | non | nombre : 5 est cinq pour cent | — | — |

```json
{ "abs": 500, "pct": 5 }
```

### Forme « sélection »

Les opérations qu'un automatisme retient : tous les critères renseignés doivent être remplis.
Colonne : `automations.selection`. L'objet vide retient toute opération.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `labelPattern` | non | texte : une expression régulière, insensible à la casse | — | — |
| `accountId` | non | identifiant d'un compte | `accounts` | — |
| `amountMin` | non | montant entier en centimes, dans le signe de l'opération | — | — |
| `amountMax` | non | montant entier en centimes, dans le signe de l'opération | — | — |
| `dateFrom` | non | date `AAAA-MM-JJ` | — | — |
| `dateTo` | non | date `AAAA-MM-JJ` | — | — |

```json
{ "labelPattern": "CARREFOUR", "accountId": "acc-principal", "amountMax": -1 }
```

Une recherche floue (D36) s'écrit dans `labelPattern` comme une expression régulière : `^`, puis, pour chaque mot du texte, une assertion `(?=…)` qui le trouve dans le libellé — n'importe où, ou au début d'un mot pour un mot d'un ou deux caractères —, chaque lettre qui peut porter un accent devenant la liste de ses formes, celle qui a été tapée en tête ; plusieurs textes, l'un ou l'autre, se réunissent par `(?:…|…)`. L'application qui retrouve exactement cette forme la relit comme le texte tapé ; toute autre expression est une recherche exacte.

### Forme « garde »

Le choix de garder un ordre permanent tel quel (#205, D20) : ce que le budget demandait au moment du
geste. Colonne : `planned_flows.kept`.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `amount` | oui | montant entier en centimes : le montant mensuel demandé, `0` pour un ordre que le budget ne demandait plus | — | — |
| `parts` | non | liste : une entrée par tirelire qui a une part fixe dans l'ordre | — | — |
| `parts[].tirelireId` | oui | identifiant d'une tirelire | `tirelires` | — |
| `parts[].amount` | oui | montant entier en centimes : la part demandée | — | — |

```json
{ "amount": 30000, "parts": [{ "tirelireId": "tirelire-taxe", "amount": 10000 }] }
```

### Forme « action »

Ce qu'un automatisme fait des opérations retenues (D23) ; chaque champ est facultatif, et `allocation`
remplace la ventilation entière par une division, dont une seule part est variable (D27). Colonnes :
`automations.action`, et `planned_flows.action`, où l'état ne vaut que `reconcile` ou `lock` et où
`oneOff` et `userLabel` n'existent pas (contrainte `planned_flows.action`). `userLabel` est le libellé de l'utilisateur que
l'automatisme donne aux opérations importées qu'il retient (#1052) ; il suit les règles de `operations.user_label`.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `categoryId` | non | identifiant d'une catégorie | `categories` | — |
| `tirelireId` | non | identifiant d'une tirelire | `tirelires` | — |
| `allocation` | non | liste de parts | — | — |
| `allocation[].categoryId` | non | identifiant d'une catégorie | `categories` | — |
| `allocation[].tirelireId` | non | identifiant d'une tirelire | `tirelires` | — |
| `allocation[].share` | oui | forme « part » | — | — |
| `oneOff` | non | vrai ou faux (le booléen JSON, pas `0` ni `1`) | — | — |
| `userLabel` | non | texte : le libellé de l'utilisateur, d'au moins un caractère, sans espace en tête ni en fin, sans retour à la ligne ni tabulation ; dans `automations.action` seulement | — | — |
| `state` | non | `lock`, `reconcile`, `none` ou `unlock` : l'effet sur l'état de l'opération (D22, D23) | — | — |

```json
{ "categoryId": "cat-courses", "tirelireId": "tir-alimentation", "state": "reconcile" }
```

```json
{ "userLabel": "Épicerie du quartier", "state": "none" }
```

```json
{ "allocation": [{ "tirelireId": "tir-vacances", "share": { "kind": "fixed", "amount": -5000 } }] }
```

Dans `planned_flows.action`, une part fixe d'`allocation` s'écrit dans le sens de `planned_flows.amount` ;
pour un ordre permanent (`transfer`), l'autre signe se lit de même (D60).

### Forme « colonnes »

Quelle colonne du relevé porte quoi, par le nom de son en-tête. Colonne : `import_profiles.columns`.
`date` et `label` sont les deux seules obligatoires ; le montant se lit dans `amount`, ou dans
`debit` et `credit`. Absents, `tags`, `checkNumber` et `accountBank` se reconnaissent à leur en-tête
(`formats-import.md`) ; vides, ils disent que l'utilisateur n'en veut pas (#1098).

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `date` | oui | texte : l'en-tête de la colonne de date | — | — |
| `valueDate` | non | texte : l'en-tête de la colonne de date de valeur | — | — |
| `label` | oui | texte : l'en-tête de la colonne de libellé | — | — |
| `fullLabel` | non | texte : l'en-tête de la colonne de libellé complet | — | — |
| `amount` | non | texte : l'en-tête de la colonne de montant signé | — | — |
| `debit` | non | texte : l'en-tête de la colonne de débit | — | — |
| `credit` | non | texte : l'en-tête de la colonne de crédit | — | — |
| `account` | non | texte : l'en-tête de la colonne de compte | — | — |
| `category` | non | texte : l'en-tête de la colonne de catégorie | — | — |
| `subCategory` | non | texte : l'en-tête de la colonne de sous-catégorie | — | — |
| `tirelire` | non | texte : l'en-tête de la colonne de tirelire | — | — |
| `transferAccount` | non | texte : l'en-tête de la colonne de compte de contrepartie | — | — |
| `tags` | non | texte : l'en-tête de la colonne d'étiquettes ; vide : aucune | — | — |
| `checkNumber` | non | texte : l'en-tête de la colonne de numéro de chèque ; vide : aucune | — | — |
| `accountBank` | non | texte : l'en-tête de la colonne de la banque du compte ; vide : aucune | — | — |

```json
{ "date": "Date", "label": "Libellé", "amount": "Montant" }
```

### Forme « comptes »

La table des comptes d'un profil d'import : la valeur que le relevé porte dans sa colonne compte, et
le compte de Tirelire qu'elle désigne ; un texte vide, un compte que l'utilisateur ignore, et qui le
reste au relevé suivant (#1098). Colonne : `import_profiles.account_map`. Elle peut être vide.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `{}` | oui | identifiant d'un compte, ou texte vide, pour chaque valeur de colonne compte | `accounts` | — |

```json
{ "FR76 0000 1234": "acc-principal", "FR76 0000 5678": "acc-livret", "FR76 0000 9012": "" }
```

### Forme « étiquettes »

Les étiquettes que la source donne à une opération, dans l'ordre où elle les écrit (#1098). Colonne :
`operations.suggested_tags`. Au moins une, chacune écrite une fois ; sans étiquette, la colonne est vide.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `[]` | oui | texte non vide | — | — |

```json
["Vacances", "Santé"]
```

### Forme « blocs »

Les blocs d'un modèle de rapport personnel, dans l'ordre : au moins un. Colonne :
`report_templates.blocks`. Les blocs du catalogue et leurs options se lisent par la commande
`catalogue-rapport`. Un bloc ou une option que l'application ne connaît pas ne fait pas refuser le
fichier : le rapport le nomme et le laisse de côté. `options` admet donc tout champ, par exception ; seul
`periods` y a une forme.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `[].block` | oui | texte non vide : l'identifiant d'un bloc du catalogue | — | — |
| `[].options` | non | objet : les options du bloc, par leur nom | — | — |
| `[].options.periods` | non | nombre entier de périodes, au moins 1, ou `"all"`, tout l'historique | — | — |

```json
[
  { "block": "durationTotals", "options": { "periods": 12 } },
  { "block": "categorySpending", "options": { "periods": "all" } }
]
```

### Forme « périmètre »

Ce qu'un modèle de rapport retient du projet, par genre. Colonne : `report_templates.scope`. Une ligne
désignée peut être supprimée : le rapport la nomme et n'en retient rien.

| Champ | Obligatoire | Forme | Désigne | Seulement si |
| --- | --- | --- | --- | --- |
| `categories` | non | liste d'identifiants de la table `categories`, sous-catégories comprises d'office | — | — |
| `tirelires` | non | liste d'identifiants de la table `tirelires` | — | — |
| `accounts` | non | liste d'identifiants de la table `accounts` | — | — |
| `flows` | non | liste d'identifiants de la table `planned_flows`, avec les versions qui leur succèdent | — | — |

```json
{ "categories": ["cat-travaux"], "tirelires": ["tir-toiture"] }
```

## Les réglages

La table `settings` porte les réglages du foyer, qui se synchronisent. Chaque réglage est une ligne :
sa clé, sa valeur en JSON, son horloge. Un réglage absent prend sa valeur par défaut ; sa valeur
attendue et son défaut sont :

| Réglage | Valeur attendue | Défaut | Sens |
| --- | --- | --- | --- |
| `periodStartDay` | un jour du mois, de 1 à 31 | `1` | Le jour où commence la période budgétaire (D44) ; `1` redonne le mois calendaire. |
| `principalCushion` | un montant entier en centimes | `0` | Le coussin à laisser en non affecté sur le compte principal. |
| `transferThreshold` | un montant entier en centimes | `1000` | En dessous, un écart de placement est « à surveiller » plutôt qu'« à faire ». |
| `orderRounding` | un montant entier positif en centimes | `1000` | Le pas d'arrondi d'un ordre permanent (D60) ; `0` propose le montant au centime près. |

Ce qui décrit une instance — son identité, son horloge, ce qu'elle sait des autres, les secrets et
curseurs du relais — n'est pas dans le fichier : l'application le garde à côté (D58). Un réglage qui en
décrit une, comme `siteId`, fait refuser le fichier, et tout réglage hors de ce tableau aussi.

**Ce qui se synchronise** : les tables du format et `settings`, ligne par ligne, la plus récente
gagnant, les parts d'un même niveau d'une opération ensemble (D58). **Ce qui ne voyage pas**
comme une ligne : `meta`. Le format, sa version et l'identité du jeu sont dans l'en-tête de chaque
message et de chaque paquet (`docs/synchronisation.md`).

## La clé d'une opération importée

Une opération importée d'un relevé a pour identifiant une clé calculée, qui ne dépend que du relevé
(D09) : deux instances qui importent le même relevé sur le même compte écrivent la même ligne. Sa
recette :

1. **Les entrées**, dans cet ordre : l'identifiant du compte (`acc-principal`) ; la date de l'opération
   (`2026-09-15`) ; le montant en centimes signés, écrit en décimal sans espace (`-5430`) ; le libellé
   normalisé ; le rang.
2. **Le libellé** est celui de la colonne de libellé du relevé, ou, s'il est vide, celui de la colonne
   de libellé complet — celui qu'on range dans `label`, jamais le libellé normalisé.
3. **La normalisation du libellé**, dans cet ordre : décomposer les caractères accentués (NFD) et
   retirer les marques combinantes (U+0300 à U+036F) ; passer en majuscules ; remplacer par un espace
   chaque date `\b\d{2}[\/.-]\d{2}(?:[\/.-]\d{2,4})?\b`, chaque `\b(?:CARTE|CB|CARD)\s*[X*]+\d{2,}\b`,
   chaque `\bX\d{4}\b` et chaque `\b\d{6,}[A-Z]?\b` ; remplacer par un espace chaque suite de
   caractères hors de `A-Z`, `0-9` et l'espace ; réduire les espaces à un seul ; retirer ceux des
   extrémités.
4. **Le rang** parmi les opérations identiques du jour : sur le relevé importé d'un seul tenant, les
   lignes qui ont le même compte, la même date, le même montant et le même libellé normalisé se
   numérotent 0, 1, 2… dans l'ordre où le relevé les donne. Il n'entre que dans la clé et ne se garde
   pas : aucune colonne ne le porte.
5. **L'encodage** : les cinq entrées, sous la forme de texte décrite ci-dessus, se concatènent dans
   l'ordre, séparées par le caractère U+001F (séparateur d'unité), et le texte se code en UTF-8.
6. **Le hachage** : SHA-256 de ces octets.
7. **La troncature** : les 16 premiers hexadécimaux du condensé, en minuscules, préfixés de `op_`.

Exemple : une ligne de relevé, sur le compte `acc-principal`, importée avec la colonne `Libellé` pour
libellé.

```csv
Date;Libellé;Montant
15/09/2026;CARTE X1234 CARREFOUR MARKET 12/09;-54,30
```

Le libellé normalisé est `CARREFOUR MARKET` ; la ligne est la première de son espèce.

- Compte : `acc-principal`
- Rang : `0`
- Clé : `op_80faca5193193b26`

**Ce que la clé garantit** : calculée ainsi, c'est celle qu'aurait la même ligne importée par
l'application sur le même compte ; l'importer de nouveau la reconnaît comme déjà présente et l'ignore.

**Une opération importée dont l'identifiant n'a pas été calculé ainsi** s'ouvre sans refus : le format
n'exige de l'identifiant d'une opération que d'être un texte non vide et unique. Mais l'application ne
la reconnaît pas comme déjà présente quand elle importe le même relevé : elle compte la ligne comme
nouvelle, ou la propose comme doublon probable (même compte, même montant, à trois jours près,
libellé proche, sauf ce que les relevés distinguent, D09) pour que l'utilisateur tranche. Deux instances qui importent ce relevé n'écrivent
pas la même ligne que celle du fichier.

## L'identité d'une part établie

Une part que l'application établit à la place de l'utilisateur (D09, amendé par #557) — la
ventilation d'un flux que reprend une opération, celle d'une saisie qu'elle reprend, recopiée à tous
ses niveaux, celle d'un automatisme — a pour identifiant une clé calculée, la même sur toute instance
qui établit la même ventilation de la même opération. Une part que l'utilisateur saisit ou décide —
à l'éditeur de ventilation, par une action groupée, par un lissage accepté — a un UUID v7.

1. **Les entrées**, dans cet ordre : l'identifiant de l'opération que la part ventile (`operation_id`) ;
   la place de la part.
2. **La place** : pour la ventilation d'un flux ou d'un automatisme, le rang de la part dans
   l'ordre des lignes de l'action (forme « action », `allocation`, ou sa ligne unique), compté depuis
   0 et écrit en décimal (`0`, `1`, `2`…) ; pour la ventilation recopiée d'une saisie, l'identifiant de
   la part de la saisie que la part recopie.
3. **L'encodage** : les deux entrées se concatènent dans l'ordre, séparées par le caractère U+001F
   (séparateur d'unité), et le texte se code en UTF-8.
4. **Le hachage** : SHA-256 de ces octets.
5. **La troncature** : les 16 premiers hexadécimaux du condensé, en minuscules, préfixés de `part_`.

Un automatisme qui réécrit une ventilation garde, dans l'ordre, les identifiants des parts qu'il
réécrit (D23) ; seules ses parts nouvelles prennent la clé de leur rang, ou, si une part gardée porte
déjà cette clé, celle du premier rang suivant qu'aucune part gardée ni nouvelle ne porte : deux parts
de la même opération n'ont jamais le même identifiant, et la règle, qui ne lit que les lignes
partagées, reste la même sur toute instance (#557, point 9).

**Ce que la clé garantit** : un fichier fabriqué qui ventile ainsi une opération importée écrit les
mêmes lignes que l'application qui établirait la même ventilation ; la synchronisation les reconnaît
sans conflit (D58). Une part établie dont l'identifiant n'a pas été calculé ainsi s'ouvre sans refus,
mais une instance qui établit la même ventilation en écrit une seconde, et l'opération porte alors
deux parts variables, que la vérification refuse (D27).

## Un exemple minimal

Ce script, collé dans `sqlite3` sur un fichier vide, donne un fichier que l'application ouvre. Son plan
propose un virement permanent de 50,00 € vers le compte d'accueil « Livret A », ventilé sur la
tirelire « Vacances ». Il ne porte que ce que ce plan demande : le marqueur du format, un compte
d'accueil, une tirelire placée sur lui, un besoin qui lui demande 50,00 € par période. Le compte
principal naît à l'ouverture ; les réglages prennent leurs défauts ; aucune horloge n'est écrite, et
l'instance qui ouvre date les lignes ; l'identité du jeu de données se tire à l'ouverture. Le plan se lit à une date postérieure à celles d'ouverture.

```sql
CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT);
INSERT INTO meta (key, value) VALUES ('format', 'tirelire'), ('format_version', '20');

CREATE TABLE accounts (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, opening_balance INTEGER NOT NULL, opening_date TEXT NOT NULL);
INSERT INTO accounts (id, name, kind, opening_balance, opening_date) VALUES ('acc-livret', 'Livret A', 'epargne', 0, '2026-10-01');

CREATE TABLE tirelires (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, placement TEXT NOT NULL, opening_balances TEXT NOT NULL, opening_date TEXT NOT NULL);
INSERT INTO tirelires (id, name, placement, opening_balances, opening_date) VALUES ('tir-vacances', 'Vacances', '[{"accountId":"acc-livret","share":{"kind":"variable"}}]', '[]', '2026-10-01');

CREATE TABLE needs (id TEXT PRIMARY KEY NOT NULL, tirelire_id TEXT NOT NULL, kind TEXT NOT NULL, amount INTEGER, priority INTEGER NOT NULL);
INSERT INTO needs (id, tirelire_id, kind, amount, priority) VALUES ('bes-vacances', 'tir-vacances', 'recurring', 5000, 20);
```

## Vérifier un fichier

La commande `verifier-fichier` de la ligne de commande du cœur rend, sur la machine, le verdict que
l'application rendrait à l'ouverture du fichier, chaque problème nommé, sans rien écrire ni rien
envoyer. Son appel, ses arguments et ses codes de sortie sont dans l'aide de la ligne de commande,
qui s'affiche depuis la racine d'un clone du dépôt :

```sh
pnpm --silent --dir packages/core run tirelire aide
```

Un fichier qui s'ouvre le dit, puis nomme ce que l'ouverture complète, un complément par ligne. Voici
ce que rend l'exemple minimal, collé dans `sqlite3` sur un fichier `mon-budget.sqlite` :

```text
mon-budget.sqlite : s’ouvre. Complété à l’ouverture :
  - table categories absente : ouverte vide
  - table planned_flows absente : ouverte vide
  - table operations absente : ouverte vide
  - table sub_operations absente : ouverte vide
  - table shortfall_answers absente : ouverte vide
  - table adjustment_answers absente : ouverte vide
  - table distinct_pairs absente : ouverte vide
  - table automations absente : ouverte vide
  - table import_profiles absente : ouverte vide
  - table report_templates absente : ouverte vide
  - table settings absente : ouverte vide
  - colonne accounts.bank absente : vide
  - colonne accounts.account_number absente : vide
  - colonne accounts.tracks_settlement absente : vide
  - colonne accounts.settlement_threshold absente : vide
  - colonne accounts.settlement_direction absente : vide
  - colonne accounts.active_from absente : vide
  - colonne accounts.active_to absente : vide
  - colonne accounts.deleted_at absente : vide
  - colonne tirelires.rollover absente : vide
  - colonne tirelires.deleted_at absente : vide
  - colonne needs.name absente : vide
  - colonne needs.periodicity absente : vide
  - colonne needs.monthly_amount absente : vide
  - colonne needs.active_from absente : vide
  - colonne needs.active_to absente : vide
  - colonne needs.deleted_at absente : vide
  - 3 ligne(s) sans horloge : datée(s) par l’instance qui ouvre
  - compte principal absent : il naît à son défaut
  - identité du jeu de données absente : tirée par l’ouverture
```

Chaque ligne à tiret dit ce que l'application pose d'elle-même : une table du format absente, ouverte
vide ; une colonne facultative absente, vide ; les lignes sans horloge, que l'instance qui ouvre
date ; le compte principal, absent, qui naît à son défaut ; l'identité du jeu de données, absente, qui se tire. « Rien à compléter. » signifie que le
fichier est tel que l'application l'aurait écrit.

Un fichier refusé dit combien de problèmes il a, puis chacun, en nommant la table, la ligne et la
colonne. Voici le même fichier, auquel on ajoute un réglage hors de ses bornes (`periodStartDay` va de
1 à 31) :

```sql
CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT);
INSERT INTO settings (key, value) VALUES ('periodStartDay', '40');
```

```text
mon-budget.sqlite : refusé. 1 problème(s) :
  - table settings, ligne « periodStartDay », colonne value : settings « periodStartDay » vaut 40, qui n’est pas un jour du mois, de 1 à 31.
```
