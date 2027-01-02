---
name: lire-ecrire-fichier
description: Lit un fichier SQLite de Tirelire, ou l'exemple de l'application, tel que l'application le montrerait — soldes, plan, alertes, opérations —, et y écrit aussi, comme une instance de l'application — importer un relevé, classer, ventiler, rapprocher, saisir, construire et corriger le budget (comptes, revenus et charges fixes, tirelires et besoins, catégories), le construire ou le reprendre d'ensemble, comme l'assistant, par le budget JSON, répondre à ce que le plan propose (ordres permanents, opérations prévues, manque d'une échéance), régler la période, le coussin et l'arrondi, sauvegarder le fichier, en remplacer les données, le synchroniser avec les autres appareils par le relais —, seulement ce que l'utilisateur a validé, par la ligne de commande du cœur ; ce qui a été écrit revient à l'application par le relais ou par un paquet. La session entre dans le jeu de données comme un LLM, que l'utilisateur autorise dans l'application, et propose de se faire radier en finissant. À charger quand une session doit lire, commenter ou modifier les données d'un fichier de Tirelire.
---

# Lire et écrire un fichier de Tirelire

## D'abord, la consigne

Avant tout, lis en entier, dans le clone du dépôt, les deux parties de la consigne de travail, dans cet ordre :

1. `packages/core/consigne-llm.txt` : pour tout LLM qui se sert de Tirelire ; à la place de « {{LES MOTS DE L'ÉCRAN}} »,
   lis les deux premières colonnes du tableau de `docs/glossaire.md`, « Les mots de l'écran », que la construction y met ;
2. `packages/core/consigne-ligne-de-commande.txt` : pour qui travaille par la ligne de commande, sur la
   machine où est le fichier.

C'est la consigne que porte l'archive livrée à un LLM extérieur (D105) ; ce skill n'en recopie rien. Il dit
seulement ce qui est propre à une session qui a le dépôt.

## Appeler la ligne de commande

Depuis la racine d'un clone du dépôt, l'aide, et de même chaque commande qu'elle liste :

    pnpm --silent --dir packages/core run tirelire aide

## Le clone est le dossier du programme

- Ce que la consigne dit du « dossier du programme » vaut ici pour le clone entier, `packages/core` compris.
- Aucune donnée bancaire réelle n'entre dans le dépôt, ni ne se versionne jamais (D84) : ni le fichier, ni
  un relevé, ni un budget JSON, ni une copie, ni un paquet, ni une invitation.
- La ligne de commande s'installe et se met à jour avec le clone. Quand un format est d'une autre version,
  c'est donc le clone, ou l'application, qui est à mettre à jour.
- Une session cloud est un environnement cloud : ce que la consigne en dit vaut pour elle.
