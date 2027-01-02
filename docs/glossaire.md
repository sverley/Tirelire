# Glossaire

Le vocabulaire du projet. Ses mots sont conservés dans
[`description-projet.md`](description-projet.md) ; ce document les applique. Un terme employé ici
vaut partout ailleurs : issues, PR, code, documentation. À l'écran, et dans les
phrases que le cœur écrit pour l'utilisateur, le mot peut être un autre (D111) : la section « Les mots de
l'écran » les donne, et elle seule.

Deux parties : **le produit**, ce dont l'application parle ; **le travail**, ce dont les sessions
parlent.

# Le produit


Ces définitions viennent de l'analyse du besoin du 6 septembre 2026, corrigées du modèle de données d'aujourd'hui
(D19, I2 : une tirelire se répartit sur plusieurs comptes).

## Compte principal

Le compte bancaire réel d'où partent les virements vers les autres comptes, et où naissent les
dotations (D29). Les flux du budget s'y déclarent d'ordinaire ; un revenu ou une charge fixe peut se
déclarer sur un autre compte.

## Compte d'accueil

Tout autre compte réel — livret, compte secondaire, PEL, assurance-vie — qui reçoit des virements du
compte principal, pour les tirelires dont il héberge une composante et pour les charges fixes qui s'y
paient (D60).

## Compte tiers

Compte réel qui suit un **solde à régler** avec le compte principal (D04) : compte joint, compte
personnel d'un membre du foyer, espèces. Ce n'est pas un genre de compte, mais un réglage, que le
compte soit importé ou saisi à la main ; ses opérations font ce solde (D45), sauf ce qui passe par
une tirelire placée sur ce compte, qui n'entre pas dans le solde à régler (D04).

## Tirelire

Un livre de compte : une somme réservée à un usage précis, avec son propre solde. Elle se répartit
sur un ou plusieurs comptes réels, chaque part étant une **composante** ; un compte réel héberge les
composantes de plusieurs tirelires (D19, I2). Son solde se lit comme celui d'un compte : c'est un
compte virtuel, et une étiquette exclusive des sous-opérations (D88).

## Besoin

Ce à quoi sert une tirelire : elle en porte un ou plusieurs, sur un solde unique (D28). Cinq
genres : **récurrent**, tant par période (un **budget**) ; **à échéance**, un montant pour une date
(une **provision**) ; **objectif**, un montant sans date ; **versement**, une part que la tirelire
verse au budget au lieu de le consommer (D48) ; **matelas**, de quoi absorber les aléas des charges de
la tirelire (D98). Chaque besoin a sa **croisière** et sa priorité (D06,
D28). À ne pas confondre avec le besoin au sens du travail (partie « Le travail »).

## Croisière

Le montant par période d'un besoin, en régime établi : son montant réparti sur les périodes de sa
périodicité, arrondi au centime, ou, pour un objectif, sa mensualité déclarée. C'est la base de sa
**dotation** (D29). Quand le montant ne se divise pas par le nombre de mois de sa périodicité, le
**reste d'arrondi** — le montant moins autant de croisières — est porté par la dotation de la période
de chaque occurrence, hors de l'ordre permanent (D29, #496).

## Report

Ce que devient, en fin de période, ce qu'une tirelire n'a pas dépensé : gardé, libéré vers le non
affecté, ou gardé jusqu'à un plafond (D05, D29). Il vaut depuis l'ouverture de la tirelire, ou à
partir d'une date.

## Non affecté

Ce qui reste d'un compte réel une fois retirées les composantes qu'il héberge. Calculé, jamais saisi :
pour chaque compte, solde bancaire = composantes hébergées + non affecté (I2). C'est un solde, à une
date : il se lit dans le **suivi**, jamais comme un montant de la période (D96).

## Avance

Ce que des virements du compte principal ont apporté sur un compte, pour une tirelire, de plus que ce qu'elle avait à y
mettre au jour de chacun, tant que ses dotations suivantes ne l'ont pas rattrapé (D20). Elle est à surveiller, et non à
ramener : il restera d'autant moins à virer les mois suivants. À ne pas confondre avec ce qu'une dépense payée du
compte principal demande de ramener, ni avec ce qu'une **réserve en attente** avance au budget.

## Train de vie

Ce que l'utilisateur dépense réellement, par période, pour ce que ses besoins récurrents portent. À ne pas
confondre avec la **dotation**, ce que le budget en compte. Quand une dotation a changé et que les dépenses la
dépassent, le Bilan dit le train de vie à tenir (D96).

## Dotation

