# Cibles

Les cibles de distribution de Tirelire (principe 6 de la
[description du projet](description-projet.md)) : ce que chacune est, ce qui la construit et la
livre, et son état. Ce catalogue est la référence : il tient sans les issues. Il borne le champ des
agents de codage et de distribution (`docs/roles/`).

## Comment il sert

- **État** : `active` (le travail la vise, la CI la construit depuis `main`, I9), `de côté` (le code
  existe, on n'y touche pas) ou `plus tard` (rien n'est fait, rien ne se fait pour elle).
- **Étiquettes** : `cible:webapp`, `cible:relais`, `cible:apk`, `cible:ios`,
  `cible:ligne-de-commande`, sur les issues et les PR, plusieurs possibles. Sans étiquette, une issue vaut pour toutes les cibles actives.
- **Ni jalon ni issue par cible** : un jalon est une échéance et se ferme, une issue se ferme ; une
  cible reste. Une cible change d'état ici, à la demande du porteur.
- **Versions** : une version se travaille quand sa case de la matrice devient « prioritaire »
  (`docs/versions.md`, D87) : l'usage de la case, garanti sur ses cibles ; elle peut être prévue
  avant. La matrice repère les trous ; elle ne découpe pas le travail — les tâches s'ordonnent dans
  la version. Elle se relit : aucun outil ne la vérifie.

Une entrée donne, sur sa ligne **Construction**, les commandes entre accents graves qui la
construisent.

## Webapp · Chromium sur Android

- **Ce qu'elle est** : l'application web (PWA), ouverte ou installée depuis Chrome sur Android.
  C'est là que le porteur l'utilise surtout.
- **État** : active
- **Construction** : `pnpm build`, `pnpm --filter @tirelire/hebergement assembler`
- **Livraison** : le site assemblé (PWA, relais PHP, réglages du serveur) se dépose par FTP sur
  l'hébergement mutualisé à chaque version publiée, par son tag `v*` ; chaque push sur `main` le
  dépose à la racine de la recette (D35, D37, D83).
- **Étiquette** : `cible:webapp`

## Webapp · Chromium sur ordinateur

- **Ce qu'elle est** : la même application web, dans Chrome ou Edge sur ordinateur, ouverte ou
  installée.
- **État** : active
- **Construction** : `pnpm build`, `pnpm --filter @tirelire/hebergement assembler`
- **Livraison** : le même site que la webapp sur Android.
- **Étiquette** : `cible:webapp`

## Webapp · Firefox sur ordinateur

- **Ce qu'elle est** : l'application web dans Firefox, qui n'installe pas d'application web.
- **État** : plus tard
- **Construction** : celle de la webapp.
- **Étiquette** : `cible:webapp`

## Webapp · Safari sur ordinateur

- **Ce qu'elle est** : l'application web dans Safari sur macOS.
- **État** : plus tard
- **Construction** : celle de la webapp.
- **Étiquette** : `cible:webapp`

## Webapp · Safari sur iPhone et iPad

- **Ce qu'elle est** : l'application web dans Safari sur iOS et iPadOS, ajoutée ou non à l'écran
  d'accueil (C4).
- **État** : plus tard
- **Construction** : celle de la webapp.
- **Étiquette** : `cible:webapp`

## Relais PHP seul

- **Ce qu'elle est** : le relais de synchronisation (I8), seul, sur un serveur web existant qui sert
  du PHP ; il ne porte aucun usage.
- **État** : active
- **Construction** : `pnpm --filter @tirelire/hebergement assembler`
- **Livraison** : `apps/hebergement/serveur/relais.php`, déposé avec le site ; à recopier tel quel
  sur un autre serveur.
- **Étiquette** : `cible:relais`

## Ligne de commande sur ordinateur

- **Ce qu'elle est** : le moteur de calcul et sa consigne de travail, pour un LLM extérieur (U9) : la
  ligne de commande du cœur en une archive, qui ne demande que Node 22 ou plus récent (D105). Une seule
  archive pour Linux, macOS et Windows ; les tests la jouent sous Linux, et aucun ne garde macOS ni
  Windows.
