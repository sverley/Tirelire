# Invariants du produit

Les valeurs mesurables des principes et des décisions (principe 9.2 de la
[description du projet](description-projet.md), qui fait foi). Chacun cite ce qu'il décline et
énonce sa **valeur**, que son harnais fait échouer au-delà ; s'il y a lieu, sa **visée**,
sans harnais qui échoue dessus. Son harnais, ou sa vérification manuelle, est au registre
([`gardes.md`](gardes.md)). Une décision n'en porte un que selon D79 ; une contrainte est dans
[`contraintes.md`](contraintes.md), une cible dans [`cibles.md`](cibles.md).

## I2 · Une tirelire est un livre de compte

Décline le principe 1.5.

**Valeur** : pour chaque compte, à tout instant, solde bancaire = somme des tirelires qu'il héberge
+ non affecté, au centime près. Le solde d'une tirelire répartie sur plusieurs comptes est la somme
de ses composantes, au centime près.

## I3 · Chaque usage tient seul

Décline le principe 2, pour chacun des usages de la description.

**Valeur** : chaque usage s'accomplit de bout en bout sur une base vide, sans aucune donnée propre à
un autre usage.

## I4 · Simple par défaut, souple sur demande

Décline le principe 3.

**Valeur** : le parcours simple va de la base vide au plan sans un seul réglage avancé — chaque étape
se franchit par son seul bouton primaire, sans champ à remplir, sans liste à déplier, sans détour par
la Configuration.

## I5 · Inciter à tout utiliser

Décline le principe 3.1.

**Valeur** : chaque fonction s'atteint depuis l'accueil en 2 gestes au plus, par un point d'entrée qui
la nomme, et chaque écran porte, sur une base vide, ce qui le remplirait.

## I6 · Catégoriser en peu de clics

Décline le principe 3.2. Depuis l'écran Opérations, l'opération sous les yeux ; un geste est une
frappe sur un bouton ou une ligne, un choix dans une liste, une case cochée.

**Valeur** : catégoriser une opération en 3 gestes au plus, 4 avec une sous-catégorie ; automatiser
toutes les opérations semblables en 4 gestes au plus, 5 avec une sous-catégorie.

**Visée** : 2, 3, 3 et 4 gestes.

## I7 · Les données restent en local

Décline le principe 5.

**Valeur** : sans relais, copilote ni banque renseignés, aucune requête ne sort de l'appareil avec des données ;
vers un relais renseigné, seuls des paquets chiffrés sortent, et seulement après l'acceptation explicite
de l'utilisateur ; vers l'adresse d'un copilote renseigné, et vers elle seule, seuls sortent ses échanges
(D103), seulement après l'acceptation explicite de l'utilisateur pour cette adresse, et sur son geste :
un message qu'il envoie, ou l'essai du réglage ; vers Enable Banking, et vers lui seul, seulement quand
l'utilisateur a renseigné sa banque et accepté, et sur son geste, ou, dans l'APK, à l'ouverture de l'application s'il l'a
accepté à part, pour la seule demande des opérations, ne partent que ce qui identifie son application,
le choix de la banque, l'accord et la demande des opérations d'un compte depuis une date (D109), jamais une
opération, un solde ni un nom de compte de Tirelire ; le retour de l'accord passe, dans le navigateur, par la page de
retour de l'instance choisie : son serveur y voit un code d'accord, sans donnée des comptes, que rien n'ouvre sans la
clé. Servir l'application par un serveur web n'y déroge pas : le
serveur sert l'application, pas les données. Ce que l'application garde sur l'appareil ne se lit pas sans la
passkey ou le code de secours de son profil (D107), hormis ce qui ne porte aucune donnée des comptes : le nom de
l'appareil, les repères d'affichage et ce qu'il faut pour proposer l'ouverture ; sauf si l'utilisateur a choisi, sur cet
appareil et une fois averti, de s'en servir sans chiffrement : rien de plus n'en sort alors.

## I8 · Synchroniser les instances qui partagent les clés

Décline les principes 5.1 et 5.2.

**Valeur** : deux ou trois instances d'un même groupe, qui en partagent la clé, convergent vers le même
état, sans perte, en direct comme par un relais. La première commence le groupe ; chaque autre y entre
approuvée par un appareil qui en est déjà, ou par une passkey du groupe. Radiée, une instance ne reçoit
plus rien. Le relais ne rend à un appareil que ce que les autres ont déposé. Le relais garde un dépôt 90
jours, puis l'efface, ou plus tôt si un appareil du jeu le lui demande ; ce qu'il efface avant lecture se
retrouve sans geste technique.

## I9 · Plusieurs distributions

Décline le principe 6.

**Valeur** : chaque cible active du catalogue ([`cibles.md`](cibles.md)) se construit depuis `main`, à
chaque push, et aucune cible de côté ou à venir ne bloque sa construction.

## I10 · Proposer, et ne jamais faire de manière cachée

Décline les principes 4 et 4.2.

**Valeur** : le budget et les flux ne changent que sur une validation de l'utilisateur ; le plan en
est le résultat, recalculé, et le calculer ne modifie rien. Quand le budget évolue, chaque écart
avec un ordre permanent enregistré, montant ou part fixe de sa ventilation, qui dépasse le pas
d'arrondi des ordres se signale, avec l'ancien montant et le nouveau, sans le réécrire.

## I11 · Les assistants font partie de la vie de l'application

Décline le principe 4.3.

**Valeur** : tout ce qu'une étape d'assistant crée ou fait se fait et se modifie aussi hors
assistant.

## I12 · Tout ce que fait l'application se fait aussi par la ligne de commande

Décline D89 et le principe 13.

**Valeur** : tout ce qu'un écran fait se fait aussi par la ligne de commande ; la synchronisation
directe y est remplacée par l'échange par le relais (`synchroniser`) ou par paquets ; entrer par une passkey
s'y remplace par l'approbation ; protéger ce que
l'appareil garde, s'en passer, refaire ou retirer sa protection, le verrouiller et l'ouvrir (D107) n'ont pas d'équivalent dans la ligne de
commande, qui ne l'ouvre pas ; la lecture de la banque à l'ouverture de l'APK (D109) n'y en a pas non plus : la banque s'y lit et
s'y importe sur validation ; un fichier s'y enregistre en clair, et ne s'y ouvre, chiffré, que par la clé de son
jeu (D107).
