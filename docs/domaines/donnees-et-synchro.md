# Domaine · Données et synchro

Le stockage local, les migrations, le fichier d'état, la sauvegarde, la synchronisation et son
relais. Le premier incrément du socle, `v0.0 · Données sûres` (`docs/versions.md`), en porte
l'essentiel.

## Intention

Les principes 5, 5.1 et 5.2 de la description : les données restent chez l'utilisateur, en local ;
elles se synchronisent entre sessions, plateformes et personnes d'un même groupe, qui en partagent la clé ; un relais
ne garde que des paquets chiffrés, temporairement. Le protocole vit dans `docs/synchronisation.md`,
l'organisation du code dans `docs/architecture.md`.

## Analyse

La synchronisation n'est exigée par aucune version d'usage définie ; elle se conçoit dans le socle
et se code dans la première version qui l'exerce (D87). Ce que le fichier doit garantir dès qu'il
porte de vraies données, pour qu'elle vienne sans migration cassante, est dans D58 ; ce que plusieurs appareils, plusieurs personnes et un pot commun lui demanderont,
dans D100.

**Le groupe** (D100, #921). Un appareil entre dans un jeu parce qu'un appareil qui en est déjà l'approuve, en comparant un nombre ; il en sort radié, et la clé
change pour les autres sans geste. Cela vise un appareil perdu, une personne qui s'en va, une invitation tombée en de mauvaises mains. Cela ne reprend
rien de ce qui a été reçu, et ne protège pas de qui approuve sans comparer.

**Entrer par la passkey** (D107, #927). La passkey qui protège un appareil en fait entrer un neuf, sans approbation, dans les jeux qui passent par un relais ;
les autres appareils l'apprennent à l'écran, là où cela se défait. Cela vaut ce que vaut l'endroit où elle est gardée : qui déverrouille le téléphone, ou ouvre le
gestionnaire où elle se synchronise, entre. Radier un appareil demande donc s'il peut encore en donner une. Elle ne vaut que pour l'adresse où elle a été créée ;
elle ne retrouve rien d'un jeu sans relais, ni quand aucun appareil ne s'est synchronisé depuis 90 jours : ce n'est pas une sauvegarde (C5).

**Un LLM dans le groupe** (D100, D105, #926). Il entre approuvé, comme un LLM, et modifie sans accord sur un appareil ; ce qui le borne vient après : chaque
réception dit ce qu'il a changé, on y revient pendant 90 jours, on le radie. Cela ne reprend rien de ce qu'il a lu, que son fournisseur et la conversation
gardent, et ne vaut que s'il est entré par « Autoriser un LLM » : approuvé comme un appareil, ce qu'il écrit ne se distingue pas de ce qu'écrit l'utilisateur.

**La protection de l'appareil** est dans D107. Elle se fait au premier lancement, ou plus tard dans Réglages, et chaque
chargement de la page demande la passkey ou le code, comme un délai sans geste ; les fichiers que l'application enregistre sont chiffrés.
Elle vise un appareil volé, éteint ou verrouillé, et un profil de navigateur copié. Elle ne protège ni une application ouverte, ni d'un code malveillant servi par le site, ni les
fichiers enregistrés en clair avant elle ; un navigateur ne garantit pas que d'anciennes données en clair quittent aussitôt le
disque. Entre deux profils d'un même appareil, elle vaut ce que vaut l'endroit où chacun garde sa passkey et son code :
qui déverrouille le téléphone peut se servir des passkeys qu'il garde, et qui ouvre le gestionnaire de mots de passe, du code qu'il
y garde.
Qui choisit de s'en passer (#983) garde ses données, et ses fichiers, à la portée de qui ouvre l'appareil ou en copie le stockage : l'écran
le dit avant, et Réglages le redit. Retirer le chiffrement rend en clair, d'un seul coup, ce que le profil gardait ; protéger de
nouveau donne une clé neuve.
Verrouillée après son délai, la page n'affiche rien, mais sa mémoire garde ce qui était ouvert ; seule la fermeture
l'efface. Refaire la protection ne reprend pas une copie du stockage faite avant : les anciens l'ouvrent encore, et ce
qu'ils en tirent lirait aussi une copie faite après. Qui craint une telle copie, avec son ancien code, efface l'appareil
et repart d'un appareil relié ou d'un fichier.

**Contraintes.** I7 : rien ne sort sans relais ni copilote, et seulement chiffré
avec un relais ; ce que le copilote fait partir est dans D103. I8 : les instances d'un
même groupe convergent sans perte, en direct comme par un relais. C2 : aucune voie ne dépend
d'une capacité propre à une plateforme — lire un QR code se fait surtout sur Chrome Android, le
copier-coller vaut partout. C3 : le relais se sert en HTTPS. C5 : un fichier exporté est aussi une
sauvegarde, et se rouvre sur un autre appareil ; chiffré, comme l'est celui d'un appareil protégé, il y faut la passkey, le code de l'appareil qui l'a
enregistré, ou la clé de son jeu (D107). C2, pour la passkey : des ordinateurs courants, et l'APK d'aujourd'hui,
n'en ont pas qui convienne ; le code de secours y ouvre seul, comme partout où on le choisit d'emblée, et y confirme une approbation, à moins de s'y passer de protection. C6 : rien ne compte sur l'arrière-plan ; deux
instances ne s'échangent en direct qu'ouvertes ensemble. C8 : des instances de versions différentes
se rencontrent.

**Hypothèses.** L'usage projeté par le porteur, le 9 septembre 2026 :

> Il faut chercher la bonne solution en comparant et en se projetant sur un usage de 2 modification du plan par ans, un import par mois des opérations avec les classifications et un calcul des écarts et virements à réaliser (sans écriture je pense). Et une synchronisation ou 2 par mois entre 2 ou 3 appareils

Un foyer partage la clé ; ses appareils sont égaux : chacun approuve et radie (#921). Un LLM autorisé, lui, n'est
pas leur égal : il modifie, mais ne fait entrer ni ne radie personne, et chaque appareil peut revenir sur ce qu'il a changé
(`docs/synchronisation.md`). Le 30 septembre 2026 (#291), des
groupes différents — un couple, une colocation, des amis en vacances —, chacun avec ses clés, et un
navigateur qui en tient plusieurs (D88) :

> 3. C'est le point le plus délicat. Oui, l'idéal serait de pouvoir gérer plusieurs instances par navigateur (pas forcément par utilisateur, cf point 2)

**Cibles.** Les webapps sur Chromium, Android et ordinateur, et le relais PHP livré avec le site.
Le relais Node et les autres cibles viendront sans changer le fichier.

**Usages.** Aucun n'exige la synchronisation ; tous la portent, par les mêmes lignes et les mêmes
règles. U5 importe le même relevé sur deux appareils ; U1 et U2 construisent le budget sur l'un et le
lisent sur l'autre ; U3 et U4 lient des opérations et des flux venus d'un autre appareil ; tous
restaurent une sauvegarde, parfois sur un appareil neuf. Relier un appareil demande une approbation, une fois, ou la passkey. Protéger ajoute à chacun un geste à l'ouverture, et deux
écrans au premier lancement, trois quand des données sont déjà là ; s'en passer, deux écrans, et rien ensuite (D107). U6 à U8 partagent chacun un jeu de
données entre les personnes dont les appareils y sont approuvés ; sur un même appareil, celles qui se cachent des comptes auront chacune
leur profil (D107).
