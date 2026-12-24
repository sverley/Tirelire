# Synchronisation entre appareils

Quatre transports, un seul protocole (`packages/core/src/sync.ts`) :

| Transport | Où | Serveur | État |
|---|---|---|---|
| Paquet (fichier JSON) | Réglages | aucun | sur `main` |
| Direct WebRTC, signalisation par QR code ou copier-coller | Plus → Synchronisation | aucun (un STUN public pour sortir du réseau local) | sur `main`, testé entre deux navigateurs |
| Relais privé (`apps/relay`), paquets chiffrés AES-GCM côté client | Plus → Synchronisation | le tien, Node sans dépendance | sur `main`, testé de bout en bout |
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
sinon il applique les lignes, et un autre échange comblera le reste. Le relais ne reçoit que
`site`, `iv` et `blob` : le paquet est chiffré avant de partir.

`sentAt` est l'heure de l'appareil émetteur, en ISO 8601 UTC à la milliseconde
(`2027-03-01T08:00:00.000Z`). Elle est facultative : absente ou illisible, le message se reçoit de même,
sans signal. Elle ne se garde pas.

Un message ou un paquet d'un autre format arrête l'échange en le disant, avant toute écriture.

### L'identité du jeu de données

Chaque message et chaque paquet porte `dataset`, l'identité du jeu de son émetteur (D100) ; sans elle,
il est refusé comme illisible. Au relais, elle est dans le paquet chiffré, jamais en clair.

- **Un autre jeu est refusé** avant toute écriture, par les trois voies, quand l'instance qui reçoit
  n'est pas vierge : rien ne change dans le fichier ni dans ce que l'instance sait des autres, et rien
  n'est déposé au relais. Le message le dit, avec la façon de rejoindre l'autre jeu : sauvegarder, tout
  effacer, recommencer ; ou, au relais, choisir un autre salon. En direct, les deux appareils le disent.
- **Une instance vierge** — rien n'y a jamais été écrit — ne sait rien : le `knowledge` qu'elle annonce
  est vide, et l'autre la reconnaît à cela. Elle prend l'identité du jeu avec ses lignes, ou rien si le
  paquet est refusé. Devant un salon qui porte des dépôts de deux jeux, elle refuse tout.
- **Deux instances vierges** en direct gardent la plus petite de leurs deux identités, dans l'ordre du
  texte : chacune fait ce choix seule.
- **Une instance qui a reçu des lignes sans rien en apprendre** — un paquet qui suppose connu ce qu'elle
  n'a pas — n'est plus vierge : elle annonce alors, pour elle-même, l'horloge la plus petite.
- **Quand l'identité du fichier change** — un jeu rejoint, une restauration d'un autre jeu, l'exemple,
  « Tout effacer » —, l'instance oublie ce qu'elle retenait des échanges de l'ancien : les instances
  connues, ses deux curseurs du relais. Son premier dépôt porte alors toutes les lignes du nouveau jeu.

## Le protocole visé

Porteur, 23 décembre 2026 (#667) : le protocole ci-dessus « peut être intégralement repris car
inutilisé pour le moment ». Celui-ci le remplace avant `v1`, sans compatibilité avec lui (dette :
#672, le relais #673, la mise en relation #31). Le principe de D58 reste : un état, une horloge par
ligne, la plus récente gagne. Le jeu de données et la tolérance entre versions sont dans D100.

### La clé, l'invitation, l'enveloppe

- **La clé du jeu** : 32 octets aléatoires. Le salon du relais, la clé de chiffrement et l'empreinte
  de la clé, `kid`, s'en dérivent par HKDF-SHA-256, chacun avec son étiquette. Plus de phrase ni de
  salon à saisir. Elle reste à côté du fichier, jamais dedans.
- **L'invitation** : un texte, montré en QR code ou copié, `<adresse de
  l'application>#rejoindre=<base64url>`, qui code `{ v, dataset, name, key, relay?, offer? }`. Ce
  qui suit `#` n'est pas envoyé au serveur, et l'application le retire de l'adresse après lecture.
  Qui a l'invitation a accès au jeu : l'écran le dit.
- **L'enveloppe**, la même en direct, par relais et par fichier (#377) : `{ format:
  "tirelire-enveloppe", v: 1, kid, iv, blob }`. `blob` est le message compressé (deflate-raw) puis
  chiffré en AES-256-GCM ; `format`, `v` et `kid` sont authentifiés avec lui. Qui n'a pas la clé
  courante ne peut donc pas synchroniser, même en direct.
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

Son identité, son horloge, le nom de l'appareil, ce qu'elle sait des autres, les curseurs et secrets du relais, les dates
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
