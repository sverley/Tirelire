---
name: lire-ecrire-fichier
description: Lit un fichier SQLite de Tirelire, ou l'exemple de l'application, tel que l'application le montrerait — soldes, plan, alertes, opérations —, et y écrit aussi, comme une instance de l'application — importer un relevé, classer, ventiler, rapprocher, saisir, construire et corriger le budget (comptes, revenus et charges fixes, tirelires et besoins, catégories), le construire ou le reprendre d'ensemble, comme l'assistant, par le budget JSON, répondre à ce que le plan propose (ordres permanents, opérations prévues, manque d'une échéance), régler la période, le coussin et l'arrondi, sauvegarder le fichier, en remplacer les données —, seulement ce que l'utilisateur a validé, par la ligne de commande du cœur ; ce qui a été écrit revient à l'application par un paquet. À charger quand une session doit lire, commenter ou modifier les données d'un fichier de Tirelire.
---

# Lire et écrire un fichier de Tirelire

## D'abord, la consigne commune

Avant tout, lis `packages/core/consigne-llm.txt`, dans le clone du dépôt : ce qui vaut pour tout LLM qui
se sert de Tirelire — le moteur calcule, tu cites ; l'application propose, l'utilisateur décide ; ce qu'il
faut dire avant chaque geste. Ce skill n'en recopie rien : il dit seulement ce qui ne vaut que pour une
session qui travaille par la ligne de commande, sur la machine où est le fichier.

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

## Valider par la ligne de commande

La proposition que tu as montrée et que l'utilisateur a validée s'écrit par `--valider`, avec la
proposition que la commande a rendue et les mêmes arguments ; l'aide dit comment. Ne valide qu'elle, et
n'écris rien d'autre.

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

## Le budget JSON sur la machine

- Son format est décrit dans `docs/format-budget-json.md` ; ce skill n'en recopie rien.
- Il porte des données réelles : il se pose **hors du clone du dépôt**, comme le fichier (D84). La lecture
  du budget du projet se garde de même hors du clone, à côté de la copie que tu fais évoluer.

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