- **État** : active
- **Construction** : `pnpm --filter @tirelire/ligne-de-commande assembler`
- **Livraison** : `tirelire-ligne-de-commande.zip`, joint à la release de chaque version publiée, par son
  tag `v*` ou forcée ; si elle ne se construit pas, la release ne sort pas (D83). Un push sur `main` la
  construit sans rien déposer ni publier.
- **Étiquette** : `cible:ligne-de-commande`

## APK Android

- **Ce qu'elle est** : l'application emballée par Capacitor, installée hors magasin (C7).
- **État** : de côté
- **Exception** : la lecture de la banque s'y fait, sur un geste et à l'ouverture (D109), à la demande du porteur (#999,
  #1011) ; la `v0.8` s'y vérifie pour cela seul.
- **Construction** : `./gradlew --no-daemon assembleRelease`, seulement à un tag `v*`.
- **Livraison** : l'APK signé par la clé du porteur, publié dans la release du tag. Provisoirement, en
  attendant cette clé, sans aucun des quatre secrets, il est signé par la clé de test du dépôt ; sur un
  réglage raté, il manque à la release (D84).
- **Étiquette** : `cible:apk`

## Application Apple

- **Ce qu'elle est** : une application native pour iPhone et iPad.
- **État** : plus tard
- **Construction** : aucune.
- **Étiquette** : `cible:ios`

## Relais Node

- **Ce qu'elle est** : le relais de `apps/relay`, publié dans une release pour qui a un serveur Node.
- **État** : plus tard
- **Construction** : aucune.
- **Étiquette** : `cible:relais`

## Fichier HTML unique

- **Ce qu'elle est** : l'application en un seul fichier, à ouvrir d'un double-clic (C3).
- **État** : plus tard
- **Construction** : aucune.

## Application de bureau

- **Ce qu'elle est** : une application installée sur Windows, macOS ou Linux.
- **État** : plus tard
- **Construction** : aucune.

Les deux dernières n'ont pas d'étiquette : elle se crée quand la cible devient active.

## Matrice usages × cibles

Les usages sont ceux de la description. Seules les cibles actives portent une priorité ; toute case
d'une cible de côté ou à venir vaut « à venir ». Le relais PHP ne porte aucun usage : « sans objet »
partout (il sert I8). La ligne de commande porte U9, et lui seul : ce que fait l'application s'y fait
aussi (I12), et ce sont les webapps qui garantissent les autres usages.

| Usage | Webapp · Chromium sur Android | Webapp · Chromium sur ordinateur | Relais PHP seul | Ligne de commande sur ordinateur |
|---|---|---|---|---|
| U1 · Budget seul | **prioritaire** | **prioritaire** | sans objet | sans objet |
| U2 · Budget et virements permanents | **prioritaire** | **prioritaire** | sans objet | sans objet |
| U3 · Budget sans virements validés, puis import | **prioritaire** | **prioritaire** | sans objet | sans objet |
| U4 · Budget reconstruit depuis l'historique | **prioritaire** | **prioritaire** | sans objet | sans objet |
| U5 · Import seul | **prioritaire** | **prioritaire** | sans objet | sans objet |
| U6 · Couple aux revenus inégaux | à venir | à venir | sans objet | sans objet |
| U7 · Colocation | à venir | à venir | sans objet | sans objet |
| U8 · Vacances entre amis | à venir | à venir | sans objet | sans objet |
| U9 · Un LLM se sert du moteur | sans objet | sans objet | sans objet | à venir |
| U10 · Un LLM aide dans l'application | **prioritaire** | **prioritaire** | sans objet | sans objet |

U9 est « à venir » tant que son parcours (I3) n'est pas vert. Il n'a pas de version à lui : la ligne de
commande avance avec chaque version (porteur, 22/12, #609).