Ce que le budget compte d'un besoin, chaque période : sa croisière, plus son reste d'arrondi dans la
période de chaque occurrence de sa périodicité (hors de l'ordre permanent), plus la part d'un lissage
décidé ; pour un versement, sa part déclarée, reste d'arrondi compris (D29, D48). D'une tirelire sans besoin en vigueur, le budget ne compte que la
part d'un lissage décidé, sur une ligne propre à la tirelire, qui n'est pas un besoin (D96). La dotation
ne dépend d'aucun solde : ce que le réel en dit —
une provision qui a déjà sa cible, un objectif atteint, une réserve qui ne tiendra pas, un besoin
récurrent ou une échéance payée qu'il contredit — devient une
proposition d'ajustement, que l'utilisateur valide ou refuse (D96).

## Provision

Un besoin à échéance (D28) : une charge plurimensuelle ou annuelle — taxe foncière, assurance auto,
vacances —, pour laquelle sa tirelire accumule ; elle se vide à l'échéance et repart. Sa croisière
est la charge répartie sur sa périodicité ; ce qui ne sera pas réuni à temps s'annonce comme un
**manque**, et ne se répartit sur les périodes restantes que par un **lissage** décidé par
l'utilisateur (D88). Elle peut n'arriver qu'**une fois** — un mariage, des travaux : sa croisière est
alors son montant réparti sur les périodes jusqu'à sa date, et la tirelire ne repart pas (D50).

Une **charge à montant variable** est une provision dont le prélèvement — son flux — est marqué
« montant variable » (D12) : l'électricité, prélevée tous les deux mois et jamais au même montant. Elle
se déclare par son **total de l'année** et son rythme ; le montant de l'échéance est alors la facture
moyenne, le total divisé par le nombre de factures, au centime. Le total ne se stocke pas : il se
recalcule du montant et du rythme (D89). La réserve de la tirelire absorbe les factures fortes et
faibles ; elle n'est pas une avance (D96).

## Réserve en attente

Une tirelire qui verse au budget (**besoin** de genre versement, D48) et dont le solde prévu passe sous
zéro, puis revient à zéro ou au-dessus grâce à l'argent qu'elle attend — une prime, une saison —, dans les
douze mois, ou dans le rythme du versement s'il est plus long. Elle avance cet argent au budget : le
**suivi** le dit une fois, sans rien proposer (D96). Une réserve sous zéro sans être en attente ne tiendra
pas, et sa part se propose à la baisse.

## Revenu saisonnier

Un revenu qui n'arrive que certains mois, à des dates et de montants que personne ne connaît d'avance : une
location d'été. Il se déclare par son **total de l'année** et ses mois ; il est toujours réparti sur l'année,
par une tirelire qui verse au budget (D48). Une **saison** va du premier au dernier de ses mois, qui peuvent se
suivre d'une année sur l'autre ou laisser un trou ; elle est une seule attente, que réalisent autant de
versements qu'il en vient, et n'est jamais « attendue, non reçue » (D12). Rien ne le marque : c'est un flux à
montant variable, mensuel sur certains mois et réparti, et son total se recalcule du montant d'un mois (D89).

## Objectif

Un besoin objectif (D28) : un montant à réunir sans échéance de vidage, ou avec une cible
lointaine — épargne de précaution, projet.

## Budget

Un besoin récurrent (D28) : tant par période pour une dépense courante — alimentation, essence,
sorties. Ce qu'on fait du reliquat se règle par tirelire (D05). À ne pas confondre avec **le
budget**, la partie de l'application qui déclare les montants de chaque période (D96).

## Charge fixe

Prélèvement ou virement régulier de montant connu — loyer, crédit, abonnements. Ce n'est pas une
tirelire : c'est un flux prévu, directement sur un compte. Rattachée à une tirelire, elle le reste :
seul ce qui dépasse son montant prévu se prend sur le **matelas** de cette tirelire (D98). La part que son action ventile sur une tirelire est payée par cette
tirelire, et ne compte pas en charge fixe (D96) : ventiler n'est pas rattacher.

## Matelas

Un besoin matelas (D98) : un montant pour l'année, mis de côté en douze parts pour absorber les aléas
des charges de sa tirelire — les échéances qu'elle provisionne et les charges fixes qu'on lui rattache.
Seul pour une charge ou commun à plusieurs, selon ce que porte la tirelire. Son montant est aussi son
**plafond** : ce qui n'a pas servi reste, et ne s'ajoute pas l'année suivante. À ne pas confondre avec
le **coussin** du compte principal, un seuil sous la marge du budget, qui ne met rien de côté, ni avec
la **marge** du budget, ce que les revenus laissent après les charges fixes et les dotations, ni avec
un **objectif**, qui est de l'épargne.

## Automatisme

Une sélection et une action, appliquées sans geste aux opérations que la sélection retient (D23,
D39) : l'action classe — catégorie, tirelire, ventilation —, peut poser l'état, *classée* ou
*verrouillée* (D22), et peut nommer : donner aux opérations importées un **libellé** de l'utilisateur.
Un automatisme classe ; il ne rapproche pas : seul un flux rapproche (D24). Un flux est un automatisme au sens du concept
(**flux prévu**).

## Flux prévu

Un automatisme au sens du concept — une sélection, une action (D24) —, doté d'une récurrence : la
représentation abstraite d'opérations attendues : salaire, loyer perçu, prélèvement, virement
interne, échéance de provision. Décrit par un montant, une périodicité, une date et une tolérance ;
mensuelle, sa périodicité peut ne porter que certains mois — des frais prélevés d'octobre à juillet (D47).
Sa récurrence produit les **opérations prévues**, sa représentation concrète, calculées à chaque
lecture ; sa sélection, la seule — son compte, son motif de libellé, sa tolérance de montant et la
fenêtre de ses occurrences —, reconnaît l'opération bancaire qui réalise chacune, qui la
**rapproche** (D12, D24, D88) — une opération que son motif reconnaît hors de sa seule tolérance se
propose, et l'occurrence pour laquelle les calculs retiennent une opération qui se propose est « à
confirmer » (D12) — ; son
action la ventile et la classe. Il s'enregistre à part des
automatismes, avec cette sélection à lui : seule son action a la forme de celle d'un automatisme
(D24). Un flux de virement du compte principal vers un compte d'accueil est un **ordre permanent**
(D57, D60).

## Opération

Un montant, une date, un compte. **Bancaire** : une ligne de relevé importée ; **saisie** : une
ligne entrée à la main, passée ou future ; **prévue** : une ligne produite par un flux, calculée,
jamais enregistrée, désignée par son flux et sa date. Un flux n'est pas une opération, mais un
automatisme qui en produit. Elle contient des **sous-opérations**, peut en **rapprocher** une autre,
et est reconnue comme virement interne ou en attente de tri (D88).

## Libellé

Ce qui nomme une opération. Une opération importée en a deux. Le **libellé de la banque** est celui que sa
source donne — la banque, ou un agrégateur — ; il ne se modifie pas, et c'est lui que lisent la clé de
l'opération, les motifs de libellé des automatismes et des flux, la recherche et les opérations semblables
(D09, D23, D36, D95). Le **libellé de l'utilisateur** est celui qu'il lui donne, s'il le veut, à la main ou par un
**automatisme**, qui ne remplace jamais celui donné à la main ; il ne sert qu'à la nommer, se change et se retire, et ne change
pas l'état de l'opération (D22, D58). L'application montre le libellé de l'utilisateur quand il existe, celui de la banque sinon, et garde ce dernier lisible. Une
saisie n'a qu'un libellé, celui que l'utilisateur lui a donné en la saisissant. À ne pas confondre avec le
**libellé complet** que fournit la banque (`details`).

## Sous-opération

Une part d'une opération ; les sous-opérations d'une opération s'additionnent jusqu'à son montant —
sauf celles d'un lissage —, sur autant de niveaux qu'on veut. Elles la **ventilent** entre
tirelires, catégories ou personnes, ou la divisent dans le temps (**lissage**) (D88). Le
**rapprochement** n'en est pas une : c'est l'opération qui le porte.

## Rapprochement

Le lien entre deux opérations qui désignent le même mouvement. L'opération bancaire rapproche
l'opération prévue qu'elle réalise, désignée par son flux et sa date, ou une saisie : celle qui
annonçait le même mouvement, ou celle qui corrige ou masque cette opération prévue ; une saisie
rapproche l'opération prévue qu'elle corrige, ou, de zéro, qu'elle masque. L'opération bancaire
rapproche aussi une opération bancaire déjà importée d'une autre source pour le même mouvement,
quand l'utilisateur la désigne à l'import comme la même : elle en prend la ventilation, l'état, ce
qu'elle rapprochait et son **appariement** (D09, D88, #577). Une opération en rapproche au plus une
autre, et n'est rapprochée qu'une fois — sauf la saison d'un **revenu saisonnier**, que rapprochent
autant d'opérations qu'il en vient (D12, D88). L'opération rapprochée ne compte plus : celle qui la
rapproche compte à sa place, pour son propre montant, et l'écart entre les deux reste visible (D12,
D88). Le lien est porté par l'opération qui rapproche, pas par une sous-opération. Il est
automatique quand la sélection d'un flux le permet — le motif du flux reconnaît le libellé, exactement ou souplement — et que le candidat se distingue — entre les flux qui
retiennent l'opération, comme entre les opérations qui se disputent une occurrence, le mieux noté a un
libellé reconnu, et aucun autre n'a une note élevée et proche de la sienne, ni la même (D12) —, validé par
l'utilisateur sinon (principe 4.4) ; en attendant, les calculs retiennent l'option la plus probable (D12), sauf entre
deux opérations importées, qui comptent toutes les deux (D88, #578).
À ne pas confondre avec l'état *classée* d'une opération (D22).

## Appariement

Le lien entre les deux côtés d'un virement interne, un débit et un crédit de deux comptes suivis : chacun
désigne l'autre, de sorte que le virement ne compte qu'une fois (D88). Il n'a qu'une répartition entre les
tirelires, celle d'une seule de ses deux lignes, que chacune montre et que l'on corrige depuis l'une ou l'autre
(D19, #857). Il se fait sans confirmation
seulement quand la destination du virement est connue — un compte que l'utilisateur a désigné, ou que
reconnaît le libellé d'un ordre enregistré vers lui (D11) —, et se propose sinon. À ne pas confondre avec
le **rapprochement**, le lien entre deux opérations qui désignent le même mouvement.

## Série

Ce que l'historique montre d'un flux qui n'existe pas encore : des opérations de même compte, même sens
et même contrepartie qui se suivent à un écart régulier. Elle se constate, elle ne se devine pas ; elle propose
un flux (D95). Ce n'est pas une **récurrence**, la règle d'un flux, qui produit ses opérations prévues
(D88). Un **écart isolé** est une de ses opérations qui tombe hors de sa date ou porte un autre montant, une
seule fois, la série reprenant ensuite ses dates et son montant : il ne la coupe pas, et se signale. Une série dont une occurrence attendue manque, à la dernière opération
importée de son compte, est **arrêtée** ; elle ne se propose pas comme un flux en cours, et le flux
qu'elle donne est clos (D95).

## Opération en attente

Ce que la banque annonce sans l'avoir comptabilisé, tel que la dernière lecture l'a rendu (D109, #1099). Ce n'est pas une opération du
grand livre : elle ne s'importe, ne se classe ni ne se synchronise, et ne compte que dans le **solde prévu** de son compte, sept jours au
plus, sur l'appareil qui a lu, tant que rien n'y compte déjà pour elle (D88). À ne pas confondre avec une opération **prévue**,
qu'un flux produit, ni avec une opération importée **en attente de tri**.

## Opérations semblables

Des opérations d'un même groupe du groupement des séries : même compte, même sens, même contrepartie et même motif de
paiement stable (D95). Les non traitées d'un groupe se classent d'un geste, et le groupe propose l'automatisme qui les
retient (D99). Ce n'est pas une **série**, qui demande en plus un écart régulier.

## Étiquette

Ce qui classe une opération ou une sous-opération. Le **compte réel** est celle de l'opération : elle
en a un seul, et ses sous-opérations n'en portent pas d'autre. Celles d'une sous-opération sont de deux
sortes. **Exclusive** — tirelire, catégorie, personne : une seule valeur ; en porter plusieurs, c'est
diviser le montant. **Libre** : autant qu'on veut, sans diviser le montant. Une
sous-opération à qui il en manque une prend celle de l'opération qui la contient (D88).

Les **étiquettes de la source** sont celles qu'un relevé donne à une opération : elles se gardent et se lisent à part, « non
validées » tant que l'opération est non traitée, et ne classent rien. Les étiquettes libres que l'application posera en seront
distinctes (#1098, #298).

## Personne

Un membre du foyer ou du groupe, commun à tous ceux qui ont les clés ; pas un utilisateur identifié.
Une étiquette exclusive : un revenu porte sa personne, une dépense commune se répartit entre les
personnes concernées, à parts égales par défaut. Un compte peut l'avoir pour titulaire (D88).

## Lissage

La décision de répartir un manque sur des périodes : proposée par l'application, calculée, puis
acceptée, modifiée ou refusée par l'utilisateur. Acceptée, c'est une saisie de montant nul divisée
en sous-opérations datées ; acceptée ou refusée, elle laisse une **réponse**. Rien ne se lisse
d'office (D88). Un lissage peut aussi suspendre une dotation, en parts négatives : la dotation de
chaque période suspendue est nulle, sans que la cible change (D88, D96).

## Réponse

La réponse de l'utilisateur à une proposition de l'application, enregistrée avec ce à quoi elle
répond, pour que la proposition ne revienne pas tant que cela ne change pas de fond (principe 1.2).
Elle a trois formes, et une quatrième ne s'invente pas (principe 13) : la réponse au manque d'une
échéance, lissage retenu ou refus, désignée par le besoin et la date de l'échéance (D88) ; l'ordre
permanent gardé tel quel, avec ce que le budget en demandait au geste (D60) ;
la paire de deux opérations importées dites distinctes, désignée par les deux, que l'utilisateur dit à
l'import, en refusant le **rapprochement** proposé ou en le défaisant, et qu'il peut retirer (D88, #578 ;
porteur, 22 décembre 2026 : « Oui. Une information issue de l'utilisateur lève le doute »). La première couvre aussi
les propositions d'ajustement (D96) : acceptée ou refusée, désignée par ce qu'elle concerne — le
besoin, la tirelire en déficit, ou la période lue pour la marge sous le coussin —, avec l'ampleur de
la proposition au geste, au-delà de laquelle, d'un pas d'arrondi des ordres, la proposition revient.
Pour ce que le réel contredit durablement — la dotation ou le placement d'une tirelire, le montant d'une
échéance —, seul le refus s'enregistre : l'accepter corrige le budget (#748). Pour le placement, la même
ligne ne dit pas un refus mais « je vais les virer » ou « à autre chose » (#930, hypothèse en attente du
porteur) ; la question peut alors revenir sans changer de fond, quand le virement annoncé n'est pas fait :
à la deuxième période qui suit la réponse.

## Solde initial

Le solde d'un compte ou d'une tirelire à sa date d'ouverture, saisi : le point de départ de son
solde. Il se lit **au début** du jour d'ouverture : une opération datée de ce jour-là compte dans le
solde, comme celles des jours suivants ; une opération datée d'avant n'y compte pas (#502). C'est la
lecture des dotations, datées du début de leur période (D29), et du solde saisi par l'assistant,
daté du premier jour de la période en cours (D40). Celui d'une tirelire se saisit **par compte** :
un montant par compte, chacun une composante sur son compte ; il est leur somme (D19, #483). Celui
d'un compte peut ne pas être saisi, ni sa date : tant que le compte ne porte pas non plus d'opération
importée, son solde est **inconnu**, et rien ne se tire de lui (D52, #535). Un 0 saisi est un
solde saisi.

## Solde prévu

Le solde d'un compte ou d'une tirelire à une date : le solde réel à la date de lecture, plus les
opérations saisies à une date future, les opérations prévues et, pour un compte, les **opérations en attente** qui comptent
jusque-là (D88).

## Manque

Un solde prévu négatif à une date (D88). Celui d'un compte nomme le retour qui le couvre, avec sa date
limite, quand l'argent d'une tirelire dort sur un autre compte (D20). Une opération « attendue, non
reçue » (D12) n'en est pas un : elle cesse de compter dans le solde prévu, qui peut alors en montrer un.

## Suivi

La partie de l'application qui lit le réel à une date : soldes réels et prévus des comptes et des
tirelires, non affecté, manques, attendus non reçus, virements tirés du réel — complément
exceptionnel, à rapatrier, écarts entre comptes, dont le retour avant une échéance (D20), règlements, avances —,
et les propositions d'ajustement qu'il en tire. Il vit dans le Bilan (D96). À ne pas confondre avec un compte **suivi**, qui porte des
opérations importées (D88).

## Copilote

Le LLM que l'utilisateur renseigne dans l'application pour l'aider à gérer ses comptes (U10, D103) : il
lit ce que le moteur calcule, l'explique et propose ; l'utilisateur valide. À ne pas confondre avec
l'**assistant**, qui guide pas à pas la construction du budget, sans LLM (D40), ni avec un LLM extérieur,
qui se sert du moteur par la ligne de commande (U9), et peut être un **LLM admis dans le groupe**. L'application sait le renseigner, l'essayer, le
retirer (#614) et lui parler (#615, #616). Ses mots : une **lecture**, une commande qu'il appelle et
qui n'écrit pas ; une **proposition**, ce que rend une commande qui écrit, que l'utilisateur valide ou
refuse ; un **échange**, une requête à son service et la réponse.

## Instance

La copie d'un jeu de données sur un appareil ; celles d'un même groupe, approuvées et qui partagent la même clé, se
synchronisent (I8). Chacune a une identité, propre au jeu, dont le secret ne la quitte pas (D100). Un **profil** en tient plusieurs, de jeux différents, et une seule de chaque jeu (D88,
D100, D107).

## Appareil de confiance

Une instance qu'un appareil du groupe a approuvée, qui est entrée par une **passkey** du groupe, ou qui a commencé le groupe : elle lit et modifie tout le jeu, approuve et radie comme les autres.
Tous sont égaux (D100). Un **groupe** est la liste de ces appareils, que chacun tient à côté de son fichier ; l'écran
les montre sous « Appareils et LLM », avec les passkeys, qui en sont aussi et ne font rien d'autre qu'y faire entrer, et chaque **LLM admis dans le groupe**, qui n'est pas un appareil de confiance. Le même appareil, dans deux jeux, y est
deux instances, à approuver dans chacun.

## Approuver

Faire entrer une instance dans le groupe d'un jeu : elle a demandé avec une **invitation**, les deux écrans montrent le même nombre, et un
appareil de confiance dit oui (D100). La **clé** ne part qu'alors. Dans l'application, il se confirme par la passkey ou le code de secours, et d'un simple geste sur un appareil **sans chiffrement**.

## Lire la banque

Demander à Enable Banking, sur un geste, ou à l'ouverture de l'APK si l'utilisateur l'a accepté, les opérations comptabilisées des
comptes que l'utilisateur a rattachés ; elles s'importent ensuite comme un relevé (D109). Celles qui ne le sont pas encore ne
s'importent pas : ce sont des **opérations en attente**. L'**accord** que l'utilisateur donne à sa
banque, sur la page de celle-ci, l'ouvre pour un temps. À ne pas confondre avec **synchroniser**, qui relie les appareils d'un jeu de données (I8).

## Radier

Écarter une instance du groupe : elle ne reçoit ni n'envoie plus rien, la **clé** change, et ceux qui restent la reçoivent sans geste (D100).
Cela ne lui reprend ni ce qu'elle a déjà reçu, ni ses copies. Approuvée de nouveau, elle revient. Une **passkey** du groupe se radie aussi : elle ne fait plus
entrer personne, et ouvre toujours l'appareil qu'elle protège. Un appareil radié qui peut encore en donner une rentrerait par elle : on la radie avec lui.
Un **LLM admis dans le groupe** se radie de même ; ce qu'il a écrit reste, et l'on peut encore **revenir en arrière**.

## LLM admis dans le groupe

Un LLM extérieur, qui travaille par la ligne de commande (U9, D105) et qu'un appareil de confiance a **approuvé** par « Autoriser un LLM » (D100). Il lit et
modifie tout le jeu, sur une copie en clair ; il ne fait entrer ni ne radie personne, et l'on peut **revenir en arrière** sur ce qu'il a changé. Les écrans et
les textes disent « un LLM » ; `assistant` est sa valeur dans le protocole et dans ce que rendent les commandes (`docs/synchronisation.md`, « Un
assistant »). À ne pas confondre avec le **copilote**, qui propose dans l'application et n'est membre d'aucun groupe, ni avec l'**assistant**, sans LLM (D40).

## Revenir en arrière

Défaire, depuis un appareil de confiance, ce qu'un **LLM admis dans le groupe** a changé, tout ou depuis un jour, pendant 90 jours, qu'il soit encore là ou
**radié** (D58). L'écran montre d'abord les lignes qui seront remises, retirées et laissées, puis écrit exactement cela. Une ligne que l'utilisateur a
modifiée après lui reste. C'est une écriture ordinaire, que reçoivent les autres appareils ; elle ne s'annule pas.

## Profil

Ce qu'une personne tient dans l'application, sur un appareil : ses **jeux de données**, leur liste, la **clé du
profil**, la **passkey** et le **code de secours** qui l'ouvrent (D107). Il n'existe que sur l'appareil : aucun serveur ne
le connaît, et ni un fichier ni un échange ne le dit. L'application n'en tient qu'un et n'en parle pas (dette : le
deuxième, avec les versions d'U6 à U8, #300). À ne pas confondre
avec le profil d'import, qui dit comment lire un relevé (D18), avec le profil d'un navigateur, ni avec une **personne**,
qui est une donnée du jeu.

## Sans chiffrement

Se dit d'un appareil où l'utilisateur a choisi de se servir de Tirelire sans **passkey** ni **code de secours** (D107) : il n'y a pas de
**profil**, les données s'y gardent en clair, et les fichiers s'enregistrent en clair. À l'écran, c'est ce mot, et non « sans protection » (porteur, 28 décembre 2026) :
ces données ne sont accessibles que depuis l'appareil. Le choix ne vaut que sur cet appareil. Un appareil
dont les données sont en clair sans que ce choix ait été fait, celui d'une version précédente, n'est pas dit ainsi : rien ne s'y ouvre
avant de protéger ou de choisir.

## Clé du profil

Le secret qui chiffre tout ce qu'un **profil** garde sur l'appareil : 32 octets tirés au sort, que l'appareil ne garde
que fermés par la passkey et par le code de secours (D107). À ne pas confondre avec la **clé**, celle d'un jeu de
données, qui se partage.

## Passkey

La clé d'accès que garde un téléphone, un ordinateur ou un gestionnaire de mots de passe, et que l'on donne en
déverrouillant l'appareil. Tirelire en tire un secret qui ouvre le **profil** (D107) ; celle qui n'en donne pas ne convient
pas. Un **code de secours** peut ouvrir seul, à sa place, dès qu'on le choisit. Elle ne vaut que pour le domaine où elle a été créée. Elle fait aussi entrer un appareil neuf dans les
groupes dont elle est membre, sans **approuver** (D100) : qui l'a y entre, tant qu'elle n'est pas **radiée**.

## Trousseau

Ce que les appareils d'un groupe déposent au relais, fermé par une **passkey** seule, pour qu'un appareil neuf qui la donne retrouve ses jeux : de chacun, la
**clé** et la liste des membres, et aucune donnée. Ce n'est pas une sauvegarde (C5). À l'écran, on ne dit pas « trousseau », mais ce qu'il fait :
« un appareil neuf retrouve ces données » (`docs/synchronisation.md`, « Entrer par une passkey »).

## Code de secours

Un code tiré au sort par l'application, qui ouvre le **profil** d'un appareil, et les fichiers chiffrés qu'on y enregistre,
sans la **passkey** (D107) : avec elle, ou seul si on le choisit. Un gestionnaire de mots de passe peut le garder et le remplir. Il ne fait entrer dans aucun jeu de données, et ne se donne ni à une autre personne, ni à un
LLM. Un même code peut ouvrir plusieurs appareils : là où il protège seul, on peut donner celui que l'on a déjà
(D107). Passkey et code perdus, rien d'autre n'ouvre le profil (C5).

## Verrouiller l'application

Cacher tout ce qu'une page de l'application montre, jusqu'à ce que la **passkey** ou le **code de secours** ouvre de
nouveau le **profil** : après un délai sans geste, ou sur demande (D107). Ce qui était en cours se retrouve ensuite ; une
page qui se charge, elle, n'a encore rien ouvert. Les textes disent « Tirelire est verrouillé ». À ne pas confondre avec
une opération *verrouillée*, que l'utilisateur a classée ou rapprochée lui-même (D22).

## Jeu de données

Ce qu'un groupe de personnes tient ensemble — un foyer, une colocation, des amis en vacances —, sous une
seule clé : qui l'a y lit et y modifie tout. Un fichier en est une copie. Deux jeux ne se mélangent pas
(D100).

## Clé

Le secret d'un jeu de données : 32 octets tirés au sort. Qui l'a ouvre tout ce qui s'échange du jeu, et n'y est lu que s'il est du groupe ; qui ne l'a
pas ne synchronise par aucune voie. Elle reste à côté du fichier, jamais dedans, ne se donne qu'à une instance que l'on vient
d'**approuver**, et change quand on en **radie** une (D100, `docs/synchronisation.md`). Elle ouvre aussi les **fichiers chiffrés** enregistrés de ce jeu. À ne pas
confondre avec la **clé du profil**, qui ne se partage pas.

## Fichier chiffré

Un fichier `.tirelire` : un jeu de données ou un budget JSON que l'on a enregistré d'un appareil protégé, chiffré avec une clé tirée au sort pour lui
seul (D107, `docs/format-fichier-chiffre.md`). L'ouvrent le **code de secours** ou la **passkey** du profil qui l'a enregistré, ou
la **clé** du jeu ; la ligne de commande ne l'ouvre que par celle-ci. À ne pas confondre avec un paquet, qui s'échange et
que seule la clé du jeu ouvre.

## Invitation

Le texte, montré aussi en QR code, avec lequel un autre appareil demande à entrer dans un jeu de données : l'identité
du jeu, celle de qui invite, un secret qui ne sert qu'à elle et, si on s'en sert, l'adresse du relais (D100). Elle ne porte pas la clé, et ne donne accès à rien
tant que celui qui invite n'a pas **approuvé** ; elle vaut dix minutes, pour un seul appareil.

## Compte lié

Dans un jeu individuel, le compte qui reflète un jeu commun, comme une banque : son solde est ce que le
groupe doit à la personne (D100). L'application ne le connaît pas encore (dette : #300).

## Compte hors banque

Un compte saisi à la main, sans banque derrière : le pot commun, ou ce qu'une personne avance au groupe
(D100). L'application ne le distingue pas encore (dette : #300).

## Période budgétaire

L'intervalle sur lequel se lit un budget : de date de paie à date de paie, ou le mois calendaire
(D02).

## Rapport

La lecture d'un projet à une date, selon un **modèle de rapport** (D101) : des **blocs**, dans l'ordre du modèle, et ce
qui a été laissé de côté. Il ne se stocke pas et n'écrit rien.

## Modèle de rapport

Ce qui compose un **rapport** (D101) : un nom, une phrase, une liste ordonnée de **blocs** avec leurs options,
et, s'il en a un, un **périmètre**. Il se dit **modèle** ensuite. C'est une donnée : le modifier ne demande pas de
code. Un modèle livré avec l'application ne porte rien d'un projet. Il est **général**, et se lit sans rien régler,
ou **dédié** à un usage, et se lit avec un périmètre.

Selon d'où il vient, un modèle est :

- **fourni** : un modèle de l'application ; il n'est pas dans le fichier et ne se modifie pas ;
- **lié** : un modèle de l'utilisateur qui suit un modèle fourni ; le fichier garde le lien, le nom et le
  périmètre, et le reste suit les mises à jour de l'application ;
- **personnel** : un modèle de l'utilisateur, gardé en entier ; une mise à jour n'y change rien.

Il ne se confond pas avec le **modèle de langage**, celui que le service du copilote fait tourner, toujours nommé
en entier dans l'application. Les commandes de la ligne de commande, leurs options et le code gardent « patron » :
c'est une exception à « Un terme employé
ici vaut partout ailleurs » ; les autres sont dans « Les mots de l'écran ».

## Bloc

Une partie d'un **rapport**, prise dans un catalogue (D101) : ce qu'elle lit, la condition où elle se montre, ses
options et leurs valeurs par défaut. À ne pas confondre avec le bloc fonctionnel qui définit un **domaine**.

## Périmètre

Ce qu'un **rapport** retient d'un projet (D101) : des catégories avec leurs sous-catégories, des tirelires, des
comptes et des flux. Il se lit par part (D88), et chaque part y compte une fois. Sans périmètre, un rapport lit
le projet entier.

## Aide

Ce qui explique, hors de l'écran : elle s'ouvre par-dessus la page depuis son repère « ? », et se referme d'un geste (D111). Elle porte ce qui se lirait mot pour mot quelles que soient les données, et ce qu'un usage avancé demande. À ne pas confondre avec l'aide d'un champ, le texte qu'un champ vide montre quand il propose une valeur (D43), ni avec l'aide d'une commande de la ligne de commande (D103, D105).

## Les mots de l'écran

Le mot que l'écran emploie quand il n'est pas le terme du glossaire (D111). Il vaut aussi pour les phrases que le cœur écrit pour l'utilisateur, sauf mention ; les commandes, leurs options, les clés, le code et la documentation gardent le terme. Un terme absent de ce tableau se dit à l'écran comme ici. Un mot ne s'ajoute ou ne change qu'ici.

| Terme du glossaire | Mot de l'écran | Ce que l'écran ne dit plus |
| --- | --- | --- |
| Dotation | mise de côté ; le verbe : mettre de côté | « dotation », « dotations couvertes » |
| Marge (du budget) | reste disponible | « marge » |
| Coussin | minimum à garder | « marge minimum » |
| Besoin (d'une tirelire) | objectif | « besoin » |
| Besoin récurrent (budget) | objectif par période | |
| Besoin à échéance (provision) | objectif pour une date | |
| Objectif (besoin sans date) | objectif sans date | |
| Croisière | montant par période | « croisière » |
| Flux prévu | opération récurrente | « flux prévu », « flux » |
| Occurrence d'un flux | opération prévue | « occurrence » |
| Ordre permanent | virement permanent | « ordre permanent », « ordre » |
| Automatisme | règle de classement, puis « règle » | « automatisme » |
| Non traitée (état d'une opération) | à classer | « non traitée » |
| Catégorie du fichier, sur une opération que rien n'a classée (D102) | la catégorie suivie de « non validée » | |
| Non affecté | hors tirelires | « non affecté », « tirelires hébergées » |
| Solde réel d'un compte | solde | « solde reconstruit » |
| Compte d'accueil | autre compte, sans pastille | « compte d'accueil », « accueil » |
| Compte tiers | compte avec un solde à régler | « compte tiers », « tiers » |
| Date de lecture | « Situation au » suivi de la date (écran seulement) | « Lecture au » |
| Jeu de données | dossier | « jeu de données » |
| Instance | appareil | « instance » |
| Paquet | fichier d'échange | « paquet » |

Gardés à l'écran, parce que la banque, la comptabilité ou l'usage courant les disent ainsi, ou parce qu'ils ne servent qu'à un usage avancé que l'aide présente : tirelire (porteur, 2 janvier 2027), compte principal, revenu, charge fixe, catégorie, relevé, virement interne, rapprocher et rapprochement, ventiler et ventilation, manque, solde à régler, matelas, lissage, période, priorité, verrouillée, Plan, Bilan, rapport, modèle, assistant, copilote, LLM, relais, synchronisation, expression régulière (dans la recherche avancée seulement).

# Le travail

## Besoin

Terme générique. Un besoin est :

- **organisationnel** — décisions du travail (`docs/methodes.md`), invariants, usages, principes,
  description du projet, descriptifs de rôle, fichiers d'agent comme `CLAUDE.md` ;
- **fonctionnel** — le produit final ;
- **d'outil** ;
- **de documentation**.

Le type du besoin commande tout le reste : qui écrit son harnais, où ce harnais vit, et quand il est
joué.

## Domaine

Un bloc fonctionnel du produit — budget et tirelires, plan et flux, opérations, rapprochement et
bilan, données et synchro, assistant et exemple, application —, décrit dans `docs/domaines/` (D86).
Une catégorie transverse des tâches : une tâche porte l'étiquette de son ou de ses domaines. Ce
n'est ni un but, ni une ligne d'une version, ni une unité de travail : le travail est tiré par les
**versions**.

## Cible

Une forme sous laquelle l'application se distribue — une webapp sur tel navigateur, le relais seul,
la ligne de commande, l'APK… —, active, de côté ou à venir, au catalogue `docs/cibles.md`.

## Version

Un usage garanti sur un ensemble de cibles, défini dans `docs/versions.md` (D87). Elle se termine
quand le parcours de l'usage est vert sur ses cibles, et se publie par un tag ; le socle, sans
usage, s'étale en incréments placés avant les versions qui les exercent, le premier étant `v0.0`.
Sur GitHub, un jalon du même nom regroupe ses tâches, quel que soit leur domaine : c'est elle qui
ordonne leur traitement.

## Visée

La valeur qu'un invariant vise au-delà de sa **valeur**, celle qu'il tient : aucun harnais n'échoue
dessus (`docs/invariants.md`). À ne pas confondre avec l'**objectif**, un genre de besoin (partie
« Le produit »).

## Harnais

Terme générique : l'ensemble de tests qui vérifie que le code produit répond au besoin. Selon le
besoin qu'il garde, un harnais est la **garde** ou des **tests**.

## Garde

L'outil qui aide à ne pas dévier des documents fondateurs : description du projet, glossaire,
invariants, contraintes, décisions, méthodes, registre. Elle vérifie trois choses (D81) et rien de
plus.

Elle a deux emplois, à ne pas confondre : garantir que ce qu'elle garde n'est pas altéré, et garantir
que le contenu de ce qu'elle garde est respecté.

Elle est testée par des tests ordinaires, dans `pnpm test`, comme tout code.

## Tests

Les harnais des besoins fonctionnels et d'outil.

## Documentation simple

La documentation non organisationnelle n'a pas de harnais.
