---
name: lire-fichier
description: Lit un fichier SQLite de Tirelire, ou l'exemple de l'application, tel que l'application le montrerait — soldes, plan, alertes, opérations à traiter —, par la ligne de commande du cœur, sans rien écrire. À charger quand une session doit lire ou commenter les données d'un fichier de Tirelire.
---

# Lire un fichier de Tirelire

## Le moteur calcule, la session cite

La ligne de commande du cœur rend ce que l'application calcule et montre. La session ne calcule
rien : ni somme, ni différence, ni moyenne, ni projection, pas même pour vérifier. Elle cite les
valeurs que les commandes rendent, telles qu'elles les rendent ; quand une valeur n'est pas rendue,
elle dit qu'elle ne l'est pas, plutôt que de la calculer.

## Les commandes : l'aide

L'aide est la liste des commandes : ce que chacune rend, ses arguments et ses codes de sortie. Ce
skill n'en recopie rien ; affiche-la, depuis la racine d'un clone du dépôt :

    pnpm --silent --dir packages/core run tirelire aide

## D'où viennent les données

- Le fichier que l'application exporte (Réglages, « Exporter le fichier SQLite »), posé **hors du
  clone du dépôt** : aucune donnée bancaire réelle n'entre dans le dépôt (D84).
- Ou l'exemple de l'application, inventé, qui se lit sans aucun fichier : pour essayer sans aucune
  donnée réelle.

## Ce qui sort, avant toute lecture d'un fichier réel

Dis-le à l'utilisateur avant de lire un fichier réel :

- la commande lit le fichier sur la machine où elle tourne, n'y écrit rien, et ne fait partir aucune
  requête (I7) ;
- mais ce que la session lit de sa sortie, le client de la session l'envoie à son fournisseur ;
- et une session cloud garde le fichier dans son conteneur le temps de la session.
