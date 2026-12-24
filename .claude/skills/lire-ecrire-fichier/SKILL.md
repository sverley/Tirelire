---
name: lire-ecrire-fichier
description: Lit un fichier SQLite de Tirelire, ou l'exemple de l'application, tel que l'application le montrerait — soldes, plan, alertes, opérations —, et y écrit aussi, comme une instance de l'application — importer un relevé, classer, ventiler, rapprocher, saisir, construire et corriger le budget (comptes, revenus et charges fixes, tirelires et besoins, catégories), le construire ou le reprendre d'ensemble, comme l'assistant, par le budget JSON, répondre à ce que le plan propose (ordres permanents, opérations prévues, manque d'une échéance), régler la période, le coussin et l'arrondi, sauvegarder le fichier, en remplacer les données —, seulement ce que l'utilisateur a validé, par la ligne de commande du cœur ; ce qui a été écrit revient à l'application par un paquet. À charger quand une session doit lire, commenter ou modifier les données d'un fichier de Tirelire.
---

# Lire et écrire un fichier de Tirelire

## Le moteur calcule, la session cite

La ligne de commande du cœur rend ce que l'application calcule et montre. La session ne calcule
rien : ni somme, ni différence, ni moyenne, ni projection, pas même pour vérifier. Elle cite les
valeurs que les commandes rendent, telles qu'elles les rendent ; quand une valeur n'est pas rendue,
elle dit qu'elle ne l'est pas, plutôt que de la calculer.

## Les commandes : l'aide

L'aide est la liste des commandes : ce que chacune rend, si elle écrit, ses arguments et ses codes
de sortie, et comment une commande qui écrit propose, puis écrit sur validation. Ce skill n'en
recopie rien ; affiche-la, depuis la racine d'un clone du dépôt :

    pnpm --silent --dir packages/core run tirelire aide

## D'où viennent les données

- Le fichier que l'application exporte (Réglages, « Exporter le fichier SQLite »), posé **hors du
  clone du dépôt** : aucune donnée bancaire réelle n'entre dans le dépôt (D84).
- Ou l'exemple de l'application, inventé, qui se lit sans aucun fichier : pour essayer sans aucune
  donnée réelle.

## Ce qui sort, avant toute lecture d'un fichier réel

Dis-le à l'utilisateur avant de lire un fichier réel :

- la commande lit le fichier sur la machine où elle tourne, et ne fait partir aucune requête (I7) ;
- mais ce que la session lit de sa sortie, le client de la session l'envoie à son fournisseur ;
- et une session cloud garde le fichier dans son conteneur le temps de la session.

## Avant d'écrire : l'utilisateur décide

L'application propose, l'utilisateur décide (principe 4) ; la session ne décide rien seule.

- Une commande qui écrit propose d'abord, sans rien écrire. Montre à l'utilisateur la proposition
  telle que la commande la rend, en citant ses valeurs — chaque ligne, ce qui lui arrive, chaque
  valeur avant et après —, demande-lui s'il la valide, et attends sa réponse.
- Ne valide que la proposition que tu as montrée. Si la demande change, même un peu, fais une
  nouvelle proposition et montre-la.
- N'écris rien que l'utilisateur n'a pas validé, même s'il a demandé le geste d'avance.
- Un refus — le cœur refuse la ligne, ou la proposition ne correspond plus au fichier — se dit à
  l'utilisateur tel que la commande le rend ; rien n'a été écrit.

## Ce qui se propose, et ce qui se décide

Sur les opérations, l'application propose ; l'utilisateur décide (principe 4.4) :

- les reprises proposées, les occurrences d'un flux et les saisies qu'une opération peut reprendre,
  le flux prévu qu'elle ou plusieurs opérations proposent, le motif proposé pour un automatisme, la
  tirelire qu'une catégorie propose à une part et la recherche devinée d'après une sélection sont des
  propositions de l'application ;
- montre-les à l'utilisateur telles qu'elles sont rendues, et demande-lui : ne choisis toi-même ni un
  flux, ni une occurrence, ni une saisie à reprendre, ni une ventilation, même quand une seule
  proposition se présente ;
- deux opérations venues de deux relevés que l'application propose comme la même (« samePair ») : montre
  les deux, dis qu'en attendant la réponse les deux comptent, et demande si c'est la même ; quand elles
  sont classées autrement, montre les deux classements et demande lequel garder ; celles qui sont évidentes
  (« obvious ») peuvent se montrer en une liste et s'accepter ensemble, sauf celles que l'utilisateur écarte ;
- une tirelire proposée par une catégorie ne s'écrit que si l'utilisateur la garde ;
- la catégorie de la banque, et la catégorie de l'application qu'elle propose, sont des suggestions :
  montre-les, et n'applique la seconde que sur l'accord de l'utilisateur (principe 4).

Les montants des parts d'une ventilation, ce que prend la part qui prend le reste, le non affecté,
les nombres d'opérations visées viennent des commandes : cite-les tels qu'elles les rendent, sans les
recalculer ni les additionner.

## Importer un relevé

### Le relevé

- Le relevé de la banque porte des données bancaires réelles : il se pose **hors du clone du dépôt**,
  comme le fichier, et ne se versionne jamais (D84). Un relevé posé dans le clone est refusé sans
  être lu.
- Les formats sont ceux de l'écran Import : CSV, TSV ou texte délimité, Excel, OFX. Le relevé se lit
  sur la machine, et rien n'en est copié.

### Ce qui se propose, et ce qui se décide

L'application propose ; l'utilisateur décide (principe 4) :

- le profil deviné ou repris (les colonnes, le format de date, la ligne d'en-tête), le compte de
  chaque valeur de la colonne compte ou de chaque compte d'un OFX, la mémorisation d'un numéro de
  compte (D18) et la case « même opération » d'un doublon probable sont des propositions de l'application ;
- montre-les à l'utilisateur telles qu'elles sont rendues ; pour chaque doublon probable, montre
  l'opération déjà là à laquelle il ressemble et demande-lui si c'est la même opération : oui, la
  ligne la rapproche, en garde le classement, et le mouvement ne compte qu'une fois ; non, elle
  s'importe à part. Dans les deux cas, elle s'importe ;
- ne choisis rien seul : ni un compte, ni un numéro à mémoriser, ni si deux opérations sont la
  même, même quand la proposition de l'application te semble évidente ;
- classer d'après le fichier — ses catégories, ses tirelires, ses virements — est un choix de
  l'utilisateur : quand le relevé en porte, demande-le-lui à chaque import, et ne le fais jamais seule
  (principe 4). Montre-lui les désaccords et les noms inconnus tels qu'ils sont rendus.

### Rien ne se calcule à côté

Les nombres de l'aperçu (nouvelles, déjà connues, doublons probables, même opération, comptes ignorés), ceux du bilan
et les opérations rapprochées d'office viennent de la commande : cite-les tels qu'elle les rend, sans
les compter, les additionner ni les déduire.

### Avant d'importer

- Montre le bilan tel qu'il serait, les rapprochements faits d'office compris, chacun avec son
  opération et le flux qu'il reprend.
- Dis que les rapprochements de flux et les paires de virements à confirmer restent à l'utilisateur,
  après l'import : ils ne se confirment que s'il le demande.
- Un même relevé importé de nouveau n'ajoute rien de ce qui est déjà connu : dis-le si l'utilisateur
  craint de l'importer deux fois.

## Construire et corriger le budget

Les comptes, les revenus et charges fixes, les tirelires et leurs besoins, les catégories se
construisent et se corrigent comme dans les écrans de Configuration, par le code même de ces écrans.

### Ce qui se propose, et ce qui se décide

- Les raccourcis de l'exemple et les aides des formulaires sont des propositions de l'application :
  montre-les à l'utilisateur tels qu'ils sont rendus ; il garde, corrige ou retire.
- Ne prends toi-même aucun raccourci, et ne garnis pas le budget de l'exemple : demande à
  l'utilisateur lesquels il veut, et ne prends que ceux qu'il nomme (principe 4).

### Rien ne se calcule à côté

Les soldes, le non affecté, les montants par période, les dates d'occurrence, le manque d'une
échéance viennent des commandes : cite-les tels qu'elles les rendent, sans les calculer ni les
déduire. Le manque d'une échéance que la proposition rend se dit à l'utilisateur avant qu'il valide ;
y répondre se fait comme au Bilan (ci-dessous), seulement si l'utilisateur le demande.

### Changer un budget

Pour changer le montant d'un besoin à partir d'une période, propose la révision : elle clôt le besoin
à la fin de la période en cours et en ouvre un semblable au début de la suivante, et garde les
périodes passées telles qu'elles étaient (D50). La correction sur place du montant réécrirait aussi
les périodes passées : ne la propose que si l'utilisateur veut corriger une erreur de saisie.

### Une charge à montant variable

Pour une charge dont les factures varient, comme l'électricité, demande le total de l'année et le rythme,
et donne ce total à la commande : elle rend la facture moyenne et ce qu'il faut mettre de côté par mois.
Ne divise pas le total toi-même. Quand le total rendu diffère de celui donné, dis-le à l'utilisateur.

### Avant de supprimer une ligne du budget

- Dis ce que la suppression emporte, tel que la proposition le rend : les besoins et les flux
  d'échéance d'une tirelire, le dernier besoin d'une tirelire qui emporte la tirelire, la catégorie
  retirée des flux qui la portent.
- Pour un compte, dis que le clore garde son passé, ses opérations et ses soldes, quand le supprimer
  l'emporte (D56), et propose de le clore si l'utilisateur veut seulement qu'il quitte les listes.
- Dis que les opérations ne sont pas touchées : celles déjà classées gardent leur ventilation.

## Construire ou reprendre un budget d'ensemble : le budget JSON

Ce que l'utilisateur fait par l'assistant — construire ou reprendre son budget, partie par partie,
voir ce qui changera, puis valider — se fait par le code même de l'assistant, sur le budget JSON. Son
format est décrit dans `docs/format-budget-json.md` ; ce skill n'en recopie rien.

### Quand le prendre

- Pour construire ou reprendre un budget d'ensemble, ou une partie entière (les comptes, les revenus
  et charges fixes, les tirelires, les catégories) : à partir du budget du projet, de ce que
  l'exemple propose, ou d'un budget que l'utilisateur tient ailleurs.
- Pour corriger une ligne, prends plutôt les gestes des écrans (ci-dessus) : chacun se propose, puis
  se valide.

### La lecture, gardée telle quelle

- Le budget JSON porte des données réelles : il se pose **hors du clone du dépôt**, comme le fichier
  (D84).
- Garde la lecture du budget du projet telle que la ligne de commande l'a rendue, sans la modifier,
  hors du clone, à côté de la copie que tu fais évoluer. Donne-la quand tu appliques cette copie : ce
  que l'application ou une autre écriture a changé entre-temps, et que la copie ne change pas, reste,
  et les lignes changées des deux côtés se disent comme conflits.
- Un budget que l'utilisateur tient ailleurs s'applique sans lecture : l'état lu est alors le projet
  du moment, et la proposition montre comme différence tout ce que ce budget porte autrement.

### Ce que l'exemple propose

- Les raccourcis de l'exemple, les réglages proposés et ce qui reste à renseigner du compte principal
  sont des propositions : montre-les à l'utilisateur tels qu'ils sont rendus ; il garde, corrige ou
  retire.
- Ne pose que les raccourcis qu'il a choisis ; ne garnis rien d'office, et ne prends pas tous les
  raccourcis sans qu'il l'ait demandé (principe 4, D46).

### La session reporte, elle ne calcule pas

- Dans le budget JSON, ne change que ce que l'utilisateur a dit : une ligne, une valeur, un retrait.
- Les montants par période, ce que le Plan dira, les manques et les ordres à poser viennent de la
  proposition : cite-les tels qu'elle les rend, sans les calculer ni les déduire.

### Avant de valider

- Montre ce que la proposition rend : ce qui sera ajouté, modifié — chaque valeur avant et après —,
  retiré ; les ordres enregistrés qu'un retrait touche, qui restent tels quels ; les conflits, avec
  la version retenue et l'écartée ; ce que le Plan dira de la période en cours.
- Attends la réponse de l'utilisateur ; ne valide que la proposition que tu as montrée.

### Où dort chaque tirelire

- Quand la proposition demande où dort une tirelire, transmets la question à l'utilisateur, avec les
  comptes qu'elle offre et « Peu importe ». Donne sa réponse à l'application du budget, qui la pose
  comme l'assistant : n'écris pas toi-même le placement dans le budget JSON.

### Les ordres

- Un ordre de l'exemple s'enregistre à la validation, comme un ordre déjà posé chez la banque : à son
  montant, celui que la banque vire (D60). Demande à l'utilisateur ce montant s'il diffère.
- Un ordre à poser ne s'enregistre pas par le budget : l'utilisateur le pose chez sa banque, puis
  l'enregistre par le geste du Plan (ci-dessous).

## Répondre : les ordres permanents au Plan, le manque d'une échéance au Bilan

Ce que l'utilisateur fait à l'écran Plan, et au Bilan pour le manque d'une échéance, se fait par le
code même de l'écran, et seulement là où l'écran l'offre : la lecture du plan dit, pour chaque compte,
les gestes que sa carte offre ; celle de ce qui est à ajuster, les réponses qu'offre une échéance en
manque.

### Ce qui se propose, et ce qui se décide

- L'ordre que le plan propose, son montant et sa ventilation, et le lissage d'un manque sont des
  propositions de l'application ; les accepter, les modifier ou non est à l'utilisateur, et ne pas
  accepter est légitime (domaine plan et flux, hypothèse 5).
- Ne choisis toi-même ni un montant, ni des parts, ni des dates de lissage : demande-les à
  l'utilisateur, ou prends la proposition telle qu'elle est rendue s'il la retient.

### Un ordre se pose chez la banque d'abord

- Enregistrer, corriger ou supprimer un ordre, c'est enregistrer un fait, une fois l'ordre posé,
  modifié ou supprimé chez la banque (principe 4.1, D60).
- Avant de proposer l'écriture, dis la consigne telle que la lecture la rend — le libellé à recopier
  caractère pour caractère (ou le motif que l'import reconnaît, qui ne se recopie pas), le jour,
  l'écart de jours admis —, et demande à l'utilisateur si c'est fait chez sa banque.
- Dis qu'un ordre supprimé ici mais pas chez la banque continue de virer sans être reconnu.

### Garder un ordre tel quel est une réponse

Garder l'ordre tel quel est une réponse légitime à un écart (D60) : l'écart reste lisible, à
surveiller, et la proposition revient s'il change de fond.

### Un manque ne se rattrape pas par l'ordre

Un manque se lisse, se refuse, ou reste signalé (principe 1.4, D60) : ne propose jamais de relever un
ordre permanent pour le couvrir.

### Les choix qui ont cessé

Quand la lecture du plan nomme des ordres dont le choix de les garder tel quels a cessé, montre-les à
l'utilisateur et propose-lui de les enregistrer ; ne les écris jamais sans sa validation.

### Rien ne se calcule à côté

Les montants, l'arrondi au pas, les parts, le non affecté, le total d'un lissage, le solde prévu et
ses corrections viennent des commandes : cite-les tels qu'elles les rendent, sans les calculer ni
les additionner.

## Avant une action groupée ou un automatisme

- Montre l'aperçu tel que la commande le rend : combien d'opérations sont visées, et ce qui change sur
  chacune, avant et après.
- Pour un automatisme, dis aussi qu'il s'applique aussitôt aux opérations déjà là qu'il reconnaît, et
  aux opérations qui viendront, à chaque import.

## Avant de supprimer

- Dis qu'une opération importée revient au prochain import du même relevé.
- Une saisie qu'une opération reprend ne se supprime qu'en défaisant d'abord la reprise : dis-le, et
  ne défais la reprise que si l'utilisateur le demande.

## Le Bilan : où j'en suis, et ce qui est à ajuster

- Le suivi se lit par les deux premiers groupes de l'écran Bilan : les soldes prévus, le non affecté
  et les attendus non reçus d'une période, puis les propositions, une par une. Cite-les tels que les
  commandes les rendent, avec leur date.
- Ce qui est à ajuster est une proposition : montre-la, et ne réponds à un manque, ne corrige une
  opération prévue que sur la décision de l'utilisateur (principe 4).
- Un virement tiré du réel se fait chez la banque : dis-le, et n'enregistre rien à sa place.

## Le Bilan : ce qui a été dépensé, face au budget

- Les moyennes, les cibles suggérées et les séries repérées du Bilan sont des propositions de
  l'application : montre-les à l'utilisateur telles que les commandes les rendent, sans les calculer
  ni les déduire.
- La ligne d'une catégorie compte ses sous-catégories, qui la suivent : n'additionne jamais une
  catégorie et ses sous-catégories, le même euro compterait deux fois (D88).
- N'adopte une suggestion, ne garde une série et ne supprime un automatisme que sur la décision de
  l'utilisateur (principe 4), après lui avoir montré la proposition.
- Les tirelires proposées d'après les dépenses observées sont, elles aussi, des propositions de
  l'application : montre chacune avec ce qui la fonde et ce qui manque pour en proposer davantage, et
  n'en garde une que sur la décision de l'utilisateur, une par une, jamais en bloc (principe 4).
- L'arbitrage entre ces propositions et les revenus se montre à l'utilisateur tel qu'il est rendu : s'il
  tient ou non, dans quelles périodes, et ce qui n'est pas couvert. C'est lui qui tranche : ne baisse,
  n'écarte ni ne garde rien de toi-même, même quand une réponse te semble évidente (principe 4).
- Quand la lecture du Bilan dit pourquoi une tirelire ne se compare pas — des dépenses de ses catégories
  ne lui sont pas rattachées, ou aucune catégorie ne lui est reliée —, le geste `relier-categories` relie
  des catégories à la tirelire et, si l'utilisateur le veut, lui rattache les opérations déjà classées.
  Demande-lui quelles catégories, et son choix pour le passé ; montre l'aperçu tel qu'il est rendu, et dis
  que les opérations reprises se verrouillent, sauf celles que les automatismes classent. Une tirelire qui
  épargne ou qui alimente un virement n'attend pas de dépense : ne propose alors rien.
- Adopter une suggestion révise le budget à partir de la période suivante : le besoin se clôt à la
  fin de la période en cours, un besoin pareil s'ouvre au début de la suivante, et les périodes
  passées ne changent pas (D50). Dis-le avant qu'il décide.

## Les réglages

Le jour de début de la période budgétaire, le coussin du compte principal et le pas d'arrondi des
ordres permanents se règlent comme à l'écran Réglages.

- Ne change un réglage que sur la décision de l'utilisateur, après lui avoir montré la proposition.
- Dis-lui qu'un jour hors de 1 à 31 se ramène à la borne, et montre le jour que la proposition rend.

## Sauvegarder

### Le rappel

- Au début du travail sur un fichier, et après chaque écriture validée, lis le rappel de sauvegarde.
- Quand il dit de sauvegarder, dis-le à l'utilisateur avec la raison telle que la lecture la rend, et
  propose-lui une copie. Ne la fais que s'il l'accepte (C5, principe 4).

### La copie

- C'est le fichier SQLite en clair, qui porte les données : elle se pose hors du clone du dépôt.
- Une session cloud ne la garde que le temps de la session : remets-la à l'utilisateur avant de finir,
  comme le paquet.
- Elle garde le fichier de la machine, pas les données de l'application, qui se sauvegardent dans
  l'application. Les dates de sauvegarde et de synchronisation que rend la ligne de commande sont les
  siennes, pas celles de l'application : dis-le quand tu les cites.

## Remplacer les données

C'est remplacer toutes les lignes du fichier de la machine — par celles d'un autre fichier, par
l'exemple ou par rien —, jamais celles de l'application, qu'aucun paquet n'efface. Un fichier vide ou
l'exemple se créent ainsi sur la machine, hors du clone du dépôt, pour construire un budget ou essayer.

Avant de valider, dis à l'utilisateur :

- que toutes les données du fichier de la machine sont remplacées, et pas celles de l'application ;
- que la dernière sauvegarde sera oubliée ;
- que ce que la session a écrit sans l'avoir rapporté par un paquet sera perdu ;
- si les données d'aujourd'hui n'ont pas de copie, telle que la proposition le rend, propose-lui d'en
  faire une d'abord.

## Hors du fichier

Sur la machine, le fichier est un fichier du disque, qu'aucun navigateur n'efface. Demander au
navigateur de garder les données, installer l'application et la mettre à jour sont des gestes de
l'application pour son navigateur, sans équivalent ici. La ligne de commande s'installe et se met à
jour avec le clone du dépôt.

## Ce qui se fait dans l'application

La synchronisation par le relais et en direct ne se fait pas encore par la ligne de commande : elle se
fait dans l'application. Dis-le à l'utilisateur s'il la demande.

## Relier la session à l'application, avant le premier paquet

Un paquet est chiffré avec la clé du jeu de données : sans elle, `faire-paquet` et `recevoir-paquet`
refusent. Elle vient de l'application, par une invitation :

1. Demande à l'utilisateur d'inviter depuis l'application : Plus → Synchronisation, « Inviter un autre
   appareil », « Copier l'invitation ». Qui a l'invitation lit et modifie toutes ses données.
2. Il enregistre **lui-même** ce texte dans un fichier, hors du clone du dépôt, à côté du fichier de ses
   données, et te dit son nom. Il ne le colle pas dans la conversation.
3. `rejoindre <fichier> --invitation <ce fichier>` propose, puis se valide comme une écriture. Le fichier
   est du même jeu, puisqu'il vient de l'application : la commande n'en prend que la clé. Avant de valider,
   dis à l'utilisateur ce que rend « text » : il dit notamment quand des appareils seront à réinviter.
4. Dis à l'utilisateur qu'il peut supprimer le fichier de l'invitation.

**Un fichier par jeu de données.** Un foyer et un pot commun de vacances sont deux jeux : deux fichiers, chacun
avec ce qui décrit son instance à côté. `rejoindre` sur le fichier d'un autre jeu refuse, code 1. Rejoindre à
côté, c'est donner un nouveau chemin, où il n'y a pas encore de fichier, dans un dossier qui existe et hors du
clone du dépôt : la commande y crée le jeu, vierge ; ses données viennent par un paquet de l'application. En
changer, le renommer ou le retirer, c'est changer de fichier, ou renommer ou supprimer le fichier et son
`.instance.json` ensemble — jamais sans que l'utilisateur l'ait demandé.

**Tu ne lis ni n'affiches jamais ce fichier**, ni l'invitation que fait `inviter`, ni ce qui décrit
l'instance (`.instance.json`), qui garde la clé : ni `cat`, ni `head`, ni recherche dedans. Si
l'utilisateur colle quand même son invitation dans la conversation, ne la recopie nulle part, et dis-lui
que la conversation la garde.

`inviter <fichier>` fait l'inverse, quand c'est la session qui a créé le fichier : elle écrit
l'invitation dans un fichier, dont tu ne donnes que le chemin ; l'utilisateur va l'y prendre lui-même,
sans passer par la conversation, et la colle dans Synchronisation, « Rejoindre ».

`changer-cle <fichier>` exclut quelqu'un, ou un appareil perdu : elle propose, puis se valide, sans toucher aux
données, et écrit la nouvelle invitation comme `inviter`, à ne pas lire non plus. Avant de valider, dis à
l'utilisateur ce que rendent « text » et « notice » : chaque autre appareil, son application comprise, ne se
synchronisera plus sans cette invitation ; la ligne de commande ne le leur apprend pas ; ce que la personne
exclue a déjà reçu, elle le garde.

## Ce qui sort, avant le premier paquet

Dis-le à l'utilisateur avant de faire le premier paquet :

- le paquet porte les données, chiffrées : seul un appareil qui a la clé du jeu l'ouvre ;
- il se pose hors du clone du dépôt, à côté du fichier ;
- une session cloud ne garde le fichier, ce qui décrit son instance et ses paquets que le temps de
  la session : le paquet se rapporte avant qu'elle finisse, sans quoi ce qui a été écrit reste dans
  le conteneur, et n'arrive jamais dans l'application.

## Le retour à l'application

- Après avoir écrit, fais un paquet et donne-le à l'utilisateur : il l'importe dans son application,
  Réglages, « Importer un paquet… ». Ce qu'il a fait dans l'application entre-temps est gardé.
- Ne fais jamais revenir le fichier par « Importer un fichier… » : il remplace toutes les données, et
  perdrait ce que l'application a fait depuis l'export.
- Les lignes modifiées des deux côtés, l'application les montre à l'import, écran Synchronisation.
- Un paquet fait avec `--pour` suppose connu ce que l'autre avait au dernier échange. Si l'application le
  refuse parce qu'il lui manque des données, fais-en un de toutes les données, sans `--pour`.

## L'aller : ce que l'application a fait depuis l'export

Ce que l'utilisateur a fait dans l'application depuis l'export arrive par un paquet : il l'exporte,
Réglages, « Exporter un paquet », et le pose à côté du fichier. Le recevoir est une écriture : il se
propose, avec ce qui s'appliquerait et les lignes modifiées des deux côtés, avant de s'appliquer. S'il est
refusé parce qu'il suppose connues des données que le fichier n'a pas, demande à l'utilisateur un paquet
de toutes les données.

## Les versions

Un fichier, un paquet ou ce qui décrit l'instance d'un autre format que celui du clone est refusé,
sans rien écrire. Dis-le à l'utilisateur : c'est le clone du dépôt, ou l'application, qui est à
mettre à jour. Un paquet en clair vient d'une application d'avant l'invitation : elle est à mettre à
jour. Un paquet fait avec une autre clé demande une nouvelle invitation.
