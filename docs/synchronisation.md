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
nomme l'instance qui l'a faite. Chaque instance sait, pour chaque autre, la plus grande horloge
qu'elle en a vue.

L'horloge d'une ligne : 13 chiffres pour la milliseconde, 4 hexadécimaux pour le compteur, l'instance.
Une écriture prend l'heure de l'appareil, ou, si l'horloge est déjà à cette heure ou au-delà, un cran de
compteur de plus ; à `ffff`, l'horloge avance d'une milliseconde et le compteur repart de 0. Recevoir une
horloge plus grande amène l'horloge à elle ; recevoir une ligne déjà connue n'avance rien (#604). Chaque
écriture vient ainsi après tout ce que l'instance a écrit ou reçu, même quand l'heure d'un appareil est
fausse.

Symétrique, cinq messages, chacun portant le format, sa version, l'identité du jeu de données de
l'émetteur (`dataset`), l'instance qui l'envoie et l'heure de son envoi (`sentAt`) : `hello` (identité et ce que
l'instance sait), `request`, `changes` (les lignes plus récentes que ce que l'autre a annoncé, et ce
que l'émetteur sait), `done`, puis `bye`. Une ligne s'écrit entière et la plus récente gagne,
suppression logique comprise ; renvoyer une ligne déjà connue est sans effet. Une ventilation dont
une part est plus récente part avec toutes ses parts (voir « Conflits »). Ce qu'un appareil a
reçu d'un troisième fait partie de son état et se propage avec lui.

Les paquets par fichier et les dépôts au relais portent en plus ce qu'ils supposent connu du
destinataire : celui-ci n'en apprend ce que savait l'émetteur que s'il le savait déjà compléter ;
sinon il applique les lignes, et un autre échange comblera le reste.

`sentAt` est l'heure de l'appareil émetteur, en ISO 8601 UTC à la milliseconde
(`2027-03-01T08:00:00.000Z`). Elle est facultative : absente ou illisible, le message se reçoit de même,
sans signal. Elle ne se garde pas.

Un message ou un paquet d'un autre format arrête l'échange en le disant, avant toute écriture.

### La clé

Un jeu de données a une clé : 32 octets aléatoires, que tire « Inviter un autre appareil »
(Synchronisation) ou la commande `inviter`, quand le jeu n'en a pas. Rien d'autre n'en crée une, et
inviter de nouveau garde la même. Sans elle, aucun des transports ne synchronise : rien ne part, rien ne
s'écrit, et l'application dit d'inviter ou de rejoindre.

Elle reste à côté du fichier, jamais dedans (D58), et ne vaut que pour son jeu : l'instance l'oublie
quand le jeu du fichier change. Perdue partout, une nouvelle invitation en tire une autre, que chaque appareil
prend en rejoignant.

Trois valeurs en dérivent par HKDF-SHA-256 (RFC 5869). La matière de départ est les 32 octets de la clé,
sans sel ; `info` est l'étiquette, en UTF-8 :

| Valeur | Étiquette (`info`) | Longueur | Écriture |
|---|---|---|---|
| Le salon du relais | `tirelire/salon/v1` | 32 octets | base64url, 43 caractères |
| La clé de chiffrement (AES-256) | `tirelire/chiffrement/v1` | 32 octets | ne s'écrit nulle part |
| L'empreinte de la clé, `kid` | `tirelire/empreinte/v1` | 16 octets | base64url, 22 caractères |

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
- une instance qui tient un autre jeu refuse, et rien n'y change. L'ouvrir à côté : #299.

Une clé différente nomme un autre salon : les deux curseurs du relais repartent de zéro, et l'instance y
dépose tout son état.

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
fichier, en JSON. Le relais ne reçoit que `site`, `iv` et `blob` : qui le lit rebâtit `format`, `v` et
`kid`, qu'il connaît, puisque le salon vient de la même clé (#673 y mettra l'enveloppe entière).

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
  rien ne change dans le fichier ni dans ce que l'instance sait des autres, et rien n'est déposé au
  relais. Le message le dit, avec la façon de rejoindre l'autre jeu : sauvegarder, tout effacer, puis
  rejoindre avec une invitation. En direct, les deux appareils le disent.
- **Quand l'identité du fichier change** — un jeu rejoint, une restauration d'un autre jeu, l'exemple,
  « Tout effacer » —, l'instance oublie ce qu'elle retenait de l'ancien : la clé, les instances
  connues, l'adresse du relais et ses deux curseurs. Relié de nouveau, son premier dépôt porte alors toutes les lignes du nouveau jeu.

## Le protocole visé

Porteur, 23 décembre 2026 (#667) : le protocole ci-dessus « peut être intégralement repris car
inutilisé pour le moment ». Celui-ci le remplace avant `v1`, sans compatibilité avec lui. La clé,
l'invitation et l'enveloppe sont en place (#740) ; reste ce qui suit (dette : les messages #741, le
relais #673, la mise en relation #31, l'exclusion #742). Le principe de D58 reste : un état, une horloge par
ligne, la plus récente gagne. Le jeu de données et la tolérance entre versions sont dans D100.

### L'invitation et la clé, la suite

- **L'invitation porte aussi `offer`**, facultatif : l'offre du direct, pour relier en un scan (#31).
- **Exclure quelqu'un**, c'est tirer une nouvelle clé et réinviter les autres. Un message
  `cle_remplacee`, sans la nouvelle clé, se dépose dans l'ancien salon : qui le lit demande une
  nouvelle invitation. Il s'efface comme les autres ; une instance dont la demande reste sans
  réponse au-delà de la durée de garde le dit, et propose de redemander une invitation. L'instance
  réinvitée garde ses données, repart de curseurs neufs et redépose son état. Ce que la personne exclue a
  déjà reçu, elle le garde ; et tant qu'une instance n'est pas réinvitée, elle lit encore l'ancien
  salon, et ce que la personne exclue y écrit peut revenir dans le jeu avec elle.

### Deux messages de données, trois transports

Les transports sont le direct, le relais et le fichier ; les deux relais, Node et PHP, tiennent le même
contrat et n'en font qu'un.

Chaque message porte l'en-tête `{ format: "tirelire-etat", version, min, dataset, site, type,
sentAt? }`. `sentAt`, facultatif, est l'heure de l'envoi, comme dans le protocole d'aujourd'hui : elle
sert le signal d'une heure très en avance (« Une heure très en avance »).

- **`demande`** `{ knowledge }` : ce que je sais, envoyez-moi le reste. **`lignes`** `{ base,
  knowledge, rows }` : les lignes au-delà de `base`, et ce que l'émetteur sait.
- **En direct** : chacun envoie sa `demande`, l'autre répond par `lignes`. **Par relais ou par
  fichier** : chacun dépose ses `lignes`, au-delà de son dépôt ordinaire précédent.
- **Apprendre.** Qui reçoit `lignes` applique toujours les lignes. Il n'apprend `knowledge` que s'il
  savait déjà tout `base`, et n'apprend jamais rien de l'horloge des lignes elles-mêmes.
- **Une `demande` se dépose** quand on rejoint le jeu, quand un paquet suppose connu ce qu'on n'a
  pas, ou quand le relais a effacé des dépôts non lus. L'instance lit d'abord le salon jusqu'à
  `latest`, dépose ses `lignes`, puis sa demande ; elle n'en dépose pas d'autre tant qu'aucun dépôt
  d'une autre instance n'a suivi la précédente.
- **Répondre à une `demande`**, après avoir lu tous les dépôts : `base` est le `knowledge` de la
  demande, et la réponse porte toutes les lignes au-delà. Une instance ne répond pas si un dépôt
  postérieur y répond déjà en entier : son `base` est couvert par la demande, et son `knowledge`
  couvre le sien. Une réponse ne déplace pas le point de départ des dépôts ordinaires.
- **Savoir sans se tromper.** Une instance qui ouvre un fichier sans l'état qu'elle en gardait
  (ouvert ailleurs, restauré) ne sait rien des autres et redemande tout.
- **Contrat du relais** : `POST /r/<salon>` reçoit `{ site, envelope }` et rend `{ id }` ; `GET
  /r/<salon>?site=&after=` rend `{ generation, oldest, latest, records }`. `latest` est le dernier
  `id` donné, même effacé ; `oldest`, le plus ancien encore gardé, absent d'un salon vide. Les `id` se suivent de 1 en 1 (#603) et ne
  resservent jamais ; un salon qui perd son compteur change de
  `generation`. Si elle change, ou si le curseur dépasse `latest`, l'instance relit depuis le début
  et redépose son état. Des dépôts non lus ont été effacés quand `oldest` dépasse le curseur de plus
  de 1, ou quand le salon est vide et `latest` au-delà du curseur. `site`, vu du relais, est un pseudonyme propre au
  salon. Le relais ne rend pas à une instance ses propres dépôts : après une lecture, le curseur vaut
  `latest`, qui les compte.
- **Les curseurs** se gardent par jeu et par salon (#601). Un dépôt qui ne sera jamais lisible
  (corrompu, autre clé) se passe et se signale (#602). Devant un dépôt trop récent (`min` au-delà de
  sa version), l'instance n'avance pas son curseur, demande la mise à jour, et continue de déposer.
- **Mise en relation en un scan** (#31) : avec un relais, l'offre et la réponse du direct passent
  par le salon, chiffrées. Sans relais, `offer` est dans l'invitation et la réponse revient par un
  second scan ou un copier-coller.
- **Durée de garde proposée** : 90 jours, puisque l'usage projeté est d'une ou deux synchronisations
  par mois.

### L'horloge

Elle garde sa forme et sa règle, celles de « Protocole ».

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
l'application les garde à côté, dans IndexedDB ou le stockage du navigateur. Un fichier exporté puis ouvert ailleurs y devient une autre instance ; restauré sur la même, il en garde
l'identité et redéduit de ses lignes ce qu'il sait, ce qui ne perd rien de ce que les autres ont reçu.

## Multi-utilisateur

Aucune liste d'appareils n'est tenue, ni dans le fichier ni ailleurs (D58, D100, #484). Le nom d'un
appareil reste à l'appareil ; il accompagne ses messages et ses paquets (`name`), pour que l'autre dise
avec qui il a échangé, et sans nom l'autre montre l'identité de l'instance. Chaque instance retient, à
côté du fichier, celles qu'elle a rencontrées. Chaque ligne porte l'instance de sa dernière écriture. Il
n'y a pas de droits : toutes les instances d'un jeu sont égales.

## Limites connues

- Wi‑Fi Direct et Bluetooth restent hors de portée d'une PWA ; ils demanderaient un module natif Capacitor.
- Le scan de QR code repose sur `BarcodeDetector` (Chrome Android) ; ailleurs, copier-coller.
- Le relais garde les dépôts sans les purger ; un appareil qui les manquerait les retrouve par un
  échange direct ou par fichier.
- L'historique des valeurs remplacées n'est pas gardé (D58).
