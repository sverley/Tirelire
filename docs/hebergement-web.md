# Tirelire sur un hébergement web mutualisé

Tirelire n'a pas besoin de serveur applicatif : toute la logique tourne dans le navigateur et
les données restent sur chaque appareil (IndexedDB). Un hébergement web classique — Apache +
PHP, comme les offres « Hébergement web » d'OVHcloud, sans VPS — suffit donc pour :

1. **servir la PWA** (fichiers statiques), installable depuis le navigateur du téléphone comme
   depuis un ordinateur ;
2. **héberger le relais de synchronisation** (`relais.php`), qui stocke des paquets chiffrés
   côté client et ne peut pas les lire — même contrat que le relais Node de `apps/relay` ;
3. **servir la page de retour de la banque** (`banque.html`), pour l'application Android (« La page de retour de la banque »).

Node.js n'est pas disponible sur l'hébergement mutualisé OVHcloud (seulement sur les offres
Cloud Web et les VPS) ; le relais est donc réécrit en PHP, sans dépendance.

## Contenu du dossier `apps/hebergement`

| Fichier | Rôle |
|---|---|
| `serveur/relais.php` | le relais : `POST /r/<salon>` dépose une enveloppe, `GET /r/<salon>?site=&after=` rend celles des autres appareils, `DELETE /r/<salon>` les efface toutes, et ferme le salon s'il porte une enveloppe ; son contrat est dans `docs/synchronisation.md` (« Le contrat du relais ») |
| `serveur/.htaccess` | HTTPS forcé, réécriture `/r/<salon>` → `relais.php`, types MIME, ce que le serveur dit au navigateur (« Les règles données au navigateur »), cache, dossiers interdits |
| `serveur/.ovhconfig` | PHP 8.3 sur conteneur `stable64` (à garder, ou à fusionner avec un `.ovhconfig` existant à la racine) |
| `serveur/donnees/` | ce que garde le relais, jamais servi (`Require all denied`) : un fichier `<salon>.depots.jsonl` par salon, sa génération et son compteur en tête, et `relais.etat.jsonl`, la date du dernier passage d'effacement. Un `<salon>.jsonl` vient du relais d'avant ce contrat : il ne se lit plus et s'efface de même |
| `serveur/relais.config.exemple.php` | pour déplacer `donnees` hors du dossier web (recommandé quand on a accès au dossier parent de `www`) |
| `assembler.mjs` | construit la PWA avec le bon préfixe et produit `dist/` et `tirelire-hebergement.zip` |
| `relais.test.mjs` | vérifie le relais PHP avec le serveur intégré de PHP (sauté si `php` est absent) |
| `contrat-relais-673-harnais.test.mjs`, `effacer-limiter-913-harnais.test.mjs` | vérifient le contrat du relais, par le même test, sur le relais PHP et sur le relais Node |
| `deposer.sh` | dépôt du site par FTPS ou SFTP (`lftp`), utilisé par la CI et à la main |
| `deposer.test.mjs` | vérifie le dépôt contre un vrai serveur FTP local (sauté si `lftp` ou `pyftpdlib` manquent) |
| `ftp-d-essai.mjs` | le serveur FTP local de ces tests, sur un port libre |
| `verifier.sh` | vérifie un site en ligne (accueil, relais, protections, commit servi) ; la CI de production publie son diagnostic |
| `apercu.sh` | l'instance de recette : aperçu d'une PR, déposé dans `<dossier>/pr-<numéro>` et retiré à la fermeture ; à sa racine, la version de développement |
| `trier-apercu.sh` | ce qu'un aperçu dépose de l'archive de sa PR : ses fichiers statiques, avec le relais et les réglages du serveur de `main` (#945) |
| `trier-apercu-945-harnais.test.mjs` | vérifie ce tri, sur des archives inventées et sur le site réellement assemblé |
| `case-apercu.sh` | la case de l'aperçu dans la description d'une PR : son état, et ce qu'elle dit du commit en ligne (#175) |

## Installer

1. Récupérer `tirelire-hebergement.zip` dans la dernière release (tag `v*`, construite pour la racine
   d'un domaine ou sous-domaine), ou l'assembler soi-même pour un sous-dossier :
   `TIRELIRE_BASE=/tirelire/ pnpm --filter @tirelire/hebergement assembler`.
2. Déposer le contenu de `dist/` par FTP/SFTP dans `www/` (ou `www/tirelire/`). Les fichiers
   `.htaccess` et `.ovhconfig` sont cachés : vérifier qu'ils sont bien transférés.
3. Activer le certificat SSL (Let's Encrypt, inclus chez OVHcloud) : la PWA et le service
   worker exigent HTTPS.
4. Ouvrir l'adresse, puis « Plus → Synchronisation → Inviter un autre appareil » : l'adresse du
   relais est proposée d'office (le site lui-même), avec ce que le serveur verra et ne verra pas. « Utiliser ce
   relais » y dépose les données chiffrées, puis montre l'invitation. Sur l'autre appareil, à la même personne ou à
   une autre, la scanner ou la coller, puis « Rejoindre ». Les deux écrans montrent un même nombre : « Approuver », sur le premier, et tout
   arrive. Il n'y a rien d'autre à saisir.

Le premier déploiement est le vrai test des règles `.htaccess` (réécriture et HTTPS) : elles
sont écrites pour Apache 2.4 tel que configuré chez OVHcloud, mais n'ont été vérifiées ici
qu'avec le serveur intégré de PHP.

## Les règles données au navigateur

La page n'exécute que son code et ne joint personne sans un choix de l'utilisateur (D106).

- **Dans la page** (`apps/web/index.html`, `Content-Security-Policy`) : elles valent sur tout serveur, et dans l'APK. Ne
  s'exécutent que les scripts et le WebAssembly du site ; la page ne joint que sa propre adresse, une adresse en `https://`, et la
  machine même en `http://` ; elle ne charge rien d'ailleurs et n'envoie aucun formulaire. Les styles écrits dans la
  page restent permis : l'application s'en sert.
- **En en-têtes** (`serveur/.htaccess`, module `mod_headers` d'Apache) : aucune autre page n'affiche le site dans la sienne ; le
  type annoncé d'un fichier est le bon ; aucune adresse de provenance n'est transmise ; HTTPS toujours, un an, pour ce seul nom
  d'hôte et sans préchargement ; les capacités du navigateur dont l'application ne se sert pas sont fermées, la caméra
  restant permise à la page. Sans ce module, le site est servi sans ces en-têtes. Un aperçu `pr-<numéro>` porte les mêmes.

Une adresse, une ressource ou une capacité nouvelle dont l'application aurait besoin s'ajoute à ces règles, sinon le navigateur la
refuse, et le dit dans sa console.

## La page de retour de la banque

Qui lit sa banque dans l'application Android ou par la ligne de commande donne son accord sur la page de la banque, dans un
navigateur ; Enable Banking le ramène ensuite à une adresse déclarée d'avance (D109). Le site en sert une, `banque.html`, à côté de
l'application et sous le même préfixe.

- **Ce qu'elle fait** : elle lit son adresse, et dit si la banque a donné son accord, s'il a été refusé, ou s'il n'a pas abouti,
  avec le motif rendu. Son bouton « Revenir dans Tirelire » ouvre l'application Android avec cette adresse ; « Copier l'adresse » sert à la coller
  dans l'application ou à la donner à la ligne de commande. Elle n'envoie rien et ne garde rien.
- **Ce que le serveur en voit** : l'adresse demandée, donc un code d'accord et le repère de la demande, que son journal peut garder.
  Aucune donnée des comptes n'y est, et ce code ne s'échange qu'avec la clé, qui reste sur l'appareil.
- **Sa règle** : dans la page, comme pour l'application, mais plus étroite : ne s'exécute que son script, nommé par son
  empreinte, et elle ne joint personne. Le serveur demande de ne pas la garder (`Cache-Control: no-store`), et le service worker la
  lui laisse toujours.

Un navigateur où l'application web est installée dans une version d'avant cette page ouvre l'application à sa place : la mettre à
jour d'abord.

## Mises à jour et dépôt automatique

La production ne suit que les versions publiées (#233) : à un tag `v*`, après les tests au seuil 3,
la CI assemble le site, le **dépose par FTP en production** si les secrets sont renseignés, et joint
`tirelire-hebergement.zip` à la release, avec l'archive de la ligne de commande
(`tirelire-ligne-de-commande.zip`, D105), sans laquelle la release ne sort pas, et l'APK s'il est
construit et signé comme le dit D84 (la clé du porteur ; provisoirement, sans aucun secret, la clé de test) : sans lui, la release sort avec les deux archives, et le résumé de l'exécution dit pourquoi. À chaque push
sur `main`, elle dépose `main` à
la racine de la recette, la version de développement (plus bas) ; ni un push sur `main`, ni un
lancement manuel ne touchent la production. Sans secrets, le job de dépôt le dit dans son résumé et
ne fait rien d'autre : l'archive reste téléchargeable.

### Où vivent les identifiants, et le risque accepté (#176)

Le dépôt est public pour le moment, pour les quotas (porteur, 23 décembre 2026) ; il doit repasser
privé, sur l'offre gratuite, où GitHub ne fournit pas les environnements. Les identifiants FTP vivent
**au niveau du dépôt** (Settings → Secrets and variables → Actions → *Repository secrets*), avec les
variables ci-dessous (*Repository variables*). Les jobs de dépôt déclarent encore l'environnement
`depot-ftp`, qui ne protège pas des identifiants rangés à ce niveau : la protection de #155 ne
reviendrait, sur un dépôt public ou une offre payante, qu'en les rangeant dans cet environnement et en
les retirant du niveau du dépôt.

Risque accepté par le porteur : au niveau du dépôt, les identifiants sont lisibles par tout workflow
lancé depuis une branche du dépôt, y compris un workflow que la branche ajoute elle-même, dès son
premier `push`, avant toute PR ni relecture. Aucun harnais ne peut le garder : un test ne lit que les
workflows de `main`. La recette et la production partagent le même compte FTP : ce qui fuit donne
accès aux deux. Ce qui borne le risque :

- D83 interdit aux agents de créer ou de modifier un workflow, sauf quand l'issue le demande ;
- au Ready, une PR qui modifie `.github/workflows/` ou `.github/actions/` porte l'étiquette « touche
  un workflow » (`pret.yml`, lu sur `main`) : le porteur le voit avant de fusionner ;
- un utilisateur FTP dédié, limité au dossier des sites, réduit ce qu'une fuite ouvre.

### Passer le dépôt en privé sans casser la CI

Dans cet ordre, tant que le dépôt est public. Les identifiants étant déjà au niveau du dépôt
(ci-dessus), les étapes 1 à 3 sont faites ; elles restent écrites pour le cas où ils seraient revenus
dans l'environnement :

1. Fusionner la PR de #176 (règle, étiquette, cette page).
2. Settings → Environments → `depot-ftp` : relever les noms des *Environment variables* (`TIRELIRE_*`)
   et leurs valeurs ; les secrets ne se relisent pas, reprendre leurs valeurs chez OVHcloud (et
   l'adresse de recette, `TIRELIRE_DEV_SITE_URL`, chez soi).
3. Settings → Secrets and variables → Actions : créer au niveau du dépôt `OVH_FTP_HOST`,
   `OVH_FTP_USER`, `OVH_FTP_PASSWORD`, `TIRELIRE_DEV_SITE_URL` et les variables relevées. Tant que le dépôt est public,
   l'environnement garde la priorité : rien ne change encore.
4. Settings → General → *Danger Zone* → *Change visibility* → privé.
5. Constater : le prochain push sur `main` dépose et vérifie la racine de la recette, la prochaine
   version publiée la production (le résumé de leur job ne dit pas que des secrets manquent) ;
   l'aperçu d'une PR, case cochée, se dépose.

Laisser l'environnement `depot-ftp` en place : il ne gêne pas en privé, et reprend effet sur un dépôt
public quand les secrets y sont et ne sont plus au niveau du dépôt, ce qui referme #155 ; il doit alors
admettre, outre `main`, les tags `v*`, qui déposent la production. En privé, les
minutes d'Actions (2 000 par mois) et le stockage des artefacts (500 Mo ; gardés un jour,
les aperçus 7 jours) sont comptés ; les dépasser arrête la CI jusqu'au mois suivant.

### Les secrets

| Secret | Valeur | Où la trouver |
|---|---|---|
| `OVH_FTP_HOST` | `ftp.clusterXXX.hosting.ovh.net` (un `ftp://` ou un chemin collé par mégarde sont retirés) | espace client OVHcloud → Hébergements → *FTP - SSH* |
| `OVH_FTP_USER` | l'utilisateur FTP (souvent le nom de l'hébergement) | même onglet |
| `OVH_FTP_PASSWORD` | son mot de passe | à (re)définir depuis le même onglet |

Le mot de passe ne doit contenir ni guillemet double ni barre oblique inverse (il est passé tel
quel à `lftp`). Un utilisateur FTP dédié, limité au dossier du site, est préférable au compte
principal.

### Réglages facultatifs (mêmes écrans, onglet *Variables*)

| Variable | Défaut | Rôle |
|---|---|---|
| `TIRELIRE_BASE` | `/` | sous-dossier d'installation de la production (`/tirelire/` par exemple) ; la recette est toujours à la racine de son sous-domaine |
| `TIRELIRE_FTP_DOSSIER` | `www` | dossier distant de la production (`www/tirelire` pour un sous-dossier) |
| `TIRELIRE_FTP_PROTOCOLE` | `ftps` | `ftps` (FTP chiffré, port 21) ou `sftp` (port 22) |
| `TIRELIRE_FTP_VERIFIER_CERTIFICAT` | `oui` | passer à `non` seulement si le certificat du serveur FTP ne correspond pas à son nom |
| `TIRELIRE_FTP_NETTOYER` | `non` | `oui` supprime du serveur les fichiers absents du site, en production comme à la racine de la recette (les anciens fragments restent utiles aux appareils pas encore rechargés) |
| `TIRELIRE_SITE_URL` | aucun | adresse publique de la production, vérifiée après chaque dépôt en production ; sans elle, le site est déposé mais pas vérifié en ligne. C'est aussi le site dont l'APK propose la page de retour de la banque ; sans elle, il n'en propose aucune |

Le dossier visé (`TIRELIRE_FTP_DOSSIER`) doit être celui qu'un domaine sert vraiment. Chez
OVHcloud, la racine FTP contient `www`, racine du domaine principal ; tout autre dossier n'est
servi que s'il est déclaré comme racine d'un domaine ou sous-domaine dans l'onglet *Multisite* de
l'hébergement. Un transfert peut donc réussir sans que le site soit visible : c'est ce que
`TIRELIRE_SITE_URL` permet de détecter tout de suite.

### Ce que fait le dépôt

`apps/hebergement/deposer.sh` (lancé par la CI, utilisable aussi à la main) transfère avec `lftp`
en deux passes : d'abord tout sauf `index.html`, `sw.js`, `registerSW.js` et
`manifest.webmanifest`, puis ces fichiers d'entrée — ainsi personne ne charge une page qui
pointerait vers des ressources pas encore montées. Sont **toujours** exclus, à l'envoi comme au
nettoyage : `donnees/*.jsonl` (tout ce que range le relais, compteurs et générations compris) et
`relais.config.php` (la configuration locale du relais), plus ce que l'appelant désigne par
`GARDER` : à la racine de la recette, les aperçus et le `robots.txt`.

La CI vérifie ensuite le site en ligne avec `apps/hebergement/verifier.sh` : la page d'accueil
répond et parle bien de Tirelire, `/r/<salon>` répond `200` en JSON (donc la réécriture
`.htaccess` fonctionne et PHP s'exécute), un salon invalide est refusé (`400`), le dossier
`donnees/` n'est pas servi, et `http://` redirige vers `https://`. Avec `COMMIT_ATTENDU`, il
vérifie aussi que la page d'accueil porte ce commit (`<meta name="tirelire-commit">`, posée par
l'assembleur quand `TIRELIRE_COMMIT` est donnée). Toutes les vérifications sont
jouées, jamais interrompues à la première : en cas d'échec, le diagnostic complet (codes HTTP,
types de contenu, début des réponses) est publié en commentaire du commit, lisible depuis un
téléphone. Le même script se lance à la main :

```sh
ADRESSE_SITE=https://tirelire.sim-dev.eu bash apps/hebergement/verifier.sh
```

L'entrée manuelle du workflow (onglet Actions → *Lancer le workflow*), sur `main`, redépose `main` à
la racine de la recette, jamais la production ; elle propose `essai-a-blanc`, qui liste ce qui serait
transféré sans rien envoyer, et `ignorer`, qui saute le dépôt.

À la main, sans la CI :

```sh
pnpm --filter @tirelire/hebergement assembler
HOTE=ftp.clusterXXX.hosting.ovh.net UTILISATEUR=moncompte MOTDEPASSE=… \
  bash apps/hebergement/deposer.sh
```

Le service worker met les appareils à jour au chargement suivant.

## Aperçu de chaque PR sur l'instance de recette

Une PR a son aperçu quand le porteur le demande (#175) : le site du dernier commit de sa branche,
construit pour le sous-dossier `pr-<numéro>` d'une instance de recette, déposé par
`apercu.sh deposer` dans `<TIRELIRE_DEV_FTP_DOSSIER>/pr-<numéro>`, puis vérifié en ligne par
`verifier.sh`, commit servi compris. La fermeture de la PR (fusion ou abandon) supprime ce
sous-dossier entier, paquets du relais compris (`apercu.sh retirer`), sans tests ni build.
L'adresse de recette ne s'écrit nulle part en clair dans le dépôt, et le diagnostic d'un dépôt reste
dans le journal de la CI.

La demande est une case de la description de la PR, « Aperçu du dernier commit en recette »,
qu'ajoutent le modèle de PR et, s'il manque, le passage en Ready (`pret.yml`) ; elle est tenue par
`apps/hebergement/case-apercu.sh`. Sans elle cochée, rien n'est jamais déposé, et les agents ne la
cochent jamais. Au passage en Ready, rien ne se dépose : `apercu.yml` attend seulement toute la CI
(`ci.yml` et `validation.yml`) sur le dernier commit, termine le statut « Toute la CI sur ce commit »
et, si l'une rougit, le dit en commentaire. Quand le porteur coche la case, `depot-apercu.yml`
vérifie, sans attendre, que la PR est prête et que ces deux workflows ont fini au vert sur le dernier
commit (#169), avec le site assemblé, et que la case a été cochée par le propriétaire du dépôt.
Sinon rien n'est déposé, la case redevient vide, et un
commentaire de la PR dit pourquoi, avec le lien de l'exécution en cause. Après le dépôt, la case dit
quel commit est en ligne : cochée tant que c'est le dernier commit, décochée dès qu'un commit arrive
(`suivi.yml`) ou si le dépôt échoue (l'aperçu en ligne est alors dit incertain, et un commentaire
donne le lien du journal). Cocher ou décocher la case n'est pas un changement de la PR (#168).
Aucun réglage du dépôt n'est à ajouter pour la case : les identifiants restent ceux de la production,
et les réglages de recette ceux décrits plus bas.

Un aperçu ne dépose de sa PR que des fichiers statiques (#945). Tout ce que le serveur exécute ou lit
comme réglage — `relais.php`, `relais.config.exemple.php`, chaque `.htaccess`, `.ovhconfig` — est celui
de `main` au moment du dépôt. Avant tout transfert, `trier-apercu.sh` ouvre l'archive de la PR et
n'en admet que les extensions que l'application construite contient (`html`, `js`, `css`, `svg`, `wasm`,
`webmanifest`) : un autre fichier — PHP, `.user.ini`, fichier caché, extension inconnue, ou double
extension dont une partie s'exécute, comme `x.php.js` — arrête le dépôt, qui le nomme. Une extension
nouvelle s'ajoute dans ce script, et ne vaut qu'une fois sur `main`.

La raison : le PHP d'un aperçu s'exécute sur l'hébergement **sous le même compte que la production**, et
peut lire ou écrire tout ce que ce compte atteint, le site de production compris. Le porteur en avait
accepté le risque « pour le moment » (#165, 23/09), le serveur ne gardant pas de données. Depuis la
`v0.5`, la production sert une application qui tient de vraies données : un site modifié servirait un code
qui les lit une fois ouvertes, ce que ni les règles données au navigateur (D106) ni la protection de
l'appareil (D107) n'empêchent.

Une PR qui modifie le relais ou les réglages du serveur ne les voit donc pas dans son aperçu, et une PR
qui y ajoute un fichier n'a pas d'aperçu avant sa fusion. Leurs tests les exercent :
`relais.test.mjs`, `contrat-relais-673-harnais.test.mjs` et `effacer-limiter-913-harnais.test.mjs` pour le
relais ; `regles-du-navigateur-912-harnais.test.mjs`, sur un vrai Apache, pour les en-têtes de `.htaccess`,
sa redirection vers HTTPS et son refus des paquets. La réécriture `/r/<salon>` et `.ovhconfig` ne se
constatent qu'en ligne, par `verifier.sh`, à la racine de la recette, une fois sur `main`.

Les workflows de la PR et ceux de `main` ne se mélangent pas (#155) — mais, les identifiants étant au
niveau du dépôt, un workflow ajouté par la branche peut les lire (#176, ci-dessus). `ci.yml`, lu dans la branche,
assemble le site de la PR sans identifiant ni réglage de recette, et le garde en artefact
(`apercu-pr-<numéro>`). `depot-apercu.yml`, lu sur `main` (`pull_request_target`), vérifie cette exécution et le reste de la CI,
reprend l'artefact et le dépose, dans un job de l'environnement `depot-ftp` qui n'extrait que `main`
et n'exécute rien de la PR : les scripts de dépôt qui tournent, et donc le bornage à
`<dossier>/pr-<numéro>`, sont ceux de `main`, que la PR les modifie ou non. Le retrait se fait de
même. Une PR qui modifie `apercu.yml`, `depot-apercu.yml` ou ces scripts n'en voit l'effet qu'une fois fusionnée.

Sur une PR, le site ne s'assemble qu'une fois par passage, dans `ci.yml` (job « Assemblage de
l'aperçu de la PR ») : pour le sous-dossier `pr-<numéro>`, sans lire les réglages de la recette. Il
se construit donc même quand ces réglages manquent ; seul le dépôt n'a pas lieu. L'assemblage pour la racine, son artefact
et sa publication restent à `main`, aux tags `v*` et au lancement manuel (#153).

La recette est une origine distincte de la production (un sous-domaine, en HTTPS) : les aperçus et
la version de développement y partagent un même stockage navigateur, jamais celui de la production.
Chaque aperçu enregistre son service worker sur la portée de son sous-dossier. Le `robots.txt` de la
racine de la recette se pose à la main ; aucun job n'y touche.

## La version de développement à la racine de la recette

À chaque push sur `main` (#233), le job « Version de développement à la racine de la recette » de
`ci.yml` dépose `main`, assemblé pour `/`, à la racine de la recette (`TIRELIRE_DEV_FTP_DOSSIER`)
par `apercu.sh racine-deposer`, puis le vérifie en ligne à `TIRELIRE_DEV_SITE_URL` par
`verifier.sh`, comme la production. Mêmes réglages que les aperçus, mêmes refus avant tout transfert
(`apercu.sh`, ci-dessus), et le dossier de la production ne peut pas être sous cette racine. Le
diagnostic reste dans le journal de la CI : l'adresse de recette ne s'écrit nulle part.

Cette racine porte aussi ce qui ne vient pas du site : les aperçus (`pr-<numéro>`), le `robots.txt`
posé à la main, les paquets du relais de la recette et sa configuration. Le dépôt les laisse en
place, nettoyage compris (`TIRELIRE_FTP_NETTOYER`) : `deposer.sh` les exclut de l'envoi comme du
nettoyage. Chaque aperçu reste servi par lui-même : le service worker de la version de
développement, dont la portée couvre toute la recette, laisse au serveur les navigations vers
`pr-<numéro>` (`navigateFallbackDenylist`, `apps/web/vite.config.ts`), et l'aperçu enregistre
ensuite le sien, sur son sous-dossier.

Mêmes secrets `OVH_FTP_*` que la production, au même endroit. La recette n'a qu'un secret propre,
par exception : son adresse, que le dépôt ne doit pas montrer (#156). Une variable s'écrit en clair
dans les journaux de la CI, lisibles par tous tant que le dépôt est public ; un secret y est masqué.
`apercu.sh` masque en plus les autres formes de l'adresse (hôte seul, minuscules), n'écrit que le
sous-dossier `pr-<numéro>`, et le job de dépôt ne la fait passer par aucune sortie d'étape. Deux
réglages, sans valeur par défaut :

| Réglage | Nature | Rôle |
|---|---|---|
| `TIRELIRE_DEV_SITE_URL` | secret | adresse de la recette, en `https://`, racine d'un sous-domaine ; chaque aperçu est servi à `<adresse>/pr-<numéro>/` |
| `TIRELIRE_DEV_FTP_DOSSIER` | variable | dossier FTP que la recette sert (sa racine déclarée dans *Multisite*) |

Le secret se range là où sont les secrets `OVH_FTP_*` : au niveau du dépôt (plus haut). La variable de même nom, si
elle existe encore, se supprime : elle n'est plus lue, et sa valeur se lit dans les réglages.
L'adresse reste découvrable par les registres publics de transparence des certificats ; le secret
évite seulement qu'elle se lise depuis le dépôt.

Si l'un manque, ou vaut son équivalent de production (`TIRELIRE_FTP_DOSSIER`, `www` par défaut ;
`TIRELIRE_SITE_URL`, adresse ou origine), `apercu.sh` s'arrête avant tout transfert et nomme la
variable en cause. Il ne dépose ni ne supprime rien ailleurs que dans `<dossier>/pr-<numéro>`.

## Sécurité et limites

- Le salon et la clé de lecture viennent de la clé du jeu de données, tirée au sort et transmise par
  invitation : rien n'est à choisir. Le serveur voit le salon, dans l'adresse, mais jamais la clé, qui ne
  s'en déduit pas ; il ne connaît que des blobs AES-GCM, l'heure de leur dépôt, et, pour chaque appareil, un pseudonyme propre
  au salon. Ne publier ni une invitation, ni l'adresse d'un
  salon.
- La place est bornée, sans réglage : 100 Mio par salon, 2 Gio pour tout le relais, et plus aucun salon neuf
  au-delà de 1 Gio. Un dépôt de trop est refusé (`507`) sans rien effacer ; lire et effacer restent possibles.
  Le calcul ne regarde que la taille des fichiers, et ne retient ni adresse internet, ni autre trace de qui dépose.
  Le nombre de salons n'est borné que par là.
- Un dépôt est gardé 90 jours, puis effacé, à la requête suivante : rien à programmer ni à lancer. Un appareil du jeu
  peut le faire effacer plus tôt, avec tout son salon : en arrêtant le relais, s'il le choisit, et en radiant un appareil.
  Radier ferme en plus l'ancien salon : il ne garde que l'annonce, et refuse pour toujours tout dépôt et tout effacement
  (`409`), même de qui a été écarté.
  Il ne reste d'un salon effacé que sa génération, son compteur et, s'il l'est, qu'il est fermé. Qui connaît le salon peut l'effacer, ou le fermer : les appareils
  gardent leurs données, et redemandent ce qu'ils n'avaient pas lu.
- Écriture sous verrou `flock` : deux appareils qui poussent en même temps n'obtiennent
  jamais le même `id`. Un fichier réécrit prend la place de l'ancien d'un seul geste : un arrêt brutal ne
  perd aucun dépôt accepté.
- Les données de Tirelire ne sont **pas** sur le serveur : perdre l'hébergement ne perd rien,
  pas même les paquets pas encore tirés : à la synchronisation suivante, chaque appareil redépose
  tout son état. La sauvegarde reste l'export de la
  base depuis l'application.
