# Formats d'import (notes pour le lot B)

Aucune donnée réelle ici : seulement la forme des fichiers.

## Export direct de la banque (CSV)

- Encodage **ISO-8859-1**, fins de ligne CRLF, séparateur `;`, point-virgule final sur chaque ligne.
- En-tête :
  `Date transaction;Date comptabilisation;Num Compte;Libellé Compte;Libellé opération;Libellé complet;Catégorie;Sous-Catégorie;Montant;Pointée;`
- Dates `JJ/MM/AAAA`. Les deux dates sont presque toujours égales ; la date de transaction fait foi.
- **Plusieurs comptes dans le même fichier** (colonne `Num Compte` / `Libellé Compte`) : le profil d'import doit ventiler par compte, comme pour Linxo. Si le compte Tirelire porte déjà ce numéro (`Account.accountNumber`, D18), la correspondance est proposée automatiquement, y compris pour un nouveau profil ; sinon, le compte se propose à créer, avec ce numéro et le nom de `Libellé Compte` (#1096).
- Montant signé à virgule décimale (`-76,00`).
- Deux libellés : court (`CARTE X1234 02/09 SUPERMARCHE …`, `VIR PERM …`, `PRELEVEMENT EUROPEEN DE: …`) et complet (avec références, mandats, motifs).
  Le libellé court sert à la clé et au rapprochement de flux ; le complet est conservé pour l'affichage.
- `Catégorie` / `Sous-Catégorie` : catégorisation de la banque, à importer comme **catégorie suggérée** (pas toujours juste) ; voir « Classer d'après le fichier ».
  Les libellés « Mouvements internes débiteurs / créditeurs » signalent des virements internes.
- `Pointée` : `Oui` / `Non` (pointage côté banque, sans rapport avec notre rapprochement).
- Préfixes de libellé utiles pour les règles : `VIR PERM` (virements permanents), `PRELEVEMENT EUROPEEN`, `ECHEANCE PRET`, `VIR RECU`, `VIR INST`, `CARTE …`.

## Classer d'après le fichier (relevé lu par un profil)

