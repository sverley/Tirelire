# Synchronisation entre appareils

Quatre transports, un seul protocole (`packages/core/src/sync.ts`), et la même enveloppe chiffrée
partout (`packages/core/src/enveloppe.ts`), qui ne s'ouvre qu'avec la clé du jeu de données et ne se lit que d'un membre de son groupe :

| Transport | Où | Serveur | État |
|---|---|---|---|
| Paquet (fichier JSON, chiffré) | Réglages, et la ligne de commande | aucun | sur `main` |
| Relais (`apps/hebergement`), en PHP, servi avec la PWA par un hébergement mutualisé ; messages chiffrés côté client | Plus → Synchronisation, « Inviter un autre appareil » (adresse proposée d'office), et la ligne de commande | hébergement web Apache + PHP, sans VPS | sur `main`, testé avec le serveur intégré de PHP (voir `docs/hebergement-web.md`) |
| Le même relais, seul (`apps/relay`) | Plus → Synchronisation, « Utiliser une autre adresse », et la ligne de commande | Node sans dépendance | sur `main`, testé de bout en bout |
| Direct WebRTC, messages chiffrés, mise en relation par l'invitation et une réponse, en QR code ou en texte | Plus → Synchronisation, « Relier sans relais », puis « Synchroniser en direct, sans le relais » | aucun ; un STUN public, sans donnée, si l'utilisateur choisit de passer par Internet (« Se relier ») | sur `main`, testé entre deux navigateurs |

## L'échange, en bref

**Un jeu de données s'échange dans un groupe, et seulement là** (#921, #925), dans l'application comme par la ligne de commande.

1. **Un groupe est la liste de ses membres**, que chacun tient à côté de son fichier (« Les membres d'un groupe »). Chaque instance y a une
   identité, dont le secret ne la quitte pas, et signe ce qu'elle envoie. Tous ont la même clé, qui ferme les messages (« La clé »).
2. **On y entre approuvé** par un appareil qui en est déjà : il invite, l'autre demande, les deux montrent un même nombre, et la clé ne
   part qu'après « Approuver » (« Entrer dans un groupe »). La première invitation commence le groupe. Le cœur sait aussi y faire entrer par une
   passkey qui en est membre (« Entrer par une passkey »).
3. **On s'y synchronise** par le relais, en direct ou par fichier, avec les deux mêmes messages (« Protocole »), dans l'enveloppe signée.
4. **On en sort radié** : la clé change, ceux qui restent la reçoivent sans geste, et le radié n'a plus rien (« Radier un membre, changer la
   clé d'un groupe »).

Un jeu qui n'a jamais été relié n'a ni clé ni groupe, et n'échange rien. Un jeu **d'avant le groupe** a une clé, et pas de liste : il n'échange plus
rien tant que ses appareils ne sont pas approuvés (« La mise à jour d'un jeu d'avant le groupe »).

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
| `min` | la plus ancienne version qui peut lire et modifier ce qu'il porte : le `format_min` du fichier de l'émetteur (D100) |
| `dataset` | l'identité du jeu de données de l'émetteur |
| `site` | l'instance qui l'envoie |
| `type` | `demande`, `lignes`, `bye` ou `cle_remplacee` |
| `sentAt` | facultatif : l'heure de l'envoi |
| `name` | facultatif : le nom de l'appareil |

- **`demande`** `{ knowledge }` : voici ce que je sais, envoyez-moi le reste.
- **`lignes`** `{ base, knowledge, rows }` : voici les lignes au-delà de `base`, et ce que je sais.
- **`bye`**, en direct seulement et sans donnée : j'ai reçu ce que j'attendais ; ou, avec `refused`,
  pourquoi j'arrête l'échange.
- **`cle_remplacee`** : la clé de ce jeu a été remplacée. C'est l'annonce, qui porte de quoi suivre la clé neuve
  (« L'annonce »), et que le direct et un texte portent aussi.

Un champ inconnu s'ignore, et un message d'un type inconnu se passe. Une version plus grande que celle de
l'application ne refuse rien à elle seule. Un `min` au-delà de la version de l'application demande la mise à jour de cet
appareil ; une version plus ancienne que la plus ancienne que l'application lit, ou un message sans `min`, d'avant ces
messages, celle de l'autre. En direct, une version au-dessous du `format_min` du fichier d'ici demande aussi celle de
l'autre : il ne saurait pas lire la réponse. Rien n'est alors écrit.

Une ligne s'écrit entière et la plus récente gagne, suppression logique comprise ; renvoyer une ligne déjà
connue est sans effet. Une ventilation dont une part est plus récente part avec toutes ses parts (voir
« Conflits »). Ce qu'un appareil a reçu d'un troisième fait partie de son état et se propage avec lui.

### Entre deux versions

Deux instances de versions différentes se synchronisent sans rien perdre (D100, C8). Les nombres — `FORMAT_VERSION`,
`FORMAT_MIN`, `OLDEST_READ` —, quand les changer, et où le fichier garde l'inconnu sont dans
`docs/format-depot-sqlite.md` (« La version du format », « Ce qui se garde »).

- **Dans `rows`, une ligne est à plat** : sa table d'origine et toutes ses colonnes, inconnues de l'émetteur comprises.
  Un appareil ancien relaie ainsi ce qu'un plus récent a écrit.
- **Une table, une colonne, un réglage ou un champ JSON inconnu se garde**, quelle que soit la version annoncée, et repart
  avec la ligne. Il compte dans ce que l'instance sait et dans la comparaison d'un conflit.
- **Le paquet entier est refusé, sans rien écrire**, pour une valeur invalide d'une colonne connue, le réglage `siteId`,
  une ligne de `meta` ou d'`extra_rows`, ou une colonne `extra` : cela ne voyage pas.
- **Appliquer un `lignes`** relève le `format_min` du fichier au `min` du message, s'il le dépasse. Il ne baisse
  jamais : relayée par un appareil intermédiaire, l'exigence d'un plus récent reste.
- **Une ventilation dont une part porte de l'inconnu** ne se redécoupe pas sur l'appareil ancien (D100) ; la recevoir plus
  récente reste possible.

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
(`packages/core/src/depots.ts`). Un seul client parle au relais, `packages/core/src/relais.ts`, le même pour
l'application et la ligne de commande (#562, D89).

- **Lire.** Tous les dépôts lus ensemble comptent : un paquet que les autres rendent applicable s'applique.
  Un paquet reste **en attente** si son `base` n'est toujours pas couvert et que son `knowledge` dépasse ce
  que l'instance sait. Elle ne garde pas ses lignes, et avance sa lecture : la réponse à sa demande
  apportera le tout.
- **Déposer ses changements** : un `lignes` ordinaire, au-delà de son dépôt ordinaire précédent, s'il a des
  lignes.
- **Demander**, ensuite : en rejoignant le jeu par le relais, toujours, une fois, même s'il ne manque rien :
  c'est ce qui dit à qui invite que l'autre est là (« Se relier ») ; quand un paquet reste en attente, après une restauration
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

**Par la ligne de commande** (#562), `synchroniser` fait le même échange, depuis un fichier de la machine ; un
appareil du groupe peut donc être une ligne de commande. Elle sort de la machine (I7), comme `arreter-relais --effacer`, et
`inviter` dans un groupe qui a un relais. `arreter-relais --effacer` ne porte aucune donnée du fichier, mais
dépose, s'il en reste, l'annonce chiffrée d'une clé remplacée (« Couper, au relais »), et le dit avant
d'être validée. `inviter` dépose d'abord les données (« Par la ligne de commande », à « Entrer dans un groupe »).
D'autres commandes sortent, qui ne concernent pas le relais : `essayer-copilote`, vers l'adresse du copilote (D103, #790), et celles
qui lisent la banque, vers Enable Banking (D109) ; aucune ne porte de donnée du fichier.

- Elle propose d'abord, sans aucune requête : l'adresse, l'avertissement de l'écran, ce que l'instance a à déposer
  et où. Ce qui sera reçu ne s'y montre pas : il faudrait interroger le relais. L'échange se fait une fois la
  proposition validée, à chaque synchronisation, et à l'heure où il se fait. Une redirection du relais ne s'y suit
  pas : rien ne part à une adresse que la proposition n'a pas dite.
- Ce qui est reçu s'écrit à la fin de l'échange. Si le relais lâche en route, ce qui a été reçu et déposé avant
  s'écrit, et la synchronisation suivante reprend ; la commande tuée, le fichier est celui d'avant, et la suivante
  retrouve tout. Si le fichier, ou ce qui décrit l'instance, a changé pendant l'échange, elle n'écrit pas par-dessus et
  demande de relancer (D58).
- Rien ne tourne en arrière-plan : la relancer remplace les lectures répétées de l'écran. `arreter-relais` fait
  « Arrêter le relais ».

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
- **Effacer** : `DELETE /r/<salon>` efface aussitôt du disque tous les dépôts du salon, de tous les appareils, ceux
  du relais d'avant ce contrat compris, et rend `200` et `{ generation, latest }` (#913). Le salon garde sa
  `generation` et son compteur. Un salon où rien n'a été déposé rend `latest: 0`, sans `generation`, et ne se crée
  pas. Une page d'une autre adresse peut le demander, comme déposer et lire. Un relais d'avant répond `405`.
- **Fermer** : `DELETE /r/<salon>` avec un corps `{ site, envelope }`, de la forme d'un dépôt, efface de même, range cette
  enveloppe comme seul dépôt, à la suite des `id`, et rend `200` et `{ id, generation }` (#913). Tout ou rien : un arrêt
  brutal laisse le salon entier, ou fermé avec son enveloppe. Un corps d'une autre forme est refusé par `400`, un corps de plus
  de 20 Mio par `413`, sans rien effacer. Un salon où rien n'a été déposé se crée fermé. **Un salon fermé le reste** : il se
  lit comme un autre, et son enveloppe expire comme une autre, mais tout dépôt et tout effacement, avec ou sans corps, y sont
  refusés par `409`, pour tous et pour toujours, tant que le dossier du relais n'est ni vidé ni perdu.
- **La place** (#913) : un salon garde **100 Mio** au plus, et le relais **2 Gio** au plus ; un dépôt qui porterait le
  relais au-delà de **1 Gio** n'ouvre pas de salon neuf, même fermé. Un dépôt qui dépasserait une de ces limites est refusé en
  entier par `507`, sans rien effacer ni changer ; lire et effacer restent possibles, fermer aussi quand cela libère de la place, et ce qui s'efface se compte aussitôt. Les
  limites sont les mêmes partout, sans réglage. Elles se comptent en octets de fichiers, compteurs et dépôts expirés
  pas encore effacés compris, sans lire les dépôts ni rien retenir de qui dépose.
- **Les `id`** d'un salon partent de 1, se suivent de 1 en 1 et ne resservent jamais, même après un
  effacement ou un redémarrage.
- **`generation`** est un texte tiré au sort au premier dépôt. Un salon vidé, ou dont le compteur est perdu,
  en prend une autre à son dépôt suivant.
- **La durée de garde.** Le relais garde un dépôt **90 jours**, ou moins si un appareil du jeu fait effacer le salon, pour des appareils qui se synchronisent une ou deux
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
- **Des dépôts effacés avant d'être lus**, expirés ou à la demande : `oldest` dépasse le curseur de plus de 1, ou rien n'est gardé et
  `latest` dépasse le curseur. Elle dépose une `demande`. Une demande effacée sans réponse se dépose de nouveau.
- **Un dépôt qui ne sera jamais lisible** — abîmé, d'une autre clé, d'un autre jeu, d'une version que l'application ne lit plus,
  ou dont le fichier refuse une ligne — se passe : rien n'en est écrit, les suivants se lisent, le curseur
  avance. L'écran dit combien ont été passés, une fois, et l'instance dépose une `demande` : ce qu'ils
  portaient revient quand une instance qui l'a synchronise.
- **Un dépôt trop récent** (son `min`, ou le `v` de son enveloppe, dépasse ce que l'application sait lire)
  arrête la lecture juste avant lui : ce qui précède s'applique, ni lui ni la suite. L'écran demande de mettre à
  jour cet appareil, qui dépose quand même ses changements.
- **Un salon fermé** (`409` à un dépôt, #913) : elle le relit depuis le début, y trouve l'annonce et la suit
  (« La suivre »). L'annonce expirée ou illisible, elle dit que ce salon est fermé et qu'il lui en faut
  une, et le redit à chaque dépôt refusé. Ce qu'elle n'a pas pu déposer reste chez elle, et part dans le nouveau salon.

**Faire effacer le relais** (#913) se propose à qui l'arrête (« Arrêter et effacer », ou `arreter-relais --effacer`) :
l'instance ferme d'abord les anciens salons qui restaient à couper (« Couper, au relais »), fait effacer le sien, puis oublie
l'adresse. Sans réponse, ou d'un relais qui ne sait pas effacer, il s'arrête quand même, et ses dépôts expirent. Cela ne se propose pas à qui
sait sa clé remplacée : l'annonce doit rester. **Un relais plein** (`507`) se dit, avec quoi faire ; ce qui restait à
déposer part à une synchronisation suivante.

Un relais remis à une copie ancienne, puis rempli au-delà de ce que l'instance connaît avant qu'elle ne lise, ne se
distingue pas.

### L'heure d'envoi

`sentAt` est l'heure de l'appareil émetteur, en ISO 8601 UTC à la milliseconde
(`2027-03-01T08:00:00.000Z`). Elle est facultative : absente ou illisible, le message se reçoit de même,
sans signal. Elle ne se garde pas.

### La clé

Un jeu de données a une clé : 32 octets aléatoires. La première invitation du jeu la tire, en commençant le groupe
(« Commencer un groupe ») ; radier un membre, ou la commande `changer-cle`, en tire une autre ; inviter de
nouveau garde la même. Aucun écran n'en parle, et aucune invitation ne la porte : seul l'accueil d'un nouveau, fermé pour lui, la donne.
Sans elle, aucun des transports ne synchronise : rien ne part, rien ne
s'écrit, et l'application dit d'inviter ou de rejoindre.

Elle reste à côté du fichier, jamais dedans (D58), et ne vaut que pour son jeu : l'instance l'oublie
quand le jeu du fichier change. L'instance garde de même les empreintes (`kid`) des clés dont elle sait qu'elles
ont été remplacées, et les clés d'avant (« Les clés gardées »). Perdue partout, avec la liste, une invitation commence un autre groupe, où chaque appareil
se fait approuver.

Elle ouvre aussi les fichiers chiffrés que l'on a enregistrés de ce jeu (`docs/format-fichier-chiffre.md`) : ils n'en portent
que l'empreinte, jamais la clé.

Quatre valeurs en dérivent par HKDF-SHA-256 (RFC 5869). La matière de départ est les 32 octets de la clé,
sans sel ; `info` est l'étiquette, en UTF-8 :

| Valeur | Étiquette (`info`) | Longueur | Écriture |
|---|---|---|---|
| Le salon du relais | `tirelire/salon/v1` | 32 octets | base64url, 43 caractères |
| La clé de chiffrement (AES-256) | `tirelire/chiffrement/v1` | 32 octets | ne s'écrit nulle part |
| L'empreinte de la clé, `kid` | `tirelire/empreinte/v1` | 16 octets | base64url, 22 caractères |
| Le pseudonyme d'une instance dans un salon, `site` | `tirelire/pseudonyme/v1`, l'adresse du salon et l'identité de l'instance, séparés par un saut de ligne (U+000A) | 16 octets | base64url, 22 caractères |

Une cinquième, sous sa propre étiquette, ferme et ouvre un fichier chiffré : `docs/format-fichier-chiffre.md`, « Les clés ».

Partout ici, **base64url** est celui de la RFC 4648 (§ 5) : `A`–`Z`, `a`–`z`, `0`–`9`, `-` et `_`, sans
`=` à la fin. Exemple, avec la clé inventée des octets `00` à `1f`,
`AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8` : le salon est
`AbfoNeId2tTm1pqy0aAXj5LZ4UXSSqsTOQDg0ln49yA`, et le `kid`, `yXg5hrdg2NB4lGBIC9Yq6w`.

### L'adresse d'un relais

Une page servie en HTTPS ne peut pas appeler un relais en HTTP (C3). Une adresse de relais est donc en
`https://`, ou en `http://` vers `localhost` ou `127.0.0.1`, avec ou sans port : ce que les règles de la page (D106) la
laissent joindre, avec la sienne. `http://[::1]` se refuse, en disant d'écrire `http://localhost` à la place : une règle
de page ne sait pas nommer une adresse IPv6. Une adresse au blanc intérieur, à l'antislash ou au « / » manquant se
refuse aussi ; les blancs au bord sont tolérés. Un refus se dit dès la saisie, avant toute requête, avec quoi corriger ;
une adresse refusée, reçue dans une invitation, s'écarte, l'écran le dit, et l'on peut en donner une autre ou se relier
sans relais ; déjà retenue, rien ne s'efface, et la synchronisation dit le refus.

La règle est au cœur (`addressProblem`), la même pour le relais (`relayAddressProblem`), le copilote et la ligne de
commande : celle-ci n'a pas de règle de page, mais ce qu'elle retient doit marcher dans l'application, qui ouvre le
même fichier.

### Se relier

Ce que fait l'écran Synchronisation, et ce qu'il demande avant. Le détail de chaque message est dans « Entrer dans un groupe ».

**Le choix du relais.** La première invitation d'un jeu demande d'abord par où garder les appareils à jour : par un
relais, dont l'adresse est proposée — celle du site qui sert l'application —, ou sans relais. Avec ce choix, avant
le bouton, l'écran dit ce qui sera déposé, à quelle adresse et pour combien de temps, ce que le serveur voit et ce
qu'il ne voit jamais. Choisir le relais vaut l'acceptation (I7) ; rien ne part avant. Le choix se garde à côté
du fichier, pour ce jeu, et s'oublie avec la clé quand le jeu change ; il se change dans la section « Relais ».
Arrêter le relais ne prévient personne et n'efface rien : ce qui y est déposé s'efface après sa durée de garde.

**Inviter.** L'invitation ne se montre, par un relais, qu'une fois tout l'état déposé ; sinon l'écran propose de réessayer, de changer
d'adresse ou de continuer sans relais. Un relais qui se tait dix secondes pendant une lecture n'a pas répondu ; un dépôt a trente
secondes, et une de plus par 4 Ko, pour qu'une connexion lente aboutisse. L'écran la montre en QR code et en texte, dit jusqu'à
quelle heure elle vaut, et la retrouve, dans ses dix minutes, si la page est rechargée ou verrouillée.

**Rejoindre.** Ouverte comme adresse, l'invitation remplit l'écran, quitte l'adresse et l'historique de la page, et attend
« Rejoindre » ; ce qui suit `#` n'est pas envoyé au serveur. L'écran dit qui invite, ce qui se passera, et, si elle porte un relais, le même
avertissement : « Rejoindre » vaut l'acceptation, et rien ne part avant. Un jeu que l'application ne tient pas s'ouvre **à côté** (D100, #299),
et s'en va si la demande est refusée ou annulée ; celui qu'elle tient déjà s'ouvre. La ligne de commande refuse sur le fichier d'un autre jeu, et
rejoint sur un chemin où il n'y a pas encore de fichier.

**Approuver se confirme** par la passkey ou le code du profil (D107), à chaque fois, sur l'appareil et sans aucune requête ; radier aussi.
Sur un appareil sans chiffrement, un bouton qui nomme le geste confirme, et aucune passkey n'entre dans le groupe.
« Refuser » ne se confirme pas. La ligne de commande, qui n'a ni l'un ni l'autre, ne le demande pas.

**L'écran attend seul.** Tant que l'invitation est montrée, ou qu'une demande attend sa réponse, il relit le relais toutes les
4 secondes. Ces lectures s'arrêtent avec l'invitation, l'écran quitté, la page cachée ou la main passée à une autre
page ; elles ne déposent rien quand il n'y a rien à dire ni à répondre. L'hôte dit « Relié avec » et le nom du nouveau quand il lit sa `demande` au salon du jeu ;
s'il manque des données au nouveau, il relit de même, dix minutes au plus, jusqu'à la réponse.

**Sans relais, une invitation et une réponse.** Les deux applications restent ouvertes.

1. L'hôte crée une connexion WebRTC et son canal de données `tirelire`, ordonné, attend ses candidats 2,5 secondes au plus,
   et met l'offre dans `offer`.
2. Le nouveau crée la réponse, et la montre en QR code et en texte : `#reponse=<base64url>`,
   qui code en JSON (UTF-8) une enveloppe signée, fermée avec le secret de l'invitation. Son message porte
   `{ "type": "reponse", "offer": …, "answer": … }` : `offer` est l'empreinte de l'offre, les 16 premiers octets du SHA-256 de
   son texte (UTF-8), en base64url ; `answer`, la réponse.
3. L'hôte la lit, et le canal s'ouvre : l'approbation s'y fait, puis l'échange (« Les voies », « En direct »). Tronquée, abîmée, d'une autre invitation ou faite pour une
   autre offre, la réponse se refuse en le disant, et l'invitation affichée reste valable. L'offre ne vaut que
   tant que l'écran de l'hôte reste ouvert ; l'invitation, elle, vaut encore par texte.

L'offre et la réponse s'écrivent de même : le SDP, sans ses lignes vides ni celles qui commencent par `a=extmap`, `a=rtcp-fb`,
`a=fmtp`, `a=rtpmap`, `a=ssrc`, `a=msid`, `a=ice-options` et `a=end-of-candidates`, une ligne par U+000A, compressé en
deflate-raw, en base64url. Chaque message du canal est une enveloppe en JSON, découpée en morceaux de 12 000
caractères au plus : `{ "id", "i", "n", "part" }`, où `id` nomme le message, `i` le rang du morceau à partir de 0, et `n` leur nombre.

**Aucun serveur n'est interrogé, sauf choix.** Par défaut, ni l'un ni l'autre n'en joint aucun : deux appareils du même réseau
se trouvent seuls. Pour deux appareils qui n'y sont pas, l'écran propose à chacun, avant qu'il se relie, « Passer par Internet »,
décoché. Coché, et seulement alors, l'appareil interroge le STUN public de Google (`stun.l.google.com`), qui
voit son adresse internet et aucune donnée. Le choix vaut pour cette fois et ne s'enregistre pas ; ni l'invitation ni la
réponse ne le portent. Si les deux appareils ne se trouvent pas, l'écran le dit, et propose de recommencer avec ce choix, ou par
un relais ou un fichier (D106).

Le même parcours sert à chaque synchronisation directe : deux membres du groupe n'y voient ni nombre ni confirmation. Un jeu qui a un relais
garde cette voie, par un bouton.

### Une demande sans réponse

Une instance absente trop longtemps peut avoir manqué une annonce, effacée du relais avant qu'elle la lise. Quand
la demande d'une instance reste sans réponse plus longtemps que la durée de garde du relais, 90 jours
(`RELAY_RETENTION_DAYS`), l'écran Synchronisation propose de demander une nouvelle invitation, jusqu'à la
première réponse ou à une nouvelle entrée. Si elle garde la même clé, la demande se dépose de nouveau.

### L'enveloppe

Tout message direct, tout paquet par fichier et tout dépôt au relais voyage dans une enveloppe, signée par le membre qui l'envoie
(« Les membres d'un groupe ») :

`{ "format": "tirelire-enveloppe", "v": 2, "kid": …, "iv": …, "blob": … }`

- `kid` : l'empreinte de la clé qui l'a fermée.
- `iv` : 12 octets, tirés au sort pour chaque enveloppe, en base64url (16 caractères).
- `blob`, en base64url : le contenu en JSON (UTF-8), compressé en deflate-raw (RFC 1951, sans en-tête),
  puis chiffré en AES-256-GCM avec la clé de chiffrement et l'`iv` ; l'étiquette de 16 octets est à la
  fin.
- Les données authentifiées (AAD) sont, en UTF-8, `format`, `v` et `kid` séparés par un saut de ligne
  (U+000A), sans rien à la fin : `tirelire-enveloppe\n2\n<kid>`.

Le contenu :

| Champ | Sens |
|---|---|
| `by` | l'`id` de l'auteur |
| `sig` | sa signature : 64 octets en base64url, 86 caractères |
| `message` | le message, en JSON, **dans un texte** : ses caractères exacts sont ceux qui sont signés |

La signature est celle d'Ed25519 (RFC 8032, sans contexte ni hachage préalable), sur ces octets, en UTF-8, sans rien à la fin :

`tirelire-enveloppe\n2\n<kid>\n<by>\n<message>`

Exemple, avec le secret inventé des octets `20` à `3f`, `ICEiIyQlJicoKSorLC0uLzAxMjM0NTY3ODk6Ozw9Pj8`, et la clé du jeu de
l'exemple de « La clé », dont le `kid` est `yXg5hrdg2NB4lGBIC9Yq6w` :

- `sign` : `DbKpaddf1aCXJIm7sq6AAxnH3lSqvYeLaWPi5mKWFwA`
- `seal` : `7mbJImM5phedNdcmT1s6xpTNLUp0DQ7aGJUIPL4FdDw`
- `id` : `uiS0HD5y-ksMqM36DrTDHA`
- la signature du message `{"type":"bye"}` :
  `Pej3Pghhn_ICoG_U-JGbbjKgvdCnoiTpxpvzHuJG38xKNLIlVnqyGyP6ZF5DEusqMqaMl_EJdf-hdj0ZZoj2AA`

En direct, l'enveloppe est le message que porte le canal ; par fichier, elle est tout le contenu du
fichier, en JSON ; au relais, elle est entière dans le dépôt.

Ce qui ne s'ouvre pas se refuse avant toute écriture, en disant quoi faire : pas de clé ici (inviter, ou
rejoindre avec une invitation) ; une autre clé (se faire approuver de nouveau) ; un paquet abîmé, dès
qu'un de ses champs ou de ses octets a changé ; une enveloppe d'un `v` plus grand (mettre à jour cet
appareil) ; une enveloppe `v: 1`, ou un paquet ou un message en clair (mettre à jour l'autre : « La mise à jour d'un jeu d'avant le groupe »).
Au relais, il se passe (« Retrouver ce qui manque »). En direct, l'instance qui refuse le dit à l'autre.

### L'identité du jeu de données

Chaque message et chaque paquet porte `dataset`, l'identité du jeu de son émetteur (D100), sous
l'enveloppe ; sans elle, il est refusé comme illisible.

- **Une instance ne prend l'identité d'un jeu qu'en y entrant, approuvée**, et seulement si elle est vierge :
  rien n'y a jamais été écrit. Recevoir ne la change jamais.
- **Un autre jeu est refusé** avant toute écriture, par les trois voies, même par une instance vierge :
  rien ne change dans le fichier ni dans ce que l'instance sait des autres. Au relais, où il ne peut venir que
  d'une erreur, c'est le dépôt seul qui se passe (« Retrouver ce qui manque »). Sinon, le message le dit, avec la façon de rejoindre l'autre jeu : par une
  invitation, qui l'ouvre à côté. En direct, les deux appareils le disent.
- **Quand l'identité du fichier change** — un jeu où l'on est entré, une restauration d'un autre jeu, l'exemple,
  « Tout effacer » —, l'instance oublie ce qu'elle retenait de l'ancien : la clé, les instances
  connues, l'adresse du relais et ce qu'elle en a lu. Relié de nouveau, son premier dépôt porte alors toutes les lignes du nouveau jeu.

## Les membres d'un groupe

Le cœur en porte les règles (`packages/core/src/membres.ts`, #932, conception #921). Comment on entre par approbation est dans « Entrer dans un
groupe » (#933), et par une passkey, dans « Entrer par une passkey » (#944) ; comment on radie, et comment la clé change, dans « Radier un membre, changer la clé d'un groupe » (#923) ; ce qui se lit d'un
assistant, et comment on revient sur ce qu'il a changé, dans « Un assistant » (#924).

### L'identité d'une instance

Chaque instance en a une, propre au jeu : un secret de 32 octets tirés au sort, gardé à côté du fichier et nulle part
ailleurs (D58). Elle survit à la fermeture de l'application et à une restauration du même jeu ; elle s'oublie avec la clé quand
le jeu change, et une neuve la remplace quand l'instance, radiée, est approuvée de nouveau (« Demander »). Deux valeurs en dérivent par HKDF-SHA-256, comme pour la clé du jeu (« La clé ») : matière de départ, les
32 octets du secret ; sans sel ; `info`, l'étiquette en UTF-8 ; longueur, 32 octets.

| Valeur | Étiquette (`info`) | Usage |
|---|---|---|
| La clé privée de signature | `tirelire/signature/v1` | la graine d'une clé Ed25519 (RFC 8032, § 5.1.5) |
| La clé privée pour recevoir | `tirelire/reception/v1` | le scalaire d'une clé X25519 (RFC 7748, § 5), borné par la fonction X25519 elle-même |

- `sign` est la clé publique Ed25519, et `seal`, la clé publique X25519 : 32 octets chacune, en base64url, 43 caractères.
- `id` est les 16 premiers octets du SHA-256 des 32 octets de `sign` suivis des 32 octets de `seal`, en base64url,
  22 caractères.

Ces calculs ne passent pas par le chiffrement du navigateur, qui ne connaît pas partout ces deux courbes (C2).

### La liste

`demande` et `lignes` portent un champ de plus, `appareils` : `{ "members": […], "removed": […], "former": […] }`.

Un entré, dans `members` :

| Champ | Sens |
|---|---|
| `id`, `sign`, `seal` | son identité publique |
| `site` | l'instance qu'il est : celle de l'en-tête de ses messages. Une passkey n'en a pas |
| `name` | son nom |
| `kind` | sa nature : `appareil`, `assistant` ou `passkey` |
| `at`, `by` | quand il est entré, et l'`id` de qui l'a fait entrer ; de qui commence le groupe, lui-même |
| `updated` | quand il a écrit cette ligne : toujours plus que la fois d'avant, même si l'heure de l'appareil recule |
| `left` | facultatif : les `site` qu'il a quittés, dans l'ordre alphabétique |
| `admission` | la signature de cette entrée par qui l'a fait entrer (« La preuve d'admission ») ; qui commence le groupe n'en a pas |

Un radié, dans `removed` : `{ id, at, by, was }`, qui est écarté, quand, et par qui ; `was`, facultatif, est ce qu'était son entrée :
ses `sign`, `seal`, `kind`, `at`, `by` et `admission`, et, pour reconnaître encore ce qu'il a écrit (#924), ses `site`, `name`, `updated` et `left`,
s'ils sont connus. L'annonce n'en porte que l'entrée, sans ces quatre-là.

`former`, facultatif et jamais vide, tient les **assistants** qui ne sont plus entrés sans avoir été radiés, avec les champs d'un entré : la liste d'une
annonce ou d'un accueil, qui remplace celle de l'instance, ne les portait pas. Ils ne sont pas du groupe : aucun de leurs messages ne se lit. Les heures sont en millisecondes depuis le
1er janvier 1970 UTC, en nombres entiers.

- **Qui l'écrit.** Commencer un groupe demande la clé du jeu, et y met l'instance seule, de nature `appareil`. Un `appareil` y
  ajoute un membre d'après ses clés publiques, son `site`, son nom et sa nature. Une `passkey` de la liste y ajoute un `appareil`, dont le premier message porte
  l'entrée (« Entrer par une passkey »). Ensuite, un `appareil` récrit seul sa ligne, à
  l'échange qui suit : son `site` après une restauration, son nom s'il change. Un assistant ne récrit pas la sienne :
  personne ne la lirait.
- **Qui la lit.** Elle ne se lit que d'un `appareil`, avant les lignes, et même quand elles attendent (`base` non couvert).
  Un appareil restauré annonce ainsi son `site` neuf dans le message même où il s'en sert.
- **L'illisible s'écarte** : une entrée d'une autre forme, un `appareil` ou un `assistant` sans `site`, un `id` qui ne vient
  pas de `sign` et `seal` ; le reste de la liste se lit. Une nature et un champ inconnus se gardent et repartent tels quels (D100).

**Fondre deux listes** donne la même, quels que soient l'ordre, les regroupements et les répétitions :

- un radié l'emporte toujours sur un entré ; de deux radiations du même, la plus ancienne reste (`at`, puis `by`) ;
- du même entré, la ligne au plus grand `updated` donne le `site`, le nom et les champs inconnus ; à égalité, le plus grand
  `site`, puis le plus grand nom, puis la ligne qui porte le plus de champs inconnus, puis l'ordre de leur écriture. Une ligne
  sans `site` ne l'emporte jamais sur une ligne qui en a un. Tous les `site` des deux lignes, hors celui-là, vont dans `left` ;
- ce que l'une dit d'un entré, ou de `former`, et que l'autre dit radié, se fond dans le `was` de celui-ci, par ces mêmes règles ; ce que l'une
  a dans `former` et l'autre dans `members` se fond dans l'entré ;
- `at`, `by`, `admission` et la nature sont ceux de l'entrée la plus ancienne (`at`, puis `by`, puis la nature) ; il en va de même du `was` de deux radiations du même ; mais il est un
  assistant si l'un des deux l'a dit assistant.

Un `site` que deux membres disent leur, courant ou quitté, reste écrit chez les deux ; il n'est qu'au plus ancien entré (`at`,
puis `id`), le même pour tous. Pour dire à qui est une **horloge**, on compte aussi les radiés, par leur `was`, et `former` : au plus ancien entré
de tous ceux qui disent leur ce `site`. Le `site` d'une instance qu'aucun ne dit sien n'est à aucun membre.

### Ce qu'un message vaut

| L'auteur, `by` | Ce qui en est fait |
|---|---|
| est un `appareil` ou un `assistant` de la liste, et la signature est la sienne | le message se lit |
| est de la liste, mais la signature n'est pas la sienne : message, auteur ou signature changés | un paquet abîmé |
| n'est pas de la liste, mais le message porte son entrée d'`appareil`, qu'a signée une passkey de la liste, et la signature est la sienne | le message se lit, et l'entrée se retient (« Reconnaître le nouveau ») |
| n'est pas de la liste, est une passkey ou d'une nature inconnue, ou le `site` de l'en-tête n'est pas à lui une fois lue la liste que porte ce message | un auteur **inconnu** |
| est radié | un auteur **radié** |

**En direct et par fichier**, un auteur inconnu ou radié se refuse avant toute écriture, sans que rien en soit appris, en
disant de le faire approuver, ou de synchroniser d'abord avec celui qui l'a fait entrer. En direct, aucune ligne ne part vers
lui, et les deux le disent.

**Au relais**, les règles de « Par le relais » et de « Retrouver ce qui manque » valent, avec celles-ci :

- **La liste se dépose** dès qu'elle porte ce que le salon n'a pas — un entré, un `site`, un nom —, même sans aucune ligne : un
  `lignes` ordinaire, vide s'il le faut. L'instance retient, par salon, ce qu'elle y a lu et déposé de la liste. Un salon neuf,
  vidé ou d'un autre relais la reçoit donc avec tout l'état ; ce qu'elle y a appris ne s'y redépose pas. Seul un
  `appareil` la dépose pour elle-même.
- **Les dépôts lus ensemble se jugent ensemble** : la liste que porte l'un fait lire ce qu'un nouveau venu a déposé, avant
  ou après lui. La liste d'un auteur que l'un d'eux dit radié n'apprend rien.
- **Un dépôt d'un auteur inconnu se passe** : rien n'en est écrit ni appris, les suivants se lisent, et le résultat le compte à
  part des illisibles. L'instance retient cet auteur, à côté du fichier. Elle demande ce qu'il portait la première fois
  qu'elle le passe, puis de nouveau quand elle le connaît, dans chaque salon où elle est allée, même si une demande a déjà eu sa
  réponse : qui a répondu pouvait ne pas le connaître non plus. Seul un `lignes` du salon qui répond à cette dernière demande
  l'éteint : un échange direct ou un paquet par fichier, dont celui qui a fait connaître l'auteur, peut ne pas apporter ces
  lignes, et rien ne le dirait. Entre les deux, ses autres dépôts ne font rien demander : il répondrait à chaque demande, et
  personne ne le lirait. Elle redemande aussi quand elle apprend une passkey : ces auteurs ont pu entrer par elle.
- **Une `demande` d'un membre qui sait plus** que l'instance, une fois tout lu, fait demander ce qu'il a de plus : il a pu
  passer la demande de l'instance, tant qu'il ne la connaissait pas.
- **Un dépôt d'un auteur radié se passe**, sans rien écrire, apprendre ni demander pour lui ; une seule exception, ce qui attendait
  dans un salon quitté (« Couper, au relais »).

### Après une restauration

L'instance restaurée pour le même jeu garde son identité, la liste et la clé, et prend un `site` neuf (« Ce qui reste à
l'instance »). Un `appareil` l'annonce au premier échange : ce qu'il écrit s'accepte sans nouvelle approbation, et ce qu'il avait
déposé sous l'ancien se lit encore, même par un membre entré depuis, puisque `left` voyage. La liste d'un assistant ne se lit
pas : restauré, il est un auteur inconnu jusqu'à ce qu'un `appareil` l'ajoute de nouveau, avec la même identité et son
`site` neuf ; il garde alors ses données (« Un assistant »). Le même fichier ouvert ailleurs, sans l'état de l'instance, n'a ni identité ni liste.

## Entrer dans un groupe

L'application le fait dans l'écran Synchronisation (« Se relier »), et la ligne de commande par ses commandes (« Par la ligne de commande », plus bas).
Le cœur en porte les règles (`packages/core/src/entree.ts` ; au relais, `relais-entree.ts`).

L'**hôte** est l'instance qui invite, et le **nouveau**, celle qui demande à entrer, même si elle tient déjà le jeu. L'hôte
invite ; le nouveau demande ; les deux montrent un même nombre ; l'hôte approuve ou refuse, et répond. La clé et la liste ne
partent qu'alors, fermées pour ce nouveau seul.

### L'invitation sans clé

Un texte, montré en QR code ou copié : `<adresse de l'application>#rejoindre=<base64url>`. Collé, il se lit sans l'adresse qui précède
`#`, et les espaces et les retours à la ligne n'y comptent pas. Tronqué, abîmé ou étranger, il se refuse, sans rien changer. Un champ inconnu
s'ignore, et un `relay` qui ne peut pas servir (« L'adresse d'un relais ») s'écarte. Il code en JSON (UTF-8) :

| Champ | Sens |
|---|---|
| `v` | `2` |
| `dataset` | l'identité du jeu de données |
| `name` | facultatif : le nom de l'hôte |
| `by` | l'`id` de l'hôte : lui seul peut répondre |
| `secret` | 32 octets tirés au sort pour cette invitation, en base64url, 43 caractères |
| `relay` ou `offer` | facultatif, jamais les deux : l'adresse du relais, ou l'offre du direct. Lus ensemble, c'est au nouveau de choisir |

- Elle ne donne accès à rien. Elle ne porte ni la clé, ni son `kid`, ni le salon du jeu, ni la nature sous laquelle le nouveau
  entrera.
- **Du `secret`** dérivent, comme d'une clé du jeu (« La clé », mêmes étiquettes), le **salon de rencontre**, la clé de
  chiffrement et le `kid` de ce qui s'échange avant l'accueil. Dans ce salon, le pseudonyme se tire de l'`id` de qui dépose, et
  non de son `site`.
- **Seul un `appareil` invite**, dont la clé n'a pas été remplacée ailleurs ; deux exceptions : quand le salon est fermé sans annonce valable
  (« Hors du groupe »), et quand l'appareil qui l'a remplacée est perdu (« Commencer le groupe d'un jeu d'avant »). Il choisit la nature : `appareil` ou `assistant`.
- **Elle vaut dix minutes** à l'heure de l'hôte, et pour une seule entrée. Une seule est en cours : en refaire une, l'annuler,
  restaurer une copie ou changer de jeu la périme. Une fois finie, son secret s'oublie, sauf s'il reste un accueil à remettre.
- Une `v` plus grande que `2` se refuse sans rien changer, en demandant la mise à jour de cet appareil ; plus petite, celle de l'hôte.

### La demande et la réponse

Chaque message est une enveloppe signée (« L'enveloppe ») dont la clé est le `secret` de l'invitation : le `kid` qui y est
signé est donc le sien, et un message ne vaut que pour cette invitation. Le `message` porte les clés publiques de son auteur,
`sign` et `seal` : elles doivent donner son `by`, et `sign` vérifie la signature. Il porte aussi `type` et :

| `type` | De qui | Champs |
|---|---|---|
| `entree` | le nouveau | `site`, l'instance qu'il sera, et `name`, son nom, vide s'il n'en a pas |
| `accueil` | l'hôte | `to`, `request`, `epk`, `iv`, `blob` |
| `refus` | l'hôte | `to`, `request`, et `reason` : `radie` si l'hôte sait cette identité radiée, sinon `refuse` |

`to` est l'`id` du nouveau. `request` est l'empreinte de sa demande : les 16 premiers octets du SHA-256 du texte `message` de
l'`entree`, en base64url. Le nouveau écarte, sans rien changer, une réponse dont le `by` n'est pas celui de l'invitation, ou dont
`to` ou `request` n'est pas le sien. Il ne lit de réponse que pour sa demande en cours.

**L'accueil se ferme pour le nouveau seul.** L'hôte tire au sort une clé X25519 qui ne sert qu'une fois ; `epk` en est la partie
publique, en base64url. La clé AES-256 dérive par HKDF-SHA-256, sans sel, sur 32 octets, de ce que cette clé partage (X25519) avec
le `seal` du nouveau ; `info` est, en UTF-8, `kid` étant celui de l'invitation :

`tirelire/accueil/v1\n<kid>\n<epk>\n<seal du nouveau>`

`blob`, en base64url, est chiffré en AES-256-GCM avec elle et l'`iv` (12 octets, 16 caractères), l'étiquette de 16 octets à la
fin ; les données authentifiées sont `tirelire-accueil\n1\n<kid>\n<by>\n<to>`. En clair, c'est, en JSON (UTF-8), sans
compression : `{ "dataset", "key", "appareils", "keys", "replaced" }`, l'identité du jeu, la même que celle de l'invitation, sa clé, et la liste (« La
liste »), où sont l'hôte et le nouveau. `keys`, facultatif, est la liste des clés d'avant (« Les clés gardées ») ; elle n'y est que pour un `appareil`.
`replaced`, les `kid` des clés que l'hôte sait remplacées.

**Qui tient l'invitation et tous ces messages** lit l'identité du jeu, le nom, l'`id` et les clés publiques de l'hôte, l'adresse
du relais, la demande, et si la réponse est un refus, avec sa raison. Il ne lit ni la clé, ni la liste, ni une donnée.

### Demander

- **Rien n'est au nouveau avant l'accueil.** Sa demande se garde à côté du fichier, et reprend après une fermeture, avec le même
  nombre. Refusé, annulé ou sans réponse, il est comme avant, et ses échanges d'avant continuent. Au bout de dix minutes, il dit
  de demander une nouvelle invitation, et lit encore une réponse qui viendrait.
- **L'identité qui a demandé est celle qui entre.** Le nouveau qui en a une pour ce jeu la garde, avec son `site`. Il en tire une
  neuve s'il n'en a pas, s'il est vierge, ou s'il se sait radié, par sa liste ou par un `refus` `radie` ; elle ne remplace
  l'ancienne qu'à l'accueil. **Une identité neuve prend un `site` neuf** : l'ancien a pu être donné à une identité que l'instance
  n'a plus, et ce `site` resterait au plus ancien des deux (« La liste »). Ce que l'instance avait écrit garde l'ancien, qu'elle
  sait en entier ; ses écritures à venir le suivent.
- **Un assistant entre vierge** (#924) : ce qui précède d'un nouveau qui tient déjà des données ne vaut que pour un `appareil`, ou pour l'assistant
  qui garde une identité encore entrée (« Un assistant »).
- Un fichier d'un autre jeu refuse l'invitation avant toute requête. Là où un profil tient plusieurs jeux, une nouvelle invitation revient à celui qui,
  encore vierge, demande déjà à y entrer ; et l'accueil ne s'applique pas si un autre de ses jeux tient ces données depuis (#965). Qui sait l'hôte radié ne lui demande rien.

### Le nombre

Huit chiffres, que les deux montrent. Il se tire de scrypt (RFC 7914) :

| Entrée | Valeur |
|---|---|
| le mot de passe | les 32 octets de `sign`, puis les 32 octets de `seal`, du nouveau |
| le sel | les 32 octets du `secret` de l'invitation |
| `N`, `r`, `p` | 65 536, 8, 1 : 64 Mio de mémoire |
| la longueur | 8 octets |

Les 8 octets se lisent comme un entier, le plus fort d'abord ; le nombre est son reste par 100 000 000, sur huit chiffres, zéros
de tête compris. Exemple, avec le `sign` et le `seal` de l'exemple de « L'enveloppe », et pour secret la clé de l'exemple
de « La clé » : `dfce3e3c9ea57abf`, donc `40929727`.

**Ce que coûte la recherche.** Qui tient l'invitation peut chercher une identité qui donne le même nombre que le nouveau : il lui
faut en moyenne 100 millions de calculs, et il ne peut pas commencer avant l'invitation, dont le secret est le sel. Un calcul
prend 0,18 seconde sur un cœur d'une machine à 2,3 GHz : quatre cœurs en font 13 000 en dix minutes, soit une chance sur 7 500.
Une carte graphique n'y gagne que par la vitesse de sa mémoire : chaque calcul écrit 64 Mio et en relit autant, soit, à 1 To par
seconde, 7 500 calculs par seconde au plus, et moins d'une chance sur vingt en dix minutes. **La limite** : plusieurs de ces
cartes ensemble, chez quelqu'un qui aurait lu l'invitation, verrait la demande et empêcherait la vraie d'arriver ; deux demandes
différentes, elles, ne s'approuvent jamais. Le nombre ne protège pas non plus de qui l'approuve sans le comparer.

### Approuver ou refuser

- L'hôte voit le nom du nouveau, la nature qu'il a choisie, le nombre, et si cette identité est déjà membre ou radiée. Il approuve
  **la demande qu'il a vue** : si l'hôte en a reçu une autre depuis, rien ne s'approuve. Une demande arrivée à temps ne s'approuve
  plus après les dix minutes.
- **Deux identités différentes pour une même invitation**, par quelque voie que ce soit : aucune ne s'approuve, et il faut refaire
  l'invitation. La même demande reçue deux fois n'en fait qu'une.
- **Approuver** met le nouveau dans la liste de l'hôte, d'un trait avec l'accueil à remettre. Déjà membre, il garde son entrée, et
  sa nature suit « Fondre deux listes ». Une identité radiée ne peut qu'être refusée. Un `site` qui est à un autre, radié compris, ne s'approuve pas.
- **Interrompue, l'approbation se reprend.** L'accueil se fait au moment de le remettre, avec la clé et la liste d'alors, même
  après les dix minutes. Radié entre-temps, le nouveau reçoit un refus. Personne n'a donc la clé sans être dans la liste de
  l'hôte. Un refus qui n'a pas pu être remis s'oublie avec l'invitation.

**L'accueil s'applique d'un trait ou pas du tout** : l'identité du jeu si l'instance est vierge, l'identité et le `site` qui ont
demandé, la clé, la liste, et le relais de l'invitation si le nouveau est passé par lui. Ses données ne sont pas remplacées. Il se
refuse, sans rien changer, si l'instance n'est plus vierge et tient un autre jeu, si elle sait que cette clé a été remplacée, si l'hôte n'est pas un
`appareil` de la liste, ou si l'instance entrerait comme assistant avec des données (« Un assistant »). « N'est pas un
`appareil` » se juge ainsi : la liste reçue le dit d'une autre nature ; celle d'ici, membres entrés, radiés et partis, le dit assistant ; ou
l'`admission` de son entrée n'est pas celle qu'a signée le membre de `by`, quand la liste reçue le porte.

- **Sous une autre clé que la sienne, la liste de l'hôte remplace celle du nouveau** : ceux que le nouveau avait fait entrer n'ont
  pas cette clé. Ceux que la liste de l'hôte ne porte pas sont rendus par leurs noms : ils sont à approuver de nouveau. Les radiés
  que le nouveau connaissait le restent ; si l'un d'eux, ou un inconnu qu'il a fait entrer, est de la liste de l'hôte, la clé
  change dans le même trait (« La suivre »). Le nouveau ne ferme pas le salon qu'il quitte, sauf ceux qu'il lui restait à couper.
- **Sous la même clé**, c'est le même groupe : les deux listes se fondent.

### Les voies

**Par le relais.**

1. L'hôte dépose tout son état au salon du jeu, de nouveau si une partie de ce qu'il y avait déposé est effacée, puis montre
   l'invitation, qui porte `relay`.
2. Le nouveau dépose sa demande au salon de rencontre. Si elle en disparaît sans réponse, il la redépose.
3. L'hôte relit ce salon. Une fois le nouveau approuvé, il synchronise d'abord : la liste est au salon du jeu. Puis il **ferme**
   le salon de rencontre avec sa réponse (« Le contrat du relais ») : elle seule y reste. Un relais qui ne sait pas fermer la
   reçoit comme un dépôt.
4. Le nouveau lit l'accueil, puis synchronise : il a tout, même si l'hôte s'est fermé, et sa `demande` dit à l'hôte qu'il est
   arrivé (« Se relier »).

Un salon de rencontre fermé par un autre, sans réponse de l'hôte, se dit des deux côtés ; une nouvelle invitation le répare. Le
relais voit deux salons sans rapport entre eux, où ni un `kid`, ni un pseudonyme ne se retrouvent. Un relais qui ne répond pas se
dit ; la même demande ou la même réponse part à l'essai suivant.

**En direct.** L'invitation porte `offer`. La réponse du nouveau à l'offre est un texte `#reponse=` (« Se relier »), dont
l'enveloppe est ici celle de l'invitation, avec `type` `reponse`, `offer`, l'empreinte de l'offre, et `answer`. Sur le canal :

- **Le nouveau qui tient l'hôte pour membre** se présente d'abord, sous la clé qu'ils ont à eux deux (« Deux membres, en direct ») : ni
  l'un ni l'autre n'a besoin de la même clé du jeu. Une fois sous la même clé, l'hôte répond par un message de l'invitation, `reconnu` :
  l'échange de tous les jours se fait alors (« En direct »), sans nombre à comparer. S'il ne reconnaît pas l'auteur, il répond `a-approuver`.
- **Sinon**, ou après `a-approuver`, le nouveau envoie son `entree`. Le canal attend la réponse jusqu'à la fin de l'invitation.
  Après l'`accueil`, l'échange de tous les jours se fait ; refusé, ou coupé avant, aucune donnée n'est partie, ni de l'un ni de
  l'autre.

**Par texte ou par fichier**, sans aucune requête : l'invitation ; la demande, `#entree=<base64url>` ; la réponse,
`#accueil=<base64url>`, un accueil ou un refus ; puis un paquet de toutes les données dans chaque sens (« Par fichier »). La
demande et la réponse codent en JSON (UTF-8) l'enveloppe du message, et se lisent comme une invitation. La demande par texte vaut aussi pour
une invitation qui porte un relais ; le nouveau ne prend alors pas ce relais, et la réponse se remet par texte. Un texte tronqué,
étranger, pris pour un autre, ou fait pour une autre invitation ou un autre appareil se refuse, en disant lequel coller.

### Commencer un groupe

**La première invitation d'un jeu** en commence le groupe : elle tire la clé, et une liste où l'hôte est seul. Ses données et son
identité ne changent pas. Les suivantes gardent la liste et la clé. Un jeu qui a déjà une clé, sans liste, est d'avant le groupe : sa
première invitation fait de plus ce que dit « La mise à jour d'un jeu d'avant le groupe ».

**Deux appareils ont chacun commencé une liste** : l'un se fait approuver par l'autre, et prend sa clé et sa liste (« Approuver ou
refuser »). Une fois approuvés de nouveau ceux qu'il avait fait entrer, tous convergent.

### Par la ligne de commande

La même entrée, par des commandes (#941, #925). Sans groupe, un jeu ne connaît qu'`inviter`, qui en commence un, et `rejoindre` ; `changer-cle`,
`synchroniser` et les paquets se refusent en le disant. Ce que ces commandes ont en commun avec l'écran est dans `packages/core/src/groupe.ts`.

- **`inviter`** écrit dans un fichier une invitation sans clé. Avec un relais, celui du jeu ou celui que donne `--relais`, elle propose, puis, validée, dépose d'abord l'état. Sans
  relais, ou avec `--sans-relais`, rien ne sort. `--annuler` retire l'invitation. `--appareil-perdu` commence le groupe d'un jeu d'avant dont
  l'autre appareil est perdu.
- **`rejoindre`** prend l'invitation et montre le nombre à comparer. L'invitation porte un relais : `synchroniser` y dépose la demande,
  puis y lit la réponse. Sinon la demande s'écrit dans un fichier (`--sortie`), et la réponse se lit dans un fichier (`--reponse`).
- **`synchroniser`** fait, dans l'ordre : poursuivre la demande d'entrer de ce fichier ; au salon du jeu, couper ce qui est à couper, suivre
  une annonce, lire et déposer les données ; remettre les réponses décidées ; lire qui demande à entrer. Elle rend chaque demandeur avec son
  nombre, et n'approuve personne.
- **`approuver`** et **`refuser`** répondent à un demandeur nommé, sans rien envoyer : la réponse part à la synchronisation suivante, ou
  dans un fichier. `--demande` lit la demande dans un fichier ; `--sortie` y écrit la réponse ; `remettre-reponse` écrit dans un fichier
  une réponse déjà décidée.
- **`groupe`** montre les membres, passkeys comprises, leur rôle, qui les a fait entrer, ceux qu'une passkey a fait entrer, leur dernier passage connu et ce qui est en cours.
- **`radier`** et **`changer-cle`** valent aussitôt ici ; la suite, au relais, se fait à la synchronisation suivante. `annoncer-cle` écrit
  l'annonce dans un fichier, et `suivre-cle` la lit : c'est « Par texte ». `radier` radie une passkey comme un autre membre ; pour un appareil, elle nomme
  les passkeys du groupe par lesquelles il pourrait rentrer.

L'invitation, la demande, la réponse et l'annonce passent chacune par un fichier que seul son propriétaire peut lire, jamais par la
sortie ni par un argument.

La commande coupée ou tuée laisse le fichier et l'état d'avant, ou ceux d'après, et la suivante reprend, avec la même demande et le
même nombre.

## Entrer par une passkey

Le cœur en porte les règles (`packages/core/src/trousseau.ts` et `packages/core/src/entree-passkey.ts`, #944, conception #921), l'application les
écrans (#927) : la passkey qui protège l'appareil y est donnée au premier lancement, à l'ouverture ou dans Synchronisation. La ligne de commande montre et radie les passkeys d'un groupe, et reconnaît qui est entré par elles ;
elle n'en demande, n'en accepte et n'en dépose aucune.

Un appareil neuf entre sans autre appareil ouvert et sans approbation, avec une passkey que le groupe a pour membre. Un **trousseau**, déposé au
relais et fermé par la passkey seule, lui donne de chaque jeu la clé et la liste. Il ne porte aucune donnée d'un jeu : ce n'est pas une sauvegarde (C5).
**Qui a la passkey entre** : un appareil radié qui la porte encore rentre, sous une identité neuve, tant qu'elle n'est pas radiée aussi.

### Ce que donne une passkey

**Son secret** est les 32 octets qu'elle rend. Il se donne à chaque geste qui en a besoin ; ni lui, ni ce qui en dérive, hors l'identité publique de la
passkey et le nom du salon où le trousseau se redépose, ne se garde, ne s'envoie ni ne se montre. En dérivent, par HKDF-SHA-256, sans sel, sur 32 octets, `info` en UTF-8 :

| Valeur | Étiquette (`info`) | Écriture |
|---|---|---|
| Le salon du trousseau, au rang `n` | `tirelire/trousseau/salon/v1\n<n>`, `n` en décimal, à partir de 0 | base64url, 43 caractères |
| La clé qui ferme le trousseau (AES-256) | `tirelire/trousseau/chiffrement/v1` | ne s'écrit nulle part |
| L'identité de la passkey dans un jeu | `tirelire/trousseau/identite/v1\n<dataset>` | ne s'écrit nulle part |

La dernière tient lieu du secret d'une instance : `sign`, `seal` et `id` en viennent de même (« L'identité d'une instance »). Une passkey est donc le même membre
depuis tout appareil, et un autre, sans rapport visible, dans chaque jeu.

### La passkey, membre du groupe

- **Un `appareil` la fait entrer**, comme un autre membre : `kind` `passkey`, un nom, l'`admission` signée par lui, et aucun `site`. Deux appareils qui la font
  entrer chacun de son côté n'en font qu'une (« Fondre deux listes »). Radiée, elle ne revient jamais dans ce groupe.
- **Elle n'écrit rien** : ni message, ni horloge, ni dernier passage, et rien ne l'attend.
- **Elle fait entrer un `appareil`, et rien d'autre.** L'entrée a le `kind` `appareil`, la passkey pour `by`, et sa signature pour `admission`.
- Une annonce lui ferme une boîte comme à un autre entré ; elle ne la lit que lorsqu'un nouveau entre par elle.
- **Radiée**, elle ne fait plus entrer personne ; ceux qu'elle avait fait entrer restent. Celui qui entre par elle au même moment, et que l'instance découvre en
  coupant l'ancien salon, se rend par son nom, à approuver, et n'a pas la clé neuve.

### Le trousseau

`{ "format": "tirelire-trousseau", "v": 1, "iv": …, "blob": … }`

`iv` est de 12 octets tirés au sort, et `blob`, le contenu en JSON (UTF-8), compressé en deflate-raw puis chiffré en AES-256-GCM, l'étiquette de 16 octets à la
fin ; les deux en base64url. Données authentifiées : `tirelire-trousseau\n1\n<n>`, `n` étant le rang. Il n'est pas signé : qui peut le fermer a le secret.

Le contenu est `{ "jeux": [ … ] }`, une entrée par jeu qui passe par ce relais :

| Champ | Sens |
|---|---|
| `dataset` | l'identité du jeu |
| `key` | sa clé, en base64url |
| `appareils` | la liste de ses membres (« La liste ») |
| `keys`, `replaced` | les clés d'avant, et les `kid` des clés remplacées, comme dans l'accueil (« La demande et la réponse ») |
| `at` | l'heure de cette entrée, en millisecondes, toujours plus que la précédente |

**Au relais**, le trousseau se dépose et se lit comme une autre enveloppe, au salon de son rang, sous un pseudonyme de 16 octets tirés au sort à chaque requête : le relais voit un salon de plus,
sans clé, `kid` ni pseudonyme commun avec un autre.

**Lire** : tous les dépôts des rangs 0, 1, 2…, jusqu'au premier salon où rien n'a jamais été déposé (`latest` à 0). Ceux qui s'ouvrent se fondent : de chaque jeu,
l'entrée au plus grand `at` ; à égalité, celle dont l'écriture, champs rangés, vient la dernière. Les autres dépôts se passent. Un champ inconnu se garde et repart. Un `v` plus grand
demande de mettre l'application à jour.

**Écrire**, le secret donné, un relais retenu et l'instance du groupe : lire, fondre, y mettre l'entrée du jeu ouvert si elle a changé, et déposer le tout au
dernier rang. Rien de changé : rien ne se dépose. Les entrées des autres jeux ne changent pas. Un appareil qui n'a pas encore suivi la clé que dit le trousseau n'y remet pas la sienne.

**Changer de rang.** Un radié connaît le salon du trousseau : il peut l'effacer, le remplir ou le fermer, mais ne peut ni le lire ni en faire un. Le secret donné, l'instance passe donc au rang
suivant quand sa liste porte un `appareil` radié que l'entrée du trousseau ne dit pas, ou quand la passkey y est radiée ; et quand le salon du dernier rang est
fermé ou plein. Elle dépose le trousseau au rang suivant, puis ferme le salon d'avant par une enveloppe de même forme, sans jeu (« Le contrat du relais »). Interrompue, elle laisse deux
rangs lisibles, et reprend la fois suivante.

- L'entrée d'un jeu où la passkey est radiée ne passe pas au rang suivant. S'il n'en reste aucune, l'instance ferme sans rien déposer.
- À un relais neuf, ou qui a tout perdu, qui dépose au rang `n`, ou y trouve déjà ce qu'il déposerait, ferme d'abord de même les rangs d'avant où rien n'a jamais été déposé.
- Un trousseau d'avant, redéposé par le radié, ne l'emporte pas : son `at` est plus petit.

**Sans le secret**, un appareil le garde vivant. Il retient à côté du fichier, pour le relais du jeu et le dernier rang qu'il connaît, le nom du salon et la dernière enveloppe, telle quelle. À chaque
synchronisation, il la redépose si elle a disparu, ou si son dépôt a 30 jours ou plus. Le trousseau ne s'efface donc pas tant qu'un appareil qui l'a se synchronise au moins
une fois tous les 60 jours. À un relais qui a tout perdu — le salon n'y est plus, ou a une autre `generation` —, un trousseau d'un rang au-dessus de 0 se redépose de même, mais ne se lit pas encore :
rien n'est plus au rang 0, et l'appareil ne sait pas nommer les rangs d'avant. Il le dit, et la passkey donnée les ferme. Un relais qui refuse ou se tait n'empêche pas la synchronisation. Il cesse quand la passkey est radiée ici, ou qu'il est hors du groupe.

**Ce qui attend la passkey** : une clé changée, un autre relais, un salon fermé, un relais qui a tout perdu quand le trousseau a changé de rang. D'ici à ce qu'elle soit donnée, si la clé seule a changé, un nouveau part de l'ancienne et suit les annonces, tant que
le relais les garde ; l'instance dit jusqu'à quel jour, quand elle le sait. Un relais que le jeu a quitté ne reçoit plus rien, et ce qu'il gardait du trousseau s'y éteint.

### Suivre, puis entrer

**Chercher** n'écrit et ne dépose rien. De chaque jeu du trousseau, le nouveau lit le salon que donne `key`, et y cherche une annonce qui vaut d'après la liste qu'il a
(« L'annonce »), en y fondant celles des dépôts qui valent. Il y lit la boîte de la passkey, prend la clé et la liste de l'annonce, et recommence sous cette clé, jusqu'à un salon sans
annonce. Si l'annonce ignore la passkey, il la cherche au salon que donne la clé de la passkey et du membre qui l'a fait entrer (« Couper, au relais »).

| Ce qui se trouve | Ce que devient le jeu |
|---|---|
| l'instance ne le tient pas | une instance vierge y entre, et en prend l'identité, la clé, la liste et ce relais |
| elle en est déjà membre | rien ne change |
| elle le tient hors du groupe, ou radiée | elle y entre avec ses données, qui se fondent ; radiée, sous une identité neuve |
| la passkey y est radiée ; une annonce à suivre a expiré ou est abîmée ; la passkey n'est pas de la liste | on n'y entre pas : il faut se faire approuver |

**Aucun trousseau ne s'ouvre** se dit de quatre façons : rien n'a jamais été déposé au rang 0 ; quelque chose l'a été, et a expiré, a été effacé ou fermé ; ce qui y est a un `v` plus grand ; le
relais ne répond pas.

**Entrer** se fait jeu par jeu :

1. Le nouveau garde son identité si elle vaut encore dans ce jeu ; sinon il en tire une neuve, avec un `site` neuf, comme qui demande à entrer (« Demander »). Il la retient à côté du
   fichier avant tout envoi : interrompu, il reprend sous la même, et n'entre pas deux fois.
2. Il fait son entrée, que signe la passkey, et dépose au salon du jeu une `demande` ordinaire (« Deux messages de données »), qu'il signe et dont
   `appareils` la porte. Une instance vierge dit ne rien savoir.
3. **Le relais l'accepte** : l'instance prend le groupe d'un trait, puis synchronise. **Le salon est fermé** : la clé a changé. Le nouveau suit l'annonce ; s'il n'y en a plus, il n'entre pas, et rien n'a changé.
4. L'échange fait, la passkey étant donnée, il met le trousseau à jour (« Écrire ») et le garde vivant à son tour : la clé qu'il a suivie y entre, et sa propre entrée. Si cela
   manque, il est entré, dit que la passkey est attendue, et le refait quand elle est donnée de nouveau.

Le relais ne dit pas à la lecture qu'un salon est fermé : si l'annonce y a expiré, chercher montre un jeu dont le relais n'a plus rien, et c'est entrer qui se refuse.

**Ce que le relais n'a plus** se demande aux autres : l'instance est entrée, et dit qu'un autre appareil doit s'ouvrir. Elle rend aussi le jour du dernier dépôt d'un autre, d'après son
heure d'envoi : ancien, le jeu a pu passer à un autre relais, que ce trousseau ne nomme pas.

### Reconnaître le nouveau

Un auteur absent de la liste vaut si le message porte, dans `appareils`, **son entrée** : de nature `appareil`, dont `admission` est la signature d'une
`passkey` entrée et non radiée de cette liste, pour ce jeu. Le message se lit alors comme celui d'un membre, et l'entrée se retient. Rien d'autre n'y suffit : ni la clé du jeu, ni l'entrée que signe
un assistant, ni celle d'un assistant ou d'une passkey que signerait une passkey, ni celle d'un radié ou d'un assistant qui ne serait plus de la liste.

Qui n'a pas encore la passkey dans sa liste le traite en auteur inconnu. Quand il l'apprend, il redemande ce que portaient les auteurs passés (« Ce qu'un message vaut »).

**En direct**, deux membres dont l'un est entré par une passkey peuvent ne pas se connaître. Il se présente alors sous l'enveloppe de l'invitation, par un message
`{ "type": "entree_passkey", "sign", "seal", "entree" }`, où `entree` est son entrée : le nouveau l'envoie avant de se présenter, l'hôte, en réponse à l'`entree` d'un membre
qui ne le connaissait pas. Si la preuve vaut, la suite est celle de deux membres (« Deux membres, en direct ») ; sinon il se fait approuver.

### Un exemple

Avec le secret inventé des octets `40` à `5f`, `QEFCQ0RFRkdISUpLTE1OT1BRUlNUVVZXWFlaW1xdXl8` :

- le salon du rang 0 : `EFJ_43HGS045DmvyXD3kNBFn0v-QxnlIZnmy1LSmvhA`
- le salon du rang 1 : `pAFkgOYy2oQhtRQXrHBbSkZdVr54cneBbdrGpl2Z9cI`

Dans le jeu `5b0c8f3e-2d41-4a6b-9c7d-1e2f3a4b5c6d`, la passkey est :

- `sign` : `6UflqsYwn9S3TvtOJQQSKu7Kr5csGlZnAaf7lFnEqsQ`
- `seal` : `ovrpFiwPZTZgSAzfMBP8y_iTu6fNssdiq0HvFA5oklY`
- `id` : `1xMAWfAIgk5oW31iQLLkjw`

Ce trousseau, fermé au rang 0, porte ce seul jeu, avec la clé de l'exemple de « La clé » ; sa liste a l'instance de l'exemple de « L'enveloppe », nommée « Téléphone », qui a commencé le groupe, et la passkey,
nommée « Trousseau », qu'elle a fait entrer. Son `at` est `1790000002000`.

```json
{ "format": "tirelire-trousseau", "v": 1, "iv": "YGFiY2RlZmdoaWpr", "blob": "ldlW2D9dwVMNW30n-3EFJps59ky5W-CpRAy1kSNHPyCOShIAgve47MQWmhzrEBw4_m8L0GzvuJMtPy61y66RqAqr0XbEDOLnFMbzOvDfonb2NpH-k2JrHq7rDLp5acei0a35jymm2RB-8PFFDHzf6WMXwk_-3AMnqXXwPLpHmNp7KbiBU7_Q2BW88sTJr4PwKr5TlmTOPaJ-_FKGP4DyzeD4MWJlmVcDGym9O8UQNIVzOc4beS6kVjH7V4-R82mwAaHNmTC5eLoSLI50jYg7zA7fe54GabfyN5gFZ0nnBNb3py5uM0e-N9TfzJ5A9U97Au7kkj9LWklpCu3cxIl9UekzBfimOemfeepein0_V92tCW_CxI33wGnN2i-PfJEL3iVpbW-0W63zUWs58POmSvSlrIYmXpteyM62GqIarRBxIIKqAosaH6AOSGFla8B8CJpes1NIP3GuH-Z3XiMMBM37QAYpDCj5KW4GBeJ8viwFI1N-nOGguMBZzJIsgApntcuQNHcfDzh28iyNQVOjLYovG6sGvHjiOT2XgUBcSeNSRl1Po6Xdnkcwbvkrhw5kTpwclp6GlpivhOYwBFo5Gq1HqbBQdL4NWjzkzG3w4fUKB1Y-oizLoOMEUCkwGvirFOI7Xoh_VVrPIsemwBMcvBrRHXaBDhMgJOOxDcrP7okGZM6_TGYRdkGX_PZvezIZiuiFTfPoaH5DAbKuYDq3Je64" }
```

## Radier un membre, changer la clé d'un groupe

L'application radie depuis la liste des appareils ; changer la clé sans radier personne n'est qu'à la ligne de commande (« Par la ligne de
commande », plus haut). Le cœur en porte les règles (`packages/core/src/radier.ts` ; au relais, `relais.ts` ; en direct, `entree.ts`).

**Radier et changer la clé sont un même geste**, qu'un `appareil` du groupe fait, sans réseau et d'un trait : la liste dit les
radiés, s'il y en a, la clé est neuve, l'ancienne se garde, et le salon qu'elle donnait reste à **couper**. Il radie plusieurs
membres à la fois, jamais lui-même ni un inconnu ; radier un radié est sans effet. Le cœur sait rendre d'abord ceux que ces
membres ont fait entrer, de proche en proche ; il ne radie que ceux qu'on lui donne. Une instance hors du groupe (« Hors du
groupe ») ne le fait pas.

**Une radiation et une clé neuve vont toujours ensemble** : une instance qui apprend, par une liste, qu'un membre qui a sa clé
est radié, change la clé dans le même trait.

### La preuve d'admission

Qui fait entrer un membre signe son entrée. `admission` est la signature d'Ed25519, en base64url, par la clé `sign` de `by`, de
ces octets, en UTF-8, sans rien à la fin :

`tirelire-admission\n1\n<dataset>\n<id>\n<kind>\n<at>`

`dataset` est l'identité du jeu ; `id`, `kind` et `at`, ceux de l'entrée ; `at` s'écrit en décimal. Seuls font entrer un `appareil`, et une
`passkey`, qui ne fait entrer qu'un `appareil` : une entrée vaut donc si l'on connaît comme tel celui qui l'a signée. **Une `chain`** est une liste
d'entrées `{ sign, seal, kind, at, by, admission }` ; l'`id` de chacune se tire de `sign` et `seal`. Qui ne
connaît pas un auteur l'y cherche, puis son `by`, et ainsi de suite, jusqu'à un membre de sa propre liste. L'auteur vaut si :

- l'auteur est un `appareil` ;
- ce membre de la liste, et chacun de la suite, est un `appareil`, ou une `passkey` si celui qu'elle a fait entrer dans cette suite est un `appareil` ;
- la signature de chaque entrée est celle de son `by` ;
- aucun de ceux que l'on traverse, l'auteur compris, n'est un radié de cette liste.

Rien ne vient de la chaîne que l'on n'ait vérifié ainsi : ni un assistant, ni qui tient seulement la clé, ne peut la faire.

### L'annonce

Le message `cle_remplacee` est dans une enveloppe signée (« L'enveloppe »), fermée avec **la clé sous
laquelle elle se remet** : celle du salon quitté, celle de deux membres, ou celle d'un texte. `kid` est, dans ce qui suit, celui de
cette enveloppe, et `by` son auteur. Aux champs de l'en-tête, sans `name`, elle ajoute :

| Champ | Sens |
|---|---|
| `type` | `cle_remplacee` |
| `removed` | les radiés que connaît l'auteur : `{ id, at, by }` |
| `chain` | les entrées qui mènent de l'auteur à qui a commencé le groupe (« La preuve d'admission »), sans aucun nom |
| `boxes` | par `id`, ce qui est fermé pour un seul : `{ epk, iv, blob }` |
| `iv`, `blob` | la liste, fermée avec la clé neuve |

**Ce qui est fermé pour un seul** l'est comme l'accueil (« La demande et la réponse ») : `epk` est la partie publique d'une clé X25519
qui ne sert qu'une fois ; la clé AES-256 dérive, par la même étiquette `tirelire/accueil/v1\n<kid>\n<epk>\n<seal>`, de ce qu'elle partage avec
le `seal` du destinataire ; `iv`, 12 octets, et `blob`, l'étiquette de 16 octets à la fin, sont en base64url ; les données authentifiées sont
`tirelire-annonce\n1\n<kid>\n<by>\n<id du destinataire>`. En clair, en JSON (UTF-8), sans compression :

- pour un entré, `{ "key", "keys" }` : la clé en service **au moment où l'annonce part**, et les clés d'avant ; `keys` n'est que pour
  un `appareil` ;
- pour un radié, `{ "name" }` : le nom de qui l'a radié, vide si l'auteur ne le connaît plus.

**La liste** se ferme en AES-256-GCM avec la clé que HKDF-SHA-256, sans sel, sur 32 octets, tire des 32 octets de la clé neuve avec
`info` = `tirelire/annonce/v1` ; données authentifiées : `tirelire-annonce\n1\n<kid>\n<by>`. En clair, en JSON (UTF-8), sans
compression : `{ "appareils", "replaced" }`, la liste entière et les `kid` des clés remplacées.

**L'auteur** se cherche dans la liste que l'on a, sinon dans `chain`. L'annonce ne vaut que d'un `appareil`, avec sa signature et pour
ce jeu ; le `site` de l'en-tête ne se compare pas. Une annonce qui ne vaut pas se passe comme un dépôt illisible, et n'arrête pas la lecture,
de quelque façon que son `type` soit écrit en JSON.

**Qui tient la clé d'avant** y lit donc les `id` des radiés, par qui et quand, et la suite des clés publiques qui ont fait entrer
l'auteur. Le radié y lit de plus le nom de qui l'a radié. Il n'y lit ni une clé, ni la liste, ni le nom d'un autre, ni une donnée ; `boxes` lui
dit combien ils sont, et leurs `id`.

### La suivre

L'instance y cherche d'abord son `id` dans `removed`, puis dans `boxes`. D'un trait :

- **elle y a une clé** : elle la prend, avec la liste, et garde l'ancienne. Son salon quitté est déjà coupé ; elle repart de
  curseurs neufs, dépose tout son état et demande le reste ;
- **elle est radiée**, ou l'annonce l'ignore : elle est hors du groupe, avec toutes ses données.

**Sous la clé neuve, la liste est celle de l'annonce.** Du reste de la sienne, l'instance garde les radiés, et, pour ceux que
l'annonce porte aussi, ce qu'elle en sait (« Fondre deux listes »). Elle y remet ceux **qu'elle avait elle-même fait entrer** et que
l'annonce ignorait, et leur remettra la clé. Les autres n'y sont plus.

**Celui qu'un radié d'ici avait fait entrer n'y est pas non plus**, si l'instance ne le connaît pas et que l'annonce ne sait pas ce membre radié : de proche en
proche, personne d'autre ne l'a approuvé. Il tient la clé de l'annonce : elle change donc à son tour, ci-dessous, et il ne reçoit pas la suivante. Il se rend par son
nom, à approuver, quand l'instance lit le salon qu'elle quitte, ou l'annonce par texte. Il en va de même sous la liste que porte un accueil,
sauf pour l'hôte, dont on vient de suivre l'invitation, et pour ceux qu'il a fait entrer.

**Une clé remplacée ne revient jamais** : une annonce relue, redonnée ou arrivée en retard, dont la clé est celle d'ici ou l'une de celles que
l'instance sait remplacées, ne change rien. **Une exception : deux annonces qui se sont croisées**, par texte par exemple. Chacun a pris la clé
que l'autre venait de quitter : la clé annoncée est de celles que l'instance sait remplacées, et l'annonce dit remplacée celle de l'instance. Un
`appareil` réunit alors les deux listes sous une clé neuve, comme en direct (« Deux membres, en direct »), et l'autre la suit.

**La clé change à son tour**, dans le même trait, si un radié de l'instance, ou un inconnu qu'il a fait entrer, est de la liste de l'annonce, ou si l'instance en a radié,
depuis qu'elle a quitté ce salon, que l'annonce ne dit pas. La clé qu'elle vient de recevoir est alors à couper comme l'ancienne.

### Couper, au relais

À chaque synchronisation, tant qu'il en reste, pour chaque salon quitté, à l'adresse où il était :

1. L'instance **lit** ce qui y attend, avec l'ancienne clé, et le juge d'après **la liste d'avant**. Ce qu'un radié y avait déposé
   entre donc dans le jeu, conflits montrés d'abord ; la liste qu'il porte, non, et ceux qu'il a fait entrer et que l'instance ne connaissait
   pas se rendent par leurs noms, à approuver. Celui qu'a fait entrer une passkey encore du groupe entre dans la liste, et la clé neuve lui vient par
   l'annonce ; celui d'une passkey radiée se rend par son nom. Ce qui est illisible, trop récent ou d'un inconnu se passe, et se redemande sous la
   clé neuve.
2. Elle **dépose** tout son état dans le salon neuf. Un relais plein n'empêche pas la suite.
3. Elle **ferme** le salon quitté avec l'annonce (« Le contrat du relais »).

Interrompue, ou sans réponse du relais, elle reprend à la synchronisation suivante ; d'ici là, le résultat dit que la coupure n'est pas finie,
de qui et à quel relais. Un relais qui ne sait pas fermer reçoit l'annonce comme un dépôt ; de plusieurs, la première compte.

**Un salon quitté déjà fermé, ou qui porte déjà une annonce**, se lit de même : c'est elle qui compte, et l'instance la suit. L'annonce de
l'instance même, dont la réponse s'était perdue, se reconnaît à son `by` : la coupure est faite. L'instance relit pour cela le salon quitté
sous un pseudonyme tiré au sort, le relais ne rendant pas à chacun ses propres dépôts.

**Les autres**, à leur synchronisation, lisent ce qui précède l'annonce, la suivent, et reprennent aussitôt sous la clé neuve. Le salon où cette
clé mène peut porter lui-même une annonce : ils les suivent d'une traite. Tant que l'annonce est au relais, 90 jours, un absent retrouve tout.

**Deux gestes à la fois.** Le premier à couper l'emporte. Le second suit son annonce, change la clé si l'une de ses radiations n'y
est pas, et coupe le salon de la clé qu'il abandonne, même si l'annonce l'ignorait : il le fait alors une fois la clé
neuve reçue. S'ils se radient l'un l'autre, le second apprend qu'il est radié ; approuvé de
nouveau, ses radiations valent toujours.

**Remettre la clé à un entré que l'annonce ignorait.** Deux membres ont une clé à eux deux, que chacun tire seul : HKDF-SHA-256, sans sel,
sur 32 octets, de ce que partagent (X25519) la clé privée de l'un et le `seal` de l'autre, avec `info` =
`tirelire/paire/v1\n<id>\n<id>`, les deux `id` dans l'ordre de leurs octets. Écrite en base64url, elle donne, comme une clé du jeu (« La clé »), un
salon, un chiffrement et un `kid`. Celui qui l'avait fait entrer y dépose l'annonce, une fois la liste au salon neuf ; l'entré, qui a lu l'autre annonce, y relit
à chaque synchronisation, et suit la dernière qui vaut. S'il a été radié entre-temps sans que l'autre annonce le sache, il y lit de même qu'il l'est. Ce salon ne se ferme pas.

### Hors du groupe

L'instance garde ses données, et dit ce qu'elle attend :

- **radiée** : par qui. Elle ne lit, ne dépose, ne reçoit ni n'invite plus rien. Elle revient approuvée, sous une identité neuve ;
- **ignorée par l'annonce**, et entrée par un membre qui y est encore : la clé lui viendra de lui, sans geste. Sinon, ou si c'est une passkey qui l'a fait
  entrer, elle est à approuver de nouveau, avec la même identité, ou rentre par une passkey du groupe ;
- **le salon est fermé et rien n'y vaut** — l'annonce a expiré, est abîmée, ou vient de qui n'est pas un `appareil` : il faut demander
  une invitation à un autre. Un `appareil` peut aussi inviter lui-même : il change d'abord la clé.

Une invitation montrée, une demande en attente et un accueil à remettre valent encore après un changement de clé ; l'accueil porte la
clé en service quand il part.

### Deux membres, en direct

Le nouveau et l'hôte qui se tiennent chacun pour membre se parlent dans des enveloppes signées sous **leur clé à eux deux**. Une telle enveloppe porte une
annonce, ou un message `{ "type", … }` :

| `type` | Sens |
|---|---|
| `membre` | du nouveau : `key`, le `kid` de la clé du jeu qu'il tient ; `replaced`, ceux qu'il sait remplacés |
| `annonce-voulue` | de l'hôte : au nouveau d'envoyer la sienne |
| `entendu` | de l'hôte : il a lu l'annonce que le nouveau lui a envoyée d'office |

- **Même clé** : l'hôte répond `reconnu`, sous l'enveloppe de l'invitation.
- **La neuve manque à l'un** : celui dont la clé est parmi les remplacées de l'autre en reçoit l'annonce. Le nouveau se présente ensuite de nouveau.
- **Aucun ne connaît la clé de l'autre** : l'hôte demande l'annonce du nouveau, réunit les deux listes sous **une clé neuve**, et la lui annonce.
  Les radiés des deux y sont, et les entrés de chacun, sauf celui qu'un radié de l'autre avait fait entrer, de proche en proche, et que l'autre ne connaît pas.
- **L'un a radié l'autre** : il envoie l'annonce, que l'autre lit ; aucune donnée ne part, et les deux le disent.
- **Un assistant** reçoit la clé neuve, sans celles d'avant, et ne l'annonce pas : c'est alors à un `appareil` de le faire.

### Par texte

`#cle=<base64url>`, qui se lit comme une invitation, code en JSON (UTF-8) `{ "v": 1, "envelope", "keys" }`. `envelope` est l'annonce, sous
une clé de 32 octets tirée au sort pour elle. `keys` la donne à qui tient l'une des clés de l'instance, celle d'aujourd'hui ou d'avant :
`{ kid, iv, blob }`, `kid` étant celui de cette clé, et `blob` les 32 octets, chiffrés en AES-256-GCM avec la clé que HKDF-SHA-256, sans sel, sur
32 octets, tire de cette clé avec `info` = `tirelire/annonce-texte/v1` ; données authentifiées : `tirelire-annonce-texte\n1\n<kid>`.

Le même texte vaut donc pour tous. Le radié y apprend qu'il l'est ; tout autre qu'elle ne porte pas la refuse, sans rien changer. Les
paquets s'échangent ensuite. Un paquet fermé avec une clé remplacée se refuse, en disant de donner d'abord l'annonce à l'autre.

### Les clés gardées

Un `appareil` garde toutes les clés qu'il a eues pour ce jeu, remplacées par lui, par une annonce ou par le début d'un groupe, ou
quittées en entrant, et celles que l'annonce et l'accueil lui donnent. Elles servent à ouvrir un fichier fermé avec l'une d'elles, à couper leur salon et à lire
l'annonce par texte ; aucune ne ferme ni n'ouvre un échange de données. Un assistant n'en reçoit ni n'en garde aucune.

## Un assistant

« Assistant » est le mot du protocole (`kind`) : il désigne ce que les écrans, les commandes et les autres documents nomment un **LLM**. Le cœur en porte les
règles (#924, conception #921). L'application le fait entrer (« Autoriser un LLM »), dit ce qu'il a changé et y revient, dans Synchronisation (#926) ; la
ligne de commande aussi, par `inviter --llm`, `approuver`, `radier`, `changements-llm` et `revenir-en-arriere` ; ce qu'une réception apporte de lui est rendu par
`synchroniser` et `recevoir-paquet`.

Un assistant modifie le jeu sans accord sur un appareil. Trois choses le bornent : on ne le croit que de ce qu'il a écrit lui-même ; chaque
`appareil` garde ce qu'il remplace ; un `appareil` peut y revenir. Dans ce qui suit, une horloge est **d'un assistant** si son `site` est à lui
(« La liste »), courant ou quitté, entré, radié ou de `former` ; toute autre est **de confiance**, celles d'avant le groupe comprises. **Une ligne** est
une ligne du fichier, un réglage, ou une ventilation, qui compte pour une seule : les parts d'un même niveau d'une opération, à l'horloge
de la dernière écriture de l'une d'elles, retirée comprise.

### Ce qui se lit d'un assistant

- **Ses lignes seules.** D'un `lignes` d'un assistant, on n'écrit que les lignes à son horloge. Une autre s'écarte ; le résultat la compte, sauf si elle
  est déjà ici avec la même horloge et les mêmes valeurs. Le reste du message entre.
- **Ce qu'il sait de lui seul.** On n'apprend de son `knowledge` que ce qui porte sur ses `site`. Le reste n'avance pas l'horloge et ne se demande pas, dans une
  `demande` comme dans un `lignes`.
- **Son `base` dit tout ce qu'il savait des autres.** Un assistant fait donc ses `lignes` ainsi : `base` est tout ce qu'il sait des autres, et, de ses
  `site`, ce que sait le destinataire ; `rows` n'a que ses lignes. On y reconnaît un conflit d'après ce `base`.
- **Une ventilation est à lui entière** dès que sa dernière écriture est de lui : à la fin du geste ou de la réception, il redate lui-même toutes les parts qu'un autre
  avait écrites, retirées comprises.
- **Sa liste, une annonce, une réponse d'entrée ou un `avant` de lui ne changent rien.** Sur sa propre instance, le cœur refuse d'inviter, d'approuver, de
  radier, de changer la clé et de revenir en arrière.

**Quand son `base` n'est pas couvert**, rien de ce message ne s'écrit, et ce qu'il dit savoir se retient, à côté du fichier, avec ce qui y manque.

- **Par fichier**, il se refuse, et le refus dit de synchroniser d'abord avec un autre appareil, ou de lui demander un paquet.
- **En direct**, l'échange va à son terme : l'assistant reçoit ce qui lui manque, et les deux résultats disent que ce qu'il a écrit attend.
- **Au relais**, le `base` et ce qu'il sait de ses `site` manquent, et se demandent ; en direct de même, pour le prochain échange par le relais. Tant que ce qui manque du `base` ne change pas, cela ne se
  redemande pas. Un appareil qui a tout répond avec tout, l'écriture de l'assistant comprise. Des paquets d'assistants dont chacun suppose ce qu'un
  autre apporte s'appliquent ensemble, ceux d'un même assistant dans l'ordre de leurs numéros.
- **Ce que plus aucun appareil n'a** — le seul a restauré une vieille copie — fait attendre ces écritures, et cela se dit. Un assistant neuf reçoit l'état du jeu et peut écrire.

**Une demande et un assistant.** Un `lignes` d'un assistant ne dispense personne de répondre à une `demande`, ne fait pas redéposer celle de l'instance et
n'éteint que ce qu'il apporte vraiment. L'exception est le seul `appareil` d'un groupe : une fois qu'un assistant a déposé après sa
demande, elle n'attend plus rien, et ne se dit jamais sans réponse. Les assistants qui n'ont pas encore répondu lisent toujours la demande.

**Un assistant entre vierge.** Son accueil se refuse chez lui, sans rien y changer, si l'instance tient déjà des données : il faut partir d'un fichier neuf. Ce qu'il aurait
écrit avant, à une horloge qui n'est pas la sienne, ferait attendre pour toujours tout ce qu'il écrit ensuite. Il garde pourtant ses données
quand sa propre liste porte encore son identité, et que l'accueil est sous la même clé ou lui rend la même entrée (`at`, `by`) : après une restauration. Un assistant radié
ne ramène donc pas ce qu'il avait écrit.

### La copie d'avant

Chaque `appareil` d'un groupe garde, à côté du fichier, des **versions** des lignes qu'un assistant a changées. Elle n'est ni dans le fichier, ni dans une copie
de celui-ci, ni dans un budget JSON ; elle survit à la fermeture et à la restauration du même jeu, et s'oublie avec la clé quand le jeu change. Elle voyage dans le champ `avant` d'un `lignes`, une liste d'entrées, une par version :

| Champ | Sens |
|---|---|
| `t`, `id` | la ligne : sa table et son identifiant ; un réglage, `settings` et sa clé ; une ventilation, `sub_operations` et l'`id` de l'**opération** |
| `level` | d'une ventilation seulement : l'`id` de la part qui la contient, ou `null` |
| `hlc` | l'horloge qui date cette version ; vide, ce qu'il y avait avant toute écriture |
| `v` | facultatif, sa valeur : les colonnes à plat, sans celles qui sont vides ; d'une ventilation, ses parts vivantes, `[{ "id", "v" }]`, par `id` ; `null`, la ligne n'existait pas |
| `as` | facultatif : l'horloge que vaut cette version, écrite par un appareil à la suite d'un assistant |
| `undone` | facultatif, `true` : un retour l'a défaite |

Sans `v`, c'est la version du fichier, ou une version dont il ne reste que l'horloge. Une ligne d'un assistant sans aucune version d'avant dans la copie n'est
donc pas une ligne qui n'existait pas : sa version d'avant est inconnue.

**De qui est une version** : de celui à qui est l'horloge qu'elle vaut, en suivant `as` autant de fois qu'il le faut ; sans `as`, à qui est la sienne.

**Ce qu'une réception ajoute**, du même trait que ses lignes, ou pas du tout :

- pour chaque ligne reçue qu'un assistant a changée, ou dont la version d'ici ou la copie est d'un assistant : la version reçue, retenue ou non, et celle qu'elle a trouvée ici ;
- si le message est d'un assistant et que la ligne n'est pas ici, une version d'horloge vide et de `v` `null` : il a dit tout ce qu'il savait. Reçue
  par un autre appareil, c'est l'`avant` de celui-ci qui le dit ;
- quand la fusion retire d'elle-même une sous-opération sous un niveau retiré, ou un lissage écarté (« Conflits »), à la suite d'une écriture
  d'un assistant : `as`, sur l'écriture de la fusion, vaut l'horloge de la dernière écriture de la ventilation où était ce niveau, ou celle de la réponse retenue ;
- les entrées de l'`avant` du message, s'il est d'un `appareil` encore entré, une fois ses lignes écrites. Chacune se vérifie seule, comme une ligne reçue ; celle qui
  ne se lit pas se perd seule.

**Fondre et ranger.** Deux copies se réunissent, version par version ; de la même version, ce que l'une sait s'ajoute à ce que sait l'autre, et de deux valeurs différentes d'un
champ reste celle dont le JSON est le plus grand. Puis, ligne par ligne, d'après l'horloge `H` de la version du fichier, dans l'ordre des horloges, `H` la dernière :

1. la plus récente version de confiance est le **plancher** ; s'il est `H` lui-même, la ligne a été récrite, et sa copie s'oublie, sauf ce que dit le point 2 ;
2. sous le plancher, il ne reste d'une version à l'horloge d'un assistant que cette horloge et `undone`, pendant 90 jours depuis elle ; les autres s'oublient ;
3. à partir du plancher, une version s'oublie 90 jours après celle qui la suit, selon l'horloge de celle-ci ; reçue plus vieille, elle ne se garde pas ;
4. `undone` ôte la valeur ; `H`, si elle est d'un assistant, garde une entrée sans `v`.

Une version plus récente que `H`, après une restauration, attend que la ligne revienne.

**Elle voyage** en entier en direct et par fichier vers un `appareil`, et en réponse à la `demande` de l'un d'eux ; rien n'en part en réponse à un assistant. Un dépôt
ordinaire ne porte que les entrées que le salon n'a pas : l'instance retient, par salon, l'empreinte de celles qu'elle y a lues et déposées. Des entrées neuves suffisent à faire
déposer un `lignes` vide ; en oublier n'en fait déposer aucun. Un `lignes` d'un autre ne dispense de répondre à la `demande` d'un `appareil` que s'il porte aussi toute la copie d'ici.

### Dire ce qu'il a changé

**Une réception** rend, par assistant, combien de lignes il a ajoutées, modifiées et supprimées ici, d'après chaque ligne avant et après elle ; une ligne aux
mêmes valeurs ne compte pas, ni une version qu'un retour lui a rendue.

**À tout moment**, un `appareil` rend, pour chaque assistant, entré, radié ou de `former`, les lignes dont la version du fichier est de lui : la version d'avant si elle
est connue, la version du fichier et le jour, à l'heure de l'appareil, de l'horloge qu'elle vaut ; et le jour le plus ancien jusqu'où l'on peut revenir, celui de sa plus ancienne version
gardée et non défaite parmi ces lignes. Une ligne revenue à sa version d'avant n'y est pas. Pour cela, comme pour un retour, une version d'assistant aux mêmes valeurs que la précédente est de l'auteur de la précédente.

### Revenir en arrière

Seul un `appareil` du groupe, qui ne se sait pas radié, revient, sur **un** assistant, sur tout ou depuis un jour compris. Le jour d'une version est celui de l'horloge qu'elle vaut.

**La version que reprend chaque ligne** dont la version du fichier est de cet assistant, et de ce jour ou d'après : en remontant depuis elle, la première gardée qui n'est pas
`undone`, et qui n'est pas de lui ou date d'avant ce jour. `null`, la ligne se supprime ; un réglage reprend sa valeur par défaut ; le compte principal a toujours une version d'avant, celle de sa naissance.
Une ventilation reprend ces parts et aucune autre. Si rien ne change, la ligne ne se dit pas.

**Ce qui reste**, dans cet ordre, repris tant que quelque chose change :

1. récrite depuis : la version du fichier est de confiance ou d'un autre assistant, et une version de celui-ci, non défaite, et de ce jour ou d'après, est gardée avant elle ;
2. sans version d'avant : aucune ne convient, ou celle qui convient n'a plus sa valeur ;
3. d'une version plus récente : une ligne à supprimer d'une table que cette version ne connaît pas, ou un réglage inconnu ;
4. remise, elle désignerait une ligne supprimée après la version reprise, et que le retour ne remet pas ;
5. supprimée ou privée d'une part, elle est encore désignée par une ligne vivante après le retour. Une part ne compte que sous une opération et un niveau vivants,
   ceux que le retour supprimerait compris ;
6. le fichier obtenu ne passerait plus la vérification entière.

**Montrer, puis écrire.** Le retour se rend d'abord sans rien écrire : ce qui est remis, retiré et laissé, avec les valeurs. Il se recalcule au moment d'écrire, et n'écrit que s'il est
le même. Il écrit d'un trait, à des horloges neuves de l'appareil, les seules lignes et parts qui changent, et :

- date une suppression de la milliseconde de l'horloge que valait la version défaite : deux appareils qui font le même retour écrivent les mêmes lignes, sans conflit ;
- met `as`, sur la nouvelle version, à l'horloge que vaut la version reprise, si elle est d'un assistant : on pourra revenir sur lui aussi ;
- met `undone` sur les versions défaites de cet assistant, même d'une ligne qui reste parce qu'un autre assistant l'a récrite : revenir ensuite sur celui-là ne les ramène pas. Deux
  retours donnent ainsi la version d'avant les deux, dans un ordre comme dans l'autre.

Un retour gagne les autres comme toute écriture, et ne s'annule pas. Ce que l'assistant avait écrit sans l'avoir vu suit la règle ordinaire : la plus récente
gagne, le conflit se montre, et l'on peut y revenir aussi. Un relevé qu'il avait importé, retiré, se réimporte : chaque opération retrouve son identifiant.

## Le protocole visé

Porteur, 23 décembre 2026 (#667) : le protocole ci-dessus « peut être intégralement repris car
inutilisé pour le moment ». La clé, l'invitation et l'enveloppe (#740), les deux messages (#741), le
changement de clé (#742), le contrat du relais (#673), la mise en relation (#31), la tolérance
entre versions (#43, D100) et le groupe (#921, #925), hors duquel rien ne s'échange (#942), sont en place.

## Conflits

Une ligne modifiée des deux côtés sans que l'un ait vu la version de l'autre : les deux instances
retiennent la plus récente, et la synchronisation qui le détecte rend la ligne, la version retenue
et l'écartée. Le conflit n'est gardé nulle part (D58).

**L'application le montre avant d'écrire** (#224), par le relais, en direct et par fichier. Quand ce qui est reçu en
contient un, rien ne s'écrit, ne s'apprend ni ne se dépose de plus tant que l'utilisateur n'a pas vu la version retenue et
l'écartée, et choisi « Continuer » (écran Synchronisation, bandeau ailleurs). Il ne choisit pas entre elles : la plus
récente reste retenue.

- **Interrompu avant** — page fermée, main perdue, autre jeu ouvert, données remplacées, écran Synchronisation quitté
  pendant une attente ou un échange direct, ou, par le relais, relais arrêté ou refusé et « Rejoindre » —, l'échange n'a
  rien écrit : le suivant, par la même voie ou par une autre, retrouve le conflit de lui-même. Un paquet se rouvre.
- **« Continuer »** refait la réception sur les données telles qu'elles sont alors : ce que l'utilisateur a modifié en
  lisant reste, et un conflit que l'échange n'a pas encore montré se montre à son tour. L'échange se termine ensuite, et
  la liste reste affichée le temps de la session, même s'il échoue.
- **En direct**, les deux appareils trouvent les mêmes conflits : chacun attend alors jusqu'à 10 minutes, au lieu d'une,
  que l'autre ait lu les siens. Aucun message ne le dit. Un appareil d'une version antérieure garde son délai d'une
  minute : l'échange peut échouer pendant la lecture, sans rien perdre.
- **La ligne de commande** n'attend pas : `recevoir-paquet` montre les conflits dans sa proposition, avant d'écrire, et
  `synchroniser` les rend avec le résultat de la commande.

Une ventilation — les parts d'un même niveau d'une opération — se fusionne entière (D58, #568).
Écrite des deux côtés sans que l'un ait vu l'écriture de l'autre, et différente, elle est un
conflit : les deux instances retiennent la plus récente des deux, avec ses parts et aucune autre.
L'utilisateur voit, parmi les lignes modifiées des deux côtés, chaque part de la ventilation écartée
qui n'est pas gardée telle quelle : retirée, changée ou rétablie, avec la version retenue et
l'écartée. Deux ventilations identiques ne sont pas un conflit, et deux niveaux différents d'une
même opération se fusionnent chacun pour soi. Toute version que l'application lit
(`OLDEST_READ`) fusionne ainsi.

## Une heure très en avance

Quand l'heure d'un appareil, au moment où il envoie, a **24 heures d'avance ou plus** sur celle de
l'appareil qui reçoit, celui-ci le signale après l'échange, en direct, par le relais ou par fichier :
quel appareil, son avance en jours entiers, et la demande de vérifier la date et l'heure des deux
(écran Synchronisation, bandeau ailleurs). Seule compte l'heure d'envoi (`sentAt`), jamais l'horloge des
lignes : un appareil à l'heure qui a reçu des lignes datées dans le futur n'est pas signalé, ni un
appareil dont l'heure a été corrigée. L'échange aboutit, et rien n'est corrigé d'office (I10).

Un appareil n'a qu'un signal, celui du dernier message reçu de lui ; « J'ai vu » le retire. Comme un
conflit, il ne vit que la session et n'est gardé nulle part (D58). La ligne de commande le rend à la
réception d'un paquet (#604) et après `synchroniser` (#562).

## Ce qui reste à l'instance

Son identité, son horloge, le nom de l'appareil, ce qu'elle sait des autres, la clé du jeu, l'adresse et les curseurs du relais ou le choix de s'en passer, les dates
de sa dernière sauvegarde et de sa dernière synchronisation ne sont pas dans le fichier :
l'application les garde à côté, dans IndexedDB ou le stockage du navigateur. L'invitation et la demande d'entrer en cours (« Entrer dans un
groupe ») s'y gardent de même, et une restauration les oublie. Ce qu'il lui reste à demander et à
répondre s'y garde aussi. Dans un groupe, s'y gardent encore les clés d'avant, les salons à couper et ce qui tient l'instance hors du groupe (« Radier
un membre, changer la clé d'un groupe »), et, de chaque passkey qui lui a été donnée, la dernière enveloppe du trousseau, son salon et son dépôt (« Entrer par une passkey ») : une restauration du même jeu les conserve, et ils s'oublient avec la clé quand le jeu
change. Le **dernier passage** de chaque membre s'y garde aussi : l'heure d'envoi du plus récent de ses messages lus ici, par
toute voie, ou l'heure de lecture si l'envoi est en avance sur elle. Il ne voyage pas : chacun ne dit que ce qu'il a lu lui-même. Une
restauration du même jeu le conserve ; il s'oublie quand le jeu change. Il en va de même de la copie d'avant et de ce qui attend d'un assistant (« Un assistant »). Rouvrir l'application n'y change rien.

**Un navigateur tient plusieurs jeux de données** (#299), et garde tout cela pour chacun : son instance, sa clé,
son relais, ses curseurs, ses dates. Deux jeux n'ont ni la même identité d'instance, ni le même salon ; seul le
jeu ouvert se synchronise (C6). Sont communs à l'appareil : son nom, l'installation, et la garde des données par le
navigateur. Le nom d'un jeu reste à l'appareil et ne voyage pas.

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

Un groupe est fait d'appareils de confiance, tous égaux : il n'y a pas de droits entre eux, chacun approuve et radie (D100). Leur liste se tient
à côté du fichier, chez chacun, jamais dans le jeu ni dans une copie (« La liste »). Elle dit de chacun son nom, qui l'a fait entrer et quand ; elle ne sait pas
s'il sert encore, et l'écran dit son dernier passage connu d'ici. Rien n'y dit à quelle personne est un appareil. Sans nom, il se montre comme « un appareil sans
nom ». Chaque ligne du fichier porte l'instance de sa dernière écriture.

## La mise à jour d'un jeu d'avant le groupe

Jusqu'à la `v0.5`, l'invitation portait la clé, et qui l'avait était relié. Un **jeu d'avant** a une clé, et pas de liste. Cette partie est à
part : tout le reste du document vaut sans elle, et un programme écrit aujourd'hui entre toujours dans un groupe.

- **Il n'échange plus rien** : synchroniser, faire ou recevoir un paquet se refusent, sans rien écrire ni envoyer, en disant pourquoi et quoi
  faire. Ses données restent et se modifient. Un fichier `.tirelire` fermé avec sa clé s'ouvre encore.
- **Une première invitation le reprend** : elle commence le groupe, et chaque appareil s'y fait approuver une fois, par l'une des voies.
- **Rien n'est perdu** : tout ce qu'un appareil avait écrit, déposé ou non dans l'ancien salon, entre dans le jeu quand il est approuvé, et il
  reçoit le reste.

### Commencer le groupe d'un jeu d'avant

La clé d'avant donne l'**ancien salon**. Avec un relais, dans cet ordre : l'hôte lit ce qui y attend, en montrant les conflits avant de
les écrire ; il le ferme avec l'annonce `v: 1` ; il prend une clé neuve et la liste. La clé d'avant se garde à côté du fichier, avec son
empreinte (« La clé », « Les clés gardées »).

- Si le relais ne répond pas, si un dépôt demande la mise à jour de cet appareil, ou si le salon dit que la clé a déjà été
  remplacée, rien ne commence ; ce qui a été lu reste acquis. On peut réessayer. Si le salon se trouve fermé, l'hôte relit
  l'annonce : elle est de lui si elle porte son `site`, et il continue ; sinon une autre instance l'a fermé la première, et il se
  fait approuver par elle.
- **Sans joindre le relais**, l'hôte peut commencer quand même, en le disant (« Continuer sans relais », `--sans-relais`) : l'ancien salon reste à
  prévenir, à la première synchronisation suivante par un relais, par la même annonce.
- **Une annonce restée à déposer** quand l'application a été mise à jour, d'une clé changée avant le groupe, se dépose de même.
- **Un appareil dont la clé a été remplacée ailleurs** ne commence pas de groupe : il se fait inviter par celui qui l'a commencé, ou qui a changé la clé.
- **Si plus aucun appareil ayant la nouvelle clé ne peut inviter**, et que l'utilisateur le dit (« Je n'ai plus cet appareil », `--appareil-perdu`),
  il commence quand même le groupe, avec ce qu'il tient : une clé neuve, et une liste où il est seul. Il ne lit aucun dépôt de l'ancien salon et ne le ferme pas : il en a lu ce
  qui précédait l'annonce, et elle l'a fermé. Si le relais ne répond pas, rien ne commence ; on peut réessayer, ou s'en passer. L'appareil retrouvé,
  qu'il ait ou non commencé son propre groupe, se fait approuver ici et garde ce qu'il avait écrit (« Approuver ou refuser »).

### Ce qui s'y lit et s'y écrit encore

**L'enveloppe `v: 1`** diffère de « L'enveloppe » en ceci : ses données authentifiées sont `tirelire-enveloppe\n1\n<kid>`, et son contenu est
le message lui-même, sans auteur ni signature. Les messages y sont ceux de « Protocole », sans liste. Cet appareil n'en ouvre que dans l'ancien
salon, avant de le fermer, et n'en écrit qu'une :

**l'annonce qui le ferme**, un `cle_remplacee` sans autre donnée que son en-tête, fermée avec la clé d'avant, la seule forme que lisent
les applications d'avant. Qui la lit applique ce qui la précède, rien de ce qui la suit, ne dépose rien, et dit qu'il lui faut une nouvelle
invitation. Un relais qui ne sait pas fermer un salon la reçoit comme un dépôt ordinaire.

**Un dépôt au format 17, 18 ou 19** y est encore lu à la reprise du jeu, ses lignes étant celles du format 20 : sans aucun libellé de
l'utilisateur au 17, sans celui qu'un automatisme donne au 18, et, pour les trois, sans étiquettes ni numéro de chèque de la source.
Dans le salon d'un groupe, un paquet de l'un d'eux est refusé (D30, #1026, #1052, #1098).

### Devant une application d'avant

- **Elle** demande sa mise à jour devant une invitation d'aujourd'hui, et apprend de l'ancien salon qu'il lui faut une nouvelle invitation.
- **Son invitation, sa réponse, son paquet et son message** se reconnaissent ici, et se refusent avant toute écriture, en demandant de la mettre à jour.
  Son invitation est le même texte `#rejoindre=`, qui code `{ "v": 1, "dataset", "name", "key", "relay", "offer" }`, où `key` est la clé du jeu.
  **Qui en garde une lit ce que porte l'ancien salon tant qu'il n'est pas fermé** ; elle ne fait entrer dans aucun groupe.
- **Au relais**, dans le salon d'un groupe, une enveloppe `v: 1` se passe comme un dépôt illisible.

## Limites connues

- Wi‑Fi Direct et Bluetooth restent hors de portée d'une PWA ; ils demanderaient un module natif Capacitor.
- Le scan de QR code repose sur `BarcodeDetector` (Chrome Android) ; ailleurs, copier-coller.
- Un conflit peut se montrer à tort dans un cas rare : une ligne modifiée avant une sauvegarde, jamais
  échangée, dont l'auteur précédent n'a plus aucune ligne dans le fichier restauré. Rien ne se perd.
- L'historique des valeurs remplacées n'est pas gardé (D58), hors ce qu'un assistant remplace dans un groupe (« La copie d'avant »).
