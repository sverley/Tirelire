# Synchronisation entre appareils

Quatre transports, un seul protocole (`packages/core/src/sync.ts`), et la même enveloppe chiffrée
partout (`packages/core/src/enveloppe.ts`), qui ne s'ouvre qu'avec la clé du jeu de données :

| Transport | Où | Serveur | État |
|---|---|---|---|
| Paquet (fichier JSON, chiffré) | Réglages, et la ligne de commande | aucun | sur `main` |
| Direct WebRTC, messages chiffrés, signalisation par QR code ou copier-coller | Plus → Synchronisation | aucun (un STUN public pour sortir du réseau local) | sur `main`, testé entre deux navigateurs |
| Relais privé (`apps/relay`), paquets chiffrés côté client | Plus → Synchronisation | le tien, Node sans dépendance | sur `main`, testé de bout en bout |
| Même relais en PHP (`apps/hebergement`), servi avec la PWA par un hébergement mutualisé | Plus → Synchronisation (adresse proposée d'office) | hébergement web Apache + PHP, sans VPS | sur `main`, testé avec le serveur intégré de PHP (voir `docs/hebergement-web.md`) |

## Protocole

Le fichier est un état (D58) : chaque ligne porte l'horloge logique de sa dernière écriture, qui
nomme l'instance qui l'a faite. Ce qu'une instance **sait** (`knowledge`) est, pour chaque instance, la plus
grande horloge jusqu'à laquelle elle a tout reçu d'elle.

L'horloge d'une ligne : 13 chiffres pour la milliseconde, 4 hexadécimaux pour le compteur, l'instance.
Une écriture prend l'heure de l'appareil, ou, si l'horloge est déjà à cette heure ou au-delà, un cran de
compteur de plus ; à `ffff`, l'horloge avance d'une milliseconde et le compteur repart de 0. Recevoir une
horloge plus grande amène l'horloge à elle ; recevoir une ligne déjà connue n'avance rien (#604). Chaque
écriture vient ainsi après tout ce que l'instance a écrit ou reçu, même quand l'heure d'un appareil est
fausse.

### Deux messages de données, trois transports

Les transports sont le direct, le relais et le fichier ; les deux relais, Node et PHP, tiennent le même
contrat et n'en font qu'un. Chaque message porte l'en-tête :

| Champ | Sens |
|---|---|
| `format` | `tirelire-etat` |
| `version` | la version du format de l'application qui l'écrit |
| `min` | la plus ancienne version qui sait le lire ; celle qui l'écrit, jusqu'à #43 |
| `dataset` | l'identité du jeu de données de l'émetteur |
| `site` | l'instance qui l'envoie |
| `type` | `demande`, `lignes`, `bye` ou `cle_remplacee` |
| `sentAt` | facultatif : l'heure de l'envoi |
| `name` | facultatif : le nom de l'appareil |

- **`demande`** `{ knowledge }` : voici ce que je sais, envoyez-moi le reste.
- **`lignes`** `{ base, knowledge, rows }` : voici les lignes au-delà de `base`, et ce que je sais.
- **`bye`**, en direct seulement et sans donnée : j'ai reçu ce que j'attendais ; ou, avec `refused`,
  pourquoi j'arrête l'échange.
- **`cle_remplacee`**, au relais seulement et sans donnée : la clé de ce jeu a été remplacée (« Changer la
  clé »).

Un champ inconnu s'ignore. Un `min` au-delà de la version de l'application demande la mise à jour de cet
appareil ; une version plus ancienne, ou un message sans `min`, d'avant ces messages, celle de l'autre.
Rien n'est alors écrit.

Une ligne s'écrit entière et la plus récente gagne, suppression logique comprise ; renvoyer une ligne déjà
connue est sans effet. Une ventilation dont une part est plus récente part avec toutes ses parts (voir
« Conflits »). Ce qu'un appareil a reçu d'un troisième fait partie de son état et se propage avec lui.

### Recevoir

`base` est **couvert** quand l'instance sait au moins autant, pour chaque instance qu'il nomme.

- Couvert, un `lignes` s'applique en entier, et l'instance apprend son `knowledge`.
- Sinon, il manque des lignes entre ce que l'instance a et ce qu'il porte : rien ne s'en écrit et rien ne
  s'en apprend, l'horloge comprise. Un fichier n'a donc jamais de trou, et ce qu'une instance déduit de ses
  lignes est juste.

### En direct

Chacun envoie sa `demande` ; l'autre répond par un `lignes` dont `base` est ce que la demande sait. Chacun
dit `bye` quand il a répondu et qu'il a écrit la réponse à sa demande. L'échange aboutit quand on a dit et
reçu `bye` : ni l'un ni l'autre n'annonce « Synchronisé » avant que l'autre ait ce qu'il attendait. Une
coupure n'écrit jamais une partie d'un message ; l'échange suivant reprend.

### Par fichier

Le paquet est un `lignes` : toutes les données (`base` vide), ou ce qu'une instance choisie ne savait pas au
dernier échange. Un fichier peut n'être jamais remis : on ne suppose connu que ce que l'autre a dit savoir.
Si `base` n'est pas couvert, il se refuse en demandant un paquet de toutes les données.

### Par le relais

Synchroniser, c'est lire tous les dépôts des autres depuis la dernière lecture, puis déposer
(`packages/core/src/depots.ts`).

- **Lire.** Tous les dépôts lus ensemble comptent : un paquet que les autres rendent applicable s'applique.
  Un paquet reste **en attente** si son `base` n'est toujours pas couvert et que son `knowledge` dépasse ce
  que l'instance sait. Elle ne garde pas ses lignes, et avance sa lecture : la réponse à sa demande
  apportera le tout.
- **Déposer ses changements** : un `lignes` ordinaire, au-delà de son dépôt ordinaire précédent, s'il a des
  lignes.
- **Demander**, ensuite : en rejoignant le jeu, quand un paquet reste en attente, après une restauration
  (« Ce qui reste à l'instance »), quand un dépôt illisible a été passé, et quand des dépôts ont été effacés
  avant d'être lus (« Retrouver ce qui manque »). L'instance ne dépose
  pas d'autre demande tant qu'aucun dépôt d'une autre n'a suivi la précédente et que le relais la garde. Elle n'en a plus besoin dès
  qu'un `lignes` dont la demande couvre `base` lui est parvenu : au relais, toujours ; en direct et par
  fichier, sauf si un paquet du relais est resté en attente. Ce besoin-là ne s'éteint alors que quand
  l'instance sait ce que disait le `knowledge` du paquet en attente : l'autre appareil peut ne pas l'avoir
  non plus. Ce besoin survit à la fermeture de l'application ; l'écran Synchronisation le dit tant que la
  demande attend.
- **Répondre**, enfin, aux demandes des autres : un `lignes` dont `base` est le `knowledge` de la demande, même
  sans aucune ligne, pour que celle qui demande sache qu'on l'a lue. L'instance ne répond pas si un dépôt
  postérieur, d'une autre instance que celle qui demande, y répond déjà : son `base` est couvert par la
  demande, et son `knowledge` couvre ce que l'instance sait. Une réponse ne déplace pas le point de départ
  des dépôts ordinaires. Interrompue, l'instance répond à la synchronisation suivante.

Un dépôt perdu se découvre ainsi au dépôt suivant de la même instance, et se comble par le relais seul,
même par une troisième instance si la première n'est jamais rouverte.

### Le contrat du relais

Le même sur le relais PHP et le relais Node (#673), vérifié par le même test. Le relais ne juge pas une
enveloppe : il la rend telle quelle, champs inconnus compris ; un relais ancien porte ainsi une enveloppe future.

- **Déposer** : `POST /r/<salon>` reçoit `{ site, envelope }`, un texte et un objet, et rend `201` et
  `{ id, generation }`. Un autre champ s'ignore. Un corps d'une autre forme ou un nom de salon invalide (autre
  chose que 8 à 64 lettres, chiffres, `-` et `_`) est refusé par `400` ; un corps de plus de 20 Mio, par `413`. Ce qui n'a pas pu
  être rangé rend une erreur, jamais un `id`.
- **Lire** : `GET /r/<salon>?site=&after=` rend `200` et `{ generation, oldest, latest, records }`. `records`
  porte, par `id` croissant, les dépôts gardés, `{ id, envelope }`, au-delà de `after` et d'un autre `site` que
  celui qui lit. `latest` est le dernier `id` donné, même effacé ; `oldest`, le plus ancien encore gardé, dépôts
  de qui lit compris, absent quand rien ne l'est. Un salon où rien n'a été déposé rend `latest: 0` et
  `records: []`, sans `generation` ni `oldest` ; le lire ne crée rien.
- **Les `id`** d'un salon partent de 1, se suivent de 1 en 1 et ne resservent jamais, même après un
  effacement ou un redémarrage.
- **`generation`** est un texte tiré au sort au premier dépôt. Un salon vidé, ou dont le compteur est perdu,
  en prend une autre à son dépôt suivant.
- **L'effacement.** Le relais garde un dépôt **90 jours**, pour des appareils qui se synchronisent une ou deux
  fois par mois. La durée est la même partout, sans réglage. Il efface du plus ancien au plus récent : ce qu'il garde se
  suit sans trou. Le contenu quitte le disque à la requête suivante sur son salon, et, pour un salon que plus
  personne n'ouvre, à une requête sur un autre, un jour au plus après l'expiration.
- **`site`**, vu du relais, est un pseudonyme de l'instance, le même à chaque fois dans un salon et différent
  dans un autre : 16 octets dérivés de la clé du jeu (« La clé »), de l'adresse du salon et de l'identité de
  l'instance. Sans la clé, il ne dit rien d'elle.

Une réponse qui ne tient pas ce contrat — un relais d'avant, une page web, une erreur — se dit, et rien n'est
écrit ni déposé. Un champ inconnu s'y ignore.

### Retrouver ce qui manque

L'instance retient, par jeu et par salon — l'adresse du relais et le salon —, un **curseur**, le dernier `id`
lu, la `generation`, le plus grand `id` qu'elle connaît, et ce qu'elle a déposé (`packages/core/src/salons.ts`).
Lire un salon ne change rien de ce qu'elle retient d'un autre. Après une lecture, le curseur vaut `latest`, qui
compte ses propres dépôts ; ceux qu'elle fait ensuite l'avancent tant qu'aucun autre ne s'y glisse.

- **Un autre relais** est un salon neuf : elle y dépose tout son état. De retour au premier, elle reprend où
  elle en était.
- **Un salon vidé, ou remis à une copie plus ancienne** : la `generation` a changé, ou `latest` est au-dessous du
  plus grand `id` connu. Elle relit depuis le début et redépose tout son état ; de même si elle le découvre à la
  réponse d'un dépôt.
- **Des dépôts effacés avant d'être lus** : `oldest` dépasse le curseur de plus de 1, ou rien n'est gardé et
  `latest` dépasse le curseur. Elle dépose une `demande`. Une demande effacée sans réponse se dépose de nouveau.
- **Un dépôt qui ne sera jamais lisible** — abîmé, d'une autre clé, d'un autre jeu, d'une version antérieure,
  ou dont le fichier refuse une ligne — se passe : rien n'en est écrit, les suivants se lisent, le curseur
  avance. L'écran dit combien ont été passés, une fois, et l'instance dépose une `demande` : ce qu'ils
  portaient revient quand une instance qui l'a synchronise.
- **Un dépôt trop récent** (son `min`, ou le `v` de son enveloppe, dépasse ce que l'application sait lire)
  arrête la lecture juste avant lui : ce qui précède s'applique, ni lui ni la suite. L'écran demande de mettre à
  jour cet appareil, qui dépose quand même ses changements.

Un relais remis à une copie ancienne, puis rempli au-delà de ce que l'instance connaît avant qu'elle ne lise, ne se
distingue pas.

### L'heure d'envoi

`sentAt` est l'heure de l'appareil émetteur, en ISO 8601 UTC à la milliseconde
(`2027-03-01T08:00:00.000Z`). Elle est facultative : absente ou illisible, le message se reçoit de même,
sans signal. Elle ne se garde pas.

### La clé

Un jeu de données a une clé : 32 octets aléatoires, que tire « Inviter un autre appareil »
(Synchronisation) ou la commande `inviter`, quand le jeu n'en a pas. Seul « Changer la clé » en tire une autre ;
inviter de nouveau garde la même. Sans elle, aucun des transports ne synchronise : rien ne part, rien ne
s'écrit, et l'application dit d'inviter ou de rejoindre.

Elle reste à côté du fichier, jamais dedans (D58), et ne vaut que pour son jeu : l'instance l'oublie
quand le jeu du fichier change. L'instance garde de même les empreintes (`kid`) des clés dont elle sait qu'elles
ont été remplacées, et une ancienne clé, le temps de prévenir son salon. Perdue partout, une nouvelle invitation en tire une autre, que chaque appareil
prend en rejoignant.

Quatre valeurs en dérivent par HKDF-SHA-256 (RFC 5869). La matière de départ est les 32 octets de la clé,
sans sel ; `info` est l'étiquette, en UTF-8 :

| Valeur | Étiquette (`info`) | Longueur | Écriture |
|---|---|---|---|
| Le salon du relais | `tirelire/salon/v1` | 32 octets | base64url, 43 caractères |
| La clé de chiffrement (AES-256) | `tirelire/chiffrement/v1` | 32 octets | ne s'écrit nulle part |
| L'empreinte de la clé, `kid` | `tirelire/empreinte/v1` | 16 octets | base64url, 22 caractères |
| Le pseudonyme d'une instance dans un salon, `site` | `tirelire/pseudonyme/v1`, l'adresse du salon et l'identité de l'instance, séparés par un saut de ligne (U+000A) | 16 octets | base64url, 22 caractères |

Partout ici, **base64url** est celui de la RFC 4648 (§ 5) : `A`–`Z`, `a`–`z`, `0`–`9`, `-` et `_`, sans
`=` à la fin. Exemple, avec la clé inventée des octets `00` à `1f`,
`AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8` : le salon est
`AbfoNeId2tTm1pqy0aAXj5LZ4UXSSqsTOQDg0ln49yA`, et le `kid`, `yXg5hrdg2NB4lGBIC9Yq6w`.

### L'invitation

Un texte, montré en QR code ou copié : `<adresse de l'application>#rejoindre=<base64url>`, qui code en
JSON (UTF-8) :

| Champ | Sens |
|---|---|
| `v` | `1`. Un `v` plus grand demande la mise à jour de l'appareil qui rejoint. |
| `dataset` | l'identité du jeu de données |
| `name` | facultatif : le nom de l'appareil qui invite |
| `key` | la clé : 32 octets en base64url, 43 caractères |
| `relay` | facultatif : l'adresse du relais, si l'utilisateur l'a enregistrée ou s'en est servi |

Un champ inconnu s'ignore. Collée, l'invitation se lit sans l'adresse qui précède `#`, et les espaces et
les retours à la ligne n'y comptent pas. Tronquée, abîmée ou étrangère, elle se refuse, sans rien changer.

Ce qui suit `#` n'est pas envoyé au serveur ; ouverte comme adresse, l'invitation remplit l'écran
Synchronisation, quitte l'adresse et l'historique de la page, et attend « Rejoindre ». **Qui a
l'invitation lit et modifie toutes les données du jeu** : l'écran le dit.

Rejoindre n'envoie rien, et ne se fait que sur ce geste :

- l'instance qui tient déjà ce jeu en prend la clé, et l'adresse du relais si l'invitation en porte une ;
- une instance vierge prend aussi l'identité du jeu : les données viendront à la première synchronisation ;
- une instance qui tient un autre jeu refuse, et rien n'y change. L'ouvrir à côté : #299 ;
- une instance qui sait que cette clé a été remplacée refuse de même : cette invitation ne mène plus à personne.

Une clé différente nomme un autre salon : ce que l'instance retient du relais repart de zéro, et elle y
dépose tout son état, puis sa demande.

### Changer la clé

Qui a la clé lit et modifie tout. Exclure quelqu'un, ou un appareil perdu, c'est donc changer la clé
(Synchronisation, « Changer la clé », ou la commande `changer-cle`) et réinviter les autres. Le jeu garde ses
données et son identité. Ce que la personne exclue a déjà reçu, elle le garde ; avec l'ancienne clé, elle
n'ouvre rien de ce qui s'échange ensuite, et rien de ce qu'elle dépose ne parvient à qui tient la nouvelle.

**L'ancien salon l'apprend.** L'instance y dépose un `cle_remplacee`, dans une enveloppe fermée avec l'ancienne
clé ; il ne porte ni la nouvelle clé ni rien qui y mène. Sans relais enregistré, rien ne part. Si le relais ne
répond pas, la clé change quand même, et l'annonce part à une synchronisation suivante, à la même adresse ;
l'instance oublie alors l'ancienne clé. La ligne de commande ne passe pas encore par le relais (#562).

**Qui le lit** applique ce qui le précède, rien de ce qui le suit, et ne dépose rien. Elle dit qu'il faut une
nouvelle invitation, le redit à chaque synchronisation sans plus rien lire ni déposer dans ce salon, et
n'invite plus elle-même avec cette clé. Ce que la personne exclue écrirait dans l'ancien salon après l'annonce
ne revient donc pas dans le jeu ; seul le peut ce qu'elle a déposé avant. En direct et par fichier, une
ancienne clé se refuse comme toute autre.

**Réinvitée**, l'instance garde ses données, repart de curseurs neufs, dépose tout son état, ce qu'elle n'avait
pas envoyé compris, et demande le reste. Quand deux instances ont changé la clé chacune de son côté, inviter
l'une depuis l'autre les remet ensemble.

**Une demande sans réponse.** L'annonce peut être effacée du relais avant qu'une instance absente la lise. Quand
la demande d'une instance reste sans réponse plus longtemps que la durée de garde du relais, 90 jours
(`RELAY_RETENTION_DAYS`), l'écran Synchronisation propose de demander une nouvelle invitation, jusqu'à la
première réponse ou à une nouvelle invitation. Si celle-ci porte la même clé, la demande se dépose de nouveau.

### L'enveloppe

Tout message direct, tout paquet par fichier et tout dépôt au relais voyage dans une enveloppe :

`{ "format": "tirelire-enveloppe", "v": 1, "kid": …, "iv": …, "blob": … }`

- `kid` : l'empreinte de la clé qui l'a fermée.
- `iv` : 12 octets, tirés au sort pour chaque enveloppe, en base64url (16 caractères).
- `blob`, en base64url : le message en JSON (UTF-8), compressé en deflate-raw (RFC 1951, sans en-tête),
  puis chiffré en AES-256-GCM avec la clé de chiffrement et l'`iv` ; l'étiquette de 16 octets est à la
  fin.
- Les données authentifiées (AAD) sont, en UTF-8, `format`, `v` et `kid` séparés par un saut de ligne
  (U+000A), sans rien à la fin : `tirelire-enveloppe\n1\n<kid>`.

En direct, l'enveloppe est le message que porte le canal ; par fichier, elle est tout le contenu du
fichier, en JSON ; au relais, elle est entière dans le dépôt.

Ce qui ne s'ouvre pas se refuse avant toute écriture, en disant quoi faire : pas de clé ici (inviter, ou
rejoindre avec une invitation) ; une autre clé (inviter l'un depuis l'autre) ; un paquet abîmé, dès
qu'un de ses champs ou de ses octets a changé ; une enveloppe d'un `v` plus grand (mettre à jour cet
appareil) ; un paquet ou un message en clair, d'avant l'enveloppe (mettre à jour l'autre). En direct,
l'instance qui refuse le dit à l'autre.

### L'identité du jeu de données

Chaque message et chaque paquet porte `dataset`, l'identité du jeu de son émetteur (D100), sous
l'enveloppe ; sans elle, il est refusé comme illisible.

- **Une instance ne prend l'identité d'un jeu que par une invitation**, et seulement si elle est vierge :
  rien n'y a jamais été écrit. Recevoir ne la change jamais.
- **Un autre jeu est refusé** avant toute écriture, par les trois voies, même par une instance vierge :
  rien ne change dans le fichier ni dans ce que l'instance sait des autres. Au relais, où il ne peut venir que
  d'une erreur, c'est le dépôt seul qui se passe (« Retrouver ce qui manque »). Sinon, le message le dit, avec la façon de rejoindre l'autre jeu : sauvegarder, tout effacer, puis
  rejoindre avec une invitation. En direct, les deux appareils le disent.
- **Quand l'identité du fichier change** — un jeu rejoint, une restauration d'un autre jeu, l'exemple,
  « Tout effacer » —, l'instance oublie ce qu'elle retenait de l'ancien : la clé, les instances
  connues, l'adresse du relais et ce qu'elle en a lu. Relié de nouveau, son premier dépôt porte alors toutes les lignes du nouveau jeu.

## Le protocole visé

Porteur, 23 décembre 2026 (#667) : le protocole ci-dessus « peut être intégralement repris car
inutilisé pour le moment ». La clé, l'invitation et l'enveloppe (#740), les deux messages (#741), le
changement de clé (#742) et le contrat du relais (#673) sont en place ; reste ce qui suit (dette : la mise en relation #31, la
tolérance entre versions #43, dans D100).

### L'invitation, la suite

- **L'invitation porte aussi `offer`**, facultatif : l'offre du direct, pour relier en un scan (#31).

### La mise en relation en un scan (#31)

Avec un relais, l'offre et la réponse du direct passent par le salon, chiffrées. Sans relais, `offer` est dans
l'invitation et la réponse revient par un second scan ou un copier-coller.

## Conflits

Une ligne modifiée des deux côtés sans que l'un ait vu la version de l'autre : les deux instances
retiennent la plus récente, et la synchronisation qui le détecte rend la ligne, la version retenue
et l'écartée. L'application les montre (écran Synchronisation, bandeau ailleurs) le temps de la
session ; le conflit n'est gardé nulle part (D58).

Une ventilation — les parts d'un même niveau d'une opération — se fusionne entière (D58, #568).
Écrite des deux côtés sans que l'un ait vu l'écriture de l'autre, et différente, elle est un
conflit : les deux instances retiennent la plus récente des deux, avec ses parts et aucune autre.
L'utilisateur voit, parmi les lignes modifiées des deux côtés, chaque part de la ventilation écartée
qui n'est pas gardée telle quelle : retirée, changée ou rétablie, avec la version retenue et
l'écartée. Deux ventilations identiques ne sont pas un conflit, et deux niveaux différents d'une
même opération se fusionnent chacun pour soi. Une instance d'une version antérieure fusionne encore
les parts ligne par ligne : face à elle, les deux instances peuvent garder des ventilations
différentes, jusqu'à ce que l'instance antérieure soit à jour et que cette ventilation soit écrite de
nouveau.

## Une heure très en avance

Quand l'heure d'un appareil, au moment où il envoie, a **24 heures d'avance ou plus** sur celle de
l'appareil qui reçoit, celui-ci le signale après l'échange, en direct, par le relais ou par fichier :
quel appareil, son avance en jours entiers, et la demande de vérifier la date et l'heure des deux
(écran Synchronisation, bandeau ailleurs). Seule compte l'heure d'envoi (`sentAt`), jamais l'horloge des
lignes : un appareil à l'heure qui a reçu des lignes datées dans le futur n'est pas signalé, ni un
appareil dont l'heure a été corrigée. L'échange aboutit, et rien n'est corrigé d'office (I10).

Un appareil n'a qu'un signal, celui du dernier message reçu de lui ; « J'ai vu » le retire. Comme un
conflit, il ne vit que la session et n'est gardé nulle part (D58). La ligne de commande le rend à la
réception d'un paquet (#604).

## Ce qui reste à l'instance

Son identité, son horloge, le nom de l'appareil, ce qu'elle sait des autres, la clé du jeu, l'adresse et les curseurs du relais, les dates
de sa dernière sauvegarde et de sa dernière synchronisation ne sont pas dans le fichier :
l'application les garde à côté, dans IndexedDB ou le stockage du navigateur. Ce qu'il lui reste à demander et à
répondre s'y garde aussi. Rouvrir l'application n'y change rien.

**Un fichier ouvert sans l'état que l'on gardait de lui donne une nouvelle instance** : ouvert sur un autre
appareil, restauré, ou remplacé à côté de la ligne de commande. Elle sait ce que disent les lignes du
fichier, et ses écritures suivent toutes celles du fichier et toutes celles que cet appareil a déjà faites.
Sous l'ancienne identité, sa première écriture ferait croire, à elle et aux autres, qu'elle a encore tout ce
qu'elle avait écrit après la sauvegarde.

Restaurée pour le même jeu, elle garde le nom de l'appareil, la clé, l'adresse du relais et les instances
rencontrées. Les curseurs du relais repartent de zéro : elle relit le salon, y dépose son état et, si elle a
la clé, demande le reste. Elle retrouve ainsi ce que les autres ont, et ce qu'elle avait elle-même écrit
après la sauvegarde.

## Multi-utilisateur

Aucune liste d'appareils n'est tenue, ni dans le fichier ni ailleurs (D58, D100, #484). Le nom d'un
appareil reste à l'appareil ; il accompagne ses messages et ses paquets (`name`), pour que l'autre dise
avec qui il a échangé, et sans nom l'autre montre l'identité de l'instance. Chaque instance retient, à
côté du fichier, celles qu'elle a rencontrées. Chaque ligne porte l'instance de sa dernière écriture. Il
n'y a pas de droits : toutes les instances d'un jeu sont égales.

## Limites connues

- Wi‑Fi Direct et Bluetooth restent hors de portée d'une PWA ; ils demanderaient un module natif Capacitor.
- Le scan de QR code repose sur `BarcodeDetector` (Chrome Android) ; ailleurs, copier-coller.
- Un conflit peut se montrer à tort dans un cas rare : une ligne modifiée avant une sauvegarde, jamais
  échangée, dont l'auteur précédent n'a plus aucune ligne dans le fichier restauré. Rien ne se perd.
- L'historique des valeurs remplacées n'est pas gardé (D58).