- **La catégorie et la sous-catégorie** se gardent à part sur l'opération, chacune telle que lue. Elles restent une suggestion : elles ne classent rien d'elles-mêmes, se montrent « non validée » sur l'opération tant qu'elle n'est pas classée, et se proposent dans le panneau d'une opération sans ventilation (D102).
- **La case « Créer les catégories du fichier »** se montre avant « Importer » quand des lignes à importer nomment des catégories ou sous-catégories que l'application n'a pas, avec leur nombre et leur liste. Elle est cochée d'office quand l'application n'a aucune catégorie, décochée sinon. Cochée, elles se créent avec l'import, sans classer aucune opération (#1097) : ce qui se crée, sa nature et son nom sont dans D102 et D61. Par la commande `importer`, `--creer-categories`.
- **Les étiquettes et le numéro de chèque** se gardent à part sur l'opération (#1098). L'en-tête « Labels », « Étiquettes » ou « Tags », au singulier aussi, et l'en-tête « N° de chèque », « Numéro de chèque » ou « Chèque » se reconnaissent, sans casse ni accents ; le profil peut en désigner d'autres, ou aucun. « Label » est le libellé d'un relevé qui n'en a pas d'autre. Une cellule d'étiquettes se sépare aux virgules, points-virgules et barres verticales ; chaque étiquette perd ses blancs autour, une vide ne compte pas, et de deux qui ne diffèrent que par la casse ou les accents, la première écrite reste. Le numéro de chèque se garde tel que lu, zéros de tête compris. Les deux se lisent sur la ligne de l'opération, les étiquettes suivies de « non validées » tant qu'elle est non traitée ; ils ne décident de rien et ne se modifient pas. Relire un fichier déjà importé ne complète pas ses opérations.
- **La banque du compte** se lit de la colonne que désigne le profil, reconnue d'office à l'en-tête « Nom de la connexion » (#1098). Un compte déjà là, sans banque, auquel une valeur qui en a une se rattache prend cette banque à l'import, et l'aperçu le dit ; une banque déjà renseignée ne change pas, et des valeurs de plusieurs banques rattachées au même compte n'en renseignent aucune.
- **Un compte mis sur « — ignorer »** le reste au fichier suivant, avec le même profil, jusqu'à ce que l'utilisateur le reprenne (#1098, D18).
- **Deux colonnes facultatives** du profil : la **tirelire**, par son nom, et le **compte de contrepartie** d'un virement interne, par son nom ou son numéro (D18). Un en-tête `Tirelire` et un en-tête qui contient « contrepartie » se proposent. Ces cellules ne se gardent pas sur l'opération.
- **La case « Classer d'après le fichier »** se montre avant « Importer » quand le profil désigne une colonne de catégorie, de sous-catégorie, de tirelire ou de compte de contrepartie, jamais pour un OFX. Elle est décochée à chaque fichier. Cochée, les catégories, tirelires et virements du fichier classent les opérations que les flux et les automatismes n'ont pas classées, et les verrouillent ; « Import terminé » liste les noms inconnus et les désaccords. La règle est dans D102.
- **Une cellule à plusieurs catégories** est un seul nom : il se crée tel quel, ou reste inconnu, sans se répartir ; la répartition se fait à la main.

## Ce qui ne se lit pas (texte délimité ou Excel)

Une opération dont la date n'existe pas au calendrier (`31/02/2026`, `2026-13-45`) ou dont le montant est illisible est une ligne illisible : elle est comptée et listée avec son numéro et la raison, et ne s'importe pas ; les autres s'importent. Une date de valeur qui n'existe pas n'écarte pas sa ligne : elle ne s'enregistre pas.

La date de la colonne « Date de valeur » du profil — « Date comptabilisation » pour l'export de la banque — se garde sur l'opération comme date de comptabilisation quand elle diffère de sa date (#577). Elle n'entre pas dans son identité (D09) ; elle sert à reconnaître la même opération venue d'une autre source.

Une colonne qui porte des données et que rien ne lit se nomme avant l'import (« Colonnes non importées : … ») ; la commande `importer` les rend dans `unreadColumns` (#1096).

## Débit et crédit en colonnes séparées (texte délimité ou Excel)

Quand le profil donne une colonne de débit, une colonne de crédit ou les deux, et que le montant de la ligne ne vient pas d'une colonne « Montant », chacune des deux cellules (une colonne que le profil ne donne pas compte pour vide) est :

- **vide**, si elle ne porte aucun chiffre : rien, des espaces, un tiret, « € » ;
- **à zéro**, si elle se lit comme un montant nul : `0,00`, `0`, `0.00`, `-0,00`, `0,00 €` ;
- **un montant**, si elle se lit comme un montant non nul ;
- **illisible**, si elle porte un chiffre sans se lire comme un montant : `20,00 EUR`.

La ligne se lit ainsi :

- **un seul montant**, l'autre cellule vide ou à zéro : la ligne prend ce montant, quelle que soit la colonne. Le crédit entre ; le débit sort, ou garde le signe écrit quand « Le débit est écrit en positif » est décoché ;
- **deux montants** : la ligne est illisible, avec une raison qui donne les deux valeurs ;
- **une cellule illisible** : la ligne est illisible, quoi que porte l'autre, avec une raison qui cite la cellule ;
- **aucun montant** : deux cellules à zéro, ou l'une à zéro et l'autre vide, donnent une opération de 0,00 € ; deux cellules vides, une ligne illisible.

Une ligne illisible ne s'importe pas ; elle est comptée et listée avec son numéro et sa raison, et les autres s'importent.

Le numéro d'une ligne est celui de la ligne du fichier où elle commence, la première valant 1 : lignes vides, titre et suite d'une cellule entre guillemets comptent. Dans un classeur, c'est la rangée du tableur ; dans une page HTML, le rang de la rangée dans le tableau. Un OFX numérote ses opérations.

## Classeur Excel (`.xlsx`, `.xls`)

La première feuille se lit ; le profil (colonnes, format de date) se décrit comme pour un texte délimité.

- **De la valeur de la cellule.** Une *cellule de type date* — un nombre auquel le classeur donne un format de date, avec ou sans heure —, dans la colonne de date ou de date de valeur, donne le jour qu'elle contient, quels que soient son format d'affichage, le format de date du profil et le fuseau de l'appareil ; l'heure ne compte pas, et un classeur au calendrier 1904 donne ses jours exacts. Une cellule de date qu'un `.xlsx` écrit en ISO 8601 (type `d`, au lieu d'un nombre) donne de même le jour écrit. Une cellule de nombre, dans la colonne de montant, de débit ou de crédit, donne sa valeur, signe compris, arrondie au centime, quel que soit son format d'affichage.
- **Du texte affiché.** Tout le reste : les autres colonnes (libellé, compte, catégorie), une date ou un montant écrits en texte, lus comme dans un texte délimité. Une cellule qui ne contient qu'une heure est une date illisible.
- Une même colonne peut mélanger cellules de type date et dates en texte : les deux se lisent, et le format de date ne se devine que sur les dates en texte (JJ/MM/AAAA s'il n'y en a aucune).
### Texte nommé `.xls` ou `.xlsx`

Un fichier de ce nom dont le contenu n'est pas un classeur (archive `.xlsx`, `.xls` binaire, feuille XML d'Excel 2003) est du texte ; la bibliothèque des classeurs ne le lit pas.

- **Valeurs séparées** (tabulations, points-virgules, virgules) : il se lit exactement comme le même fichier nommé `.csv`.
- **Page HTML** : le premier tableau de la page. Chaque cellule porte le texte que la page affiche (balises retirées, entités décodées, espace insécable comprise), lu comme une cellule d'un texte délimité ; les lignes vides sont ignorées, et une cellule étendue (`colspan`, `rowspan`) garde les colonnes des suivantes à leur place.
- **Encodage** : reconnu au contenu (UTF-8, Windows-1252 et ISO-8859-1, UTF-16), que la page le déclare ou non.
- Rien ne dépend du fuseau de l'appareil.

## Dates en texte qui ne tranchent pas

Le format de date se devine sur toutes les lignes du relevé, colonnes de date et de date de valeur. Un relevé est ambigu quand au moins une de ses dates en texte donne deux jours différents selon qu'on lit jour/mois ou mois/jour, et qu'aucune ne tranche (ni une cellule de type date ni une date AAAA-MM-JJ ne sont ambiguës). Quand son profil est nouveau, l'application le dit avant « Vérifier les doublons », avec une date du fichier, le jour lu et l'autre jour possible ; le champ « Format de date » le corrige, et l'import n'est pas bloqué. La commande `importer` le rend dans `ambiguousDates`. Avec un profil enregistré, son format a déjà été validé : rien ne se dit.

## Fichier OFX (`.ofx`, `.qfx`)

Lu pour ce qu'il contient, quelle que soit l'extension : l'utilisateur ne décrit rien (pas de profil, de colonne, de format de date, d'encodage ni de séparateur).

- **Forme.** Version 1 : un en-tête `OFXHEADER:100` suivi de balises dont la valeur n'est pas fermée (`<TRNAMT>-76.00`). Version 2 : du XML, toutes les balises fermées. Les deux se lisent de la même façon, balise fermée ou non. Encodage UTF-8 ou Windows-1252 / ISO-8859-1, reconnu seul ; les entités `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;` (casse indifférente) et les entités numériques (`&#233;`, `&#xE9;`) se décodent, toute autre reste écrite telle quelle, et les blancs autour d'une valeur se retirent.
- **Un ou plusieurs relevés.** Un fichier porte un relevé de compte bancaire (`STMTRS`) ou de carte (`CCSTMTRS`), ou plusieurs. Chaque compte du fichier est reconnu par son numéro (`ACCTID`) et se rattache à un compte de l'application comme celui d'un CSV multi-comptes (D18) : prérempli quand un compte porte ce numéro mémorisé, avec la case qui propose de mémoriser le numéro ; sinon proposé à créer, sauf une carte ou un relevé sans numéro, ignorés jusqu'au choix de l'utilisateur (#1096).
- **Ce qui se lit d'une opération (`STMTTRN`).**
  - la date : `DTUSER`, la date de l'opération, quand elle est présente (comme la « Date transaction » du CSV de la banque), sinon `DTPOSTED` ; le jour écrit dans le fichier, ses huit premiers chiffres, sans décalage d'heure ni de fuseau. Quand `DTUSER` donne la date et que `DTPOSTED` en diffère, `DTPOSTED` se garde comme date de comptabilisation (#577) ; illisible, elle ne se garde pas ;
  - le montant : `TRNAMT`, signé, au centime exact, la virgule décimale valant le point ;
  - le libellé : `NAME`, à défaut le `NAME` de `PAYEE`, à défaut `MEMO` ; le libellé complet : `MEMO`, quand il est présent et diffère du libellé.
- **Une autre devise.** Un relevé dont la devise déclarée (`CURDEF`) n'est pas l'euro ne s'importe pas : son compte se montre avec sa devise et ne se rattache à aucun compte. Sans devise déclarée, le relevé vaut en euros.
- **Ce qui ne se lit pas.** Une opération dont la date ou le montant est illisible est comptée et listée avec la raison, comme une ligne illisible d'un CSV ; les autres s'importent. Un fichier reconnu comme OFX sans aucun relevé de compte ou de carte lisible (tronqué, réponse d'erreur de la banque, relevé de titres seul) est refusé par un message.
- **Ce qui s'ignore.** L'identifiant de transaction de la banque (`FITID`), le type (`TRNTYPE`), les numéros de chèque et de référence, la date de disponibilité, les soldes du relevé et toute catégorie : l'OFX n'en suggère aucune.
- **Identité.** Comme celle d'un CSV : la clé de D09, calculée de la même façon quelle que soit la source. L'identifiant de transaction ne sert pas ; à contenu égal, un OFX et un CSV donnent les mêmes opérations. Une même opération venue de deux sources différentes relève du rapprochement (D88, #577), pas de la clé.
- **Aucun profil.** L'import d'un OFX n'enregistre aucun profil d'import.

## La banque, lue par Enable Banking

Ce qu'Enable Banking rend des opérations d'un compte devient des lignes de relevé par la règle ci-dessous (D109), écrite au
cœur (`bankRow`, `packages/core/src/banque.ts`). Elle fait la date et le libellé, donc l'identité (D09) : **une fois publiée,
elle ne change plus**, sans quoi une instance relirait en double ce qu'une autre a lu.

- **Date** : `transaction_date`, à défaut `booking_date`, à défaut `value_date`.
- **Date de comptabilisation** : `booking_date`, si elle diffère de la date.
- **Montant** : `transaction_amount`, au centime ; négatif pour `DBIT`, positif pour `CRDT`, quel que soit le signe écrit.
- **Libellé** : les lignes non vides de `remittance_information`, sans les blancs autour, jointes par une espace ; sans aucune,
  le nom de l'autre partie, le créancier d'un débit ou le débiteur d'un crédit ; à défaut, la description de
  `bank_transaction_code` ; à défaut, « Opération sans libellé ».
- **Libellé complet** : le libellé suivi du nom de l'autre partie, quand ce nom n'y est pas déjà, sans tenir compte de la casse ni
  des accents ; sinon, il n'y en a pas.
- **Ce qui s'ignore** : `entry_reference` et les autres identifiants du service, les soldes, et toute catégorie : aucune n'est
  suggérée. Rien ne marque l'opération comme venue de la banque.
- **Ce qui s'écarte** : une opération dont le statut n'est pas `BOOK`, sans être une ligne illisible. Rien n'en est importé :
  - **en attente**, `PDNG`, `OTHR`, `HOLD` et `SCHD` : la banque l'annonce sans l'avoir comptabilisée. Sa date, son montant, son
    sens et son libellé suivent la règle ci-dessus ; sans date lisible, elle est datée du jour de la lecture. Le solde prévu la
    compte (D88) ;
  - **laissée de côté**, tout le reste : annulée (`CNCL`), refusée (`RJCT`), d'un statut absent ou inconnu, ou en attente mais dont le
    montant, le sens ou la devise ne se lit pas. L'aperçu dit combien, et pourquoi.
- **Ce qui ne se lit pas** : une date absente, ou celle que la règle retient et qui n'existe pas au calendrier ; un montant qui
  n'est pas un nombre au centime ; un sens absent ; un montant dans une autre devise que l'euro. L'opération est comptée et dite
  comme une ligne illisible, avec sa raison ; les autres s'importent. Une date de comptabilisation illisible, quand la date se lit,
  n'écarte rien et ne se garde pas.
- **Une devise non précisée**, absente, vide ou `XXX` (« aucune devise », ISO 4217), d'un compte comme d'une opération, se lit
  comme l'euro. Chaque opération garde sa propre vérification.
- **Un compte dans une autre devise** que l'euro se montre avec sa devise, et ne se rattache à aucun compte.
- **Un compte** se rattache par un lien gardé à côté du fichier, prérempli par son numéro (D18), qui n'écrit aucun numéro sur le
  compte. Un compte créé depuis la banque porte le numéro qu'elle donne, et son identité s'en calcule : deux appareils qui le
  créent n'en ont qu'un. Un compte de Tirelire sans numéro, que l'utilisateur dit être ce compte, ou le compte principal s'il
  n'y a qu'un compte à créer, prend aussi ce numéro.
- **Une carte**, un compte dont `cash_account_type` vaut `CARD`, ne se rattache jamais d'office, même par son numéro : ses achats
  peuvent déjà être dans le compte courant, ou y venir en un seul débit.

Par la ligne de commande, une lecture passe par un fichier JSON en clair, que `importer` reconnaît à son premier champ,
`"format": "tirelire-lecture-banque"`. Il garde de chaque opération ce que la règle lit, tel que le service l'a rendu, et rien
d'autre : ni clé, ni jeton, ni session. Un compte qui est une carte y porte `"card": true`.

## Linxo (historique)

Forme de l'export, sans aucune donnée réelle (D84) :

- Encodage **UTF-16 avec marque d'ordre d'octets** (petit-boutiste), colonnes séparées par des **tabulations**. L'application le lit seule, comme un UTF-16 sans marque ou gros-boutiste : l'utilisateur ne choisit aucun encodage (C1).
- En-tête, à la première ligne : `Date`, `Libellé`, `Catégorie`, `Montant`, `Notes`, `N° de chèque`, `Labels`, `Nom du compte`, `Nom de la connexion`.
- **Notes** porte le libellé entier de la banque (références, motifs) : elle se propose en libellé complet ; la clé de l'opération reste calculée sur le libellé court (D09).
- Dates `JJ/MM/AAAA` et montant signé à virgule décimale.
- Compte par ligne : `Nom du compte` le nomme, et `Nom de la connexion` donne sa banque ; les deux ensemble le désignent, car deux banques peuvent avoir un compte de même nom (D18, #1096). La colonne de la banque se reconnaît à son en-tête et ne s'enregistre pas dans le profil.
- `N° de chèque` et `Labels` ne se lisent pas : l'écran les nomme parmi les colonnes non importées quand ils portent des données.
- Catégorie : importée comme **catégorie suggérée** (#230), pas toujours juste ; pour classer d'après elle, voir « Classer d'après le fichier ».
- Un fichier dont l'encodage n'est pas reconnu (octets nuls restants : PDF, image, UTF-32) est refusé avec : « Ce fichier ne se lit pas comme un texte : son encodage n’est pas reconnu. »
