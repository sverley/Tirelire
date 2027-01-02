# Décisions

Les décisions du porteur sur **le produit** : comment il est fait. Celles sur **le travail**, la
méthode et les rôles, sont dans [`methodes.md`](methodes.md), qui dit aussi ce qui vaut pour les
deux catalogues : leur autorité, leur cohérence, leurs identifiants communs.

## Le produit

### D01 · Deux niveaux de comptabilité

Les **comptes** sont le réel bancaire (solde importé) ; les **tirelires** sont des sous-comptes
comptables hébergés sur un compte. Invariant : pour chaque compte, solde bancaire = somme des
tirelires hébergées + non affecté. Les soldes de tirelires ne sont jamais stockés, toujours
reconstruits (`balances.ts`).

### D02 · Période budgétaire de paie à paie

Le compte principal porte un `payDay` ; la période va de ce jour au jour précédent du mois suivant, nommée
d'après le mois qui contient son milieu (28 août → 27 septembre = « septembre »). `payDay = 1`
redonne le mois calendaire. Conséquence vérifiée par les tests : une échéance du 15 octobre a deux
virements devant elle (28 août et 28 septembre) : c'est sur ces deux périodes que se répartit un
lissage décidé (D88).

Ce que l'hypothèse du mois calendaire cachait : beaucoup de salaires tombent entre le 27 et le
dernier jour du mois, et les prélèvements du début de mois suivent. Un budget calé sur le mois civil
compte alors deux salaires certains mois, et zéro le mois suivant.

### D03 · Année budgétaire à date configurable

`settings.budgetYearStart = { month, day }`. Sert aux budgets annuels et aux bilans. Les provisions
gardent leur propre ancrage (`periodicity.anchorDate`), indépendant.

### D04 · Relevé du compte principal seul au départ, solde à régler des comptes tiers

Seul le compte principal est importé au départ (les autres comptes peuvent l'être plus tard sans
changer le modèle, ni le genre du compte, D45). Un **compte tiers** est un compte réel qui suit un
**solde à régler** avec le compte principal (`tracksSettlement`, D45), qu'il soit importé ou saisi à
la main ; ses opérations utiles au plan créent ce solde, lu sur le réel, que le suivi présente comme
virement ponctuel proposé (`settlementBalance`, D96). Réglages par compte tiers : seuil de
règlement, sens autorisé. Amendé le 19 décembre 2026 (#482) : la part d'une opération ventilée
sur une tirelire n'est écartée du solde à régler que si le placement de cette tirelire comprend le compte
tiers, quelle que soit sa place dans la liste ; une tirelire sans placement, ou dont le placement ne
comprend pas ce compte, n'en écarte rien.

Amendé le 23 décembre 2026 (#589) : le solde à régler est la seule lecture du réel d'un compte tiers pour un
virement ; ni non affecté à rapatrier, ni manque au solde ne s'y disent (D52).

Amendé le 23 décembre 2026 (#701) : le solde à régler ne couvre pas la part qu'il écarte. Pour chaque tirelire,
un compte tiers se lit d'une seule façon : si le placement de la tirelire comprend ce compte, ses écarts avec lui
se proposent comme avec tout autre compte d'accueil (D20, D52) ; sinon, le solde à régler seul les couvre, et
aucun écart ne se propose. Ce qui est dans l'un n'est jamais dans l'autre. Le seuil de règlement et le sens
autorisé ne valent que pour le règlement.

Ce que l'hypothèse du relevé unique cachait : un budget placé sur un autre compte, avec sa propre
carte, dépense hors du relevé du principal ; et sans le relevé d'un livret, rien ne dit que le virement
est arrivé ni que l'échéance a été payée depuis le bon compte.

### D05 · Report des budgets au cas par cas

`tirelire.rollover` : une liste de reports, chacun `none` (remise à zéro), `unlimited` ou
`capped { months }` ; le premier vaut depuis l'ouverture de la tirelire, chacun des suivants à partir
de sa date, `from` (D29 ; amendé le 24 décembre 2026, #680). Défaut proposé
dans l'interface : remise à zéro sur le compte principal, report ailleurs (l'argent y est physiquement).
Un budget hébergé sur le compte principal est « financé virtuellement » (réservation, pas de virement).

Ce que l'hypothèse de la remise à zéro cachait : deux philosophies. Budget strict, le non-dépensé
retourne au non affecté ; budget cumulatif, le reliquat reste dans la tirelire et le dépassement se
rattrape. Pour une tirelire hébergée ailleurs, seul le cumulatif est cohérent : l'argent est
physiquement là.

### D06 · Ordre de financement quand la marge est négative

Chaque tirelire a une `priority` (petit = financé d'abord ; défauts : provision 10, matelas 15 (D98),
budget 20, objectif 30). Les planchers (ce qu'une échéance demande, lissage décidé compris, D88) sont servis
avant tout le reste, puis le demandé dans l'ordre des priorités. Le plan dit quelles lignes sont
réduites ou non financées. Ajouté le 22 décembre 2026 (#666) : la part d'un lissage décidé suit la ligne
qui la porte (D96) — la priorité du besoin, et le plancher pour une échéance seulement ; la ligne propre
à une tirelire, qui n'a pas de priorité, se sert en dernier, après tous les besoins.

Ajouté le 24 décembre 2026 (#756) : le matelas (D98) est servi après les échéances et avant les budgets
et les objectifs — il protège des charges, mais rien n'est dû. Il n'a pas de plancher. La marge sous le
coussin (D96) peut donc le baisser, après eux : baisser un matelas, c'est baisser son montant pour
l'année, donc son plafond ; le baisser à zéro, c'est arrêter sa part, sans changer son montant.

Ce que l'hypothèse « il y a toujours assez » cachait : le mois où les revenus ne couvrent pas les
charges, les provisions, l'épargne et les budgets, quelqu'un doit céder. L'épargne se décale ; une
échéance de provision, non.

### D07 · Application JavaScript portable : PWA Svelte + Capacitor

Un seul code : PWA (installable, servie comme fichiers statiques par un serveur privé) emballée
avec Capacitor pour Android. Cœur en TypeScript pur (`packages/core`) sans dépendance à
l'interface. Interface Svelte 5 (`apps/web`). Choix du framework jugé secondaire tant que le
cœur reste indépendant.

### D08 · Stockage : tables SQLite, un état

Les tables SQLite (sql.js en WebAssembly, persisté dans IndexedDB, chiffré quand l'appareil est
protégé (D107), exportable en un fichier, chiffré alors aussi) sont la vérité, et le fichier n'est qu'un état : chaque
ligne porte l'horloge de sa dernière écriture, et rien ne garde ce qu'elle a remplacé (D58).
Suppressions logiques (`deletedAt`) ; ce qui se recalcule ne se stocke pas. Le journal
d'événements comme stockage, les CRDT génériques et la blockchain ont été examinés et écartés
(`docs/synchronisation.md`).

### D09 · Deux familles d'identifiants

Opérations importées : clé déterministe `op_` + les 16 premiers hexadécimaux d'un SHA-256(compte,
date, montant, libellé normalisé, rang parmi les identiques du jour) → identiques sur tous les
appareils, fusion sans conflit. Le rang n'entre que dans la clé et ne se garde pas. Soixante-quatre
bits suffisent largement à l'usage projeté, un import par mois : sur cent mille opérations, le risque
que deux clés se confondent reste inférieur à un sur un milliard. Tout ce que l'utilisateur crée : UUID v7. Les exports CSV des banques n'ayant ni heure ni
identifiant de transaction, un **détecteur de doublons probables** (même compte, même montant,
±3 jours, libellé proche) compense les changements de libellé ou de date entre sources
(Linxo ↔ banque, attente ↔ comptabilisé). L'identifiant de transaction que porte un fichier OFX
(`FITID`) n'entre ni dans la clé ni dans la base : il n'a de sens que pour la banque qui l'émet,
une seconde identité ferait deux opérations de la même, et l'identité d'une opération importée se
calcule de la même façon quelle que soit sa source ; le détecteur reste nécessaire, les libellés et
les dates changeant d'un export à l'autre. `entry_reference`, l'identifiant que rend la banque lue par Enable
Banking (D109), suit la même règle.

Amendé le 22 décembre 2026 (#622) : le détecteur de doublons probables ne propose pas, pour une
ligne, une opération que la date ou le numéro de carte écrits dans les libellés distinguent d'elle
(chacune en porte, aucun ne leur est commun), ni une opération qui a sa propre ligne, de même
identité, dans le relevé importé : un relevé n'écrit pas deux fois le même paiement. La clé, elle,
ne change pas.

Amendé le 24 décembre 2026 (#577) : ce que le détecteur reconnaît ne s'écarte plus. Il propose de
rapprocher l'opération déjà là, venue d'une autre source, de la ligne qui lui ressemble (D88) ; les deux
sont en base, chacune de sa clé, et le mouvement compte une fois ; sans ce rapprochement, la ligne
s'importe à part. Les dates se comparent entre les plus proches de celles que chacune porte, opération
et comptabilisation ; la date de comptabilisation n'entre pas dans la clé.

Amendé le 22 décembre 2026 (#557) : une part qu'établit l'application à la place de l'utilisateur —
la ventilation d'un flux ou d'une saisie que reprend une opération, celle d'un automatisme — a une
identité calculée depuis l'opération qu'elle ventile et sa place dans la ventilation établie : deux
instances qui établissent la même ventilation de la même opération écrivent les mêmes lignes, et
convergent sans conflit (D58). Ce que l'utilisateur saisit ou décide lui-même — une ventilation à
l'éditeur, une action groupée, un lissage accepté — garde l'UUID v7.

Amendé le 24 décembre 2026 (#487) : la part que pose « Classer d'après le fichier » (D102) est de celles
dont l'identité se calcule : l'application l'établit depuis le relevé, et deux instances qui classent
d'après le même relevé écrivent les mêmes lignes.

Ce que l'hypothèse de l'import propre cachait : les exports bancaires se chevauchent, les libellés
changent d'un export à l'autre, certaines banques exportent les opérations en attente. Sans
déduplication, chaque import double les dépenses.

Amendé le 25 décembre 2026 (#676, #848) : la version qui succède à un flux (#676) ou à un besoin n'est pas
une création libre : elle remplace une ligne connue, le jour où elle s'ouvre. Son identifiant se calcule de
la ligne remplacée et de ce jour — et d'un rang, quand une ligne vivante porte déjà cet identifiant. Deux appareils
qui corrigent hors ligne la même ligne pour la même période écrivent ainsi la même version, et la fusion
retient la dernière écrite et montre le conflit (D58), au lieu de compter les deux.

Amendé le 25 décembre 2026 (#855) : un besoin et le jour où sa suite s'ouvre désignent une seule ligne,
qu'elle vive ou qu'elle soit supprimée. Réviser reprend la ligne supprimée. Arrêter un besoin à la fin de
la période en cours, sans lui donner de suite, écrit cette ligne comme supprimée, à la date où la suite se
serait ouverte : un arrêt sur un appareil et une révision sur un autre sont alors une suppression contre
une modification, donc un conflit (D58), et deux arrêts écrivent la même ligne.

Amendé le 2 janvier 2027 (#1096) : un compte créé d'un fichier a une identité calculée, puisque la clé d'une
opération contient son compte : sans elle, deux appareils qui importent le même relevé, chacun de son côté,
auraient deux fois les mêmes opérations. Elle se calcule de son numéro normalisé, comme celle d'un compte créé
depuis la banque (#1086) ; sans numéro d'au moins quatre caractères, de son nom et de sa banque, sans tenir compte de
la casse, des accents ni des blancs autour, et du numéro trop court quand le fichier en donne un : les numéros 01 et 02
d'un même nom font deux comptes. Renommé, il garde cette identité, et le fichier suivant le reconnaît
par elle ; supprimé, il ne se recrée pas d'office, et revit si l'utilisateur le choisit.

Amendé le 2 janvier 2027 (#1097) : une catégorie créée d'un fichier a de même une identité calculée, de la catégorie et de
la sous-catégorie que le fichier donne, sans tenir compte de la casse, des accents ni des blancs autour. Deux appareils qui
importent le même fichier, chacun de son côté, ont chaque catégorie une fois (I8). Renommée, elle garde cette identité, et le
fichier suivant la reconnaît par elle ; supprimée, elle ne revient pas.

### D10 · Ventilation : lignes catégorie + tirelire

Une opération est ventilée en une ou plusieurs lignes (des sous-opérations, `SubOperation`, D88),
chacune portant **une catégorie et une tirelire** ; l'opération simple a une seule ligne. Le
montant d'une ligne (`CountedLine.amount`) est une part du montant de l'opération, dans son signe.
Effet sur la tirelire : le montant pour une dépense ou un revenu ; pour un virement interne, le
montant sur le compte de l'opération et son opposé sur le compte de contrepartie (`lineEffects`,
D19).

Ce que l'hypothèse d'une catégorie par opération cachait : un passage en grande surface mêle
alimentation, vêtements et cadeau ; un virement à un livret alimente trois provisions à la fois.

### D11 · Un virement permanent par couple de comptes, libellé « TIRELIRE … »

Le plan propose un ordre permanent du compte principal vers chaque compte d'accueil qui héberge des
tirelires (D21), avec un libellé à recopier chez la banque, ~~dérivé du nom du compte cible
(`transferLabel`)~~ — amendé le 8 octobre 2026 : pour un compte vers lequel aucun ordre n'est
enregistré, un libellé tiré du nom du compte cible (`transferLabel`) ; une fois l'ordre enregistré,
son libellé est celui enregistré avec lui (D60), que le plan affiche et que l'import reconnaît, et
renommer le compte ne change ni l'un ni l'autre (domaine plan et flux, hypothèse 3). À l'import, une
opération ~~dont le libellé contient ce libellé~~ — amendé le 8 octobre 2026 : que le libellé d'un
ordre enregistré vers ce compte reconnaît, comme la sélection de l'ordre le ferait (D12, D24) —
seulement un débit du compte principal, d'où part l'ordre (D57) —, ou, vers un compte sans ordre
enregistré, dont le libellé contient celui tiré de son nom — est reconnue comme un virement vers ce
compte (`matchTirelireTransfers`), ~~puis ventilée sur ses tirelires (D60)~~ — amendé le 7 octobre
2026 : ventilée par les parts de l'ordre dont elle rapproche une occurrence (D12, D60), et non affectée sur ce compte
sinon (D21).

Amendé le 15 octobre 2026 (#488) : le compte ainsi reconnu, ou celui vers lequel (pour un crédit, depuis
lequel) l'utilisateur a désigné l'opération comme virement, est sa **destination connue** ; rien d'autre
n'en fait une — ni le nom ni le numéro d'un compte cités dans un libellé, ni un montant égal. Seule une
opération à destination connue s'apparie sans confirmation à l'autre côté de son virement, sur le compte
désigné (D33) ; les autres paires possibles se proposent. Le libellé de l'ordre enregistré se lit comme
toute sélection de flux (D24) : un motif littéral, « texte » ou « texte.*texte », reconnaît aussi
l'opération quand chacune de ses parties a un score d'au moins 0,8 sur le libellé ou le libellé complet
— la part de ses mots présents dans l'ordre, sans casse, accents, ponctuation ni blancs, préfixe ou
suffixe ajouté par la source ignoré, au plus deux mots insérés, un mot ou le dernier mot tronqué qui en
commence un autre (`labelScore`) ; une autre expression régulière garde sa seule lecture. Les mots
absents tolérés ne sont que ceux d'une fin coupée par la source (porteur, 16 octobre 2026) : le texte
s'arrête au dernier mot du motif reconnu, et seuls les mots du motif qui le suivent manquent
(`labelCutScore`) ; un mot remplacé par un autre, ou absent au début ou au milieu, n'est pas reconnu.
Une reconnaissance est *exacte* quand la lecture d'avant la donnait — l'expression régulière du motif —,
*souple* quand seul le score la donne, un score de 1 compris (`labelRecognizer`). Dans le doute, on
propose (porteur, 16 octobre 2026) : quand les ordres de plusieurs comptes reconnaissent un libellé et
que l'une de ces reconnaissances au moins est souple, la destination n'est pas connue, la paire se
propose, et aucun de ces ordres ne reprend le virement automatiquement ; quand elles sont toutes exactes,
le plus long l'emporte, comme avant, et, à égalité, aucun compte ; le compte seul à reconnaître le
libellé, exactement ou souplement, en est la destination. Un virement n'est repris automatiquement que
par un ordre du compte qui en est la destination connue (D12) : le flux qui reprend un virement et le
compte qui en est la destination ne divergent pas.

Amendé le 20 décembre 2026 (#533) : un nom ou un numéro de compte cité dans un libellé ne fait pas une
destination connue, mais **propose** un virement. Une opération importée, non traitée (D22), qui ne
rapproche rien, n'est ni désignée ni reconnue comme virement et n'a pas d'autre côté, se propose comme
virement interne avec un autre compte de l'application — depuis lui pour un crédit, vers lui pour un
débit —, jamais d'office, quand son libellé le désigne : par son numéro mémorisé, comparé comme le dit
D18 à un mot du libellé ; ou par sa contrepartie, lue comme pour les séries (D95), quand la contrepartie
d'une opération importée déjà reconnue comme virement avec ce compte — par le libellé d'un ordre, par un
appariement ou par une désignation —, prise pour motif, la reconnaît exactement ou souplement (le score
ci-dessus) ; une opération seulement proposée ne fait connaître aucune contrepartie. Tous les comptes
désignés se proposent ; le plus probable est le compte seul désigné par son numéro, sinon le compte seul
désigné par sa contrepartie, et, entre plusieurs comptes désignés par leur seule contrepartie, la règle
des ordres ci-dessus : toutes exactes, la plus longue si elle est seule ; une souple, ou une égalité,
aucun ; plusieurs comptes désignés par leur numéro, aucun (`transferDoubts`). Seul un geste de
l'utilisateur lève le doute : confirmer une proposition désigne l'opération comme virement avec ce
compte, et la verrouille ; la classer autrement, à la main ou par un automatisme qu'il a validé, la
sort des opérations non traitées. En attendant, les calculs lisent l'opération comme désignée virement
avec le compte le plus probable (`withRetainedTransfers`), sans rien écrire (I10, D89) ; quand ce compte a
déjà l'autre côté importé, les deux côtés se lisent appariés et rien ne s'ajoute sur lui. C'est la règle
du porteur du 20 décembre 2026 (#539) : « le doute sur un rapprochement ne doit être levé que par une
action de l'utilisateur. En attendant un choix pour la levée de doute, le moteur garde l'opération la plus
probable dans ses calculs. L'interface (web, llm, cli) [fait] remonter les doutes avec les options
possibles. » Les retours suivants de même contrepartie se proposent de même, chacun à confirmer.

Amendé le 22 décembre 2026 (#637) : plusieurs propositions vers un même compte peuvent se confirmer par
une seule action groupée (D26), chacune nommée à l'aperçu et retirable avant le geste ; elle vaut la
confirmation de chacune.

Amendé le 25 décembre 2026 (#877) : quand la répartition d'un virement qu'on confirme, désigne ou apparie se propose, le
geste la montre et attend la réponse avant de l'écrire (D21).

Ce que l'hypothèse d'avant cachait : un retour d'un compte non importé se lisait comme une recette sans
catégorie, et le compte d'où il venait gardait un solde trop haut, dont le plan tirait des compléments.

Amendé le 23 décembre 2026 (#588) : le plan propose un ordre permanent vers chaque compte d'accueil où le
budget en demande un, que ce soit pour des tirelires ou pour des charges fixes (D60).

Amendé le 25 décembre 2026 (#25) : un virement permanent par couple de comptes reste ce que le plan propose ;
l'utilisateur peut, à sa demande, en avoir plusieurs vers le même compte (D60). Le libellé proposé d'un ordre
nouveau est alors tiré, à la même forme, du nom de sa première tirelire dans l'ordre de financement (D06), ou de
« Charges » et du nom du compte pour un ordre sans tirelire. Un libellé d'ordre nouveau, proposé ou saisi, ne
dépasse pas 35 caractères et ne se **confond** avec celui d'aucun ordre en vigueur ou à venir, de ce compte ou d'un
autre : aucun des deux ne reconnaît le libellé de l'autre, ni exactement ni souplement. « TIRELIRE LIVRET » reconnaît
« TIRELIRE LIVRET VACANCES » : l'application propose alors le nom sans les mots déjà portés par l'autre, puis, s'il
se confond encore, le nom d'un seul tenant, précédé d'un nombre ; un libellé saisi qui se confond est refusé, en
nommant l'autre ordre.

### D12 · Pointage prudent

~~Un flux prévu est pointé automatiquement seulement si le montant est exact (ou dans la tolérance
avec libellé reconnu) et que le flux n'est pas marqué variable ; sinon c'est une proposition à
confirmer.~~ — amendé le 6 décembre 2026 (#501) : un flux prévu est pointé automatiquement seulement
si, ensemble, il n'est pas marqué variable, le montant est exact ou dans la tolérance, la date est dans
la fenêtre de l'occurrence et le libellé est reconnu par le motif du flux, exactement ou souplement (le
score de D11) ; un flux sans motif ne pointe rien d'office. Sinon c'est une proposition à confirmer. Ce que la sélection du flux ne reconnaît pas — son compte, son motif de libellé, sa
tolérance de montant, la fenêtre de ses occurrences (D24) — n'est ni pointé ni proposé, sauf
l'exception du montant (#512, ci-dessous). Une
occurrence d'un flux se désigne par son flux et sa date (D88), et n'est pointée qu'une fois. Les
flux dont la fenêtre est passée sans opération remontent en « attendus, non reçus », sauf
l'occurrence pour laquelle une opération se propose, qui est « à confirmer » (#512, ci-dessous), quand les
calculs la retiennent pour elle (#539, ci-dessous).

Ce que l'hypothèse du pointage exact cachait : un prélèvement du 5 passe le 7 quand le 5 tombe un
samedi, une facture varie, un salaire varie avec les heures supplémentaires, et deux abonnements
peuvent avoir le même montant. Trop strict, rien n'est reconnu ; trop lâche, c'est la mauvaise
opération qui est pointée.

Amendé le 16 octobre 2026 (#488) : un pointage automatique n'a qu'un candidat sérieux. Un flux retient
une opération quand sa sélection entière la reconnaît (D24) : son compte, son motif de libellé, lu
exactement ou souplement (le score de D11), sa tolérance de montant, la fenêtre de ses occurrences ; un
flux que le montant ou la fenêtre écarte n'est pas un candidat et ne compte pas (porteur, 16 octobre
2026). Chaque flux qui la retient lui donne la note de sa proposition, où un libellé reconnu compte de
même, exactement ou souplement. Quand plusieurs flux la retiennent, le mieux noté la pointe — quand il le
peut par ailleurs — si aucun autre n'a une note à la fois élevée, d'au moins 0,7, et proche de la sienne,
à 0,1 près au plus (`MATCH_SCORE_HIGH`, `MATCH_SCORE_CLOSE`) : il est alors seul à la pointer ou à se
proposer. Sinon, aucun ne la pointe automatiquement, et le pointage se propose avec chacun (porteur,
16 octobre 2026). À égalité de note au plus haut, même sous 0,7, aucun n'est « le mieux noté » : on ne
peut pas déterminer qu'un seul correspond vraiment, et le pointage se propose avec chacun. Un virement
n'est pointé automatiquement que par un ordre du compte qui en est la destination connue (D11).

Amendé le 6 décembre 2026 (#501, porteur, 6 décembre 2026 : « Non, un montant identique doit se
confronté aussi à la date et au libellé qui doit avoir un score de comparaison flou suffisant ») : cela
tient avec le principe 4.4. Le motif fait partie de la sélection que l'utilisateur a validée avec son
flux (D24) : ce qu'elle reconnaît en entier, il l'a validé. Un montant et une date seuls ne désignent pas
une opération — deux abonnements peuvent avoir le même montant — : ce qu'ils retiennent se propose, avec
la même note et les mêmes raisons. Les ordres enregistrés et les flux qu'une série propose (D95) ont un
motif : leurs reprises d'office restent.

La même règle vaut dans l'autre sens (porteur, 16 octobre 2026 : « Consigne la règle édictée et applique
la aussi dans l'autre sens ») : une occurrence que plusieurs opérations se disputent — chacune la
pointerait ou se la verrait proposer d'après ce qui précède — est pointée par la mieux notée, avec la note
qu'elle reçoit de ce flux, quand elle le peut par ailleurs, si aucune autre n'a une note élevée et proche
de la sienne, ni la même : elle est alors seule à la pointer ou à se la voir proposer. Sinon, aucune ne la
pointe automatiquement, et le pointage se propose avec chacune ; dès que l'une la pointe, la proposition
des autres disparaît. Mêmes seuils, même note : une seule règle, dans les deux sens (principe 13).

Amendé le 20 décembre 2026 (#512 ; porteur, 16 octobre 2026 : « Dans le doute, on propose » ; 7 décembre
2026 : « faire vivre le plan afin qu'il s'adapte intelligemment à des évolutions de revenus ou de
dépense ») : une opération bancaire que la sélection d'aucun flux ne retient se propose pour l'occurrence
d'un flux, jamais d'office, quand, ensemble : le flux a un motif de libellé, et ce motif la reconnaît,
exactement ou souplement (le score de D11) ; elle est datée dans la fenêtre d'une occurrence de ce flux,
dans sa période de validité ; elle est sur le compte du flux, et son montant est du même signe que le sien ;
pour un virement dont la destination est connue (D11), le flux est un ordre vers ce compte. Seul le montant
sort de la tolérance ; les raisons de la proposition le disent, en nommant le montant du flux. Un flux sans
motif ne propose rien hors de sa tolérance. Une proposition hors tolérance ne compte jamais parmi les
candidats de ce qui précède : elle n'empêche aucun flux qui retient une opération de la pointer d'office ou
de se proposer seul, et ne se fait pas pour une occurrence qu'une autre opération pointe déjà, prend
d'office, ou se voit proposer par la sélection entière du flux — la parole du 16 octobre, « un flux que le
montant ou la fenêtre écarte n'est pas un candidat et ne compte pas », tient pour la reprise, la seule
question qu'elle tranchait. Entre elles, les propositions hors tolérance se départagent par la même règle,
dans les deux sens, sans jamais pointer d'office. Confirmée, la proposition pointe comme toute autre (D88) ;
le flux n'est pas modifié (principe 4, I10).

Une occurrence pour laquelle une opération se propose — quelle que soit la raison de la proposition : hors
tolérance, flux sans motif, flux variable, ou doute — est « à confirmer », que sa fenêtre coure encore ou
soit close ; elle n'est pas « attendue, non reçue », et ne compte pas au solde prévu, où l'opération
proposée compte déjà, à sa date. Confirmée, elle est pointée ; quand plus aucune opération ne se propose
pour elle, elle reprend l'état qu'elle aurait sans proposition.

Amendé le 22 décembre 2026 (#600) : sur un compte suivi, une occurrence sans opération qui la reprend, ni
proposition que les calculs retiennent, n'est « attendue, non reçue » que si sa fenêtre se ferme avant la
date de la dernière opération importée de son compte, ou avant la date de lecture si elle est antérieure.
Sinon elle est « attendue », même fenêtre close, et compte au solde prévu, à sa date. Un relevé ne prouve
une absence que sur les jours qu'il couvre (principe 1.3). Un compte peu actif, dont le relevé peut aller
plus loin que sa dernière opération, garde donc ses occurrences « attendues » jusqu'à l'opération suivante :
l'application n'enregistre pas l'étendue d'un relevé ; « Masquer » ou « Corriger » lève le doute (D88).

Ce qu'écarte l'hypothèse d'avant : un ordre que la banque exécute à un autre montant que celui enregistré,
une allocation que le budget arrondit, une prime sur un salaire : rien ne se reconnaissait, et le flux se
disait non reçu chaque mois. Et une opération proposée laissait pourtant son occurrence « attendue, non
reçue ».

Amendé le 21 décembre 2026 (#539 ; porteur, 20 décembre 2026 : « Pour le rapprochement, le doute sur un
rapprochement ne doit être levé que par une action de l'utilisateur. En attendant un choix pour la levée de
doute, le moteur garde l'opération la plus probable dans ses calculs. L'interface (web, llm, cli) [fait]
remonter les doutes avec les options possibles. ») : dans une dispute — une opération que plusieurs flux
retiennent, ou une occurrence que plusieurs opérations se disputent —, dans un sens comme dans l'autre, dont
le candidat le mieux noté n'a pas de libellé reconnu — son flux n'a pas de motif —, aucun candidat ne se
distingue : chacun se propose, aucun ne pointe d'office, quelles que soient les notes des autres.
`MATCH_SCORE_HIGH` et `MATCH_SCORE_CLOSE` ne départagent que les disputes dont le mieux noté a un libellé
reconnu, et la règle qui précède ne change pas pour elles. Un candidat seul n'est pas une dispute. Un
montant et une date seuls ne désignent pas une opération (#501) : une note sans libellé, qui ne dépasse pas
0,8, ne désigne pas seule la bonne opération parmi d'autres. Le nombre de propositions n'est pas borné.

Entre deux opérations importées, la règle d'attente est dans D88 (#578) : les deux comptent jusqu'à la réponse,
comme le porteur l'a dit le 24 décembre 2026.

En attendant la décision de l'utilisateur, les calculs retiennent, parmi les propositions qui ne sont pas
d'office, au plus une opération par occurrence et au plus une occurrence par opération : de la mieux notée à
la moins bien notée, une proposition est retenue si ni son opération ni son occurrence ne le sont déjà ; à
note égale, l'opération la plus ancienne d'abord, puis l'occurrence la plus ancienne. Rien ne se lie (I10) :
une proposition non retenue reste proposée, avec son opération. Cela précise la phrase de #512 : une
occurrence est « à confirmer » — elle ne compte pas au solde prévu, où l'opération proposée compte déjà, et
n'est pas « attendue, non reçue » — quand les calculs retiennent pour elle une opération proposée ; une
occurrence pour laquelle des opérations se proposent sans qu'aucune ne soit retenue pour elle garde l'état
qu'elle aurait sans proposition, et compte au solde prévu. Le cœur rend chaque option d'un doute, avec sa
note, de la mieux notée à la moins bien notée, à note égale par date ; chaque interface — les écrans, les
alertes, la ligne de commande — les montre toutes (D89, I11).

Ce qu'écarte l'hypothèse d'avant : sans motif, le seuil « élevée » de 0,7 n'était atteint que par une date
et un montant presque exacts, et deux opérations également plausibles se départageaient sur un jour ou
quelques euros, la seconde n'étant proposée nulle part ; une opération proposée pour deux occurrences les
ôtait toutes deux du solde prévu.

Amendé le 23 décembre 2026 (#626) : un **revenu saisonnier** (D48) est une seule attente par saison, que
rapprochent autant d'opérations qu'il en vient, de n'importe quel montant. Une opération se propose pour la
saison, toujours à confirmer, quand elle est un crédit du compte du revenu, dans la saison ou sa fenêtre —
celle du flux, avant son premier jour et après son dernier —, que le motif du flux reconnaît son libellé et
qu'aucun autre flux ne la retient par sa sélection entière ; sans motif, aucune ne se propose. À la main, elle
rejoint la saison la plus proche de sa date. En attendant la décision, les calculs du solde prévu comptent
l'opération proposée, dans la réserve aussi. Sur un compte suivi, une saison n'est jamais « attendue, non
reçue » : ce qui reste d'un mois passé se reporte à la fin du mois en cours, au plus tard au dernier jour de
la saison, et elle n'attend plus rien une fois finie — sa fenêtre passée, et le relevé importé au-delà ; ce
qui y a manqué se dit au Bilan et se propose (D96).

Amendé le 23 décembre 2026 (#676) : c'est l'occurrence qui doit tomber dans la validité du flux, pas la date du
paiement. Un flux borné — à la main, ou par la correction de D51 — reconnaît le paiement de chacune de ses
occurrences dans toute leur fenêtre, même daté avant son début ou après sa fin de validité, d'office, en
proposition ou hors tolérance ; il ne reconnaît ni ne propose jamais rien pour une date hors de sa validité. D50 ne
le disait que de la dépense unique. Un salaire du 28 versé le 26 revient ainsi à la version qui commence le 28, et
un loyer du 30 prélevé le 2, à celle qui s'est arrêtée la veille du 1er.

Amendé le 23 décembre 2026 (#681) : quand le rythme d'un flux change, un rapprochement établi suit son occurrence par la
correspondance de D88, et ne se refait pas.

Amendé le 24 décembre 2026 (#575) : quand la dernière occurrence d'un flux arrive hors de sa tolérance ou de sa fenêtre,
ou n'est pas reçue, la correction du flux se propose aussi (D96).

Amendé le 25 décembre 2026 (#830) : une occurrence datée d'avant le jour d'ouverture du compte de son flux
(glossaire, « Solde initial ») n'est jamais « attendue, non reçue », et aucune correction du flux ne se propose
pour ce motif : un compte n'a pas de passé avant son ouverture. Une opération importée se rapproche encore
d'elle, ou se propose pour elle, dans sa fenêtre.

Amendé le 25 décembre 2026 (#836) : un manque se dit une fois, et une proposition non acceptée ne le cache pas. Quand
la correction d'un flux (D96) nomme la seule opération que son motif reconnaît, arrivée hors de la fenêtre,
l'occurrence ne se dit pas aussi « non reçue » dans les alertes ni au Bilan ; son état ne change pas, et le rapport
et les gestes qui y répondent la lisent toujours. Il en va autrement quand l'opération date d'avant la fenêtre de
l'occurrence et qu'une occurrence antérieure du même flux n'est pas reçue : elle la paie plus probablement, et les deux
se disent « non reçues ». Une occurrence « à confirmer » qui serait « non reçue » sans la
proposition (fenêtre close, compte connu au-delà) se signale avec elle : le message de la proposition le dit, et « Où
j'en suis » la montre, « à confirmer », avec les opérations proposées et « Confirmer », sauf ce que le Bilan dit déjà
(occurrence d'ordre permanent, correction du flux qui nomme la même opération). Ni l'état ni les soldes ne changent.

Amendé le 28 décembre 2026 (#951) : une opération arrivée hors de la fenêtre ne laisse pas dire « non reçue » l'occurrence
qu'elle paie. Elle y **répond** quand, ensemble : elle est importée, du compte et du sens du flux ; elle peut encore
reprendre une occurrence — ni verrouillée, ni « ponctuelle », ni déjà rapprochée — ; le motif du flux la reconnaît ; elle est
datée au plus tard à la date de lecture, hors de la fenêtre, à quinze jours au plus de la date prévue ; aucune autre occurrence
non reçue du flux n'est plus proche d'elle ; elle ne se propose à aucune autre occurrence. Son montant ne compte pas : un écart
hors de la tolérance se dit avec elle. L'occurrence, la dernière du flux ou une plus ancienne, ne se dit plus « non
reçue » : un seul message la nomme, avec chaque opération qui y répond, la plus proche d'abord, et offre de la reprendre cette
fois seulement (D96). Quand la correction du flux la nomme et offre ce geste, elle parle seule. Son état ne change pas : l'opération n'est ni
pointée ni proposée, l'occurrence n'est pas « à confirmer », et ni les soldes ni le rapport ne changent. Cela remplace,
ci-dessus, « les deux se disent “non reçues” » : l'opération paie l'occurrence dont elle est la plus proche, et l'autre seule se dit
« non reçue ». Quinze jours sont la demi-période d'un flux mensuel : au-delà, l'opération est plus près d'une autre
occurrence, ou d'un autre fait. Ce qu'écarte l'hypothèse d'avant : seule la dernière occurrence échappait au « non reçu » à
tort, qui revenait le mois suivant, et un montant hors de la tolérance le laissait dire aussitôt.

Amendé le même jour (#951, sur #952) : quand plusieurs opérations se proposent pour une occurrence d'un flux sans motif, celles
que le motif d'un autre flux vivant, du même compte et du même sens, reconnaît viennent après les autres, quelle que soit leur
note, dans ce que les calculs retiennent comme dans l'ordre des options. Un libellé que l'utilisateur a donné à un autre flux dit
plus sûrement d'où vient l'opération qu'une date ou un montant proches. Chacune reste proposée, aucune n'est rapprochée d'office ;
une opération seule à se proposer se propose comme avant.

### D13 · Nom de code « Tirelire »

Une tirelire par objectif, chacune avec son solde. Le nom public se décidera plus tard.

### D16 · Synchronisation : protocole unique, transports interchangeables

`sync.ts` : deux messages de données, les mêmes partout. `demande` dit ce qu'une instance sait, et demande
le reste ; `lignes` porte les lignes au-delà de ce qu'il suppose connu (`base`), et ce que son émetteur sait
(D58). Les règles sont dans `docs/synchronisation.md` (#741). Transports : fichier, direct
WebRTC à signalisation manuelle, relais (Node, ou PHP servi avec le site). Wi‑Fi
Direct et Bluetooth demanderaient un module natif Capacitor.

Amendé le 23 décembre 2026 (#667) : le protocole d'avant, sans utilisateur, est remplacé avant `v1` par ces
deux messages, dans une enveloppe chiffrée, les mêmes sur tous les transports
(`docs/synchronisation.md`). Fait : les deux messages (#741) ; la clé aléatoire du jeu, l'invitation
qui la transmet et l'enveloppe, la même en direct, par relais et par fichier ; plus de phrase ni de salon
à saisir (#740) ; changer la clé, pour exclure quelqu'un, et le dire à l'ancien salon (#742) ; le contrat du
relais, le même sur les deux, qui efface ce qu'il garde et ne perd rien (#673) ; la mise en relation (#31).

Amendé le 26 décembre 2026 (#913) : le relais efface aussi à la demande, et borne la place qu'il prend. Qui connaît
le salon peut l'effacer : il tient la clé, et lit et modifie déjà tout le jeu (D100) ; rien ne s'y perd, puisque
les appareils gardent les données. Arrêter le relais le propose, sans l'imposer. « Changer la clé »
ferme l'ancien salon, d'un seul geste : il n'y reste que l'annonce, et il refuse pour toujours tout dépôt et tout effacement ;
la personne écartée, qui le connaît encore, ne peut donc ni cacher l'annonce, ni recevoir ce qu'un appareil gardé y déposerait. Un salon garde 100 Mio au plus, le relais 2 Gio, et au-delà de 1 Gio il
n'ouvre plus de salon neuf : un dépôt de trop se refuse, sans rien effacer. Écartés : effacer de soi-même
le plus ancien dépôt à la limite, qui contredirait les 90 jours d'I8 ; limiter par adresse internet, qui ferait
garder une trace des utilisateurs.

Amendé le 27 décembre 2026 (#921, #925) : inviter, approuver et radier remplacent l'invitation qui portait la clé et « Changer la clé ». L'invitation
ne donne que de quoi demander à entrer ; la clé part, fermée pour le nouveau seul, quand un appareil du groupe l'approuve.
Radier change la clé et ferme l'ancien salon comme ci-dessus, et l'annonce porte la clé neuve à ceux qui restent : ils continuent sans
nouvelle invitation. Chaque message est signé, et ne se lit que d'un membre. Un jeu relié avant n'échange plus tant que ses appareils ne
sont pas approuvés, une fois chacun : garder l'ancien échange laisserait deux protocoles côte à côte, et des appareils qu'on ne pourrait pas radier.

Amendé le 27 décembre 2026 (#942) : le cœur n'a plus que cet échange, dans un groupe. De l'ancien ne restent que ce que lit et écrit la mise à jour
d'un jeu relié avant — les dépôts qui attendent dans son salon, l'annonce qui le ferme, le fichier fermé avec sa clé — et de quoi reconnaître une
application d'avant, pour dire de la mettre à jour (`docs/synchronisation.md`, « La mise à jour d'un jeu d'avant le groupe »).

Amendé le 28 décembre 2026 (#927) : fait aussi, un appareil neuf entre par une passkey du groupe. Ce qui le lui permet, le trousseau, est déposé
dans un salon à part, que seule la passkey fait retrouver, par le même contrat du relais, qui l'efface comme le reste (`docs/synchronisation.md`,
« Entrer par une passkey »).

Amendé le 28 décembre 2026 (#965) : un jeu relié avant le groupe, dont un autre appareil a changé la clé, attend toujours que celui-ci l'invite. S'il
est perdu, l'utilisateur le dit, par un geste à part, et le groupe commence d'ici, avec ce que cet appareil tient ; l'appareil retrouvé se fait
approuver ici, et rapporte ce qu'il avait écrit. L'application ne le devine jamais : elle ne sait pas si l'autre appareil est perdu.

Une seule invitation relie deux appareils par un relais, proposé à la première avec un avertissement ; l'échange
passe par lui, et non par un direct mis en relation par le salon : une fois approuvé, qui rejoint a tout, même si l'autre s'est fermé.
Sans relais, l'invitation porte l'offre du direct, et la réponse revient par un second code ou un texte. Un relais en
`http://` hors de la machine est refusé, puisqu'un navigateur ne l'appellerait pas (C3, #67).

### D18 · Numéro de compte mémorisé sur le compte, indépendant du profil d'import

`Account.accountNumber` (facultatif, saisi dans le panneau Comptes ou mémorisé depuis l'import)
porte le numéro de compte ou l'IBAN, comparé après normalisation (espaces et ponctuation
retirés, casse uniforme) et tolérant qu'un export ne donne que les derniers chiffres
(`matchAccountByNumber`, `importer.ts`). À la lecture d'un fichier multi-comptes, une valeur de
la colonne compte qui correspond à un numéro déjà mémorisé pré-remplit la correspondance —
y compris avec un profil nouvellement détecté, contrairement à `profile.accountMap` qui ne vaut
que pour ce profil. À défaut de numéro reconnu, la valeur pré-remplit le seul compte de
l'application qui porte ce nom, sans tenir compte des majuscules ni des accents ; deux comptes de ce
nom, ou aucun : aucun n'est choisi, et la valeur propose de créer le compte (#1096). Reconnue par ce nom, la case n'est pas cochée d'office. Une case à cocher propose de mémoriser une nouvelle valeur sur le compte
choisi ; décision explicite, jamais un écrasement silencieux.

Amendé le 2 janvier 2027 (#1096). Le porteur : « Il faut qu'il soit possible d'importer absoluement toutes les données
du csv depuis une instance vierge ».

- **Une valeur que rien ne rattache propose « Créer ce compte ».** Jamais d'office pour une cellule vide, qui ne crée
  rien, pour une carte d'un OFX (D109), ni pour un compte créé d'un fichier puis supprimé : ils se proposent ignorés.
  Le compte se crée à « Importer », avec les opérations, ou pas du tout (#599, I10).
- **Un numéro** est une valeur faite de chiffres, d'espaces et de ponctuation, ou de la forme d'un IBAN, et celui d'un
  compte d'un OFX. Le compte créé le garde, et prend le nom que le fichier donne à côté ; sans ce nom, « Compte » suivi
  du numéro. Toute autre valeur est un nom, que le compte créé ne garde pas comme numéro. Un numéro inconnu se
  rattache aussi au seul compte sans numéro qui porte le nom que le fichier lui donne.
- **La banque distingue deux comptes de même nom**, quand le fichier la donne (« Nom de la connexion »). Le profil garde
  alors le nom suivi de sa banque. Un compte d'une autre banque n'est pas reconnu par son nom ; un compte sans
  banque ne l'est pas non plus quand le nom désigne plusieurs banques dans le fichier. Un profil d'avant, qui garde
  le nom seul, vaut tant que ce nom n'y désigne qu'une banque. Un nom lu avec sa banque ne se mémorise pas comme
  numéro, et aucun nom ne se mémorise d'office sur le compte qu'il a créé.

Amendé le 2 janvier 2027 (#1098).

- **La banque se lit d'une colonne que le profil désigne**, reconnue d'office à « Nom de la connexion ». Rattacher une
  valeur qui a une banque à un compte qui n'en a pas renseigne celle de ce compte, avec l'import, et l'aperçu le dit : le
  compte de même nom d'une autre banque ne lui est plus rattaché ensuite. Une banque déjà renseignée ne change jamais, et
  des valeurs de plusieurs banques n'en renseignent aucune.
- **« — ignorer » est une réponse que le profil garde** : elle vaut au fichier suivant, et l'utilisateur la reprend quand il
  veut. Une valeur que l'application propose elle-même d'ignorer n'est pas une réponse, et ne se garde pas.

### D19 · Tirelire répartie sur plusieurs comptes

Une tirelire n'est plus hébergée par un compte : elle porte une **répartition par compte**,
reconstruite depuis les ventilations, jamais stockée. Deux invariants au lieu d'un : la somme des
composantes d'une tirelire fait son solde ; la somme des composantes portées par un compte plus
le non affecté fait le solde bancaire. Une composante peut être **négative** — une dépense consomme
la tirelire là où elle sort, même si l'argent dort ailleurs (taxe foncière prélevée sur le compte principal,
provisionnée sur le livret). Un virement interne au sein d'une même tirelire déplace une composante
vers une autre sans changer le solde. Remplace l'hébergement de D01 et de D05 : `balances.ts` rend
un vecteur, plus un scalaire, et `Tirelire.accountId` disparaît au profit d'un placement voulu (D20).

Ce que l'hypothèse « une tirelire vit sur un compte » cachait : une même réserve peut dormir sur
plusieurs comptes, et le suivi par objectif doit rester indépendant du compte qui héberge l'argent.

Amendé le 20 décembre 2026 (#483) : le solde initial d'une tirelire se saisit par compte, au plus un
montant par compte, et chaque montant est une composante sur son compte dès le début du jour
d'ouverture ; le solde initial est leur somme, et aucun calcul ne le lit sur le premier compte du
placement. Sans montant choisi, la saisie propose le compte par défaut : le seul compte du placement
quand le placement n'en compte qu'un, le compte principal sinon.

Amendé le 25 décembre 2026 (#857) : un virement entre deux comptes n'a qu'une **répartition** entre les tirelires —
les parts qui en portent une —, même quand il a deux lignes appariées, une par relevé (D88). Seule compte celle
d'une de ses deux lignes, à la date de cette ligne, pour les deux comptes, comme quand un seul relevé est importé ;
l'autre ligne ne compte dans aucune tirelire. Quand les deux en ont une, c'est celle de la ligne verrouillée
(D22) ; puis de celle qui rapproche une occurrence ou une saisie ; puis de toute autre ; à rang égal, celle du
débit. Rien d'autre n'entre dans ce choix, ni l'ordre des imports, ni l'appareil : il est le même partout.
La corriger depuis l'une ou l'autre ligne corrige celle du virement : une seule ligne la porte ensuite, et l'autre
garde ses catégories ; retirer toute tirelire laisse le virement non affecté. Un automatisme qui classe la ligne
dont l'autre porte la répartition n'y change rien : la tirelire qu'il donne ne compte pas, et la ligne le dit.
Quand chaque ligne a la sienne, différente, et que chacune est verrouillée ou vient d'un rapprochement,
l'application montre le doute, avec celle que les calculs retiennent ; l'utilisateur garde l'une, et rien ne s'écrit avant.
Écarté : compléter l'une par l'autre — il faudrait dire quoi faire dès que la somme dépasse le virement —, et
retenir, à rang égal, la plus récemment écrite — une écriture sans rapport la ferait basculer.

### D20 · Placement voulu et écart

Chaque tirelire déclare **où son argent devrait dormir**. L'écart entre position réelle et position
voulue est un écart de soldes : il se lit au suivi, qui en produit des propositions de virement
(D96) : jamais une correction d'office, jamais un blocage. Laisser un écart est légitime — un revenu
arrive, on provisionnera plus tard — donc le suivi doit pouvoir présenter un écart comme « à
surveiller » plutôt que « à faire ». Le compte principal est un lieu
de stockage comme un autre, à durée de séjour courte : aucune règle particulière ne lui est attachée.
Un écart qui dure peut aussi venir d'un placement faux : le corriger se propose alors, à côté du
virement (D96, #574).

Amendé le 23 décembre 2026 (#701) : avec un compte tiers, l'écart d'une tirelire ne se propose que si son
placement comprend ce compte (D04).

Amendé le 23 décembre 2026 (#590) : l'argent d'une échéance revient **avant** elle. Un **paiement à venir**
d'une tirelire est la part qu'une opération prévue de sortie, hors virement interne, prend sur elle (D24,
D88), sur le compte qui paie. Il compte dans la période où l'on lit si l'opération prévue compte encore (D12,
D88) et tombe dans cette période, ou, sur un compte suivi, avant elle. Une échéance qu'aucun flux ne paie n'en
a pas.

- **Le retour.** Pour une tirelire qui a un paiement à venir dans la période où l'on lit, les écarts se lisent
  comme si ce paiement était fait : sur sa position prévue, au jour, d'ici la fin de la période, où elle tient
  le moins sur le compte qui paie. Ce qui y manque est à ramener des comptes où elle a trop, avec une **date
  limite** : le jour du premier paiement que le compte ne pourrait pas faire avec ce que la tirelire y tient ;
  passé ce jour, le retour est en retard. Ce qui reste à virer est cet écart, plus les ordres enregistrés que
  cette position compte et qui doivent encore passer. L'ordre que le budget demande ne change pas (D60).
- **Un retour d'avance ne se renvoie pas.** Dans la période qui précède celle du paiement, si ce que la
  tirelire tient sur le compte qui paie suffit, à la fin de la période suivante, à en faire les paiements à
  venir, seul ce qui les dépasse se propose à virer ailleurs.
- **Jamais plus que ce qu'elle y tient.** Un virement proposé pour une tirelire, sur la période où l'on lit,
  ne retire pas d'un compte plus que ce qu'elle y tient : le reste serait l'argent des autres.

Amendé le 25 décembre 2026 (#845) : une **avance** est « à surveiller », jamais à ramener. Est une avance, pour une
tirelire et un compte, ce que des virements du compte principal y ont apporté de plus que ce qu'elle avait à y mettre
au jour de chacun, tant que ses dotations suivantes ne l'ont pas rattrapé ; une dotation réduit l'avance d'abord, et un
retour reprend d'abord ce qui n'en est pas une. Il n'y a rien à faire : il restera d'autant moins à virer les mois
suivants. Elle ne compte ni dans le total net à sortir, ni parmi les points d'« À ajuster », et ne fait pas naître la
proposition de corriger le placement (D96). Ce qu'une dépense payée du compte principal demande de ramener n'est pas une
avance, ni ce qui est de trop sur un compte où aucune dotation de la tirelire n'ira plus, son placement ou son besoin
ayant changé : rien ne le rattraperait. Ce qu'elle avait à mettre se lit sur le placement d'aujourd'hui, le seul que le
fichier garde. Un retour qui a une date limite reste entièrement à ramener.

### D21 · Virement groupé, ventilé par ses parts

Les écarts vers un même compte d'accueil donnent un **virement permanent unique**, enregistré comme
flux de virement avec la ventilation que l'utilisateur a validée (D60) ; le diviser en plusieurs
ordres est une souplesse sur demande (#25), et plusieurs flux de virement vers le même compte
s'additionnent dans les soldes et le solde prévu, mais se comparent un par un à ce que le budget demande quand ils
sont rangés, chacun pour ses tirelires (amendé le 25 décembre 2026, #844 ; D60). À l'import, la ligne bancaire est reconnue par montant et libellé (D11, D12), et
l'opération qui rapproche l'occurrence prend les parts du flux, comme pour tout automatisme (D24,
D88). Ce que les parts n'absorbent pas — montant constaté différent, parts fixes qui n'ont pas suivi
le budget — reste **non affecté** sur le compte d'accueil (D29), visible, et le suivi le dit (D96) ;
rien ne se répartit d'office. L'ordre de financement de D06 n'est pas une répartition rejouée sur
l'opération : il est le contenu de ce que le plan **propose** — la ventilation d'un ordre à sa
validation (U2), celle d'un virement importé qui ne rapproche aucune occurrence d'un flux et dont on
fait un flux (U3, #16) —, que l'utilisateur garde, corrige ou refuse (principe 4.4). Une ventilation calculée depuis
l'état du plan au jour de l'opération serait une ventilation supposée, ce que U4 interdit ; D27 la
range parmi les aides, dont le résultat se fige sur l'opération quand il est accepté.

Amendé le 25 décembre 2026 (#817 ; porteur, 25 décembre 2026 : « Il faut gérer les virements cumulé vers un compte
qui héberge plusieurs tirelires ») : le plan **propose** aussi la répartition d'un virement importé dont le montant
n'est pas celui de l'ordre, ou qu'aucun ordre n'a réparti — deux mois d'un coup, un virement ponctuel, un montant
trop petit —, entre les tirelires de son compte d'accueil. Tout se lit à la date du virement, sans lui, et son
montant va, dans l'ordre :

- aux charges fixes du compte (D60), sans part : ce qui reste à virer pour elles, et leur part mensuelle pour
  chaque occurrence passée que le virement couvre ;
- à ce qui manque à chaque tirelire placée là, dans l'ordre de financement (D06) : ce qui reste à virer pour elle
  (D20, D52), sans dépasser ce qui lui manque encore à la date de lecture ;
- le surplus, en **avance**, au prorata de ce que le budget demande chaque mois pour chacune sur ce compte (D60),
  au centime inférieur, le reste d'arrondi à la plus grande part et, à égalité, à la première dans l'ordre de
  financement ; si le budget ne demande rien, il reste non affecté.

Sur un compte d'accueil au **solde inconnu** (D52, #535), le suivi ne lit pas le retard. Ce qui manque à une tirelire
est alors la plus petite de deux sommes : ce que la règle donnerait si le solde de départ du compte était de 0 € ; et
la part permanente qui reste à virer pour elle dans la période du virement, plus sa part dans l'ordre pour chaque
occurrence d'une période passée non reçue à la date de lecture, ou que ce virement reprend, depuis l'ouverture des
tirelires du compte. Le surplus se répartit de même, mais se dit « **en plus** », jamais « avance » ; ce qui manque
encore se dit « au moins » ; et la proposition dit que le solde de départ n'est pas connu. Le suivi, lui, ne change pas.

Une avance ne change pas ce que contient une tirelire (D29) : ce qui reste à virer les mois suivants baisse d'autant.
La proposition dit aussi l'occurrence que le virement reprend et celles qu'il couvre, qui « n'auront pas lieu »
(D88) ; reprise hors de la tolérance de l'ordre, l'opération n'est marquée « ponctuelle » (D96) que si elle est plus
grande que l'ordre (#835) : plus petite, elle laisse proposer la correction de l'ordre. L'utilisateur la
valide, la corrige, ou laisse non affecté : son geste fige les parts sur l'opération et la verrouille (D22, D27), et
l'ordre enregistré ne change pas. Rien ne se répartit d'office.

Amendé le 25 décembre 2026 (#823) : la répartition d'un **retour** se propose de même — un virement importé du compte
d'accueil vers le compte principal —, et **plusieurs répartitions se valident ensemble**.

Un retour se lit à sa date, sans lui, les virements et les retours en attente d'avant étant lus comme validés. Son
montant se prend, dans l'ordre :

- sur le non affecté du compte que le suivi dit à rapatrier (D52), sans part ;
- sur ce que le suivi dit à ramener de ce compte pour chaque tirelire (D20) : celles qui ont une date limite d'abord,
  de la plus proche à la plus lointaine, puis les autres dans l'ordre de financement (D06) ;
- pour le reste, sur ce que les tirelires tiennent encore là, dans l'ordre de financement inverse : la dernière
  financée cède la première.

Aucune part ne dépasse ce que la tirelire tient sur le compte, du jour du retour à la date de lecture ; ce qu'elles ne
peuvent pas donner reste sans part, et la proposition le dit. Un retour ne dit jamais d'une occurrence qu'elle n'aura
pas lieu. Au solde inconnu, le compte se lit comme parti de 0 €, et la proposition le dit.

La validation d'ensemble écrit en une fois les répartitions cochées, telles que montrées, de la plus ancienne à la plus
récente : en décocher une ne change pas les autres, et si l'une est refusée, rien n'est écrit. Elle ne corrige rien, ne se
garde pas et ne se rejoue pas : c'est un geste, sur des opérations nommées.

Amendé le 25 décembre 2026 (#877) : cette répartition se propose aussi **dans le geste** qui fait d'une opération un
virement et la verrouille — confirmer le compte que son libellé désigne, choisir ce compte à la main, apparier deux
lignes, confirmer plusieurs virements à la fois (D11). Quand elle se proposerait si l'opération n'était pas
verrouillée, le geste la montre et n'écrit rien avant la réponse : valider, telle quelle ou corrigée, écrit le virement
et sa répartition ensemble ; laisser non affecté écrit le virement seul, et rien ne se repropose ; fermer n'écrit rien.
Une opération verrouillée qui porte déjà une part de tirelire n'est pas interrogée. Pour plusieurs à la fois, chaque
répartition se lit une fois les précédentes validées, et une seule réponse, jamais choisie d'avance, vaut pour toutes.
La question se pose avant d'écrire parce que « confirmé sans répartition » et « laissé non affecté » s'écrivent de même :
un virement déjà confirmé ne se repropose pas.

Amendé le 25 décembre 2026 (#25) : quand les ordres du compte sont rangés (D60) et que l'on sait lequel a fait le
virement — il en reprend une occurrence, déjà validée ou seule à se proposer, ou son libellé est celui de cet ordre
seul (D11) —, sa répartition ne va qu'aux tirelires que cet ordre nomme, ne couvre que des occurrences de cet ordre, et
ne sert la part des charges que s'il la porte. 400 € « TIRELIRE VACANCES » en retard de deux mois vont à Vacances,
même si Taxe manque de 100 €. Un virement dont l'ordre n'est pas connu se répartit comme avant.

Un virement parti avant la division et importé après se répartit encore comme l'ordre d'alors : celui qui l'a viré,
réuni aux ordres du compte nés de lui depuis. Il sert leurs tirelires à tous — à chacune ce que le budget demande, puis
ce qui manque —, et leur part des charges ; chaque occurrence y compte pour leurs montants réunis : un virement du
montant d'alors n'en reprend qu'une, et laisse « non reçus » les mois qui manquent. La division ne se stocke pas : un
ordre est né depuis quand son premier virement est postérieur à celui-ci, et tombe dans une période d'après
l'occurrence qu'il reprend. Ne compte pas un ordre dont les virements d'avant de celui qui a viré n'ont jamais servi les
tirelires. Un virement du montant même de l'ordre d'aujourd'hui ne sert que lui.

### D22 · Trois états d'une opération, la vérité est ce qui est verrouillé

*Non traitée* (aucune règle ne l'a vue), *classée* (par une règle, reclassée à chaque passage,
malléable), *verrouillée* (plus aucune règle ne l'atteint). Est vérité — donc stocké et
synchronisé — ce qui est verrouillé. Toute modification manuelle d'une opération la verrouille :
c'est la modification qui change l'état, pas l'ouverture de l'éditeur. Seul l'utilisateur
déverrouille, à l'unité ou par action groupée (D26). Renomme le pointage de D12 en **rapprochement
de flux**, qui reste la mise en correspondance avec une échéance attendue — un rapprochement, au
sens de D88, de l'opération prévue que désignent le flux et sa date — et ne change aucun état à lui
seul ; les deux sens du mot ne doivent plus cohabiter dans le code ni dans l'interface : un mot par
sens, *rapprocher* pour le lien entre deux opérations, *classer* pour l'état. L'opération qui
rapproche une occurrence d'un flux devient *classée* parce que le flux, un automatisme, la classe, et
*verrouillée* si le flux le demande (D24).

Ce que l'hypothèse de la donnée propre cachait : une opération importée, une opération saisie et une
opération corrigée n'ont pas la même autorité ; sans état, la synchronisation écrase la correction
par l'import.

Amendé le 30 décembre 2026 (#1026) : donner à une opération importée un libellé de l'utilisateur, le changer
ou le retirer ne change pas son état. Ce libellé est à part de celui de la banque (D58) : aucun automatisme ne
le lit ni ne l'écrit, et l'import ne le touche pas ; il n'y a donc rien à protéger. Verrouiller cacherait
autre chose : une opération non traitée que l'on renomme sortirait de ce qui reste à classer sans être classée
(principe 4).

Amendé le 30 décembre 2026 (#1052), pour l'écriture : un automatisme peut donner ce libellé (D23) ; aucun ne le lit
toujours. Il ne nomme que des opérations importées non verrouillées, sans changer leur état du fait du libellé : nommer
ne classe pas. Il ne remplace jamais un libellé donné à la main. Le fichier ne dit pas d'où vient un libellé : est tenu
pour donné par les automatismes celui que porte, caractère pour caractère, l'un de ceux qui retiennent l'opération, ou
qui la retenaient avant le geste ; tout autre vient de l'utilisateur, et reste.

### D23 · Règles : sélection, action, rang

Une règle a une **sélection** (libellé, montant, compte, date, période de validité) et une
**action** dont chaque champ est facultatif : catégorie, tirelire, ventilation, état. L'état prend
quatre valeurs — *Verrouiller*, *Classer*, *Ne rien faire*, *Déverrouiller* — la dernière
indisponible dans une règle. Défauts : *Classer* pour une règle déterministe, *Ne rien faire* pour
une règle contextuelle ou bayésienne ; un flux (D24) *Classe* l'opération qui rapproche une de ses
occurrences, et la *Verrouille* s'il le demande, portant alors toute sa classification. Une règle
classe, elle ne rapproche pas : seul un flux rapproche (D24). Le **rang** est l'index dans la liste
; les règles s'appliquent du rang le plus élevé au rang 1, chaque champ renseigné écrasant la valeur
posée par une règle moins prioritaire, les champs vides laissant en place. Pas de détection de
conflit : le rang tranche. Aperçu obligatoire avant validation, montrant l'avant et l'après sur les
opérations concernées. Les règles ne sont pas de la vérité, ce sont des automatismes ; elles
s'exportent avec leurs périodes de validité, ce qui les rend rejouables dans l'ordre chronologique
sur un historique importé. Conséquence à traiter dans l'interface : avec *Ne rien faire*, une
opération peut porter une classification tout en restant non traitée — « rien dessus » et « quelque
chose que personne n'a regardé » doivent se distinguer.

Amendé le 30 décembre 2026 (#1052) : l'action porte aussi un libellé de l'utilisateur, champ facultatif comme les
autres : l'automatisme le donne aux opérations importées qu'il retient (porteur : « Oui il garde le libellé s'il a été
modifié avec ce filtre, comme pour les autres champs, il ne conserve que ce qui est modifié par ce filtre »). Le rang
tranche de même : le premier qui nomme et retient l'opération lui donne son libellé, et un automatisme mieux rangé qui
ne nomme pas laisse en place celui d'un autre. La sélection ne lit que le libellé de la banque (D58). L'action d'un flux
(D24) ne nomme pas.

### D24 · Un flux est un automatisme

Un flux prévu est un automatisme doté d'une récurrence (D88) : sa sélection, la seule — son compte,
son motif de libellé, sa tolérance de montant et la fenêtre de ses occurrences (D12) —, reconnaît
l'opération qui réalise chaque occurrence, qui la rapproche ; ses actions, facultatives, la classent
: sa ventilation, que l'opération prend si elle n'en a pas, et le verrouillage, s'il le demande.
Aucun automatisme n'est engendré à part d'un flux : une opération que sa sélection ne reconnaît pas
ne rapproche aucune de ses occurrences et n'est pas classée par lui, sauf sur confirmation de la
proposition hors tolérance de D12 (#512). Modifier le flux ne réécrit
aucune opération qui a déjà rapproché une occurrence : elle a pris, en la rapprochant, ce que le
flux lui donnait, et le moteur d'automatismes repart de ce que le rapprochement a établi (D33).
L'action d'un flux a la forme de celle d'un automatisme (D23) : une ventilation en parts, chacune
une sous-opération sans identifiant — tirelire, catégorie, et les axes qui viendront (D88) —, et
l'état ; une seule forme et un seul code pour les automatismes et les flux, l'ordre permanent
compris (D60). Un flux créé depuis une opération (#16) en prend la ventilation.

Amendé le 23 décembre 2026 (#676) : quand un flux se clôt et qu'une nouvelle version lui succède (D51), une opération
qui a repris une occurrence de l'ancienne la reprend toujours. Une occurrence d'après la coupure déjà reprise,
corrigée ou masquée le reste sous la nouvelle version, si celle-ci en a une à la même date : l'opération garde son
montant, sa ventilation, sa catégorie et son état, et seul change le flux qu'elle désigne. Préparée dans
l'assistant, la suite se fait à la validation.

Amendé le 23 décembre 2026 (#681) : quand le rythme change, sur place comme à partir de la période suivante, « à la même
date » se lit par la correspondance de D88 ; corriger un flux sur place ne réécrit toujours aucune opération.

### D25 · Abandon de l'année budgétaire

Remplace D03. Pour un particulier, le budget évolue au fil de la vie — salaire, activité en cours
d'année, achat, investissement — et aucune date d'arrêté n'a de sens. Les provisions gardent leur
ancrage propre (`periodicity.anchorDate`) ; les bilans se lisent sur un horizon glissant. Une
comparaison entre deux périodes doit signaler quand la profondeur d'historique disponible diffère,
plutôt que de laisser croire à une baisse de dépenses.

### D26 · Action groupée

Un filtre de recherche, une sélection ajustable à la main — tout sélectionner ou désélectionner sur
les opérations visibles, plus la sélection individuelle — et les mêmes actions qu'une règle **plus
*Déverrouiller***. Ne se conserve pas et ne se rejoue pas : seuls ses effets restent dans les
opérations. Aperçu avant application, avec l'avant et l'après. Chemin inverse également : une
sélection manuelle peut proposer un filtre qui tente de la reproduire, et donc engendrer une règle.
C'est la porte d'entrée vers les règles pour qui n'en écrirait jamais.

Amendé le 30 décembre 2026 (#1023) : des opérations désignées une à une, une seule comprise, se lisent avec ce qui
peut se faire sur elles toutes ; un choix qui ne vaut pas pour chacune est écarté, avec sa raison. Le filtre du chemin
inverse est l'automatisme qui les réunit : le compte et le sens quand elles et leurs semblables les partagent, et un
motif de libellé formé comme celui d'un groupe d'opérations semblables (D99), qui reconnaît chacune d'elles et chacune
de leurs semblables ; pour des opérations d'un même groupe, c'est l'automatisme de ce groupe. Il ne se propose pas
quand aucun motif ne les reconnaît toutes, quand il ne se dit pas en clair, ni quand il retiendrait une opération qui
en rapproche une autre ou un virement interne (D33). Il se lit avec les autres opérations présentes qu'il retient. Le
geste qui applique l'action peut le garder : il prend de l'action ce qui classe, classe sans verrouiller et
s'enregistre au dernier rang, dans la même écriture, puis les automatismes se rejouent (D23, D99). Déverrouiller,
supprimer, désigner un virement interne, rapprocher et dire deux opérations la même ne se gardent pas en automatisme :
un automatisme classe (D23, D24). Le geste d'un groupe (D99) est ce geste, sur ses non traitées.

Amendé le 30 décembre 2026 (#1052) : une action donne aussi un libellé de l'utilisateur, le même à toutes les opérations
visées, quel que soit celui qu'elles portaient ; l'état reste celui de l'action, et le geste qui ne fait que renommer
(#1026) reste à part, sans toucher à l'état. L'automatisme gardé prend de l'action ce qu'elle donne, libellé compris, et rien
de ce que les opérations portaient déjà (porteur : « il ne conserve que ce qui est modifié par ce filtre »). S'il ne
fait que nommer, il ne pose pas d'état : les opérations qu'il retient restent à classer (D22).

Amendé le 2 janvier 2027 (#1073) : quand les opérations désignées sont de plusieurs groupes, le motif commun ne vaut que s'il porte un mot hors du vocabulaire bancaire et ne retient rien hors d'elles et de leurs semblables ; sinon, l'automatisme retient l'un ou l'autre des motifs de leurs groupes, cinq au plus. Aucun critère proposé n'est fait du seul vocabulaire bancaire. Quand aucun ne se propose, la raison se dit.

### D27 · Ventilation à parts, dont une part variable

Une ligne de ventilation porte un **montant fixe**, un **pourcentage** du montant de l'opération, ou
la part **variable** — calculée, égale au montant de l'opération moins les autres lignes. Toute
opération a par défaut une ligne unique variable, qui prend donc l'intégralité du montant ; ajouter
des lignes la réduit d'autant, jusqu'à zéro, jamais en négatif. Une seule ligne variable par
ventilation. La ventilation ne dépend que de l'opération : le rejeu reste déterministe même à montant
inconnu d'avance, donc un flux à montant variable peut classer et verrouiller l'opération qui
rapproche son occurrence (D24).
Une ventilation qui dépendrait du contexte — solde d'une tirelire, état du plan — sort de ce cadre :
elle est une aide, et son résultat doit être figé sur l'opération au moment où il est produit.
Remplace la ventilation de D10, dont « une catégorie et une tirelire par ligne » reste valable.
Une ligne de ventilation est une sous-opération (D88), qui peut à son tour en contenir.

### D28 · Tirelire sans type, besoins multiples

Une tirelire est un pot à **solde unique** portant un ou plusieurs **besoins** : récurrent (tant par
période, avec le report de D05), à échéance (un montant pour une date ; ce qui ne sera pas réuni à
temps s'annonce comme un manque, et ne se lisse que sur décision de l'utilisateur, D88), ou objectif
(un montant sans date). Le besoin de financement de la période est
leur somme. Les priorités et planchers de D06 portent désormais sur les besoins, pas sur les
tirelires : une même tirelire « Charges » sert ainsi le plancher de la taxe foncière avant son
courant. Remplace la typologie provision / budget / objectif de D06, qui devient une typologie de
besoins, et `Tirelire.kind` disparaît. Le **regroupement de tirelires est écarté** : les totaux
passent par l'arbre des catégories, et le seul apport propre d'un groupe — arbitrer une masse commune
entre ses membres — s'obtient en fusionnant les tirelires plutôt qu'en les coiffant.

Amendé le 22 décembre 2026 (#633) : un genre de plus, le matelas, qui couvre les charges de sa
tirelire (D98). Le cœur, la ligne de commande et les écrans le font (#756, #757).

### D29 · Dotation calculée, virements neutres, report par libération

Précise D06, D19 et D20 et remplace la part de D05 sur le « financement virtuel ». Chaque besoin
(D28) est **doté** au début de chaque période de ce que le budget déclare pour lui — sa croisière,
plus la part d'un lissage décidé (D88) ; pour un versement, sa part déclarée (D48) —, quel que soit le
solde de sa tirelire (D96), sous forme de composante calculée sur le compte principal ~~(ou sur le
compte de placement s'il n'y a pas de principal)~~ — amendé le 19 décembre 2026 (#482) : le compte
principal existe dès la naissance de la base (D40) —, jamais stockée. Une provision qui a déjà sa cible,
un objectif atteint, un déficit, une réserve qui ne tiendra pas ne changent pas la dotation : le
suivi les lit, et chacun devient une proposition d'ajustement, que l'utilisateur valide ou refuse
(D96). Quelle ligne du budget porte la part d'un lissage décidé, y compris quand la tirelire n'a aucun
besoin en vigueur, est dit à D96, « Ce que le budget compte d'un lissage décidé » (ajouté le 22 décembre
2026, #666). Un virement interne ventilé sur une tirelire **ne change pas son solde** :
il déplace une composante d'un compte vers un autre ; le solde ne bouge que par les dotations, les
revenus ventilés et les dépenses. Le financement par priorité de D06 devient une **lecture** : le
budget de la période dit ce que les revenus couvrent et signale les lignes réduites ; la dotation,
elle, est acquise, et le suivi dit, par le non affecté du compte principal, si l'argent y est. Le report reste une propriété
de la tirelire (`rollover`) : en fin de période, pour `none` tout solde positif au-delà de la
réserve des besoins non récurrents (somme de leurs cibles) est **libéré** ~~vers le non affecté du
compte de placement~~ — amendé le 19 décembre 2026 (#482) : au non affecté des comptes où sont ses
composantes ; pour `capped` c'est ce qui dépasse la réserve plus N croisières. Libération
calculée, datée du dernier jour de la période, comptée comme composante négative. Les deux
invariants de D19 tiennent puisque dotations et libérations sont des composantes comme les autres.
Le solde d'une tirelire s'attribue à ses besoins dans l'ordre des priorités (un besoin à échéance
retient jusqu'à sa cible, un objectif jusqu'à la sienne, le récurrent prend le reste) ; un déficit
pèse sur le premier besoin récurrent avec report, sinon sur le premier besoin. Cette attribution est
une lecture du solde : elle dit au suivi quel besoin a sa cible et lequel porte un déficit, et ne
change pas la dotation.

Amendé le 6 décembre 2026 (#496) : la croisière d'un besoin dont la périodicité compte un nombre entier
de mois `N` (mois, années) reste son montant divisé par `N`, arrondi au centime le plus proche ; son
**reste d'arrondi** — son montant moins `N` croisières, positif, négatif ou nul — s'ajoute à sa
dotation dans chaque période qui contient une occurrence de sa périodicité (pour une échéance, la
période de son échéance). Les dotations d'un cycle complet font ainsi exactement son montant, au
centime ; un versement verse exactement son montant déclaré. Le reste n'entre pas dans l'ordre
permanent, somme des croisières (D60), comme une part de lissage : il se lit au plus comme un écart de
placement (D20). Un besoin sans périodicité, mensuel, un objectif, ou une périodicité en jours ou en
semaines n'en ont pas.

Amendé le 19 décembre 2026 (#482) : la libération se prend sur les composantes de la tirelire au dernier
jour de la période, écritures et dotation comprises, sans choisir de compte d'office, et chaque part
revient au non affecté du compte où elle était. Quand le montant libéré est le solde entier de la
tirelire (report `none` sans réserve, déficit remis à zéro), chaque composante est libérée entière,
négative comprise ; sinon il se répartit sur les composantes positives au prorata de leur montant,
chaque part arrondie au centime inférieur, le reste d'arrondi allant à la plus grande composante
positive et, à égalité, à celle du compte dont l'identifiant vient le premier dans l'ordre
alphabétique ; les composantes négatives n'en reçoivent rien. Le solde initial d'une tirelire sans
placement est sur le compte principal, où sont ses dotations : une tirelire a le même solde par ses
composantes et par sa chronologie (I2).

Amendé le 22 décembre 2026 (#633) : dans une tirelire qui porte un matelas en vigueur (D98), le solde
s'attribue d'abord aux échéances, chacune jusqu'à sa réserve attendue (D98) et non jusqu'à sa cible
entière, dans l'ordre des priorités ; puis au matelas, jusqu'à son plafond ; puis aux autres besoins
dans l'ordre des priorités, les échéances jusqu'à leur cible. Le plafond du matelas compte dans la
réserve qu'un report `none` ou `capped` ne libère pas. Une tirelire sans matelas s'attribue comme
avant. Le cœur, la ligne de commande et les écrans font le matelas (#756, #757).

Amendé le 24 décembre 2026 (#680), à la place de l'amendement de #677, qui disait que le report n'a pas de
date : le report se date. Celui d'une période est le dernier dont la date est au plus tard son premier jour,
comme un besoin (D50) ; le premier vaut depuis l'ouverture de la tirelire. Il décide de la libération de cette
période, et de tout ce qui s'y lit du report. Un report nouveau vaut à partir de la période suivante, ou aussi
pour le passé ; l'application le demande quand, valant depuis l'ouverture, il changerait le solde à la fin
d'une période close ou à la date de lecture, dit ce solde avant et après, et n'écrit qu'après une réponse. Ce
qui s'était accumulé sous l'ancien report se libère selon le nouveau, à la fin de la première période où
celui-ci vaut.

Amendé le 30 décembre 2026 (#1050) : une libération, datée du dernier jour de sa période, se prend après
tout ce qui tombe ce jour-là ; dans tout solde jour par jour, réel ou prévu, elle compte à partir du
lendemain.

### D30 · Version du format, et ce qu'une version inconnue devient

Le fichier et chaque paquet de synchronisation portent leur format et sa version (D58). Une
version que l'application ne lit pas est refusée en le disant, sans rien ouvrir, écrire ni
effacer : l'utilisateur garde le fichier tel quel et choisit la suite (C1, C8).

La liberté du format vaut pour les bêtas (D91). Avant `v1`, la première version publique, un
changement de format passe par une nouvelle version du format. La version que portent le fichier, un
paquet et un budget JSON est celle de leur format, jamais celle du programme ; dire quelle version
numérotée l'écrit n'est qu'une indication (porteur, 25 décembre 2026, #876 : « La version dans le fichier
ne doit pas être unes version programme mais une version du format lui-même »). À partir de la `v0.5`, un
format de fichier que la version publiée précédente ouvrait, le sien compris, reste ouvert, et se convertit
sans perte s'il n'est plus celui du code (#814, #876) ; il ne se retire que pour une raison, dite dans
l'issue qui le retire (porteur, 25 décembre 2026, #876 : « Si la v0.6 a des raisons de ne pas accepter des
fichiers de v0.4, alors on bloque. Mais s'il n'y a aucune raison de mettre cette limitation, on ne la met
pas »). Le plus ancien ouvert est le 11, celui de la `v0.4`. Un format qui n'a jamais eu de conversion est
refusé en le disant : c'est sa raison, et rien n'oblige à en écrire une. Le code ne garde des formats
anciens que ce que ces conversions lisent — ni colonne
retirée, ni table laissée pour un pair en arrière, ni synonyme d'une valeur ancienne. Un paquet de
synchronisation ou un budget JSON d'une autre version reste refusé. Une exception : dans l'ancien salon d'un jeu d'avant le
groupe, la reprise de ce jeu lit encore un dépôt au format 17, 18 ou 19, dont les lignes sont celles du format 20, le 17 sans aucun libellé de
l'utilisateur, le 18 sans celui qu'un automatisme donne, les trois sans ce que la source donne d'étiquettes et de numéro de chèque (`docs/synchronisation.md`, « Ce qui s'y lit et s'y écrit encore » ; #1026). À partir de `v1`, toute
version lit les formats publiés depuis `v1` : un changement de format fournit une migration ou reste
rétrocompatible. Une migration s'écrit quand un format publié depuis `v1` l'exige, et seulement
alors : elle lit l'ancienne version et écrit la nouvelle, et une colonne retirée d'un tel format
n'est plus lue qu'à cette occasion. L'écart entre deux instances de versions différentes se tolère
selon D100 (`format_min`).

Le fichier chiffré (D107) porte sa propre version, celle de son enveloppe (`docs/format-fichier-chiffre.md`), à part de celle de ce
qu'il porte : une version plus grande se refuse en demandant la mise à jour, et ce qu'une version publiée a enregistré reste ouvert,
sous la même règle que le fichier (#940).

Trois nombres le disent (#43), tous des versions du format : celle qui s'écrit, la plus ancienne qui suffit
pour lire et modifier ce qui est écrit, et la plus ancienne qui se lit sans conversion. Avant `v1`, un changement du format monte les trois ensemble ; à partir de
`v1`, la dernière ne bouge plus. Une version plus grande que celle de l'application ne refuse donc rien à elle
seule : seul `format_min` le fait.

Amendé le 30 décembre 2026 (#1052, format 19, budget JSON 12), pour « un budget JSON d'une autre version reste refusé » : la
version 11, publiée par les `v0.5` et `v0.6`, se lit par la version 12, dont elle ne diffère que par un champ facultatif,
le libellé qu'un automatisme donne (D23). Le changement de format est accordé par le porteur : « Oui il garde le libellé s'il a
été modifié avec ce filtre, comme pour les autres champs, il ne conserve que ce qui est modifié par ce filtre ».
Le format 18, qu'aucune version n'a publié, se reprend sans perte comme le 17 : des données ouvertes par une version de
développement y sont, et ne restent pas fermées (#1052).

Amendé le 2 janvier 2027 (#1098, format 20) : le fichier garde les étiquettes et le numéro de chèque que donne la source,
et un profil d'import, leurs colonnes, celle de la banque du compte, et les comptes ignorés. Rien n'est retiré, et le budget
JSON ne change pas. Le format 19, qu'aucune version n'a publié, se reprend sans perte comme le 18, pour la même raison.

### D31 · Rang d'une règle = clé triable

Précise D23. Le rang est stocké comme **chaîne triable** (`rank`, ordre lexicographique, générée
entre deux voisins à l'insertion ou au déplacement), pas comme index entier : deux appareils qui
réordonnent en même temps ne produisent pas de doublons destructeurs, et une égalité se tranche par
l'identifiant. L'interface montre une liste ordonnée, rang 1 en tête, sans exposer la clé. Les
règles s'appliquent de la fin de la liste vers le rang 1.

### D32 · Tirelire par défaut d'une catégorie

`Category.tirelireId` survit à D28 comme **tirelire par défaut** : quand une règle ou une action
pose une catégorie sans tirelire, la ventilation prend la tirelire par défaut de la catégorie. Ce
n'est qu'un raccourci de saisie, pas un lien comptable.

Amendé le 23 décembre 2026 (#684) : un flux prévu qui ne nomme pas de tirelire suit la tirelire par défaut de sa
catégorie. Quand ce lien change — la catégorie reliée, déliée, reliée à une autre tirelire ou supprimée —,
l'application dit quels flux il touche ; si l'un d'eux se paierait autrement dans une période close, elle demande,
avant de rien écrire, si le lien change pour les flux à partir de la période suivante ou aussi pour le passé. À partir
de la période suivante, le flux se clôt la veille et un autre lui succède (D51) ; l'ancienne version garde sa
catégorie, sauf si elle est supprimée, et la tirelire où elle se payait, sans plus suivre le lien. Un budget proposé
qu'on garde relie ses catégories à partir de la période en cours, où son besoin commence à doter (D50), sans
question, et l'application le dit. Une opération déjà classée, un virement (D60) et un automatisme (D23) ne changent
pas de règle.

### D33 · Le moteur de règles part de ce que l'import a établi

D23 fait repartir les règles de zéro à chaque passage sur les opérations non verrouillées, pour
que retirer une règle défasse ce qu'elle avait posé. Mais le rapprochement de flux (D12, D22) et
l'appariement des virements internes ne sont pas des règles, et un moteur qui repart vraiment de
rien les efface aussitôt posés — le pipeline se défait lui-même.

Le calcul part donc de ce que l'import a établi : une opération qui en rapproche une autre (D88) ou
appariée en virement interne est *classée*, avec la ventilation que cette étape lui a donnée ;
les autres partent vierges et non traitées. — Amendé le 15 octobre 2026 (#488) : l'import n'apparie que
les virements internes dont la destination est connue (D11), et les deux côtés deviennent *classés* — un
côté que l'utilisateur avait désigné reste *verrouillé* ; aucune ventilation ne change. Une paire que
l'utilisateur confirme, ou que sa désignation forme, est *verrouillée* (D22) : aucune règle ne la
réécrit. Les autres paires possibles se proposent, sans rien écrire (I10). Les règles écrivent par-dessus, champ par champ, selon
D23. Retirer une règle rend l'opération à cet état d'import, pas à rien.

Conséquence : un flux n'a pas de règle à lui à côté de son rapprochement (D24) ; l'opération qui
rapproche son occurrence garde la ventilation qu'il lui a donnée, et un flux qui verrouille le met
hors d'atteinte des règles (D22).

Amendé le 24 décembre 2026 (#802) : le fichier ne garde pas la ventilation qu'une règle a remplacée. Quand une règle est
retirée, ou modifiée pour ne plus classer une opération, et que plus aucune règle ne la classe, l'opération reprend donc
ce que sa source lui donne ce jour-là : sa copie d'une autre source si elle en a pris son classement (#577), sinon le
flux ou la saisie qu'elle rapproche, sinon rien, comme un virement interne simple. Si le flux a été corrigé depuis, elle
prend sa ventilation corrigée. C'est la seule exception à « modifier le flux ne réécrit aucune opération » (D24) : elle
ne joue qu'à ce geste, sur les seules opérations que la règle classait, jamais à un import ni sur une opération
verrouillée (D22). Le geste montre les opérations qui changent, puis les écrit avec le retrait de la règle (I10).

Amendé le 30 décembre 2026 (#1052) : le libellé de l'utilisateur n'est pas établi par l'import, et un passage ne le remet
pas à zéro. Quand une règle qui en donne un est retirée, ou modifiée pour ne plus nommer ou retenir une opération, celle-ci, si
elle porte exactement ce libellé et n'est pas verrouillée, prend celui de la règle suivante qui la nomme, sinon n'en a
plus ; un autre libellé reste (D22). Un changement de rang suit la même règle.

### D35 · Version « serveur web » = PWA statique + relais PHP sur hébergement mutualisé

Pour être utilisable depuis un hébergement web mutualisé (OVHcloud sans VPS : Apache, PHP,
pas de Node ni de processus persistant), l'application ne change pas de modèle : les données
restent sur les appareils (D08), le serveur ne fait que servir les fichiers de la PWA et
relayer des paquets chiffrés. `apps/hebergement` fournit `relais.php` (même contrat que
`apps/relay/server.mjs`, fichiers `.jsonl` sous verrou), `.htaccess`, `.ovhconfig` et un
assembleur qui construit la PWA avec un préfixe d'adresse (`vite --base`). L'adresse du site
est proposée d'office comme relais. Une version « serveur de vérité » (comptes utilisateurs,
base MySQL, logique côté serveur) a été écartée : elle contredirait D07/D08, imposerait une
authentification et retirerait le fonctionnement hors ligne. Livraison : archive jointe aux
releases, dépôt FTPS automatique si des secrets `OVH_FTP_*` existent.

Le site sert aussi `banque.html`, la page de retour de la banque pour l'application Android (D109, #1004) : elle lit son
adresse dans le navigateur, n'envoie et ne garde rien.

### D36 · Le filtre de recherche est la sélection d'une règle

L'écran Opérations offrait un filtre pauvre (état, compte, période, texte libre) sans rapport avec
la sélection d'une règle, et proposait de *deviner* un filtre à partir des lignes cochées. C'est le
chemin le plus long vers une règle, et il part d'une approximation alors que l'utilisateur vient
d'exprimer exactement ce qu'il voulait.

Le filtre de recherche porte donc les champs de `AutomationSelection` — motif de libellé, compte,
montant minimum et maximum, dates — et rien d'autre. Les critères propres à la consultation (état,
période courante) restent à côté et ne partent jamais dans une règle. Le bloc d'action porte les
champs de `AutomationAction` et reste visible sans rien cocher.

Trois gestes en découlent, du même écran : appliquer aux lignes cochées, appliquer à tout ce que
le filtre retourne, ou en faire une règle — auquel cas le filtre est repris tel quel, sans
inférence. L'inférence de D26 sert le chemin inverse, quand on part de lignes cochées sans avoir
su écrire le filtre : elle propose un filtre, qui reste modifiable avant d'être enregistré.

Amendé le 30 décembre 2026 (#1024) : les lignes cochées ont leur panneau (D97), qui leur applique l'action ; le bloc d'action de la recherche vise ce que la recherche retourne, et ne s'offre pas tant qu'une ligne est cochée. Tout cocher mène, par ce panneau, à tout ce que le filtre retourne.

Amendé le 30 décembre 2026 (#1018) : le filtre que proposent des lignes cochées est l'automatisme qui les réunit (D26, amendement #1023), et l'écran n'en devine pas d'autre. Il se lit en clair dans leur panneau (D97) dès qu'elles sont plusieurs, avec les autres opérations présentes qu'il retient ; quand aucun ne les réunit, rien n'est proposé. Une case le garde tel quel, avec l'action appliquée ; « Chercher ces opérations » le porte dans la recherche, où il reste modifiable avant d'être enregistré (D39).

Amendé le 2 janvier 2027 (#1073) : quand aucun automatisme ne réunit les lignes cochées, leur panneau dit pourquoi. La case ne garde rien elle-même : elle montre l'automatisme à enregistrer — ce qu'il retient, les opérations présentes qu'il retient, ce qu'il posera —, et le bouton qui l'enregistre le dit.

Amendé le 2 janvier 2027 (#1075) : la recherche sur le libellé est floue par défaut — chaque mot tapé se trouve dans le libellé de la banque, dans n'importe quel ordre, sans casse, accents, ponctuation ni blancs — ; une case la rend exacte, et le texte est alors une expression régulière. Les deux s'enregistrent comme une expression régulière, et la floue se relit comme le texte tapé. Un automatisme proposé est flou (porteur : « je veux une recherche floue par défaut, avec une coche qui active une recherche exacte basée sur les regex »).

### D37 · Dépôt du site par lftp, sans supprimer ce qui vit sur le serveur

Le dépôt sur l'hébergement (D35) se fait avec `lftp` dans `apps/hebergement/deposer.sh`, appelé
par la CI et utilisable à la main, plutôt qu'avec une action tierce : un seul outil pour FTPS et
SFTP, secrets qui ne sortent pas du script, comportement testable. Le script est vérifié contre
un vrai serveur FTP local (`deposer.test.mjs`). Deux règles : les fichiers d'entrée
(`index.html`, `sw.js`, `registerSW.js`, `manifest.webmanifest`) partent en dernier, pour qu'on
ne charge jamais une page pointant vers des ressources absentes ; `donnees/*.jsonl` et
`relais.config.php` sont exclus de l'envoi **et** du nettoyage, car ils appartiennent au serveur.
Le nettoyage des anciens fichiers est facultatif (`TIRELIRE_FTP_NETTOYER`) et désactivé par
défaut : un appareil pas encore rechargé demande encore les fragments de la version précédente.
Un aperçu de PR fait exception, et lui seul (`apercu.sh`) : son sous-dossier de recette se supprime
entier à la fermeture de la PR, paquets du relais compris, et seul un chemin
`<dossier>/pr-<numéro>` peut l'être ; la production ne change pas.
### D38 · Le placement voulu est une répartition, pas un compte

Corrige une simplification faite au lot 1 : D20 avait été implémentée avec un compte de placement
unique, ce qui contredit l'esprit de D19 — une tirelire est répartie sur plusieurs comptes, donc
elle doit pouvoir vouloir l'être.

Le placement est une liste de composantes voulues, une par compte, chacune portant une **part** au
sens de D27 : un montant fixe, un pourcentage du solde de la tirelire, ou le reste. Au plus une
composante « reste » ; en son absence, ce qui dépasse est réputé vouloir rester où il se trouve.
« 1 200 € sur le livret, le reste sur le compte principal » et « 70 % sur le livret, le reste sur le compte principal »
s'écrivent donc de la même façon qu'une ventilation.

Les mêmes règles qu'avant s'appliquent ensuite : l'écart entre position réelle et position voulue
nourrit le suivi, « à faire » au-dessus du seuil, « à surveiller » en dessous, jamais corrigé
d'office (D20, D96). Dans le budget, le placement dit seulement où dort la dotation, et donc l'ordre
qu'elle demande (D52, D60). Une tirelire sans placement déclaré ne produit aucun écart : elle est bien là où elle est.
Un placement que l'argent ne suit pas depuis deux périodes se propose à la correction (D96, #574).

Amendé le 23 décembre 2026 (#586) : la position voulue se tire de la position réelle, compte par compte, et
sa somme est toujours le solde de la tirelire.

- **Solde positif ou nul** : chaque part fixe ou en pourcentage se place sans dépasser ce qui reste du solde,
  et « le reste » prend la suite. Sans part « le reste », le surplus — le solde moins les parts — reste où il
  est : on ne déplace que ce qui manque aux comptes sous leur part, et on le prend aux comptes qui ont plus que
  la leur, zéro pour un compte hors du placement.
- **Solde négatif** : aucune part ne se place. Ce que la tirelire porte encore sur des comptes revient combler
  ceux où elle est négative ; le déficit restant demeure où il est.
- **D'où prendre, où combler** : le plus grand écart d'abord ; à égalité, l'identifiant de compte qui vient le
  premier dans l'ordre alphabétique. Les comptes dont le plan ne propose aucun écart — compte tiers hors du
  placement (D04), compte au solde inconnu (D52) — passent en dernier.

**Un déficit ne change pas ce que le budget demande** (D52, D60, D96). La demande d'une période, dotation et
lissage décidé, se répartit entre les comptes comme si une tirelire en déficit partait de zéro. Ce qu'un
versement (D48) reprend ne se prend que sur ce que la tirelire contient ; au-delà, rien n'est à ramener. Hors
de cette limite, une tirelire au solde positif ou nul demande la même chose qu'avant, une part fixe restant un
plafond de position.

Amendé le 25 décembre 2026 (#12) : une part qui vise un compte clos ne place rien, et le reste du placement se
lit comme si elle n'y était pas (D56).

Amendé le 25 décembre 2026 (#514) : **les tirelires d'un compte se reprennent sur le compte principal**, en un
geste, depuis l'écran Comptes ou la ligne de commande. Le geste se propose pour tout autre compte qu'un compte
tiers (D04), tant qu'il y reste une tirelire placée ou un retour à répartir ; rien ne le signale ailleurs.

- **Ce qui s'écrit**, d'un seul tenant et après l'avoir montré, pour ce que l'utilisateur garde coché : la part
  de chaque tirelire sur ce compte passe au compte principal, et ses autres parts ne changent pas ; chaque virement
  confirmé de ce compte vers le compte principal que rien ne répartit reprend à sa tirelire ce qu'elle tient sur
  ce compte, jamais plus, et la facture qu'il rembourse va à cette tirelire ; un ordre permanent que le budget
  ne demande plus s'arrête la veille, ou se supprime s'il n'a pas de passé (D60).
- **Ce qui ne se réécrit pas** : l'histoire. Les virements vers ce compte gardent leurs parts, et l'argent qui y
  dort encore y reste, à ramener (D20, D52), jusqu'à ce qu'il soit viré. Ni montant, ni dotation, ni besoin, ni
  catégorie ne change, et aucun solde de départ ne se déduit : sur un compte au solde inconnu, ce qui est à
  ramener se dit d'après les seuls virements.
- **Le geste vaut « je vais les virer »** pour l'argent d'une tirelire reprise qui dort encore sur ce compte (D96,
  « À quoi sert l'argent », #930 ; hypothèse en attente du porteur) : la question ne se pose pas aussitôt, et se
  repose seule si rien n'est viré.

### D39 · Une règle s'appelle un automatisme, et se crée depuis la recherche

Le mot « règle » laissait croire à une contrainte ; ce sont des automatismes, qu'on ajoute et
retire sans cérémonie. Renommage dans l'interface comme dans le code (`Automation`, table
`automations`).

Conséquence directe de D36 : il n'y a pas d'un côté une recherche et de l'autre un formulaire
d'automatisme, mais un seul écran. On cherche avec les champs d'une sélection, on ajoute des
actions à appliquer à ce que la recherche retourne, on applique tout de suite si on veut, et
« Enregistrer » transforme le couple recherche + actions en automatisme. Créer un automatisme
n'est donc jamais un geste à part : c'est garder une recherche qu'on vient de faire.

Amendé le 30 décembre 2026 (#1013) : un automatisme enregistré se modifie par ce même écran. « Modifier », à l'écran Automatismes, ouvre la recherche remplie de sa sélection et de ses actions ; « Enregistrer les modifications » le remplace, à son identifiant et à son rang, après l'aperçu des opérations qui changent (D23, D33). « Nouvel automatisme » y ouvre la même recherche, vide. Le panneau d'une opération nomme les automatismes qui la classent et mène à eux ; il ne les compose pas (D97).

### D40 · L'assistant construit un budget, il ne configure pas des objets

Le premier assistant reprenait les écrans de configuration étape par étape : créer un compte, puis
une tirelire, puis un besoin. Il demandait donc de connaître le modèle avant de pouvoir s'en
servir — exactement ce qu'un nouvel arrivant ne sait pas.

L'assistant pose désormais des questions de budget, et en déduit les objets. « Qu'est-ce qui rentre,
et quand ? » prépare le jour de paie et des flux de revenu ; « qu'est-ce qui part tout seul au même
montant ? » prépare des charges fixes ; « sur quoi voulez-vous vous tenir à un montant ? » prépare une
tirelire et un besoin récurrent ; « qu'est-ce qui ne tombe pas tous les mois ? » — le cœur du
sujet — prépare une tirelire, un besoin à échéance et le flux attendu à la date, en montrant tout de
suite le montant à mettre de côté par période. Les mots « tirelire », « besoin » et « flux » ne
sont jamais demandés à l'utilisateur, seulement expliqués.

**L'assistant n'écrit dans le projet qu'à sa validation.** Ce qu'il montre — les propositions
présentes d'office, les lignes que l'utilisateur ajoute, corrige ou retire, les informations du compte
principal, les autres comptes, le placement des réserves — est préparé dans l'assistant, qui lit le
projet avec cette préparation dessus. Tant que l'assistant n'est pas validé, la base, les écrans
ordinaires, le plan et la synchronisation restent ce qu'ils étaient à son ouverture. Le résumé se
termine par une validation explicite, qui fait entrer dans le projet exactement ce que l'assistant
montre, en une seule suite d'écritures sans attente entre elles : l'application ne conserve le projet
qu'après la dernière, et une validation interrompue ne laisse pas une partie du budget sans le reste.
Quitter l'assistant sans valider n'enregistre rien : ce qui y est préparé s'y retrouve en y revenant
tant que l'application reste ouverte, et un rechargement ou une fermeture le perd. Le résumé le dit :
rien n'est enregistré avant la validation. C'est I10 dans l'assistant : le budget et les flux ne
changent que sur une validation de l'utilisateur.

Le **compte principal existe dès la naissance de la base**, même vide, avant tout assistant, sous la
même identité sur toutes les instances (D58) : l'assistant ne le crée pas, il en renseigne les
informations — nom, solde, date d'ouverture —, écrites avec le reste à la validation, et ce qui est
renseigné l'emporte sur le défaut à la synchronisation. Le faire saisir n'apprend rien. Il se désigne aussi à
l'import (#1096) : quand il n'a ni numéro ni opération, qu'aucun compte du fichier n'est lui et que des comptes sont à
créer, l'écran demande lequel est le compte principal, ou aucun ; un seul à créer est proposé d'office, un
compte supprimé qui revit, jamais. Le compte désigné n'en crée pas un second : le compte principal garde son identité, prend le nom du fichier s'il porte encore
celui de sa naissance, son numéro et sa banque s'il n'en a pas. Les autres comptes sont **proposés en fin de parcours et jamais imposés** —
un budget entier tient sans eux (une tirelire sans placement déclaré ne produit aucun écart, D38).
S'ils existent, l'assistant demande où dort chaque tirelire, ce qui remplit le placement de D38
sans exposer les parts.

L'assistant ne remplace pas les écrans de configuration ; l'un et l'autre emploient les mêmes
sections, écrites une fois (D94) : une fois validé, il amène à un budget qui se lit dans le plan, puis renvoie vers Configuration pour ce qu'il ne couvre pas volontairement (ventilations).
Il propose les besoins multiples d'une tirelire et les priorités de l'exemple, qui se modifient
ensuite dans Configuration, et les catégories de l'exemple, avec leur tirelire par défaut (D32) et les
flux qui les portent : une catégorie se garde sans tirelire (I3). Il permet d'ajouter des besoins par
période à une tirelire de l'étape Budgets (#344) : un nom et un montant, en vigueur dès la période en
cours, avec la priorité par défaut ; leurs dates de validité et la révision restent dans Tirelires.

Deux ancrages sont imposés par le moteur et figés par `test/assistant.test.ts` : une tirelire est
ouverte au **début de la période en cours** (`tirelireTimeline` ne démarre qu'à la première période
entièrement postérieure à l'ouverture) et un flux est ancré sur sa **dernière occurrence déjà
passée** (`nextOccurrence` ne remonte jamais avant l'ancrage). Sans cela, un budget tout juste saisi
s'affiche vide, ce qui était le cas de la première version.

### D41 · Le compte pivot s'appelle le compte principal

« Pivot » décrivait un rôle dans un raisonnement comptable, pas un objet que quelqu'un possède.
Personne n'a de compte pivot ; tout le monde a un compte principal. Renommage partout où un humain
lit : interface, types, variables, commentaires, documentation (`AccountKind = 'principal'`,
`principalCushion`, `principalUnallocated`, avertissement `principalOverdrawn`). L'avertissement
d'absence de compte principal n'existe plus : le compte principal existe dans toute base (D40).

Le rôle ne change pas : c'est le compte par lequel tout transite, celui dont le relevé est importé,
celui qui porte le jour de paie (D02) et qui reçoit les dotations (D29). D04 reste vraie, avec le
mot corrigé.

Le fichier dit le même mot : le genre du compte vaut `principal` et le réglage du coussin
s'appelle `principalCushion`, sans autre valeur lue à leur place (D30, D58).

### D42 · Une enveloppe s'appelle une tirelire, jusque dans le stockage

Le mot « enveloppe » venait de la méthode budgétaire dont l'application s'inspire ; il ne disait rien
à qui découvrait l'écran, et l'application s'appelle déjà Tirelire (D13). Une tirelire, tout le monde
voit ce que c'est : on y met de côté, on la casse le jour venu. Renommage dans l'interface, les types
(`Tirelire`), les propriétés (`tirelireId`), les fonctions (`tirelireBalance`, `tirelireComponents`,
`tirelireTimeline`) et la documentation.

Ce que le mot désigne est inchangé : le pot à solde unique de D28, porteur de besoins, réparti sur
des comptes (D19) avec un placement voulu (D38).

Le stockage dit le même mot : la table `tirelires`, les colonnes `tirelire_id` (D58). Le nom d'une
colonne est celui de sa propriété, en snake_case, sans exception : un fichier se lit, et se fabrique
depuis l'extérieur, avec le vocabulaire de l'écran.

La règle générale qui en découle : **le stockage parle le vocabulaire du domaine.** Avant la
première version publiée, un renommage du domaine descend jusque dans le fichier, par une nouvelle
version du format (D30) ; après, il se pèse contre la migration qu'il demande.

### D43 · L'assistant propose, et ce qu'il propose vient de l'exemple

D40 a remplacé les écrans de configuration par des questions, mais laissait devant chaque question un
formulaire vide. « Qu'est-ce qui ne tombe pas tous les mois ? » est une bonne question à laquelle on
ne répond bien qu'en voyant des réponses : on reconnaît sa taxe foncière dans une liste, on ne la
retrouve pas de mémoire devant un champ vide.

Chaque étape offre donc des **propositions** : touchez-en une, elle remplit le formulaire, que vous
corrigez avant d'ajouter. Rien n'est ajouté d'office dans le projet (D40), et ce qui a été ajouté reste **modifiable sur
place** — nom, montant, jour, date d'échéance, compte, report — sans passer par un écran d'édition.

Ces propositions n'ont **aucun contenu propre** : elles sont une lecture du jeu d'exemple
(`suggestions.ts` dérive `example.ts`, et `test/suggestions.test.ts` échoue si une proposition
apparaît ailleurs). Étoffer l'exemple — ce que le lot 8 prévoit déjà — enrichit l'assistant du même
geste, et les deux ne peuvent pas diverger. En contrepartie l'exemple porte une seconde
responsabilité : ses libellés sont lus par quelqu'un qui découvre l'application, et ses montants sont
les ordres de grandeur qu'on lui propose.

**Les aides des champs viennent de l'exemple, comme les propositions.** Le texte qu'un champ vide
montre quand il propose une valeur — « Salaire », « 3 400,00 » — est la valeur de ce champ dans une
ligne de l'exemple : aucun écran ne l'écrit en dur. Dans l'assistant, toutes les aides d'un formulaire
d'ajout viennent d'une même ligne, celle que le premier raccourci restant de l'étape apporterait, à
défaut la première ligne de l'exemple de l'étape ; ajouter une ligne dont chaque champ porte la
valeur de son aide fait ce que fait le raccourci de cette ligne. Hors de l'assistant — Comptes,
Tirelires, Flux prévus, Catégories, Saisie —, les aides d'un formulaire viennent d'une même ligne de
l'exemple du même genre, et un champ que l'exemple ne renseigne pas n'a pas d'aide qui en invente une.
Un texte qui nomme le champ ou son formulaire sans proposer de valeur (« Nom du compte », « Banque »,
« FR76 … ») reste permis. Un test échoue si une aide qui propose une valeur n'est pas celle que
l'exemple désigne. Les dates de validité d'une ligne de l'exemple ne sont jamais des valeurs de
départ : un formulaire d'ajout les laisse vides, et elles n'arrivent qu'avec la ligne elle-même, par
son raccourci ou en recopiant ses aides (#655).

**Les soldes proposés sont ceux de l'exemple au début de sa période en cours**, avant sa dotation :
celui de chaque compte, et ce qui est « Déjà de côté » dans chaque tirelire. Ils se calculent sur
l'exemple et ne sont écrits nulle part ; ses soldes initiaux sont plus anciens, son passé importé les
a fait bouger (ajouté le 27 décembre 2026, #898).

Amendé le 27 décembre 2026 (#899) : une **sous-catégorie** se propose avec sa parente, et la garde une fois
acceptée ; quand la parente n'est pas parmi les catégories de celui qui l'ajoute, elle s'ajoute sans parente. Ce
qu'une tirelire a **déjà de côté** se propose compte par compte (D19) ; s'il manque l'un de ces comptes chez celui
qui l'ajoute, le tout va, sans rien perdre, sur le compte par défaut de son placement. Retirer un compte dans
l'assistant ne perd rien non plus : ce qu'une tirelire qu'il crée a de côté sur ce compte, qu'il soit encore dans son
placement ou non, va sur le compte par défaut du placement qui lui reste et s'ajoute à ce qui y est, sans toucher à ses
montants sur les autres comptes.

**Rouvrir l'assistant ne doit rien casser.** Les propositions ne s'offrent que sur un projet vierge —
aucune tirelire, aucun besoin, aucun flux, aucun compte en plus du principal. Les opérations ne
comptent pas : un relevé peut avoir été importé avant que le budget existe. L'état est figé à
l'ouverture de l'assistant, sinon la première ligne ajoutée ferait disparaître les propositions
suivantes. Sur un projet existant, l'assistant part de son contenu, et ce qu'il y change n'entre aussi
qu'à la validation (D40). Dans le même esprit, la saisie du solde ne retouche pas la date d'ouverture du compte, qui
cale les soldes d'un compte déjà importé.

**Les comptes passent en tête du parcours**, juste après le principe. Ils restent facultatifs — tout
est réputé sur le compte principal si l'on passe l'étape — mais les déclarer d'abord permet ensuite
d'attribuer chaque revenu et chaque prélèvement au bon compte, ce qui était impossible quand
l'étape venait en dernier. La question du placement des réserves, elle, ne peut pas se poser avant
qu'il existe des réserves : elle a migré à l'inverse, vers le résumé.

**L'étape Comptes.** Elle expliquait longuement ce qu'elle allait faire au
lieu de le montrer. Trois corrections : le texte tient en deux phrases et dit ce que l'étape attend —
des **comptes bancaires réels**, ceux dont on reçoit un relevé, et non des catégories de budget ; le
**compte principal y apparaît**, matérialisé à l'arrivée sur l'étape plutôt que créé au premier
enregistrement, avec ses champs modifiables sur place (nom, banque, numéro ou IBAN, solde actuel), ce
qui rend inutile la question du solde posée plus loin ; et le bandeau de totaux du budget — revenus,
charges, reste à vivre — disparaît de cette étape, qui ne parle pas du budget.

### D44 · La date de paie appartient au flux ; le début de période est un choix

D02 faisait porter un `payDay` au compte principal. C'était deux erreurs en une.

D'abord, **un compte vit avec ou sans paie** : la date à laquelle un salaire tombe n'est pas une
propriété du compte qui le reçoit, et un foyer sans salaire n'en a pas moins un compte. Cette date
existe déjà, et au bon endroit : c'est l'ancrage de la périodicité du flux de revenu
(`PlannedFlow.periodicity.anchorDate`). La faire vivre une seconde fois sur le compte, c'était
inviter les deux à diverger.

Ensuite, **le découpage du budget est un choix d'analyse**, pas une conséquence mécanique de la paie.
On peut être payé le 28 et vouloir raisonner en mois calendaire, ou l'inverse. Le jour de début de
période devient donc le réglage `settings.periodStartDay` (défaut `1`, qui redonne le mois
calendaire), et l'écran Réglages l'expose avec sa raison d'être. L'assistant le **propose** à partir
du jour du plus gros revenu déclaré — « commencer au jour de ma paie » ou « suivre le mois
calendaire » — au lieu de le demander à froid avant que le moindre revenu existe. Sur un projet
vierge (D43), il arrive d'office au jour de l'exemple, celui de son plus gros revenu — le salaire du
28 — dès son ouverture : les étapes qui datent du début de la période en cours, à commencer par les
comptes, le datent de la période qui commence ce jour-là, et « La période commence le » le montre à
l'étape des revenus. « Suivre le mois calendaire » reste proposé ; « commencer au jour de ma paie »
l'est dès que le jour du plus gros revenu n'est plus celui où la période commence.

Le vocabulaire suit : `payPeriodContaining` devient `budgetPeriodContaining`, et le paramètre
`payDay` devient `startDay` dans tout le cœur. Un compte ne porte aucun jour de paie.

Remplace la partie de D02 qui situait le jour de paie sur le compte ; tout le reste de D02 — la
période de paie à paie, son nom pris au mois de son milieu, les périodes sur lesquelles un lissage
décidé se répartit — est inchangé.

### D45 · Le genre d'un compte dit sa nature, pas comment on le remplit

`AccountKind` mélangeait deux choses : ce qu'est le compte, et la façon dont ses opérations y
entrent. `third` — « compte tiers, saisi à la main » — refusait de fait l'import à un compte, alors
que rien ne l'empêche : l'import sait déjà attribuer chaque ligne à un compte, soit par son numéro
(D18) soit par le compte choisi pour le fichier entier, et les deux existaient déjà dans l'écran
d'import, qui écartait pourtant ces comptes de ses listes.

Les genres deviennent donc `principal`, `courant` et `epargne` — trois natures de compte bancaire
réel. Ce qui relevait du comportement passe dans un drapeau indépendant, `tracksSettlement` : suivre
un solde à régler avec le compte principal (D04). Un compte joint peut ainsi être importé *et* porter
un solde à régler, ou l'un sans l'autre — combinaisons qu'un genre unique interdisait.

Dans l'interface, le choix du type se réduit à deux options sans texte d'aide (« Compte courant »,
« Épargne ») ; le suivi d'un solde à régler devient une case à cocher dans l'écran Comptes, avec ses
réglages de seuil et de sens. L'import ne filtre plus aucun compte.

Corrige aussi une scorie de D42 : le renommage automatique avait laissé un identifiant de travail,
`tirelliresById_TMP`, mal orthographié et jamais rétabli. Il devient `tireliresById`. Le typage ne
pouvait pas le voir — il était cohérent partout — ce qui rappelle qu'un renommage mécanique demande
une relecture, pas seulement une compilation.

Amendé le 23 décembre 2026 (#589) : le non affecté à rapatrier et ce qui manque au solde se lisent de la
même façon sur un compte courant et sur un compte d'épargne (D52) ; seul le suivi d'un solde à régler les
écarte.

**Un remplacement muet.** Le passage à D45 a d'abord échoué en silence : le
`sed` de renommage ne visait que les apostrophes simples, si bien que les valeurs HTML
`<option value="holding">` et `value="third"` de l'assistant y ont survécu, et le remplacement de
texte censé les corriger n'a rien trouvé — sans rien signaler. Le typage ne pouvait pas le voir : une
valeur d'`<option>` est une chaîne comme une autre. L'écran restait donc en français d'avant et, plus
grave, écrivait des genres périmés.

Deux garde-fous en découlent. Le select de l'assistant est **engendré** à partir d'une liste typée
(`Array<Exclude<AccountKind, 'principal'>>`), comme le faisait déjà l'écran Comptes : renommer un
genre casse désormais la compilation. Et le fichier **refuse un genre hors de son énumération**
(D58) : une valeur périmée ne s'écrit plus, ni localement ni reçue d'une autre instance.

### D46 · Des lignes déjà là, pas des pastilles à cliquer

D43 offrait les propositions sous forme de pastilles qui remplissaient un formulaire vide : il fallait
en toucher une, relire le formulaire, valider, recommencer. Un geste par ligne, pour un budget qui en
compte vingt.

Les raccourcis restent, mais **ils créent la ligne** au lieu de remplir un formulaire à valider. Et
sur un projet vierge, l'assistant les **applique tous d'entrée** : les lignes sont déjà là, dans
l'assistant, à l'arrivée sur l'étape — elles n'entrent dans le projet qu'à la validation (D40) —, on
corrige ce qui ne va pas et on supprime ce qui ne concerne pas le foyer.
C'est le mouvement naturel — reconnaître et retrancher — plutôt que se souvenir et saisir.

L'interface, elle, ne change pas d'un projet à l'autre : les raccourcis sont toujours offerts, et
chacun disparaît dès qu'une ligne du même nom existe. Sur un projet vierge ils sont donc tous
consommés d'emblée et la rangée est vide ; à la réouverture de l'assistant sur un budget existant,
il ne reste que ceux qui manquent — de quoi ajouter un oubli sans repartir de zéro. L'application
automatique n'a lieu qu'une fois par étape et par session : sans cette mémoire, tout supprimer les
ferait repousser au retour sur l'étape. Et elle ne concerne qu'un projet vierge au sens de D43, donc
un budget existant n'est jamais garni tout seul.

Chaque liste reçoit un **en-tête de colonnes** et un sous-titre ; les charges fixes n'en avaient
aucun, ce qui les faisait paraître étrangères aux revenus juste au-dessus. En-têtes et lignes
partagent la même grille CSS, faute de quoi ils se désalignent au premier changement de largeur.
Sous 640 px la grille se replie et l'en-tête s'efface, les champs portant alors leur propre libellé.

L'écran des comptes suit la même forme : une ligne par compte au lieu d'une carte à quatre champs
étiquetés, le type devenant un menu modifiable sur la ligne. Cinq comptes tenaient sur deux écrans ;
ils tiennent dans un tiers.

### D47 · Un rythme se compte dans l'unité qui lui convient

`Periodicity` ne connaissait que `intervalMonths`. Le mois va bien à un loyer ou à une taxe, mais
il ne sait pas dire « toutes les deux semaines » — or beaucoup de revenus tombent ainsi, et aucune
combinaison de mois entiers ne l'approche : quatorze jours ne sont pas un demi-mois, et l'écart
dérive de plusieurs jours en un an.

Le rythme devient donc `{ interval, unit, anchorDate }` avec `unit` parmi jour, semaine, mois et
année. `nextOccurrence` traite les deux familles séparément : jours et semaines par un quotient de
jours, puisque leur pas est de longueur fixe ; mois et années par le calendrier, en repartant
toujours de l'ancrage pour ne pas dériver quand un mois est plus court (31 → 30 → 30…).

Répartir une dotation sur des périodes, en revanche, a besoin d'un équivalent en mois (`monthsOf`),
forcément approché pour les jours et les semaines. L'approximation est acceptable là où elle sert — répartir une dotation sur des
périodes — et n'est jamais employée pour dater une occurrence, qui reste du calendrier exact.

Dans l'interface, revenus et charges portent « tous les [N] [unité] », modifiable sur la ligne comme
le reste. Les tirelires gardent le mois : un besoin s'exprime naturellement par période budgétaire,
et rien ne demandait autre chose.

Amendé le 22 décembre 2026 (#513) : le rythme d'un flux prévu, mensuel d'intervalle 1, peut porter une
liste de mois, `months` — de 1 à 11 mois, en ordre croissant ; sans elle, tous les mois. Des frais
prélevés d'octobre à juillet ne tombent ni en août ni en septembre. Ses occurrences sont les dates du
rythme mensuel, au même calendrier depuis l'ancrage, dont le mois est dans la liste : elle ne fait que
retirer des dates, sans changer celles qui restent, et l'ancrage, date de référence du rythme, n'est une
occurrence que si son mois y est. Un autre rythme, et celui d'un besoin, n'en portent pas. L'équivalent
mensuel d'un tel flux est son montant × le nombre de ses mois ÷ 12, au centime le plus proche ; il sert à
comparer et à classer, jamais à lisser : le plan d'une période compte les occurrences qui y tombent
(D96), et lisser une charge sur l'année reste le rôle d'une tirelire et de son besoin (D29). Changer
l'intervalle ou l'unité du rythme retire la liste ; toute autre modification du flux la garde.

Amendé le 22 décembre 2026 (#550) : ces mois se choisissent à l'écran Flux prévus — dans le formulaire
d'ajout, dans le panneau « Modifier » et dans celui d'une échéance ou d'un virement — et dans le panneau
d'un flux proposé, là où il laisse changer le rythme ; ni sur la ligne, ni dans l'assistant, qui les
montrent et les gardent. Le champ n'est là que pour un rythme « tous les 1 mois », replié, tous les mois
cochés par défaut (I4) : douze mois ne tiennent pas sur la ligne d'un téléphone (C9), et peu de flux en
ont besoin. Douze mois cochés s'écrivent sans liste ; aucun est refusé. Dans le panneau d'un flux proposé,
une opération est du mois de la date la plus proche du même rythme, lu sans liste ; si ce mois est décoché,
elle n'a pas d'occurrence à reprendre, et ne reprend jamais celle d'un autre mois (D88). Désignée, elle
reste montrée en le disant, et l'enregistrement est refusé tant qu'elle est cochée ; non désignée, elle
n'est pas proposée. Modifier les mois d'un flux ne réécrit aucune opération déjà reprise (D24).

Amendé le 23 décembre 2026 (#626) : les mois d'un **revenu saisonnier** (D48) sont sa déclaration même. Ils se
choisissent donc dans le formulaire d'ajout, assistant compris, où ils sont tous décochés au départ, et se
corrigent sur sa ligne ; son panneau « Modifier » ne les montre pas. Aucun mois, ou les douze, sont refusés.

### D48 · Une tirelire peut verser au budget au lieu de le consommer

Certains revenus tombent par à-coups sur trois ou quatre mois puis cessent — une saison touristique,
une récolte — alors que le foyer, lui, dépense toute l'année. Les prévoir comme des flux datés est
sans espoir : ni la date ni le montant de chaque encaissement ne sont connus. Et sans rien, le plan
annonce une marge énorme en août puis un déficit dix mois durant, pour un foyer qui va très bien.

C'est une tirelire à l'envers. L'argent arrive et s'affecte à une tirelire de saison, dont le solde
gonfle ; un besoin de genre **`payout`** en verse ensuite une part au budget à chaque période. Le
montant se déclare pour la périodicité — l'année, en général, parce que c'est ainsi qu'on raisonne
sur une saison — et se répartit sur les périodes.

Trois choix, pris pour éviter des pièges :

- Un **genre de besoin distinct**, pas un montant négatif sur un besoin ordinaire. Le négatif
  traverserait mal l'ordre de financement et le rattrapage, et rendrait tous les calculs ambigus.
- Le versement **apporte des fonds au lieu d'en demander** : `fundByPriority` écrête à zéro et ne
  saurait pas traiter une demande négative, donc les versements sont réglés à part et leur total
  s'ajoute à ce que les autres besoins se partagent. D'où leur priorité par défaut à `0`.
- Une réserve qui s'épuise **se propose, elle ne se corrige pas** : le budget compte la part
  déclarée à chaque période, quel que soit le solde de la tirelire (D29) ; le solde prévu de la
  tirelire dit au suivi la date où elle ne la portera plus — un manque (D88) —, et l'application
  propose d'ajuster le versement (D96). Réduire le train de vie ou puiser ailleurs reste une
  décision du foyer, pas de l'application. Amendé le 23 décembre 2026 (#665) : une réserve que son
  revenu prévu ramène à zéro ou au-dessus ne s'épuise pas, elle avance ce qu'elle attend ; elle est
  **en attente**, et le suivi le dit par un seul point, sans proposition (D96, « La réserve en attente »).

Le reste vient sans travail : le virement depuis un livret se propose au suivi par l'écart de
placement (D20, D38), et le Bilan sait comparer une dotation à la réalité observée, donc le
calibrage annuel du versement se lit là où se lit déjà celui des provisions.

Les **intérêts d'un compte d'épargne ne relèvent pas de ce mécanisme**, malgré la ressemblance : ils
restent sur le compte au lieu d'alimenter le budget, et un livret ne s'épuise pas — l'avertissement
d'épuisement n'aurait aucun sens. Ce sont des opérations qu'on affecte à leur arrivée, et qu'on peut
anticiper, si on y tient, par un flux de revenu annuel `variable` sur le compte d'épargne.

Amendé le 22 décembre 2026 (#585) : le revenu qui alimente la réserve ne compte pas en plus dans le
budget ; la règle est à D96, « Ce qu'un flux ventile sur une tirelire ».

Amendé le 23 décembre 2026 (#587) : pour un revenu dont le rythme se compte en mois ou en années et
saute des mois — une prime, un treizième mois —, ce montage se fait d'une question, « Le répartir sur
l'année », là où le revenu se déclare et sur sa ligne :

- **Ce qui se crée** : une tirelire au nom du revenu, ouverte à zéro au début de la période en cours,
  sans placement, qui garde son reliquat ; un seul besoin, un versement, de priorité `0` ; et l'action
  du revenu, qui envoie tout son montant à cette tirelire, sans toucher à sa catégorie ni à son
  verrouillage. Le versement a pour montant ce que le revenu apporte en un cycle, pour rythme ce cycle
  en mois — douze pour un rythme annuel ou une liste de mois, l'intervalle sinon (D47) — et pour ancrage
  la date du revenu.
- **Quand le versement commence** : à la période en cours, ou plus tard si la première occurrence tombe
  plus loin qu'un cycle, pour que les périodes qui versent jusqu'à elle, la sienne comprise, ne dépassent
  pas un cycle. La réserve verserait sinon une part de trop.
- **La réserve suit le revenu** : changer le montant, la date, le rythme ou les mois du revenu change le
  versement de même, tant que ce versement est celui que le revenu donnait ; corrigé à part, il ne bouge
  plus. Sans période finie déjà versée, il se corrige sur place, son début compris ; sinon, un montant
  ou un rythme nouveau vaut à partir de la période suivante (D50, D51), et les soldes passés ne changent
  pas. Renommer le revenu ne renomme pas la réserve.
- **Ne plus répartir** : décocher la case, supprimer le revenu, en faire une charge fixe ou lui donner un
  rythme qui ne saute plus de mois arrête la répartition, et le revenu n'envoie plus rien à la réserve.
  Elle se retire si elle n'a jamais servi — ni opération, ni montant déjà de côté, ni période finie
  versée ; sinon son versement se clôt à la fin de la période en cours, et la tirelire reste avec son
  solde (D56).
- **Recocher dans la même période** reprend cette réserve, sans en créer une seconde : son versement perd
  cette fin, le revenu y va de nouveau, et ce qui a changé du revenu entre-temps suit la règle ci-dessus.
  Elle se reconnaît sans rien ajouter au format : une tirelire au nom du revenu, dont le seul besoin
  encore en vigueur est un versement clos à la fin de la période en cours, et vers laquelle aucun flux
  n'envoie plus rien ; s'il y en a plusieurs, celle dont le versement a commencé le plus tard. Non
  reconnue, ou à une période suivante, une réserve neuve se crée.

Amendé le 23 décembre 2026 (#626) : un **revenu saisonnier** — une location d'été — se déclare par son total de
l'année et ses mois, sans date ni montant de chaque versement.

- **Rien de neuf ne s'enregistre** : c'est un revenu à montant variable (D12), mensuel avec une liste de mois
  (D47) et réparti, toujours. Son montant est celui d'un mois, le total divisé par le nombre de mois, au
  centime ; le total se recalcule (D89), et c'est lui que le formulaire et la ligne disent. Il ne devient pas
  un autre revenu après coup : on le retire et on déclare à nouveau.
- **Le budget** en compte un douzième dès la période de la déclaration, avant même la première saison.
- **Ce qui s'attend** n'est pas un encaissement : le total se partage à parts égales entre les mois, chacune
  comptée au dernier jour du sien, la date la plus prudente. Ce qui est reçu couvre les parts les plus
  anciennes (D12). Seuls comptent les mois à partir de celui de la période où la réserve s'ouvre, dans la
  validité du revenu.
- **La saison** commence après la plus longue suite de mois non cochés, à égalité au plus tôt dans l'année
  civile. À partir de son premier jour, sur un compte suivi, le Bilan dit le nombre de versements, le reçu, le
  déclaré et le reste attendu, jusqu'à la saison suivante ; le déclaré est ce que le versement en vigueur à son
  dernier jour demande pour l'année. S'il a manqué de l'argent, une seule proposition ramène le total (D96).

Amendé le 23 décembre 2026 (#677) : **arrêter le versement** d'une réserve (D51) arrête aussi la répartition de
ses revenus, quand aucun autre versement de la réserve ne continue après la période en cours. Un revenu réparti
revient au budget, entier, à partir de la période suivante, comme par « Ne plus répartir » ; un revenu saisonnier,
qui ne se dérépartit pas, s'arrête à la même date que le versement. L'application le dit avant de l'écrire ; la
réserve garde son passé et son solde.

Amendé le 23 décembre 2026 (#682) : dans ce cas, le revenu réparti qui a déjà envoyé une occurrence à la réserve se
corrige comme D51 le dit : l'ancienne version y va encore jusqu'à la fin de la période en cours, la nouvelle n'y va
plus. **Arrêter le revenu lui-même** (D51) arrête aussi sa réserve, comme « Ne plus répartir » : elle se retire si
elle n'a jamais servi et si aucune occurrence d'une période close n'y est allée ; sinon son versement se clôt le même
jour, ou à sa propre fin si elle vient avant, et la tirelire reste avec son solde. Le revenu garde alors sa
destination : ce qui arrive jusqu'à sa fin va encore à la réserve. Aucune période close ne change. Quand la réserve se
retire, la période en cours se compte comme si le revenu n'avait pas été réparti, et l'application le dit avant de
l'écrire.

Amendé le 23 décembre 2026 (#715) : **répartir un revenu déjà encaissé** ne retire rien du budget. Quand une occurrence
de la période en cours, ou de la suivante, est déjà reprise — réalisée, corrigée ou masquée — par une opération qui ne
met rien dans la réserve, elle compte directement dans sa période, comme avant, et la répartition commence à la période
qui suit la sienne : la réserve s'y ouvre, et le versement y commence, ou plus tard selon « Quand le versement
commence ». Il n'y a qu'un flux : la réserve n'est pas encore ouverte à la date de cette occurrence (D96). « Recocher
dans la même période » suit la même règle ; la réserve étant déjà ouverte, le revenu se corrige alors comme D51 le dit,
sans seconde réserve : l'ancienne version garde ses occurrences directes, la nouvelle va à la réserve. Un revenu
saisonnier n'attend aucune occurrence : il se répartit dès la période en cours. Une version du revenu qui s'ouvre plus
tard (D51), saisonnière ou non, ne se répartit pas avant la période où elle s'ouvre : les occurrences d'avant sont à
l'ancienne version, et comptent directement, déjà reprises ou non.

**Ancrage des rythmes non mensuels.** Le quantième affiché sur une ligne suffisait tant que tout
était mensuel ; il ne dit pas dans quel mois tombe un revenu annuel ni un semestriel. La ligne montre
donc un quantième pour un rythme mensuel, et la date entière sinon — l'ancrage étant la première
occurrence, tout le reste s'en déduit — avec un rappel de la prochaine occurrence, qu'une date
d'ancrage seule ne donne pas.

### D49 · Un renflouement est un symptôme, pas un mouvement à ranger

Ramener de l'argent dans une tirelire est **par définition ce que le plan sert à éviter** : si tout
est correctement provisionné, l'argent n'a pas besoin d'être ramené. Un renflouement dit donc quelque
chose — la dotation était sous-évaluée, ou la dépense n'était pas prévue du tout. Le traiter comme un
simple virement à classer perdrait cette information ; le compter la rend exploitable.

Ce n'est ni un revenu ni un besoin : rien de nouveau côté flux. C'est une **qualification portée par
la ventilation** (`SubOperation.replenishment`), qui distingue deux origines, parce qu'elles ne disent
pas la même chose : `internal`, l'argent était déjà chez nous et change de tirelire — la répartition
était mauvaise, le patrimoine est inchangé ; `external`, un cadeau, un remboursement, une vente — le
foyer a été sauvé du dehors, et le budget permanent ne peut pas compter dessus.

Quand une saisie fait passer de l'argent d'une tirelire à une autre ou au non affecté (« à autre chose »,
D96, #930), la part qui quitte la tirelire porte la même qualification, `internal`, que celle qui arrive :
ni l'une ni l'autre n'est une dépense, un revenu ou une opération à classer.

Deux usages en découlent.

**Le bilan les écarte de ses moyennes.** Sans cela un cadeau de 300 € gonflerait le revenu moyen et
un virement interne compterait deux fois, si bien que le renflouement masquerait le problème qu'il
révèle. Un test compare les moyennes avec et sans : elles doivent être identiques.

**Le bilan s'en sert pour proposer un réajustement.** Ce qu'il a fallu ramener, réparti sur la
fenêtre observée, mesure directement ce qui manquait à la dotation — plus directement qu'aucun autre
signal, puisque c'est le montant que la réalité a réclamé. `reviewReplenishments` le donne, et
l'écran Bilan l'affiche à côté de la dotation actuelle.

**Rien n'est corrigé d'office.** Un renflouement peut être un accident isolé qu'il ne faut surtout
pas inscrire dans le budget permanent ; distinguer l'accident du manque durable demande de savoir ce
qui s'est passé, ce que l'application ignore. Elle compte et propose, le foyer décide — c'est la même
ligne qu'en D06 et D29.

Reste à voir sur des données réelles si la distinction interne/externe mérite des traitements
différents dans le calibrage ; elle est enregistrée dès maintenant pour que l'historique existe le
jour où l'on tranchera.

### D50 · Un besoin a une période de validité

Un flux prévu sait déjà se dater (`activeFrom` / `activeTo`, D23, D24) ; un besoin, non. Or c'est le
besoin qui porte le budget, et un budget change au fil de la vie — c'est exactement ce que D25
constatait en abandonnant l'année budgétaire. Une provision pour charges se réajuste d'un montant à
l'autre au fil des régularisations ; un salaire change ; un enfant commence le piano et une ligne
apparaît en cours d'année ; un crédit se termine et sa ligne disparaît. Une reprise de données sur
plusieurs années en fait apparaître une poignée de versions successives, et il faut savoir les
distinguer.

Modifier le montant en place serait une **réécriture du passé**. D29 rend les dotations calculées et
jamais stockées : `tirelireTimeline` rejoue toutes les périodes depuis l'ouverture de la tirelire, si
bien qu'un montant changé aujourd'hui redoterait janvier de l'an dernier au montant d'aujourd'hui.
Les soldes de tirelires, les écarts de placement et les cibles du Bilan seraient tous recalculés
contre un budget qui n'était pas celui de la période. Une comparaison entre deux périodes n'aurait
plus de sens, ce que D25 demandait précisément d'éviter.

`Need.activeFrom` et `Need.activeTo` s'ajoutent donc, de même sens que sur un flux, bornes incluses.
Changer un budget, c'est **clore l'ancien besoin et en ouvrir un nouveau**, jamais éditer le montant.

Un besoin s'applique à une période s'il est en vigueur **le premier jour** de celle-ci — le jour où
la dotation est acquise (D29). Une seule date, pas un chevauchement au prorata : une dotation est un
tout, et un budget qui changerait en cours de période attend la suivante.

Conséquences dans le cœur : `tirelireTimeline` ne dote que les besoins actifs et ne calcule la
libération que sur eux ; la croisière qui borne la part permanente d'un virement (D21) ne compte que
les actifs ; `recurringPerPeriod` prend une date, sans quoi un budget clos l'an dernier servirait
encore de cible ; `reviewProvisions` restreint les échéances à la fenêtre de validité du besoin.
Aucune migration : un besoin sans dates est en vigueur depuis toujours, ce qui est le cas de tous
ceux déjà écrits.

Ce que cela ne couvre pas encore : l'interface n'expose pas ces dates, et l'assistant crée toujours
des besoins sans bornes. Tant que ce n'est pas fait, seule une reprise de données peut versionner un
budget — ce qui suffit au premier import, pas à l'usage courant.

Amendé le 22 décembre 2026 (#592) : une **dépense unique** — un mariage, des travaux — n'est pas un
genre de besoin de plus (D28). Un besoin à échéance, ou un flux, est « une seule fois » quand sa fin de
validité (`activeTo`) est la date de son ancrage, qui est aussi sa première occurrence (D48). Déclarée,
elle est en vigueur du premier jour de la période de sa déclaration à sa date, et son rythme compte
autant de mois que ce temps compte de périodes budgétaires (D02) : les dotations de ces périodes font
exactement son montant, le reste d'arrondi dans celle de sa date (D29). Son prélèvement attendu est un
flux d'une seule occurrence, qui reconnaît un paiement dans toute la fenêtre de cette occurrence (D12),
après sa fin de validité comprise.

Elle se corrige **sur place**, sans « Réviser » : elle n'a pas de cible par période, mais un seul montant
pour une seule date, et la réviser rouvrirait ce montant entier en plus de ce qui est déjà de côté.
Changer son montant ou sa date refait sa répartition depuis le début de sa validité, qui ne change pas,
et le prélèvement suit tant qu'aucune opération ne l'a repris ; ce qui manque alors de côté se lit au
suivi (D96).

Amendé le 23 décembre 2026 (#591) : un besoin qui vaut déjà un cycle avant sa date se répète, même s'il finit
ce jour-là ; une dépense écrite par un budget JSON avec un rythme plus court que sa validité se lit donc répétée.
Une exception garde uniques les dépenses que l'application déclare quand les périodes commencent le 29, le 30
ou le 31, et que l'une d'elles s'ouvre le dernier jour d'un mois plus court : un cycle qui tombe exactement au
début du besoin ne compte pas quand ce début est le dernier jour d'un mois de moins de 31 jours. Limite : avec
ces mêmes réglages, une version close (D51) qui commence ainsi, au premier jour d'une période, a les champs d'une
dépense unique et se lit « une seule fois » ; aucun solde n'en change.

### D51 · Les dates de validité se voient, et l'exemple les porte

D50 a donné aux besoins une période de validité, et se terminait en constatant ce qui manquait :
« l'interface n'expose pas ces dates », si bien que seule une reprise de données pouvait versionner
un budget. Une décision qui ne se voit pas dans l'interface n'est pas livrée. Cette entrée finit le
travail sur trois plans.

**L'écran Tirelires expose les dates et offre le geste.** Le formulaire d'un besoin porte
« en vigueur à partir du » et « jusqu'au », la description dit la période, et un besoin hors de sa
validité s'affiche en retrait avec une pastille — *clos* ou *à venir* — au lieu de se confondre avec
le budget du jour. Les besoins en vigueur remontent en tête de la tirelire.

Surtout, un bouton **Réviser** fait le geste de D50 en une fois : il clôt le besoin à la fin de la
période en cours, en ouvre une copie au début de la suivante, et ouvre l'éditeur sur celle-ci. La
coupure tombe à la frontière de période parce qu'une dotation est un tout (D29) ; laisser saisir la
date à la main invitait à couper au milieu, ce que le moteur arrondit ensuite sans le dire. Éditer
un montant en place reste possible — c'est le bon geste quand on corrige une faute de frappe — mais
ce n'est plus le geste offert.

**L'écran Flux dit la même chose des siens.** Les deux champs y existaient depuis D23 sans que la
liste montre jamais leur effet : un crédit terminé s'y lisait comme un crédit en cours.

**Le jeu d'exemple porte des changements datés.** Il n'en avait aucun : on ne pouvait donc ni voir
ni tester ce que produit un budget qui change, sinon en fabriquant des données à la main. Il en
porte maintenant six, choisis pour couvrir les quatre formes que prend un changement — une révision
déjà faite, une révision à venir, une ligne qui apparaît, une ligne qui s'arrête :

- *Divers et sorties* passé de 300 à 250 € au 28 août : la version close se lit encore ; elle a doté
  les périodes d'avant et ne dote plus rien depuis (amendé le 27 décembre 2026, #898) ;
- *Alimentation* de 900 à 950 € à partir de la période de novembre ;
- *Cours de piano*, besoin qui apparaît en novembre sur une tirelire qui n'en portait qu'un (D28) ;
- *Salaire* de 3 400 à 3 550 € à la paie de novembre (flux clos, successeur daté) ;
- *Crédit immobilier* dont la dernière échéance tombe le 5 décembre ;
- *Épargne de précaution* qui reprend la mensualité libérée, 300 → 800 €, à partir de janvier.

Tous sont placés **hors de la période en cours** : le plan du 6 septembre reste celui de l'analyse,
au centime près, et les tests qui l'encodent n'ont pas bougé. C'est en avançant de période en
période qu'on les voit prendre effet — ce que l'écran Plan permet déjà (deux périodes en arrière,
trois en avant). `test/exemple-dates.test.ts` fige ce qu'on doit voir à chaque période, et échoue
aussi bien si l'un de ces changements disparaît que s'il déborde sur la période en cours.

**Les propositions de l'assistant prennent une date.** L'exemple étant leur seule source (D43), il
porte deux « Salaire » et deux « Alimentation ». Les flux — revenus et charges fixes — se proposent
avec **toutes leurs versions**, chacune avec ses dates : le salaire qui change se lit comme deux
lignes du même nom, chacune disant sa date de validité, et se retire une ligne à la fois ; un
raccourci apporte le flux avec toutes ses versions, et disparaît dès qu'un flux du même nom existe
(D46). Les besoins se proposent de même avec **toutes leurs versions**, chacune avec ses dates,
sous la tirelire qui les porte : l'alimentation qui change se lit comme deux lignes de cette
tirelire, chacune disant sa date de validité. Ils reprennent aussi le nom du besoin quand il en porte
un, la tirelire ne suffisant plus à les distinguer dès qu'elle en porte deux.

**Un défaut trouvé en chemin, corrigé ici.** `replaceWith`, côté interface, écrivait les tables une
par une et avait **oublié `needs`** ainsi que `periodStartDay`. Charger l'exemple donnait donc des
tirelires sans aucun besoin et un mois calendaire à la place du 28 — le plan s'affichait vide, ce
qui ne se voyait dans aucun test parce que le test du dépôt écrit l'exemple avec sa propre boucle. La fonction parcourt maintenant
`LEDGER_KEYS`, et un test garde cette liste alignée sur le grand livre. Ajouter une table au modèle
ne peut plus laisser une de ces boucles en arrière ; c'est exactement le genre d'écart que le lot 9
(tests d'interface) est censé attraper, et qu'il attrapera mieux.

Amendé le 23 décembre 2026 (#591) : la correction en place reste offerte, mais elle ne réécrit plus le
passé sans le dire. Un besoin a un passé quand il était en vigueur le premier jour d'au moins une
période close que sa tirelire a dotée (D29, D50). Changer son montant, sa mensualité, sa cible, sa date,
son rythme ou son genre demande alors, avant de rien écrire, si le changement vaut à partir de la période
suivante — changer un budget, D50 — ou aussi pour le passé — corriger une erreur. La dépense unique reste
corrigée sur place, sans question (#592). « Réviser » reste. Une nouvelle version, qu'elle vienne de cette
réponse, de « Réviser » ou d'« Adopter », garde la fin de validité du besoin ; un besoin qui finit avant la
période suivante ne se révise pas une seconde fois ; et la version close à la date de son échéance ne se lit
pas « une seule fois », sauf la limite que dit D50.

Amendé le 23 décembre 2026 (#677) : un besoin ajouté à une tirelire qui a un passé — le premier jour d'au
moins une période close tombe à sa date d'ouverture ou après — commence à la période en cours, et ne dote pas
les périodes closes ; le panneau « Ajouter un besoin » le propose ainsi, et dit, quand le début saisi ou vidé
les ferait doter, qu'il comptera dans des périodes passées. Retirer un besoin qui a un passé, c'est l'arrêter à
la fin de la période en cours ou le supprimer avec son passé, et l'application le demande avant de rien écrire,
avec le solde de la tirelire avant et après. Arrêter le dernier besoin d'une tirelire la garde, et clôt avec lui
ses prélèvements attendus.

Amendé le 23 décembre 2026 (#676) : la règle de #591 vaut aussi pour un revenu ou une charge fixe. Il se corrige sur
place, et a un passé quand au moins une de ses occurrences, dans sa validité, tombe dans une période close. Quand la
correction change ce passé, selon la mesure que dit l'amendement de #721, l'application demande, avant de rien écrire,
si elle vaut à partir de la période suivante ou aussi pour le passé. La première réponse clôt le flux la veille et en
ouvre un autre, qui garde tout le reste, fin de validité comprise ; un flux qui finit avant la période suivante n'offre
que la seconde. Un revenu saisonnier (#626), un flux qui n'arrive qu'une fois (#592), les seules dates de validité et un
virement qui le reste (D60) ne la posent pas.

Amendé le 23 décembre 2026 (#682) : supprimer un revenu ou une charge fixe qui a un passé, c'est l'arrêter à la fin de
la période en cours ou le supprimer avec son passé, et l'application le demande avant de rien écrire, comme pour un
besoin, avec le nombre de ses occurrences tombées dans une période close et leur montant prévu. Un flux qui finit avant
la période suivante, ou qui n'arrive qu'une fois, ne peut que se supprimer.

Amendé le 23 décembre 2026 (#715) : retirer un versement (D48) pose la question de #677 même s'il n'a pas de passé, quand
ce retrait rendrait au budget au moins une occurrence d'une période close allée à sa réserve. La question nomme alors les
revenus concernés, et dit le nombre de ces occurrences et leur montant prévu. L'arrêter avant qu'il ait commencé le
retire : un besoin ne se clôt pas avant son début (D50).

Amendé le 23 décembre 2026 (#684) : la même question se pose quand c'est la tirelire par défaut de la catégorie d'un flux
qui change, comme D32 le dit.

Amendé le 23 décembre 2026 (#721) : une seule mesure dit si un geste change le passé d'un flux. Il le change quand, pour au
moins une occurrence d'une période close, dans la validité du flux, il change ce qu'elle compte directement au budget ou
ce qu'elle apporte ou prend à une tirelire (D96), ou, si elle compte ainsi, sa date ou son compte ; ou quand il ajoute ou
retire une telle occurrence, que des opérations l'aient reprise ou non. L'occurrence d'un virement ne compte pas (D60).
La question de la correction se pose sur cette mesure pour un revenu, une charge fixe ou une échéance, réparti ou payé
par une tirelire compris. Supprimer une échéance qui a un passé pose la question de #682. Trois autres gestes, qui n'ont
pas de version à ouvrir, demandent sur la même mesure si l'on accepte de changer aussi le passé, ou l'on annule : ne plus
attendre le prélèvement d'une échéance ; changer la date du solde initial d'une tirelire, dans la question du report
(#677) ; supprimer une tirelire. Pour les deux derniers, la question nomme les flux, avec le nombre de leurs occurrences
touchées et leur montant prévu ; retirer le dernier besoin d'une tirelire, qui l'emporte, les nomme aussi, et pose la
question de #677 pour eux même si ce besoin n'a pas de passé.

Amendé le 24 décembre 2026 (#680) : la question d'un changement de report offre, comme celle d'un besoin, « à partir
de la période suivante » (D29). Quand le même enregistrement change aussi le passé de flux par la date du solde
initial, elle ne l'offre pas, et dit que le report peut se dater en l'enregistrant seul.

Amendé le 24 décembre 2026 (#575) : la correction d'un flux, ou son arrêt, se propose aussi d'elle-même, d'après sa
dernière occurrence, à partir de la période suivante (D96).

### D52 · Une période à venir se lit en solde prévu

Précise D20 et D29 ; son calcul est celui de D88. Le plan a deux dates : `asOf`, la période qu'on
regarde, et `today`, la date jusqu'à laquelle les soldes bancaires sont connus (par défaut `asOf` ;
l'interface y passe sa **date de lecture**).

Le budget de la période dit ce que chaque tirelire demande — sa dotation (D29) — et ce qu'il faut
virer pour elle : cette dotation, répartie comme son placement la veut (`periodDemand`). Seule la
répartition lit le solde de la tirelire — une part fixe du placement est un plafond de position —,
jamais une position de compte ni un virement (D29, D38) ; elle change l'endroit où dort la dotation,
jamais son montant (D96).

Ce qui se lit sur le réel ou à une date est au suivi (D96). Jusqu'à `today`, les écarts de placement
se lisent sur le réel : si un virement des mois passés n'a pas été fait, l'argent est encore sur le
compte principal et le suivi propose de le virer — c'est la raison d'être du « complément
exceptionnel » de D21. Au-delà, le suivi montre le **solde prévu** des comptes et des tirelires
(D88) : le réel à la date de lecture, plus les opérations saisies à une date future et les
opérations prévues qui comptent jusque-là, chacune affichée avec son origine. Il ne suppose rien
(principe 1.3) : une opération prévue se calcule depuis un flux enregistré et se montre comme prévue
(D88).

Invariant tenu par les tests : pour chaque période, ce que le budget vire vers un compte d'accueil
vaut exactement ce que les tirelires placées là demandent pour cette période. Ce qui se lit sur le
réel — le non affecté à rapatrier d'un compte d'accueil, le complément exceptionnel — n'y entre pas :
le suivi le propose comme un virement à part (D96). Sans lui, le bloc « Virements à faire » recalculerait
l'écart depuis la position réelle du jour pendant que le bloc « Tirelires » simulerait période par
période, et les deux se contrediraient dès la période suivante (sur l'exemple : 700 € demandés contre
1 400 € virés en octobre). Aucun virement n'est tenu pour exécuté sans le dire : un virement permanent
enregistré compte à sa date parce que son flux le prévoit, se montre comme une opération prévue, et,
sur un compte suivi, cesse de compter s'il n'arrive pas dans sa fenêtre, une fois que le relevé importé
va au-delà (D12, D88).

La question « ce virement a-t-il eu lieu ? » se lit sur les opérations : une opération prévue est
rapprochée par l'opération bancaire qui la réalise, attendue dans sa fenêtre, ou attendue non reçue
(D12), et le suivi la montre. Sans suivi des opérations (U1), rien ne se confronte : les
opérations prévues comptent à leur date, et rien n'est dit manquant. Commencer à importer n'ajoute
que ces lectures du réel ; ni les besoins, ni les virements permanents proposés ne changent.

Côté interface, les deux dates cessent d'être la même variable. `app.asOf` est la date de lecture :
elle appartient à toute l'application, l'en-tête la montre, et c'est elle qui dit jusqu'où les
soldes sont connus. La période regardée n'est plus qu'un curseur de l'écran Plan : la parcourir ne
déplace plus la date de lecture de tous les écrans — ce qui, depuis que `main` prévient quand on ne
lit pas au jour même, affichait « lecture à une autre date » au moindre clic sur une période — et la
période où l'on lit s'affiche à la date de lecture plutôt qu'à son premier jour. Le jeu d'exemple,
daté de septembre 2026, se lit donc à sa date : ses périodes suivantes restent des périodes à venir
quelle que soit la date du jour.

Ce qui se lit sur le réel — non affecté du compte principal, soldes à régler des comptes tiers,
surplus des comptes d'accueil — se lit au suivi, à la date de lecture. Pour une période à venir,
c'est le solde prévu qui parle : un solde prévu négatif est un **manque** (D88), sur un compte comme
sur une tirelire.

Amendé le 20 décembre 2026 (#535) : un virement ou un écart tiré du réel — complément exceptionnel,
non affecté à rapatrier, tirelires non couvertes par le solde, écart entre deux comptes — ne se
propose qu'entre des comptes au solde connu : un solde initial saisi, 0 compris, ou une opération
importée sur le compte. Un compte au solde inconnu se dit tel, sans montant ni non affecté ni manque,
avec la proposition de saisir son solde à une date ou d'importer ses opérations ; un solde inconnu du
compte principal fait taire aussi ce qui part de lui. Ce que le budget vire vers un compte — l'ordre
permanent et la part permanente qui reste à virer — ne change pas, et le total net à sortir du compte
principal la compte, en nommant les comptes au solde inconnu qu'il laisse de côté.

Amendé le 23 décembre 2026 (#588) : l'invariant ci-dessus compte aussi la **part des charges** du compte (D60) :
pour chaque période, ce que le budget vire vers un compte d'accueil vaut exactement ce que demandent les
tirelires placées là, plus cette part. Ce qui en reste à virer se lit à part, et compte dans le total net
à sortir du compte principal : dans une période à venir, toute la part ; dans celle où l'on lit, la part
moins ce que les virements du compte principal vers ce compte y ont déjà apporté sans tirelire, jamais
moins de zéro. Un virement y compte dans la période de l'occurrence qu'il rapproche, sinon dans celle de
sa date, et une seule fois quand ses deux côtés sont importés. Ce reste se lit de même sur un solde
inconnu, et un petit reste est « à surveiller » au même seuil qu'un écart de placement (D20).

Rien ne se vire deux fois, ni ne se rapatrie à tort. Là où le suivi lit le non affecté d'un compte pour
un virement, « à rapatrier » ne compte que ce qui dépasse l'argent qui attend les charges du compte :
pour chaque charge comptée, la part directe d'une occurrence ou son équivalent mensuel, le plus grand des
deux, et douze équivalents mensuels pour un rythme de certains mois. « Tirelires non couvertes par le
solde » ne compte que ce qui manque encore une fois ajouté ce qui reste à virer pour les charges.

Amendé le 23 décembre 2026 (#589) : ces deux lectures valent pour **tout compte vivant** autre que le
compte principal, quel que soit son genre (D45), qui ne suit pas de solde à régler (D04) et dont le solde
est connu. L'argent qui attend les charges du compte s'y retient de même. « À rapatrier » ne compte pas
non plus :

- la part directe (D96) de chaque occurrence passée d'une charge fixe du compte qui compte au solde prévu à
  la date de lecture (D88) : une charge échue que l'application n'a pas vue payer compte comme payée. Une
  occurrence « attendue, non reçue » ne retient rien, un revenu non vu n'ajoute rien, et cette retenue ne
  fait jamais naître de manque au solde ;
- la part directe de la première occurrence, tant qu'elle est à venir, d'une charge que la part des charges
  ne compte pas : elle n'a pas encore commencé, ou n'arrive qu'une fois (D50).

Un relevé en retard ne fait pas d'alerte : un virement que montre le relevé d'un autre compte, sans
opération de ce côté-ci, et daté après la dernière opération importée du compte, compte dans ces deux
lectures comme arrivé, ou comme parti. Le solde du compte, lui, ne change pas (#533). Un compte à qui il
manque de l'argent sans qu'il héberge de composante de tirelire se dit au solde négatif, à couvrir depuis
le compte principal ; un montant sous le seuil des virements est « à surveiller » (D20). Sans aucune
tirelire ni aucun revenu ou charge fixe déclaré, rien ne se propose : un import seul ne fait naître aucun
virement à faire (U5).

Amendé le 23 décembre 2026 (#701) : l'invariant ci-dessus vaut aussi pour un compte tiers, qui est un compte
d'accueil pour les tirelires placées là (D04).

Amendé le 23 décembre 2026 (#586) : la répartition de la demande lit un solde de tirelire négatif comme zéro, et
ce qu'un versement reprend se limite à ce que la tirelire contient (D38).

Amendé le 23 décembre 2026 (#590) : dans la période où l'on lit, les écarts de placement d'une tirelire qui a un
paiement à venir ne se lisent plus sur le seul réel : ils comptent ce paiement comme fait (D20). Pour une période
à venir, ce que le budget demande et vire ne change pas.

Amendé le 25 décembre 2026 (#12) : vers un compte clos, les deux côtés de l'invariant sont nuls, et rien de ce qui
se lit sur le réel ne s'y propose à virer (D56).

Amendé le 25 décembre 2026 (#845) : un virement ou un retour dont la répartition attend (D21) n'est ni à rapatrier, ni à
virer deux fois. « Virements à faire ce mois-ci » et le total net à sortir se lisent comme si elle était validée telle que
proposée, et le compte dit qu'elle attend. Ce qu'elle laisse sans part reste à rapatrier, comme ci-dessus. Aucun solde,
aucun non affecté ni aucune autre lecture ne la suppose, et rien ne s'écrit ; « Laisser non affecté » choisi, elle
n'attend plus.

### D53 · Une échéance montre sa provision, et l'exemple garde ses besoins

Reprise du signalement « le jeu d'exemple ne contient aucun besoin ». Le défaut
principal n'existe plus : depuis D50 et D51, chaque tirelire de `example.ts` porte au moins un besoin, et la marge du
plan de la période en cours est positive, mais inférieure à ce qu'il demande (`exemple-complet.test.ts`).
Rien n'était à corriger de ce côté. Restaient les deux points que le même signalement soulevait
en second, et qui tenaient toujours.

**La garde manquait.** Aucun test ne disait que l'exemple doit *démontrer* l'application ; ceux qui
existent vérifient le moteur, ligne par ligne et chiffre par chiffre, et passeraient tous si les
besoins disparaissaient à nouveau. `test/exemple-complet.test.ts` fige donc les propriétés que
l'exemple doit garder quoi qu'on retouche à ses montants : une tirelire ne reste pas muette, le plan
de la période en cours a des lignes et un total réservé non nul, les trois genres de besoin sont
représentés dont deux échéances, aucune tirelire en déficit n'est laissée sans proposition de
rattrapage, au-delà du seuil de D96 (amendé le 4 décembre 2026, #478), sauf une tirelire « remise à
zéro », dont la fin de la période efface le déficit (D05, D96 ; ajouté le 22 décembre 2026, #666), et la
marge reste inférieure au demandé — au-delà, l'ordre de financement de D06 ne se voit plus.

**Le rattachement ne se voyait pas.** Une échéance a deux faces : le besoin qui la provisionne, sur
une tirelire, et le flux qui la paie le jour venu, sur un compte. Le modèle les relie depuis
toujours (~~`PlannedFlow.tirelireId`~~ — amendé le 7 octobre 2026 : la tirelire de son action,
D24), mais l'écran Flux taisait la tirelire et l'écran Tirelires ignorait le flux, si bien qu'une
échéance sans provision se lisait comme une échéance provisionnée.
`needForDueDateFlow` et `dueDateFlowForNeed` font les deux lectures dans le cœur — par la tirelire,
sans identifiant supplémentaire, en retenant la version en vigueur à la date lue puisqu'une tirelire
porte plusieurs besoins (D28) et plusieurs versions du même (D50). Les deux écrans les affichent, et
disent aussi le manque : « aucune tirelire ne la provisionne », « aucun flux ne paie cette
échéance ».

Amendé le 23 décembre 2026 (#682) : une charge fixe à qui l'on donne une tirelire (« Tirelires proposées »), ou une
échéance qui n'en avait pas, en devient l'échéance à partir de la période en cours, où le besoin commence à doter
(D50), et reste avant ce qu'elle était : le flux se clôt la veille et un autre lui succède (D51). Il se modifie sur
place quand rien ne changerait à ce qu'une période close compte directement, ni à ce qu'une tirelire y paie (D96).
L'application le dit avant et après le geste.

Amendé le 27 décembre 2026 (#898) : l'exemple garde aussi un passé importé et un mois en cours. Le relevé du
compte principal y couvre sept périodes closes, du 28 janvier au 27 août 2026, où chaque occurrence d'un flux est
rapprochée, chaque opération classée ou verrouillée ; puis le début de la période en cours, dont deux à quatre
dépenses courantes restent à traiter. Les opérations saisies des comptes tiers y restent. Les comptes ont, au
27 août, les soldes de l'analyse.

Amendé le 27 décembre 2026 (#899) : la liste gardée s'étend aux **opérations** et aux **genres d'alerte**.
`test/exemple-complet.test.ts` nomme chaque capacité que l'exemple montre — des automatismes, des
sous-catégories, une dépense ventilée, la catégorie donnée par la banque, une tirelire sur deux comptes, des
virements dont les deux côtés sont enregistrés, une opération prévue à confirmer et la correction de flux qui en
naît, des opérations prévues en attente, une série que le budget ne connaît pas, de quoi lire un Bilan — : la
retirer de l'exemple y fait rougir un test dont le titre la nomme. Le même fichier déclare chaque genre d'alerte
(`ALERT_CODES`), montré par l'exemple ou absent avec sa raison ; un genre nouveau oblige donc à choisir. De
trois à cinq opérations restent à traiter, dont le loyer du mois. Les 500 € d'« Épargne de précaution » que
garde le compte principal font qu'au 27 août il a 500 € de plus que dans l'analyse, et le « Livret A » 500 € de
moins ; le budget est le même.

Au passage, trois restes du renommage de D42 (« l'tirelire ») dans deux libellés d'interface et un
titre de test.
### D54 · Un nombre garde sa police, pas son insécabilité

La classe `.num` de l'interface faisait deux choses à la fois : donner aux chiffres la police à
chasse fixe et les tabular figures, et **interdire le retour à la ligne**. Le second rôle était
inutile et nuisible.

Inutile, parce qu'un montant est déjà insécable par sa seule écriture : `formatCents` sépare les
milliers par une espace fine insécable (U+202F) et pose une espace insécable (U+00A0) devant le
symbole. « 1 200,00 € » ne se coupe jamais tout seul, `white-space` ou non.

Nuisible, parce que `.num` n'habille pas que des montants isolés. Elle habille aussi des lignes
composées — « retenu 900,00 € · croisière 100,00 € · demandé 150,00 € » — que `.row .label .sub`
passe en `display: block` ; des libellés de virement (« TIRELIRE COMPTE DE MARIE ») ; des
identifiants d'appareil. Chacun devenait une boîte insécable plus large que l'écran. Le débordement
d'une boîte en `overflow: visible` remonte jusqu'à la zone défilable du document : sur un écran de
375 px, l'écran Plan de l'exemple mesurait 462 px. La barre d'onglets, en `position: fixed`, prend
sur mobile la largeur du bloc conteneur ainsi élargi ; ses cinq onglets s'étalaient sur 462 px et le
cinquième, « Plus », sortait de la fenêtre — toute la Configuration hors d'atteinte du doigt.

Désormais : `.num` ne porte que la police et les chiffres alignés, plus `overflow-wrap: anywhere`
pour qu'un identifiant sans espace se coupe au lieu de dépasser. Ce dernier point fait aussi tomber
la largeur minimale d'une colonne de nombres à un caractère : elle se laisse comprimer au lieu de
pousser la page.

Deux règles de ligne complètent l'affaire. `.row .label` reçoit la même coupure — sans elle, un mot
un peu long (« foncière ») dépassait de sa boîte comprimée et se superposait au montant voisin. Et
sa base flex passe de 0 à 50 % : avec une base nulle, un nombre composé (« 100,00 € + 50,00 € ce
mois ») prenait toute la largeur disponible et laissait littéralement 0 px au libellé.

Le tableau (`td.n`, `th.n`) garde son `white-space: nowrap` : il vit dans `.tbl`, qui défile
horizontalement pour lui seul et ne déborde donc sur personne.

**Garde** : `apps/web/test/mise-en-page.test.ts` construit le site, le sert, charge l'exemple dans
un vrai navigateur à 320 et 375 px et vérifie que `scrollWidth` ne dépasse pas `clientWidth`,
qu'aucun libellé ne recouvre le montant de sa ligne, et qu'aucun onglet ne sort de la fenêtre.
Le harnais est `puppeteer-core` sur un Chrome déjà installé plutôt que Playwright, qui télécharge
son propre navigateur : il n'y en avait pas moyen dans la session où le défaut a été corrigé. Le
test s'abstient faute de navigateur, sauf si `TIRELIRE_NAV_STRICT` est posé — ce que fait la CI,
pour qu'une garde muette ne passe pas pour une garde verte.

### D55 · Des seuils tactiles mesurés, pas relus

Un audit d'ergonomie relit des feuilles de style et donne un avis. Ces cinq-là se mesurent, donc
elles deviennent des gardes plutôt que des avis, dans le harnais posé par D54.

**Les seuils.** Une cible tactile fait au moins 44 px de côté — Material en demande 48, Apple 44 ;
on prend le moins-disant pour ne pas gonfler des listes déjà denses. Un bouton destructif se tient à
12 px au moins de son voisin : le pouce qui rate « Modifier » ne doit pas supprimer. Aucun texte ne
descend sous 12 px. Aucun texte courant ne descend sous 4,5:1 de contraste sur son fond effectif,
3:1 pour le grand texte, comme le prévoit le critère AA de WCAG 2.1. Et un champ qu'on vient
d'atteindre ne se retrouve pas sous une barre fixe : la garde le met au point, l'amène à l'écran
comme le navigateur le ferait, puis demande à `elementFromPoint` ce qui occupe son centre.

**Ce que les gardes ont trouvé.** Tous les boutons de liste faisaient 27 px de haut, le « × » de
suppression 33 px de large, le chevron de retour 15 px. Le gris des sous-titres — celui qui porte
« retenu · croisière · demandé », les dates, les libellés de compte — donnait 3,93:1 sur blanc. Les
pastilles, les onglets et les en-têtes de tableau étaient en 11 px. Les pastilles « rattrapage » et
« en avance » tombaient à 4,01:1 et 4,42:1 sur leur propre fond. Et deux champs du formulaire de
tirelire, sur un écran réduit à 380 px de haut comme le fait un clavier logiciel, restaient sous la
barre d'onglets après mise au point.

**Ce qui change.** `--muted` passe à `#5f6b65` (5,6:1), `--warn` à `#9e4722`, `--good` à `#2c7549`.
`.btn` reçoit 44 px de côté minimum, `.btn.small` le garde en restant plus étroit et plus petit de
texte. Les pastilles, onglets et en-têtes passent en 12 px. Les groupes de boutons de fin de ligne
prennent la classe `.actions`, dont l'écart passe de 8 à 12 px. `html` reçoit un
`scroll-padding` haut et bas, pour que tout défilement programmé — mise au point d'un champ,
ouverture d'un panneau d'édition — dépose sa cible entre les deux barres et non dessous ; le bas de
page leur réserve 76 px au lieu de 64.

**Ce que ces gardes ne mesurent pas**, faute de pouvoir le faire dans un navigateur de bureau : les
marges du bord à bord Android, le vrai clavier logiciel, le rendu des polices système, le sélecteur
de fichier. Cela reste à vérifier sur l'appareil.

La plomberie commune — trouver un navigateur, construire et servir le site, ouvrir l'exemple — passe
dans `apps/web/test/harnais.ts`, dont la garde de D54 se sert désormais aussi.

### D56 · Un écran de cartes se filtre par état

Trois écrans de Configuration listent des cartes : Comptes, Tirelires, Flux prévus. Depuis D50 et
D51, ces listes portent des lignes qui ne concernent pas le jour même — la version close d'un budget
révisé, son successeur daté, un crédit qui s'arrête en décembre, un besoin qui apparaît en novembre.
Elles se lisent en retrait, avec une pastille, mais elles occupent la place, et sur un téléphone la
place est ce qui manque : neuf tirelires portant chacune deux ou trois besoins font défiler
longtemps pour retrouver le budget d'aujourd'hui. Une liste qui grandit avec l'histoire du foyer ne
peut pas rester une liste qu'on parcourt en entier.

**L'état se calcule une fois, dans le cœur.** `activeAt` répondait par oui ou par non, ce qui suffit
au plan mais pas à l'affichage : « non » recouvre deux situations opposées, ce qui est fini et ce qui
n'a pas commencé. `validityState` rend donc `closed`, `active` ou `upcoming`, et `activeAt` s'écrit
sur elle. `stateShown` et `countStates` complètent le nécessaire du filtre. La pastille de D51
n'est plus un second calcul de dates dans l'interface : elle nomme l'état que le cœur a donné.

**Les comptes reçoivent les deux mêmes dates que les flux et les besoins.** Sans elles, le filtre
n'aurait rien à lire sur cet écran, et l'issue demandait les trois. Elles répondent surtout à un
geste réel que le modèle ne savait pas rendre : fermer un livret. La seule manière de le faire
sortir des listes était de le supprimer, ce qui emporte aussi son passé — or ses opérations tiennent
les soldes et les bilans des périodes où il vivait. Clore n'est pas supprimer : un compte clos garde
tout, il quitte seulement les listes et les menus du jour. `activeFrom` / `activeTo` ne se
confondent pas avec `openingDate`, qui date le solde initial : on commence souvent à suivre un
compte ouvert depuis dix ans.

**Une tirelire n'a pas de dates ; son état se lit sur ses besoins** (`tirelireValidityState`) : en
vigueur dès qu'un seul l'est, à venir si tous attendent, close si tous sont finis. Deux réserves,
qui toutes deux protègent contre l'oubli d'argent. Une tirelire au solde non nul reste en vigueur
quels que soient ses besoins — le dernier besoin s'éteint souvent avant que le pot soit vidé, et la
ranger dans les closes ferait disparaître de l'écran de l'argent qui existe. Une tirelire sans aucun
besoin reste en vigueur aussi : elle ne demande rien au plan, l'écran le dit déjà, mais rien ne
permet de la dire terminée.

**Un interrupteur par état, pas un choix unique, et le fini part rangé.** La lecture courante
demande deux états sur trois — ce qui vit et ce qui vient — qu'un choix exclusif aurait obligé à
atteindre par un « tout » ramenant aussi le passé. Chaque état a donc son bouton, indépendant des
autres : `active` et `upcoming` allumés au départ, `closed` éteint.

Masquer par défaut demandait de lever l'objection qui avait d'abord fait choisir « tout » : un écran
qui cache sans le dire se lit comme un écran cassé, et D51 venait justement de rendre lisible la
version close d'un budget révisé. La forme retenue y répond mieux qu'un défaut prudent — le bouton
d'un état masqué **reste affiché, éteint, avec son compte**. « Clos 1 » se voit, dit qu'une ligne est
rangée, et se rallume d'un doigt ; un menu déroulant sur « Tout » ne montrait rien de tel. La barre
apparaît donc dès qu'elle sert : plusieurs états représentés, ou un état représenté qui est masqué.
Sur un budget qui n'a rien de clos ni d'à venir, elle n'occupe aucune hauteur. Un état sans aucune
ligne n'a pas de bouton, et quand tout se trouve masqué la liste le dit et compte ce qu'elle range.

Les interrupteurs sont **propres à chaque écran** : ni réglage partagé, ni mémoire d'une visite à
l'autre. Comptes, Tirelires et Flux ne se lisent pas dans le même but, et un réglage global aurait
imposé à l'un ce que l'autre venait de demander.

Sur l'écran Tirelires, le filtre agit aux deux niveaux : une tirelire est retenue si son propre état
est allumé **ou** si l'un de ses besoins l'est, et seuls les besoins allumés s'affichent. Sans la
seconde branche, allumer « Clos » ne montrerait rien — le budget clos d'hier vit sur une tirelire
bien en vigueur. Quand le filtre vide une carte de ses besoins, la ligne le dit et compte ceux qu'il
range.

**Ce que la clôture d'un compte fait.** Amendé le 25 décembre 2026 (#12). « Clos » : un compte vivant, autre
que le compte principal, dont la date de clôture est avant la date à laquelle se lit le plan de la période
(D52) ; le jour de la clôture, il est encore ouvert. Plus aucun virement ne se demande vers ou depuis lui ;
ce qui le désigne encore se signale, sans rien corriger d'office ni bloquer (D20), et ce qu'il porte reste où
il est jusqu'à ce que l'utilisateur dise où il est allé.

- **Le budget n'y demande rien**, comme vers un compte retiré : ni ordre permanent, ni part des charges. Une
  part de placement qui le vise ne place rien, et le reste du placement se lit comme si elle n'y était pas
  (D38). Les dotations, les charges fixes, leurs totaux et la marge ne changent pas. Un ordre permanent
  enregistré vers lui se dit plus demandé, à tout montant (D60).
- **Le Plan nomme chaque ligne qui le désigne encore**, avec de quoi la corriger : une tirelire placée là,
  même en partie, sauf une tirelire close ; un flux en vigueur ou à venir dont il est le compte ou la
  contrepartie, sauf l'ordre déjà dit plus demandé. La carte du compte, à l'écran Comptes, nomme les mêmes
  lignes et l'ordre. Le placement, le flux et l'ordre ne changent que par un geste (I10).
- **Le suivi ne propose aucun virement avec lui** : ni complément, ni non affecté à rapatrier, ni tirelires
  non couvertes, ni écart entre comptes, ni retour avant une échéance, ni règlement d'un compte tiers ; et
  aucune proposition de placement ne part de lui ni n'y mène (D96).
- **« À ajuster » dit ce qu'il en reste**, dans la période qui contient la date de lecture : son solde et la
  part de chaque tirelire, quand l'un d'eux atteint le seuil des virements. Un geste enregistre le **virement
  de fermeture** : une saisie ordinaire, entre ce compte et le compte principal, de son solde, avec la part
  entière de chaque tirelire. Elle est datée de la clôture ou, si c'est plus tard, du premier jour où elle
  compte pour le compte et pour ces tirelires, donc après une libération de fin de période (D29) qu'elle
  déplacerait. Un compte vide où des tirelires gardent une part a un virement de fermeture à ventiler : le
  point y mène. D'un compte tiers clos, le point dit le solde à régler (D04). Un solde inconnu (D52), ou
  l'absence de budget, ne fait rien dire.

Les menus ne proposent plus un compte clos, en gardant celui qu'une ligne existante désigne déjà, sans quoi
le menu s'ouvrirait vide et l'enregistrement suivant effacerait le compte sans le dire.

**L'exemple porte le cas**, comme D51 l'a fait pour les dates de validité : un « Livret jeune »
clos le 30 juin, vidé, jamais désigné, donc sans un centime d'effet sur le plan — un test le
vérifie. Sans lui, l'écran Comptes de l'exemple n'aurait montré aucun filtre, et la fonction serait
restée invisible au chargement.

**Gardes.** `packages/core/test/etats.test.ts` fige les trois états et leurs bornes, les deux
réserves de l'état d'une tirelire, et le fait que l'exemple porte les trois états sur les trois
écrans. ~~`apps/web/test/filtre-etat.test.ts` charge l'exemple dans un vrai navigateur à 375 px, va
sur chacun des trois écrans et vérifie l'état de départ des interrupteurs, que le clos part rangé
sans que son bouton disparaisse, et que chaque interrupteur montre ou masque ce qu'il annonce sans
toucher aux autres — même harnais que la garde de mise en page (D54), et même abstention faute de
Chrome, sauf en intégration continue.~~ — amendé le 10 octobre 2026 : le filtre des trois écrans se
vérifie sans navigateur, sur l'exemple chargé, l'application montée sous jsdom :
`apps/web/test/filtre-etat-ecran.test.ts` va sur chacun des trois écrans et vérifie l'état de départ
des interrupteurs, que le clos part rangé sans que son bouton disparaisse, et que chaque interrupteur
montre ou masque ce qu'il annonce sans toucher aux autres (D83, « Le navigateur au minimum » ; #421).

### D57 · Deux sens de lecture, et le budget d'abord

L'application est **d'abord une aide à la construction d'un budget**, et doit rester entièrement
utile sans jamais importer un relevé. Le lien avec la banque vient ensuite, et sert à confronter le
budget au réel. Les deux sens de lecture sont de premier rang, aucun n'est un mode dégradé :

- **Sens descendant** — on décrit ce qu'on veut : des tirelires, leurs besoins, où leur argent doit
  dormir. L'application en **déduit** les dotations, les virements à faire et l'ordre permanent
  qu'il faudrait. Rien de tout cela ne se saisit à la main : ce sont des conséquences, recalculées
  quand le budget change ; l'ordre posé chez la banque, lui, est un flux, un fait (ci-dessous).
- **Sens ascendant** — on importe ses opérations et on reconstruit le budget après coup, par
  analyse et constat : ce qu'on dépense vraiment, à quel rythme, sur quoi. L'application propose,
  l'utilisateur arbitre — les propositions ne deviennent jamais des décisions toutes seules.

Conséquence sur ce qui est stocké. Un flux est un fait — un salaire, un loyer, une échéance connue,
un ordre permanent posé chez la banque avec la ventilation choisie — : ce que l'utilisateur déclare
ou valide, et rien ne le réécrit. Ce que le budget demande — l'ordre permanent qu'il faudrait, les
dotations, les virements à faire — se recalcule à chaque changement du budget et ne se stocke pas ;
l'application signale ce qui a bougé, plutôt que d'attendre qu'on pense à appuyer sur un bouton, et
en propose l'évolution (D60, I10). Il n'y a donc pas deux sortes de flux : un flux de virement du
compte principal vers un compte d'accueil est un ordre permanent, que le plan compare à ce que le
budget demande dès qu'une tirelire est placée sur ce compte (D60), qu'il ait été validé depuis le
plan ou l'assistant, ou créé depuis une opération importée (U4, #16). Ce qui distinguait un flux
« dérivé » — une ventilation rejouée, un montant qui suivait le budget — n'existe plus depuis D60.

Ce qui se fige, c'est ce que la banque a fait — les opérations — et ce que l'utilisateur a validé,
jamais une photo de ce que le budget prévoit : une photo cesse d'être vraie sans que rien ne le
dise.

Amendé le 23 décembre 2026 (#588) : un flux de virement vers un compte d'accueil se compare aussi dès que des
charges fixes de ce compte font une demande, même sans tirelire. Ce que le budget demande est dit à D60.

### D58 · Le fichier est un état : pas de journal, une horloge par ligne

Un journal de changements ne sert qu'à la synchronisation, et fait grossir le fichier avec les
gestes plutôt qu'avec les données : chaque reclassement s'y ajoute sans que rien ne s'efface, et
tout le fichier se réécrit dans IndexedDB à chaque correction. À l'usage projeté du domaine
(`docs/domaines/donnees-et-synchro.md`), c'est le poids du fichier qui compte, pas l'historique.

Le fichier SQLite est donc un **état** : les tables, plus une colonne `hlc` par ligne (horloge
logique hybride, qui porte l'appareil), `settings` compris. Fusion par ligne entière, la plus
récente gagne, `deleted_at` inclus. Synchronisation par delta d'état : chaque instance sait, pour
chaque autre, la plus grande horloge jusqu'à laquelle elle en a tout reçu ; elle le dit, chacun
envoie les lignes plus récentes que ce que l'autre sait, et le relais entre appareils qui ne se
croisent pas est gratuit puisque l'état d'un pair contient ce qu'il a reçu des autres. Des lignes
disent aussi ce qu'elles supposent connu : si qui les reçoit ne l'a pas, rien ne s'en écrit, et il
demande ce qui manque (#741). Un fichier n'a donc jamais de trou, et ce qu'une instance déduit de ses
lignes est juste. Le protocole et les transports de D16 restent ; seul le contenu
des paquets change.

Une ligne modifiée des deux côtés sans que l'un ait vu la version de l'autre est un **conflit** :
les deux instances retiennent la même version, la plus récente, et la synchronisation qui le
détecte montre à l'utilisateur la ligne, la version retenue et l'écartée (I10, principe 4). Une
suppression contre une modification en est un. Le conflit est résolu sans être gardé dans le
fichier, ni à côté, sauf avec un LLM : c'est au protocole de ne pas en laisser passer un sans le montrer. Ce qu'on abandonne : l'historique des valeurs
remplacées, hors ce qu'un LLM remplace, et la preuve de chaîne, superflue pour un foyer sur relais chiffré.
La granularité par cellule a été chiffrée et écartée : elle alourdit chaque ligne pour des
conflits que l'usage ne produit pas.

Ce que la synchronisation exige du fichier, pour toutes les tables et sans structure propre à un
usage (I3) :

- **Une ligne a la même identité sur toutes les instances.** Une opération importée a celle de D09
  sur toute instance qui importe le même relevé sur le même compte ; le compte principal, qui naît
  d'office avec toute base (D40), et les réglages ont la même partout.
- **Chaque écriture se date et se garde.** Chaque ligne porte l'horloge de sa dernière écriture et
  l'instance qui l'a faite ; une suppression est une écriture : rien d'une ligne synchronisable ne
  disparaît physiquement. Une ligne réécrite ne laisse rien d'elle dans le fichier.
- **Ce qui décrit une instance reste à l'instance.** Son identité, son horloge, ce qu'elle sait des
  autres, les secrets et curseurs du relais, le réglage du copilote et sa clé (D103), et ce qui ne
  concerne qu'elle ne voyagent ni par la synchronisation ni dans un fichier : l'application les garde à
  côté du fichier, chiffrés comme lui quand l'appareil est protégé (D107). Une exception, entre les membres d'un
  groupe (D100, #921) : l'identité publique d'une instance et son nom voyagent dans leurs messages, hors du jeu et du fichier ; le secret de
  cette identité, jamais. Deux instances ouvertes
  depuis le même fichier sont deux instances, qui convergent sans perte. Ouvrir un fichier sans l'état que l'on gardait de lui, une
  restauration comprise, donne une nouvelle instance, qui sait ce que disent les lignes du fichier (#741) :
  sous l'ancienne identité, sa première écriture ferait croire qu'elle a tout ce qu'elle avait écrit après la
  sauvegarde, et synchroniser ne le lui rendrait plus. Ainsi, synchroniser ne perd rien de ce que les
  autres ont reçu entre-temps.
- **Une instance n'a qu'une page à la fois.** Dans un navigateur, une seule page — onglet, fenêtre ou
  application installée — lit et écrit une instance : deux pages écriraient sous la même identité, et
  l'une effacerait ce que l'autre a enregistré. La page ouverte ensuite le dit et propose de prendre la
  main ; celle qui la perd enregistre ce qu'elle a reçu, le dit aussi et s'arrête. Aucune n'enregistre
  par-dessus un état plus récent que celui qu'elle a lu, même là où le navigateur ne sait pas dire
  qu'une autre page est ouverte. La règle porte sur l'instance : deux pages peuvent en ouvrir deux
  différentes, quand le navigateur en tient plusieurs (D88), du même jeu dans deux profils compris (D107) (#593).
- **Le format se dit.** Le fichier et chaque paquet portent leur format et sa version ; un format
  inconnu est refusé sans rien perdre ni écrire (D30, C8). Chiffrer le fichier, là où l'appareil le garde ou
  quand on l'enregistre, ne change pas ce format : c'est une enveloppe autour de lui (D107).

Le format d'état ne reprend pas celui du journal : le produit n'a pas encore d'utilisateur, et un
fichier au format du journal est refusé comme tout format inconnu. Le format parle le vocabulaire du
domaine : la table `tirelires` et les colonnes `tirelire_id` (D42), la table `automations` (D39) ; aucun
nom de table ni de colonne ne dit « enveloppe » ni « règle », et un même nom désigne la même chose
d'une table à l'autre — `rank` n'est que la clé triable d'un automatisme (D31). Il ne porte ni
colonne dépréciée, ni table laissée pour un pair en arrière, ni version du modèle à côté de celle du
format : `FORMAT_VERSION` seule dit le format. Les seules conversions du code sont celles que D30 admet,
et aucun nom d'un ancien format n'en sort (#818). La clé d'une
opération importée (D09) est `op_` + 16 hexadécimaux. L'écriture par ligne entière autorise
`NOT NULL` et `CHECK` : une colonne obligatoire est `NOT NULL`, une colonne énumérée porte un
`CHECK` nommé `table.colonne`, et le cœur vérifie la même chose avant d'écrire, localement comme à la
réception, si bien qu'une ligne incohérente est refusée sans rien écrire, en nommant la table et la
colonne. Les références et les autres invariants sont vérifiés par une fonction du cœur, qui sert
aussi à l'ouverture d'un fichier étranger. Un fichier que l'utilisateur ouvre — une restauration, un
fichier fabriqué hors de l'application — passe par cette vérification entière ; celui que
l'application tient déjà, rouvert au démarrage, ne passe que par le contrôle du format, chaque
écriture l'ayant vérifié ligne par ligne. Un fichier d'un format plus ancien passe toujours par la vérification
entière, au format d'alors, puis au format de cette version une fois converti (D30, #818). S'y complète ce que l'application pose d'elle-même pour
ses propres lignes : une table absente vaut une table vide, une colonne facultative absente vaut
vide, un réglage absent prend sa valeur par défaut, le compte principal absent naît (D40), une ligne
sans horloge reçoit une horloge de l'instance qui ouvre, un fichier sans identité de jeu de données en
reçoit une, que ce fichier garde (D100, #671). Tout le reste le fait refuser, sans rien
ouvrir, écrire ni effacer (D30) : une table ou une colonne hors du format ; une valeur qui ne tient
pas dans sa colonne — obligatoire, énumération, booléen, entier, date, horodatage, JSON et sa forme,
dont une seule part variable par ventilation et par placement (D27, D38) ; un identifiant répété ;
une colonne, ou un identifiant dans une colonne JSON — le placement d'une tirelire, la sélection et
l'action d'un automatisme, la table des comptes d'un profil d'import —, qui désigne une ligne absente
du fichier ; une horloge qui ne se lit pas ; un second compte
principal ; un réglage hors du format ou qui décrit une instance. Rien n'avertit seulement : un
fichier s'ouvre ou il est refusé, car l'ouvrir en écartant des lignes cacherait ce qui manque
(principe 4). Le refus nomme le premier problème — la table, la ligne, la colonne — et dit combien
d'autres il y a ; la commande `verifier-fichier` du cœur rend le même verdict hors de l'interface,
sur la machine, chaque problème nommé. Le format est documenté dans
`docs/format-depot-sqlite.md` pour pouvoir être fabriqué depuis l'extérieur.

Amendé le 23 décembre 2026 (#667, D100, #43). Le fichier dit son
jeu de données (#671). Une table, une colonne, un réglage, un champ JSON ou une clé de `meta` inconnus ne font pas refuser un
fichier d'une version plus récente que l'application peut lire : ils se gardent, à part (`extra`, `extra_rows`), et se
retransmettent, sauf la clé de `meta` ; c'est la seule place que le format fait à ce qu'une version ne comprend pas. Ce qui
est gardé et dont le nom est devenu connu, sans passer la vérification, reste gardé et se dit, sans faire refuser. Deux
instances ouvertes depuis un même fichier fabriqué, sans identité de jeu, sont deux jeux : l'une invite
l'autre.

Amendé le 25 décembre 2026 (#224) : l'application montre un conflit avant d'écrire. Quand ce qui est reçu en
contient un, rien ne s'écrit ni ne s'apprend tant que l'utilisateur n'a pas vu la version retenue et l'écartée ;
interrompue avant, la synchronisation suivante le retrouve d'elle-même, sans que rien ait été gardé. L'utilisateur ne
choisit pas : la plus récente reste retenue. La ligne de commande rend les conflits avec le résultat de la commande.

Amendé le 28 décembre 2026 (#924, #926) : **ce qu'un LLM d'un groupe remplace se garde 90 jours** (D100), sur chaque appareil de confiance,
à côté du fichier et jamais dedans, conflit compris : la version que le LLM a écartée, ou celle de lui qui l'a été. C'est l'« annuler »
borné à ce qu'un LLM écrit, sans toucher à ce format ; perdu, il ne fait perdre que le retour. **Revenir en arrière** se calcule sur l'appareil, se
montre — ce qui sera remis, retiré, laissé, et pourquoi —, puis s'écrit exactement ou pas du tout. C'est une écriture ordinaire, avec son
horloge, qui voyage comme les autres et ne s'annule pas : elle ne demande ni passkey ni code, comme une correction à la main. Ce que l'utilisateur
a modifié après le LLM reste entier. Le détail est dans `docs/synchronisation.md`, « Un assistant ».

Amendé le 22 décembre 2026 (#568) : une ventilation — les parts d'un même niveau d'une opération (D27, D88) —
se fusionne entière. Écrite des deux côtés sans que l'un ait vu l'écriture de l'autre, et différente,
c'est un conflit : les deux instances retiennent la même, la plus récente — celle dont la dernière
écriture porte la plus grande horloge —, et la synchronisation qui le détecte montre chaque part de
l'écartée qui n'est pas gardée telle quelle. Deux ventilations identiques n'en sont pas un ; deux
niveaux différents d'une même opération se fusionnent chacun pour soi. Écartée : une règle qui ne
garderait qu'une part variable en laissant les parts fixes des deux versions — elle mêlerait deux
ventilations que personne n'a écrites, et ses parts fixes pourraient dépasser le montant (D27).
La fusion entière dépend de deux règles, qui font exception au texte ci-dessus :

- « chacun envoie les lignes plus récentes que ce que l'autre sait » : une ventilation dont une part
  est nouvelle pour l'autre instance s'envoie avec toutes ses parts ;
- « chaque ligne porte l'horloge de sa dernière écriture » : une part que la fusion retire parce que
  la ventilation retenue ne la porte pas garde l'horloge qu'elle avait, et prend pour date de
  suppression celle de la ventilation retenue, pour qu'une ventilation écartée ne paraisse pas plus
  récente qu'elle n'est.

Chaque colonne d'une opération est importée, saisie ou établie, et rien ne s'y stocke qui se
recalcule (D89). Importées : `account_id`, `date`, `posting_date`, la
date de comptabilisation quand elle diffère de `date` (#577), `label`, `details`, `amount`,
`suggested_category` et `suggested_subcategory`, la catégorie et la sous-catégorie que propose la source,
`suggested_tags` et `check_number`, les étiquettes et le numéro de chèque qu'elle donne (#1098). Saisie : `one_off`, et toutes les colonnes
d'une opération saisie à la main. `origin` dit comment la ligne est née ; il ne se lit pas dans la
forme de l'identifiant, qui n'est qu'une identité (D09). Six colonnes établies sont gardées :
`state`, que posent l'import, les automatismes ou l'utilisateur (D22) ; `planned_flow_id` et
`planned_date`, l'opération prévue rapprochée, désignée par son flux et sa date, ou
`resumed_operation_id`, la saisie, ou l'opération importée d'une autre source, rapprochée, que le rapprochement établit (D88) ;
`transfer_account_id` et `transfer_operation_id`, que la reconnaissance des virements établit. Elles
ne se recalculent pas à l'identique : le rapprochement et la reconnaissance des virements dépendent
des flux et des opérations du jour où elles ont eu lieu, une proposition confirmée ou un
verrouillage est une décision de l'utilisateur (D12, D22), et le moteur d'automatismes repart de ce
qu'elles établissent (D33). Le libellé normalisé, lui, se déduit du libellé seul (`normalizeLabel`)
: il ne se stocke pas, il se recalcule à la lecture du fichier. Le rang parmi les identiques du jour
n'entre que dans la clé (D09).

Amendé le 30 décembre 2026 (#1026, format 18) : une opération importée garde à part le libellé que
l'utilisateur lui donne, `user_label`, une colonne saisie, facultative. `label` reste ce que la source donne,
et aucun geste ne le réécrit : la clé (D09), le libellé normalisé, les motifs des automatismes et des flux
(D23, D24), la recherche (D36), la contrepartie et le motif de paiement (D95), la ressemblance entre deux
opérations ne lisent que lui et `details`. Le libellé de l'utilisateur ne sert qu'à nommer l'opération à qui
la lit ; il voyage avec sa ligne, comme toute colonne. Une saisie n'en porte pas : son libellé est déjà celui
de l'utilisateur.

Amendé le 30 décembre 2026 (#1052, format 19) : `user_label` est une colonne saisie qu'un automatisme peut aussi écrire, comme
`one_off` (D22, D23). Ce qu'il y met se stocke, parce qu'il ne se distingue pas, à la lecture, d'un libellé donné à la main.

### D59 · Un panneau d'édition nomme ce qu'il modifie, et un harnais garde la règle

Le correctif de placement avait laissé passer, sur les cinq écrans de Configuration, un formulaire écrit **avant** la
liste : il s'insérait en haut du document, quel que soit l'endroit d'où l'on venait de cliquer.
Mesuré sur la version en ligne : liste des tirelires déroulée jusqu'en bas (`scrollY = 1102`),
« Ajouter un besoin » sur la dernière tirelire ouvrait un panneau dont le
`getBoundingClientRect().top` valait −1133 px, sans que la page défile. Rien ne bougeait à l'écran :
le bouton passait pour mort. Le commit `00991be` a corrigé le placement en faisant de chaque
formulaire un `{#snippet}` rendu au point d'usage, attaché à sa ligne et ramené dans le champ de
vision par `revealed`. Cette entrée finit le travail sur les deux points qu'il laissait ouverts.

**Le panneau nomme ce qu'il modifie.** L'adjacence le suggère, elle ne le dit pas — et le panneau
des besoins affichait un simple `Besoin`, alors qu'une tirelire peut en porter plusieurs (D28) et
qu'on peut ouvrir le panneau depuis trois boutons différents. Chaque formulaire porte donc une ligne
de titre : « Ajouter un compte », « Modifier le compte — Carte enfants »,
« Modifier le besoin « Cours de piano » — Enfants et loisirs », « Réviser le besoin — … ». Le titre
est **figé à l'ouverture** plutôt que lu depuis le champ « Nom » du formulaire, sinon il suivrait la
frappe et se déferait à mesure qu'on corrige le nom.

**`apps/web` a un harnais de test.** Il n'en avait aucun ; le défaut a donc pu naître, être corrigé,
et pourrait renaître sans que rien ne l'attrape. Vitest et jsdom y entrent, avec des tests sur
`revealed` (il amène le panneau au rendu suivant, en `block: 'nearest'` pour déplacer le moins
possible, sans animation quand le mouvement est réduit) et des tests de structure qui figent, sur
les cinq écrans — Comptes, Tirelires, Catégories, Flux prévus et Saisie —, les trois conditions dont dépend la correction : le formulaire est un `{#snippet}`,
il porte `attached` et `use:revealed`, il porte un titre figé. Vérifié en remettant le
`Flows.svelte` d'avant la correction : les trois échouent.

**Ce que ce harnais ne fait pas.** jsdom exécute le code d'un composant mais ne met rien en page :
la garde est structurelle, jamais géométrique. Le rendu à 375 px, le débordement et la position
réelle d'un panneau se mesurent dans un navigateur. `main` sait le faire depuis D55 : `harnais.ts`
construit le site, le sert et le pilote. La mesure du panneau — ouvrir « Ajouter un besoin » sur la
dernière tirelire à 375 px et vérifier qu'il tombe dans la fenêtre — a sa place là, et reste à
écrire. ~~Aucun composant n'étant monté ici, ce harnais n'a besoin ni du plugin Svelte ni d'un
environnement jsdom global : seul `revealed.test.ts` le demande, par son en-tête.~~ — amendé le
9 octobre 2026 : le greffon Svelte y entre, pour que des tests de l'interface sans navigateur
montent l'application sous jsdom et vérifient ce qu'un écran montre ou enregistre (D83, #417) ;
l'environnement jsdom n'y est pas global : chaque fichier qui le demande le dit par son en-tête.

**Deux voies écartées, et pourquoi.** La *feuille modale* — le formulaire en superposition, avec
focus, Échap et retour exact au point de départ — traitait le même défaut plus rigoureusement, mais
elle cache la liste pendant la saisie : on ne corrige plus un montant en voyant ceux d'à côté. Elle
ajoutait aussi une couche dont le comportement avec le clavier virtuel d'Android n'était pas
vérifiable dans la session. L'édition sur place étant déjà fusionnée et éprouvée sur le téléphone,
la remplacer aurait coûté plus qu'elle ne rapportait. Le *focus automatique sur le premier champ*
est écarté pour la même raison de terrain : sur un téléphone, il ouvre le clavier au moment même où
`revealed` fait défiler, et les deux se battent pour la position de la page.

**Un doute levé.** Cette entrée a d'abord annoncé qu'Annuler ne ramenait pas d'où l'on était parti,
le panneau disparaissant et la suite de la liste remontant de sa hauteur. C'est faux, et l'usage l'a
tranché : le panneau s'ouvre *sous* sa ligne, donc tout ce qui est au-dessus — la ligne elle-même et
le bouton qu'on vient de presser — ne bouge pas d'un pixel à la fermeture. Seule la suite de la
liste remonte, et on ne la regardait pas. Il n'y a rien à corriger de ce côté.

Amendé le 30 décembre 2026 (#1024) : à l'écran Opérations, le panneau des opérations sélectionnées vaut pour une ligne comme pour plusieurs, et ne s'ouvre donc sous aucune : il reste fixé en bas de la fenêtre sur téléphone, à droite sur ordinateur (D97). Il n'est pas la feuille modale écartée ci-dessus : la liste reste visible et utilisable à côté de lui, et il ne prend pas le focus à l'ouverture. Il nomme ce qu'il modifie, comme tout panneau d'édition. Les cinq écrans que le harnais garde ne changent pas.

### D60 · Deux montants pour un virement permanent, un seul se stocke

Applique D57 au virement permanent, ~~le seul flux dérivé du budget~~ (amendé le 7 octobre 2026 : un
flux de virement du principal vers un compte d'accueil, quelle que soit sa source, D57).

Un ordre permanent porte deux montants de nature différente, et les confondre casse quelque chose
dans les deux sens :

- **Ce que le budget demande** est un calcul. Il ne se stocke pas — ce qui se recalcule ne se stocke
  jamais — il se relit à chaque lecture du plan (`PlanTransfer.permanent`). Rien n'est donc à mettre
  à jour, et aucun bouton n'est à penser à appuyer : un besoin ajouté, une échéance passée, une
  priorité changée se voient au tour suivant sans autre geste.
- **Ce que l'ordre exécute chez la banque** est un fait du monde réel. L'application ne peut ni le
  connaître ni le changer, et elle en a pourtant besoin — avec sa tolérance — pour reconnaître la
  ligne à l'import. C'est le seul des deux qui s'enregistre : le `amount` ~~d'un `PlannedFlow` dont
  `origin` vaut `derived`~~ du flux de virement vers ce compte (amendé le 7 octobre 2026, D57).

Faire suivre le montant enregistré au budget aurait cassé la reconnaissance dès le mois où le budget
bouge, alors que l'ordre bancaire, lui, n'avait pas changé. Le bouton de l'écran Plan ne disparaît
donc pas : il change de sens. Il figeait un calcul, il **enregistre un fait** — « mon ordre vers le
Livret A est désormais à 700 € ». Le plan compare les deux : `PlanTransfer.bankOrder` porte le
montant enregistré et l'écart, et l'avertissement `bankOrderDrift` dit lequel est à aller changer,
et où. Le plan n'évolue que sur un changement de fond (principe 1.2) : un écart ne se propose que
s'il dépasse le pas d'arrondi des ordres (`settings.orderRounding`), dans un sens comme dans
l'autre ; un pas nul fait proposer tout écart. Un ordre que le budget ne demande plus est signalé
quel que soit son montant, plutôt que supprimé en douce : il continue de virer chez la banque tant
que personne n'y a touché.

**Garder l'ordre tel quel est une réponse** (glossaire), du même concept que la réponse au manque
d'une échéance (D88) : l'utilisateur refuse, pour cet ordre, la proposition de l'aligner sur le
budget (#205). Elle s'enregistre avec l'ordre (`kept`) : ce que le budget en demandait au geste — le
montant, et les parts fixes de ses tirelires —, comme l'objet du refus, pour mesurer quand la
proposition change de fond, et non comme une valeur qui vaudrait pour vraie : ce que le budget
demande se relit toujours à chaque lecture du plan. Tant qu'il reste dans le pas d'arrondi de ces
valeurs, l'écart se lit « à surveiller » (D20), sans avertissement ; au-delà, la proposition
revient. Enregistrer l'ordre à un nouveau montant, ou le rendre à sa proposition, retire la réponse.

**La ventilation de l'ordre est un choix de l'utilisateur**, enregistré avec l'ordre quand il en
valide la mise en place (principe 4.1). Elle s'écrit en parts, comme celle d'une opération (D27) :
une part **fixe** est un montant ; une part **flottante** est un pourcentage du montant viré, ou la
part variable, qui prend le reste, au plus une. L'application en propose une à la validation, que
l'utilisateur modifie librement. Les parts flottantes se recalculent sur le montant constaté ; une
part fixe ne suit pas le budget, et son écart avec ce que le budget demande pour sa tirelire se
propose comme celui du montant, au-delà du même pas, sans être réécrit (I10). ~~À l'import, ce que les
parts n'absorbent pas se répartit par l'ordre de financement au jour de l'opération (D06, D21),
planchers d'abord (`distributeTransfer`, `matching.ts`) ; un ordre sans ventilation enregistrée se
répartit ainsi en entier~~ — amendé le 7 octobre 2026 : l'opération prend les parts de l'ordre,
à l'import comme au solde prévu (D24, D88), et ce qu'elles n'absorbent pas reste non affecté sur le
compte d'accueil, dit par le suivi (D21, D29, D96). La ventilation s'écrit comme l'action d'un automatisme
(D24). Le flux ne fige pas de montants tirés du plan au moment de l'enregistrement : la ventilation
proposée à la validation, l'utilisateur la fait sienne en la validant.

~~Un virement saisi à la main est un flux déclaré comme un autre : il n'est pas pris pour l'ordre
permanent, que le plan ne compare qu'à un flux dérivé, et rien ne le réécrit (D57).~~ Amendé le
7 octobre 2026 : tout flux de virement du compte principal vers un compte d'accueil est un ordre
permanent (D57). Dès que le budget a une tirelire, le plan compare la somme de ces flux, compte par
compte, à ce que le budget demande ; un ordre vers un compte où plus aucune tirelire n'est placée
(D38) est signalé comme plus demandé, à tout montant, puisqu'il continue de virer. Sans aucune
tirelire (U5), le budget ne parle d'aucun compte et le plan ne compare rien. Un virement saisi comme
opération n'est pas un flux : rien ne le compare ni ne le réécrit.

Ce que le budget demande comme ordre permanent est **la somme des dotations mensuelles** des
tirelires placées sur ce compte, depuis le compte principal où naissent les dotations (D29), quoi
qu'il ait déjà été viré dans la période — c'est un régime, pas
un reste à faire. Comparer l'ordre au reste à virer (`PlanTransfer.standing`) allumait l'alerte le
lendemain de chaque virement. Quatre cas s'en déduisent, et sont tenus par le harnais : un objectif
atteint y reste tant que l'utilisateur ne l'a pas changé — sa dotation est déclarée (D29) —, et le
suivi propose de l'arrêter ou d'en relever la cible (D96) ; une échéance déjà provisionnée y reste
(elle sera dépensée, l'épargne reprend juste après) ; un besoin versant (D48) n'y entre pas, il rend
de l'argent ; une tirelire placée sur deux comptes partage sa dotation entre eux (D19) au lieu de
l'exiger deux fois. Un lissage décidé n'en fait jamais partie (D88) : un ordre permanent ne se règle
pas sur l'exceptionnel. L'écran l'affiche comme une somme, dépliable par « Détail » — c'est là que
l'utilisateur divise, s'il le veut, le virement en plusieurs ordres, ou les regroupe (#25, ci-dessous).

Un ordre déjà enregistré garde son ancrage quand on corrige son montant : le déplacer ferait perdre
la reconnaissance des virements déjà passés. Un ordre nouveau s'ancre sur la période en cours, et
non sur celle qu'on regarde — le Plan se feuillette, et un ordre enregistré en lisant décembre vire
dès ce mois-ci — ; amendé le 25 décembre 2026 (#28) : quand le relevé connu montre déjà que le
virement de la période n'a pas eu lieu, il s'ancre sur la période suivante, et la carte du Plan le dit
avant tout geste. Le relevé le montre quand, l'ordre commençant à la période en cours, son occurrence
serait « attendue, non reçue » à la date de lecture (D12), et qu'aucun débit importé du compte
principal, qui ne rapproche encore rien, ne peut être ce virement : ni par son libellé, daté de la
période jusqu'à la date de lecture (D11), ni par son montant, daté dans la fenêtre. Sans cette
exception, l'ordre qu'on venait de poser chez sa banque était aussitôt dit non reçu, à une date où il
n'existait pas, et proposé à l'arrêt (D96). Un ordre fait d'un virement importé s'ancre sur la date de ce virement, qui en est la
première occurrence (#40, #434). Un flux fait d'opérations importées, un ordre compris, s'ancre sur la
plus ancienne occurrence que l'utilisateur valide, un virement seul étant sa propre plus ancienne
occurrence (#456). Le motif de libellé d'un ordre fait d'un virement que ne fonde aucune série est,
quand il se lit, le motif de paiement de ce virement, sans ce qui varie (D95), avec sa contrepartie
quand un débit importé vers une autre contrepartie porte le même ; sinon, la contrepartie d'un champ
`POUR:` ou `VERS:` ; sinon, le motif que propose un automatisme (D39). Une même personne reçoit des
virements pour plusieurs raisons : à qui l'on vire ne distingue pas l'ordre, pour quoi l'on vire, si
(#873). Avant d'enregistrer un ordre fait d'opérations importées, l'application montre les autres
opérations déjà importées que son motif reconnaît, et ce qui leur arriverait ; l'utilisateur corrige
le motif s'il le veut (#874).

Le jeu d'exemple porte l'ordre, et le porte **décalé** : la banque vire 600 €, le budget en demande
655 depuis le matelas (D98), si bien que le plan du 6 septembre montre les deux montants côte à côte sans qu'on ait rien à
saisir — un ordre déjà juste n'aurait rien appris. L'écart grandit encore en janvier, quand
l'épargne de précaution reprend la mensualité du crédit (D51). ~~Aucune opération ne lui correspond :
l'exemple n'importe aucun relevé, et lui en donner une retrancherait 600 € de ce que le plan
demande, alors que ce plan est celui de l'analyse au centime près~~ — amendé le 27 décembre 2026
(#898) : la banque l'exécute chaque mois, et ses opérations importées le rapprochent, celle du
28 août comprise. Ce que le budget demande n'en dépend pas (D96) ; seul ce qui reste à virer baisse,
à 90 € en septembre.

L'assistant propose l'ordre permanent de l'exemple comme un ordre déjà posé chez la banque, là où il
demande où dort chaque tirelire, à côté de ce que son budget demande pour ce compte ; l'utilisateur
le garde, en corrige le montant ou le retire, et il ne s'enregistre qu'à la validation de
l'assistant.

Ce que cela ne couvre pas encore : l'application ne sait pas préparer l'ordre chez la banque
(virement SEPA, QR code).

Amendé le 23 décembre 2026 (#588) : ce que le budget demande vers un compte est la somme des dotations mensuelles des
tirelires qui y sont placées, plus la **part des charges** de ce compte : par mois, la somme des
équivalents mensuels (D47), au centime, des parts directes (D96) des charges fixes qui y sont déclarées,
moins celle de ses revenus, jamais moins de zéro. Les revenus du compte ne réduisent donc que ses charges,
jamais ce que ses tirelires demandent. Un flux y compte s'il est en vigueur le premier jour de la période
lue, comme un besoin ; un flux « une seule fois » (D50) n'est pas régulier et n'y entre pas : un manque le
dit s'il y a lieu (D88). Un compte qui n'a que des charges reçoit aussi son ordre, et un compte tiers a une
part nulle : le règlement couvre ses charges (D04). Le détail dit une ligne par tirelire, une par charge
comptée, et une en moins par revenu compté.

Les charges passent avant les tirelires (D06) : la ventilation proposée donne aux tirelires ce que le
montant laisse après la part des charges, dans l'ordre de financement. L'argent des charges reste sans
part, non affecté sur le compte d'où elles se paient (D21), et la ventilation proposée le dit.

Sans aucune tirelire, l'ordre se compare vers les seuls comptes dont la part des charges n'est pas nulle ;
un ordre vers un compte qui n'a plus de tirelire, mais a une part des charges, n'est pas dit « plus
demandé ». Tant que le budget demande un ordre, le Plan montre ce montant et l'ordre qu'il propose, même
quand plus rien ne reste à virer dans la période.

Amendé le 23 décembre 2026 (#586) : une tirelire en déficit demande son ordre permanent comme si elle partait de
zéro (D38) : son déficit ne le fait plus disparaître, et la carte du compte reste au Plan, même sans rien à
virer.

Amendé le 23 décembre 2026 (#724) : une part fixe d'un ordre permanent vaut son montant dans le sens de l'ordre,
quel que soit le signe écrit, partout où l'application lit les parts d'un ordre.

Amendé le 24 décembre 2026 (#575) : quand la banque exécute l'ordre à un autre montant que celui enregistré, l'enregistrer
à ce montant se propose (D96).

Amendé le 25 décembre 2026 (#12) : le budget ne demande aucun ordre vers un compte clos ; un ordre enregistré vers
lui est signalé comme plus demandé, à tout montant (D56).

Amendé le 25 décembre 2026 (#844) : « le plan compare la somme de ces flux, compte par compte » ne vaut plus quand
les ordres d'un compte sont **rangés** ; chacun se compare alors à ce que le budget lui demande. Un ordre **nomme** une
tirelire quand sa ventilation, ou son action, la porte, retirée ou non. Les ordres d'un compte sont rangés quand il y en
a au moins deux en vigueur, qu'aucune tirelire n'est nommée par deux d'entre eux, et que chacun en nomme au moins une ;
un seul peut n'en nommer aucune, s'il porte la part des charges. Ce que le budget demande à un ordre est la somme de ce
qu'il demande, sur ce compte, aux tirelires que cet ordre nomme ; la part des charges s'ajoute à un seul, celui dont le
reste sans part — son montant moins ses parts, en équivalent mensuel — est le plus grand, puis, à égalité, celui au plus
grand équivalent mensuel, puis le premier par identifiant. La règle de l'écart, la réponse « gardé tel quel » et l'ordre
plus demandé s'appliquent à chacun, inchangées, et aucun geste sur l'un n'écrit sur un autre. Une tirelire à qui le
budget demande quelque chose et qu'aucun des ordres rangés ne nomme se dit « dans aucun ordre », et s'avertit au-delà du
pas d'arrondi ; rien ne la rattache d'office. Des ordres qui ne sont pas rangés gardent la lecture en somme, sans geste
d'enregistrement ; si deux nomment la même tirelire, la carte la nomme. Vers un compte où le budget ne demande plus rien,
chaque ordre, rangé ou non, se dit plus demandé et peut se supprimer. Le rangement se lit dans les ventilations
enregistrées et ne se stocke pas.

Un ordre qui n'est pas mensuel se propose, se confirme et se garde au montant de son occurrence, l'équivalent mensuel
de ce que le budget demande ramené à son rythme (D47) : 300 € par mois demandés font 900 € par trimestre, dont les
parts sont pour trois mois. Pour un rythme plus court que le mois, l'arrondi se répète dans le mois : quand l'ordre
arrondi au pas réglé laisserait encore un écart qui se signale, le pas se réduit — 5 €, puis 1 €, puis 0,10 €, puis le
montant exact —, et l'ordre s'arrondit au premier qui n'en laisse plus.

Amendé le 25 décembre 2026 (#25 ; porteur, 10 septembre 2026 : « simple pour le plus grand nombre, souple pour les
exigeants ») : un compte garde un seul ordre proposé, et **se divise sur demande**, depuis « Détail ». Ses *éléments*
sont ses tirelires à qui le budget y demande quelque chose, et la part des charges s'il y en a une ; avec deux
éléments, ou deux ordres, l'utilisateur range chaque élément dans un ordre et un seul, et ajoute des ordres. Un élément
qu'aucun ordre ne nomme, ou que deux nomment, est « à ranger », et rien ne s'enregistre tant qu'il en reste. Une
tirelire « dans aucun ordre » mène au même endroit, par « Ranger ».

- Chaque ordre se propose à sa demande arrondie, comme un ordre seul, et son montant se modifie ; un montant qui ne
  laisserait rien à une tirelire rangée là est refusé, en la nommant. Ce que l'on range ne se stocke pas : il se relit
  dans les parts des ordres. La part des charges se lit donc dans l'ordre au plus grand reste sans part ; des montants
  qui la feraient lire dans un autre que celui choisi sont refusés.
- Avant d'écrire, l'application dit ce qui est à faire chez la banque : les ordres à passer à un autre montant, à
  créer, à supprimer. Tout s'écrit ensemble. Un ordre dont ni le rangement ni le montant ne changent n'est pas
  réécrit, et garde sa réponse « gardé tel quel » ; un ordre dont ils changent garde son libellé, sa date de départ, son
  rythme et son état, et ses parts se proposent de nouveau entre ses seules tirelires.
- Un ordre nouveau porte le libellé que dit D11 et, par défaut, le jour de l'ordre qu'on divise. Il s'ancre sur la
  période en cours, ou sur la suivante dans deux cas : quand l'ordre qu'on divise a déjà, dans cette période, une
  occurrence datée de la date de lecture ou d'avant qui n'est pas « attendue, non reçue » — l'argent est parti ; et
  quand la règle ci-dessus (#28) le dit, lue à son jour. La date du premier virement se dit avant tout geste. Sur un
  compte principal sans opération importée, une occurrence passée compte pour faite.
- « Regrouper en un seul ordre » range tout dans l'ordre à la date de départ la plus ancienne, puis le premier par
  identifiant. Un ordre vidé **s'arrête** la veille de la date de lecture : il garde ses occurrences passées et n'en
  attend plus. Sans occurrence passée ni opération qui en reprenne une, il se supprime. Les opérations déjà rapprochées
  ne changent en rien.
- Le geste se date de la date de lecture : il ne s'offre pas sur une période passée du Plan.
- Un ordre nouveau se lit au plan dès qu'il est enregistré, même si son premier virement tombe dans un mois qui n'a pas
  son jour — le 30 juin, pour le 31.

### D61 · Deux catégories d'une même nature ne portent pas le même nom

Parmi les catégories vivantes d'une même nature, deux ne portent pas le même nom. Les noms se
comparent sans tenir compte de la casse, des accents ni des espaces autour ; une catégorie supprimée
ne compte plus (`findCategoryByName`, `model.ts`). L'écran Catégories refuse le doublon, à la
création comme au renommage ; une catégorie créée à la volée depuis les écrans Opérations ou Saisie
reprend celle qui existe déjà au lieu d'en créer une seconde. L'assistant tient la règle avec ces
trois écrans (#212) : son étape Catégories refuse le doublon, à l'ajout comme au renommage, et le
raccourci d'une catégorie disparaît dès qu'une catégorie de même nature et de même nom existe (D46).

À la question « `findCategoryByName` […] empêche deux catégories du même nom pour une même nature,
sans tenir compte de la casse, des accents ni des espaces autour, les catégories supprimées
ignorées. […] Aucun document fondateur n'écrit ce besoin : l'écrire, ou retirer le code et ses
tests par une nouvelle issue ? », le porteur a répondu : « on le garde ».

Ce que l'hypothèse d'un nom libre cachait : taper « alimentation » en classant une opération, quand
« Alimentation » existe, créerait une seconde catégorie, et le Bilan compterait en deux lignes ce qui
en fait une.

Ce que cela ne couvre pas encore : deux instances qui créent chacune « Santé » avant de se
synchroniser gardent les deux, puisque la synchronisation fusionne les lignes par identifiant (D58) ;
un fichier fabriqué dehors peut aussi en porter deux, que son ouverture ne refuse pas.

Amendé le 2 janvier 2027 (#1097) : les catégories qu'un import crée (D102) tiennent la règle. Un fichier peut nommer deux
sous-catégories du même nom sous deux catégories de même nature, « Santé / Divers » et « Loisirs / Divers » : la première du
fichier garde le sien, les suivantes se nomment « Divers (Loisirs) ». Il en va de même quand une catégorie déjà là porte ce
nom, ou une catégorie de premier niveau du même fichier, quelle que soit sa nature : sans cela, une ligne que le fichier range
dans cette catégorie se reconnaîtrait dans la sous-catégorie, selon le sens de son montant. L'identité d'une catégorie créée d'un fichier se calcule (D09) : pour
elles, deux instances qui importent le même fichier avant de se synchroniser n'en gardent qu'une.

### D85 · L'outil parle français et vouvoie

L'outil parle français à l'utilisateur et le vouvoie, partout où il s'adresse à lui : écrans,
boutons, messages, aides, documentation qui lui est destinée ; le tutoiement n'y a pas cours.

### D88 · Opérations, sous-opérations, étiquettes : un modèle, un calcul

Précise D57, sous le principe 13 (#291).

**Le budget et le suivi.** Le budget se construit de manière générique, sans date ; le suivi lit les
écarts entre opérations, flux, tirelires et comptes (D96). Un flux est la représentation abstraite
d'opérations à venir ; ses opérations prévues en sont la représentation concrète, toujours cohérentes
avec lui.

**L'opération.** Une opération a un montant, une date et un compte. Elle est **bancaire** (importée),
**saisie** (à la main, passée ou future ; un lissage décidé en est une) ou **prévue** (produite par
un flux). Un flux n'est pas une opération : sans date ni montant total, c'est un automatisme qui en
génère. Un automatisme est une sélection et des actions (D23, D39) ; celui d'un flux a en plus une
récurrence, qui produit les opérations prévues, une par occurrence, et sa sélection, la seule,
reconnaît l'opération bancaire qui réalise chacune et la rapproche (D24). Un virement interne est une
seule opération, qui porte le compte de l'autre côté, tant qu'un seul des deux côtés a la sienne — un
seul des deux relevés est importé, par exemple ; quand les deux côtés ont chacun leur
opération — prévus, corrigés, ou importés des deux relevés —, ce sont deux opérations, une par
compte, appariées (D58). Importées, chacune garde le montant, la date et le libellé de son relevé, et
les deux ne se fondent pas en une : le relevé de chaque compte se retrouve ligne à ligne, l'identité
d'une ligne vient de son relevé (D09), et les deux côtés n'ont pas forcément la même date ni le même
libellé. Les opérations bancaires et saisies s'enregistrent, avec ce que l'utilisateur décide sur
elles ; une opération prévue se calcule depuis
son flux à chaque lecture, ne s'enregistre jamais, et se désigne par son flux et sa date. C'est la
règle de D57 : se fige ce que la banque a fait et ce que l'utilisateur a validé, jamais une photo de
ce que le budget prévoit. Une opération prévue n'est pas une hypothèse : calculée depuis un flux
enregistré et affichée comme prévue, elle lit sous sa forme concrète une donnée enregistrée, le flux,
et le principe 1.3 tient. Tous les calculs se font sur la base lue en mémoire : une opération prévue
s'ajoute aux autres au moment de compter.

**Les sous-opérations.** Une opération contient des sous-opérations, sur autant de niveaux qu'on
veut ; leurs montants s'additionnent jusqu'au sien, sauf ceux d'un lissage (ci-dessous). Un seul
concept couvre :

- la **ventilation** (D10, D27) : diviser un montant entre tirelires, catégories ou personnes ; la
  **répartition** entre personnes est une ventilation par la personne ;
- le **lissage** : diviser un montant dans le temps, en sous-opérations datées, énumérées et
  enregistrées ; un flux fait de même sans total ni fin, et ses opérations prévues, produites par sa
  récurrence, se calculent.

**Le rapprochement.** Une opération en rapproche une autre qui désigne le même mouvement.
L'opération bancaire rapproche la saisie qui l'annonçait, ou l'opération prévue qu'elle réalise — le
rapprochement de flux de D12 et D22 ; une saisie rapproche l'opération prévue qu'elle corrige ; une
saisie de zéro, l'opération prévue qui n'aura pas lieu. Une opération en rapproche au plus une autre,
et n'est rapprochée qu'une fois. Corriger une saisie qui rapproche une occurrence garde ce rapprochement ; changer sa nature, son compte ou, pour un virement, son compte de contrepartie le défait, puisqu'elle ne peut plus être ce que le flux attendait (#866). L'opération rapprochée ne compte plus : celle qui la rapproche compte
à sa place, pour son propre montant, et l'écart entre les deux reste visible. Le lien est porté par
l'opération qui rapproche — elle désigne l'opération prévue par son flux et sa date, ou la saisie
(D58) —, pas par une sous-opération. Le rapprochement est automatique quand la sélection d'un flux le
permet (D12), validé par l'utilisateur sinon (principe 4.4) ; un automatisme classe, il ne rapproche
pas (D24). Le ranger parmi les sous-opérations ne tenait pas : une sous-opération divise un montant,
alors que le rapprochement fait compter une opération à la place d'une autre ; porté par
l'opération, il n'est qu'un lien, et l'implémentation n'en est pas alourdie, ce que le porteur
posait comme condition à ce modèle (30 septembre).

Amendé le 24 décembre 2026 (#577) : l'opération bancaire rapproche aussi une opération bancaire déjà
importée d'une autre source pour le même mouvement, quand l'utilisateur la désigne à l'import comme la
même. Porteur, 25 septembre (#229) : « ok, 2 operations identiques importées par des fichiers différents
qui les rendent distingables dans l'outil doivent rester 2 lignes dans la database et c'est leur
rapprochement qui les rend "unique" dans les comptes. De la meme manière qu'un flux prévu "fusionne" avec
une ligne de compte. » Outre sa ventilation, elle en prend l'état, ce qu'elle rapprochait et son
appariement ; elle peut encore rapprocher une occurrence ou une saisie, qui se lit alors de proche en
proche. Défait, chacune compte de nouveau, et l'opération qui était là retrouve son appariement.

Amendé le 24 décembre 2026 (#578) : le même rapprochement se propose aussi quand la synchronisation réunit
deux opérations importées par deux instances ; l'utilisateur l'accepte ou le refuse. L'application garde la
réponse « ce ne sont pas les mêmes » : une paire dite distincte, à l'import, en refusant la proposition ou en
défaisant le rapprochement, ne se propose plus, ni ici ni sur une autre instance, tant que l'utilisateur ne la
retire pas. La conversion d'un fichier au format 11 dit de même distinctes toutes les paires qui
s'y ressemblent, puisque toutes y comptaient (D30, #818). Elle vaut pour les deux lignes et pour celles que chacune rapproche au moment du geste. Deux lignes
d'un même relevé sont deux opérations : l'import garde distinctes celles qui se proposeraient sinon.
Porteur, 22 décembre (#578) : « Oui. Une information issue de l'utilisateur lève le doute ». C'est la
troisième forme de **réponse** (glossaire), une ligne par paire, de même identité sur toutes les instances
(D58). Deux instances qui acceptent la même paire dans des sens opposés font deux rapprochements croisés : ils se lisent comme un seul, le même partout, et se
montrent à l'utilisateur, qui tranche.

Porteur, 24 décembre 2026 (#578) : « Si un achat est identifiable comme étant en double de manière sûr, on ne
le compte pas. S'il y a un doute, on le met dans une liste à faire valider et on compte chaque ligne [en]
attendant ». Est sûr ce que l'identité établit (D09) : même compte, même date, même montant, même libellé et même
rang ne font qu'une ligne. Le reste est un doute : tant que l'utilisateur n'a pas répondu, les deux lignes comptent. Aucun calcul ne lit une paire proposée ; seul un geste fait cesser de
compter une ligne importée. Le porteur a dit, le 20 décembre (#539, D12) : « le doute sur un rapprochement ne
doit être levé que par une action de l'utilisateur. En attendant un choix pour la levée de doute, le moteur
garde l'opération la plus probable dans ses calculs ». Il parlait d'une opération et d'une occurrence prévue,
où la mise de côté porte sur la prévision ; entre deux lignes importées, elle retirerait une opération réelle,
et rien dans le fichier ne dit que la paire est sûre. Le prix : un mouvement vraiment importé deux fois compte
deux fois jusqu'à la réponse. Les paires évidentes — la case serait cochée d'avance à l'import, aucun
classement n'est à choisir, et aucune des deux n'en rapproche déjà une importée — s'acceptent d'un seul geste.
Deux paires qui sont les deux côtés d'un même virement, quand accepter l'une réécrit une ligne de l'autre, ne s'y
acceptent pas ensemble : le résultat dépendrait de l'ordre.

**Les étiquettes.** Une étiquette classe une opération ou une sous-opération. Le compte réel est
l'étiquette de l'**opération** : elle en a un seul, et ses sous-opérations n'en portent pas d'autre.
La tirelire, la catégorie et la personne sont les étiquettes **exclusives** des sous-opérations : une
seule valeur par sous-opération ; en porter plusieurs, c'est diviser le montant, et une somme par
valeur ne compte jamais deux fois le même euro. Les étiquettes **libres** ne sont pas exclusives : autant qu'on veut, sans diviser le
montant ; chacune compte le montant entier. Une sous-opération à qui il manque une étiquette sur un
axe prend celle de l'opération qui la contient, de proche en proche ; une ventilation posée à un
niveau vaut, en proportion, pour tout ce qu'il contient, sauf là où un niveau plus bas pose la
sienne. Dans un rapprochement, l'opération qui rapproche garde ce qui a été décidé sur elle (l'état
verrouillé de D22) et prend, sinon, la ventilation de l'opération rapprochée ; leurs étiquettes
libres s'ajoutent. La personne, comme étiquette des sous-opérations, est le modèle visé, non le code :
elle n'existe pas encore (dette : #298).

Amendé le 2 janvier 2027 (#1098 ; porteur : « que les classifications (etiquettes et categories/sous-catégories) soient importées
aussi memes si elles doivent restées "Non validé" ») : les étiquettes que donne un relevé se gardent sur l'opération, à part,
comme la catégorie de la source (D102). Elles se lisent, « non validées » tant que l'opération est non traitée, et rien d'autre ne les
lit : ni calcul, ni recherche, ni automatisme, ni identité (D09) ; aucune somme ne se fait par étiquette. Dans un rapprochement de
deux opérations importées, celle qui compte montre aussi celles de l'autre, sans qu'aucune ligne soit réécrite. Le numéro de chèque
suit la même règle. Créer des étiquettes libres, en poser, filtrer et compter par elles reste à #298.

**Le compte et la tirelire.** Une tirelire est un compte virtuel, placé sur des comptes réels (D19,
D38) : son solde se lit comme celui d'un compte, somme de ce qui y est inscrit. « Compte virtuel » dit
comment son solde se lit, pas comment elle se stocke. Une sous-opération sans tirelire reste sur son
compte réel : c'est le non affecté (D29). Comptes et tirelires se lisent en solde, qui s'accumule ;
catégories et personnes, en totaux sur une période.

**La personne.** Une personne du foyer ou du groupe est une donnée partagée par tous ceux qui ont les
clés, pas un utilisateur identifié. Un revenu porte sa personne ; une dépense commune se répartit par
défaut à parts égales entre les personnes concernées, et chaque opération se répartit librement. Un
compte peut avoir une personne pour titulaire : ce qu'il paie, elle l'a payé. Ce qu'une personne a
payé, moins ce qu'elle supporte, dit ce qu'elle doit ou ce qu'on lui doit ; un remboursement entre
personnes est un virement entre comptes, pas une dépense.

**Le solde prévu et le manque.** Le solde prévu d'un compte ou d'une tirelire à une date est son
solde réel à la date de lecture, plus les opérations saisies à une date future et les opérations
prévues qui comptent jusqu'à cette date ; les dotations d'une tirelire (D29) y comptent comme des
opérations prévues sur elle. Sur un compte suivi (il porte des opérations importées), une opération
prévue dont la fenêtre (D12) est passée sans être rapprochée cesse de compter, et se signale «
attendue, non reçue », une fois que le relevé importé du compte va au-delà de cette fenêtre (D12).
Sur un compte sans suivi (U1), rien ne se confronte : ses opérations prévues comptent à leur date. Un **manque** est un solde prévu négatif à une date : la dépense trop proche
du principe 1.4 comme l'opération attendue qui n'arrive pas se lisent par ce même calcul. Le suivi
montre, pour une période à venir, le solde prévu des comptes et des tirelires, avec les opérations
prévues qui le font (D52, D96).

Amendé le 23 décembre 2026 (#590) : le manque d'un compte nomme les virements qu'appellent les paiements à
venir (D20) et qui y amènent de l'argent d'ici sa date — montant, compte d'où il vient, tirelire, date
limite —, dit s'ils le couvrent, sinon ce qui reste. Pour une période à venir, ils se calculent sur sa position
prévue, sans rien supposer fait, et ne se proposent à faire que dans la période du paiement. Un manque ne
« revient » que dans les périodes où il en reste un, ces virements comptés.

Amendé le 30 décembre 2026 (#1050) : une opération prévue compte dans la période de sa date, même finie ; la
libération de cette période se calcule avec elle, et ce qu'elle y change est un mouvement du solde prévu,
listé ; le solde réel d'où part le solde prévu d'une tirelire est celui de son livre (I2).

Amendé le 2 janvier 2027 (#1099) : le solde prévu d'un compte compte aussi ce que la banque annonce sans l'avoir
comptabilisé. Une **opération en attente** n'est pas une quatrième sorte d'opération : elle ne s'enregistre pas au grand
livre, ne se désigne pas, ne se classe pas et ne rapproche rien. La dernière lecture d'un compte (D109) la garde à côté du
fichier, et le solde prévu l'ajoute en mémoire, comme une opération prévue :
- **Ce qu'elle compte** : son montant, à sa date, même passée, dans le solde prévu de son compte ; sans tirelire, au non
  affecté prévu (I2). Datée d'avant l'ouverture du compte, elle ne compte pas. Ni le solde réel, ni une tirelire, ni ce que
  le budget demande, ni une occurrence attendue, ni ce que l'on sait du compte n'en changent.
- **Jamais deux fois.** Elle cesse de compter tant que compte déjà, dans le même calcul, une opération importée qui lui
  ressemble (#577), une saisie du même montant à trois jours près, ou l'occurrence d'un flux qu'elle réaliserait si elle était
  importée (D12, #539). Chacune n'en écarte qu'une par compte où elle compte — pour un virement, une sur chacun de ses deux
  comptes —, reste telle quelle, et rien ne se lie. Toutes se répartissent ensemble, pour en écarter le plus possible : l'ordre dans
  lequel la banque les donne n'y change rien. Ce qui tombe après la date où le solde prévu s'arrête n'écarte rien : jamais deux
  fois, jamais zéro.
- **Sept jours.** Elle vaut du jour de la lecture au septième jour qui suit ; sans nouvelle lecture réussie, elle ne compte plus
  et ne se montre plus.

**Le lissage.** Un lissage est une décision : l'application en propose un, calculé depuis le manque ;
l'utilisateur l'accepte, le modifie ou le refuse. Accepté, il s'enregistre comme une saisie de
montant nul, verrouillée, sur le compte où naissent les dotations de la tirelire (D29), divisée en
sous-opérations datées — des parts fixes sur la tirelire, qui comptent comme des dotations. Ses
sous-opérations dépassent ainsi son montant : c'est l'exception à « leurs montants s'additionnent
jusqu'au sien », et le reste de sa division, négatif — à rebours du « jamais en négatif » de D27 —,
demeure sur le compte réel, sans tirelire. Rien ne se lisse d'office. Le refus s'enregistre aussi :
la réponse (glossaire), lissage retenu ou refus, est une par échéance, désignée par le besoin et la
date de l'échéance ; tant qu'elle existe, la proposition ne revient pas, et le manque qui
resterait se signale toujours. Un refus n'est pas une opération : il ne paraît ni dans les opérations,
ni dans le bilan, ni dans un solde. Une sous-opération datée compte à sa date dans la tirelire et la
catégorie qui valent pour elle ; le compte réel bouge à la date de l'opération. Une part de lissage
passe ainsi, à sa date, du non affecté du compte à la tirelire, sans changer le solde du compte (I2) ;
elle n'est ni une dépense ni un revenu (#184).

Un lissage peut aussi **suspendre une dotation**, en parts négatives : chacune passe, à sa date, de la
tirelire au non affecté du compte, et la dotation de la période — la croisière plus la part — est
nulle, sans toucher la cible ni l'ordre permanent. C'est ainsi que s'accepte la proposition d'une
provision qui a déjà sa cible (D96). La réponse au manque d'une échéance a la forme de celle des
propositions d'ajustement : enregistrée, une par ce à quoi elle répond, d'identifiant tiré de là, avec
les mêmes gestes (#547).

**Plusieurs instances.** Des groupes différents — un couple, une colocation, des amis en vacances
(U6 à U8) — partagent chacun leurs données par leurs clés. Un même navigateur doit pouvoir tenir
plusieurs instances, chacune avec ses clés : un profil (D107) en tient une par jeu de données, une seule
ouverte à la fois par page (#299, `apps/web/src/lib/jeux.ts`). Le partage de certaines opérations seulement, pour une gestion
individuelle, passe par un compte lié (D100).

**Ce qui ne change pas.** Ce qui se fige (D57) ; l'ordre permanent, somme des croisières, et ce qui se
recalcule, qui ne se stocke pas (D60) ; les fenêtres et tolérances du rapprochement (D12) ; les
états d'une opération (D22).

Amendé le 23 décembre 2026 (#626) : la saison d'un **revenu saisonnier** (D48) est rapprochée par autant
d'opérations qu'il en vient, chacune comptant pour son propre montant ; aucune n'est un double. L'opération
bancaire, elle, garde la règle : elle rapproche au plus une saison, et une seule fois. Son lien porte le flux et
le dernier jour du mois de la saison le plus proche. Une saison ne se corrige ni ne se masque par une saisie :
c'est son total de l'année qui se corrige. Elle n'est jamais « attendue, non reçue » (D12).

Amendé le 23 décembre 2026 (#588) : l'ordre permanent que le budget demande n'est plus la seule somme des
croisières ; il compte aussi les charges fixes payées du compte (D60).

Amendé le 23 décembre 2026 (#681) : une opération désigne l'occurrence qu'elle rapproche par son flux et sa date ; quand
le rythme du flux change, cette date désigne l'occurrence qui lui correspond. La correspondance se recalcule à chaque
lecture, au cœur, et ne s'enregistre pas (D89) : aucune opération n'est réécrite (D24), et remettre le rythme d'avant rend
à chacune l'occurrence qu'elle avait. Une **date du rythme** est une date que donnent l'ancrage, l'intervalle et l'unité,
prolongés avant l'ancrage comme après, sans lire ni les mois décochés ni la validité. Une reprise — le lien d'une
opération, bancaire ou saisie, avec une occurrence qu'elle réalise, corrige ou masque — vaut pour une date du rythme,
trouvée dans cet ordre, chaque étape pour toutes les reprises du flux, de la plus ancienne occurrence à la plus récente,
avant l'étape suivante :

1. la même date, si elle est toujours une date du rythme ;
2. si les prélèvements tombaient déjà au nouveau jour : la date du rythme la plus proche de l'ancienne décalée comme la
   **dernière reprise bancaire**. Celle-ci est, parmi les reprises que l'étape 1 laisse et qu'une opération bancaire
   réalise, celle de l'occurrence la plus récente. L'étape ne joue que si la date du rythme la plus proche de cette
   opération bancaire est au moins aussi proche d'elle que son ancienne occurrence, et si l'écart tient dans la fenêtre du
   flux ; le décalage, en jours, va de cette ancienne occurrence à cette date du rythme, et vaut pour toutes les reprises,
   saisies comprises. L'opération bancaire qui reprend une saisie se lit comme une reprise directe ; de plusieurs qui
   rapprochent la même occurrence, celle qui tombe le plus près d'une date du rythme ;
3. pour un rythme en mois ou en années, la date du même mois que l'ancienne ; pour un rythme en semaines, celle de la même
   semaine, du lundi au dimanche ;
4. la date du rythme la plus proche de l'ancienne.

À égale distance, la plus ancienne. Une date déjà prise par une autre reprise n'est pas disponible : la reprise passe à
l'étape suivante. Les étapes 2 et 4, dernière reprise bancaire comprise, ne valent que pour une reprise dont l'ancienne
occurrence est à au moins trois quarts d'un rythme de celle de toute autre reprise du flux : un rythme rallongé laisse des
reprises en trop, et elles ne prennent pas une occurrence à venir. Des opérations qui rapprochent la même occurrence (un double rapprochement, #481) vont
ensemble. Sans correspondance, ou quand la date trouvée n'est pas une occurrence — mois décoché, hors de la validité,
avant l'ancrage —, l'opération reste rapprochée de son flux et ne prend la place d'aucune occurrence. Un flux qui n'arrive
qu'une fois n'a qu'une occurrence : si une seule des siennes est reprise, cette reprise vaut pour elle, quelle que soit la
nouvelle date.

### D89 · Le cœur calcule, l'interface affiche ; ce qui se stocke

- Cœur (`packages/core`) sans dépendance à Svelte ni au navigateur ; tout calcul y est testé
  (vitest, `pnpm test`). L'interface (`apps/web`) ne fait qu'afficher et saisir.
- Montants en centimes entiers signés ; dates `AAAA-MM-JJ` ; `deletedAt` au lieu de supprimer ;
  jamais stocker ce qui se recalcule (soldes, plan, soldes à régler). Écritures locales uniquement
  via `LedgerStore.upsert/remove/setSetting`, qui datent la ligne entière (D58) ; ce qui vient d'une
  autre instance passe par `LedgerStore.receive`.
- L'exemple livré dans l'application est inventé : aucune donnée bancaire réelle.

### D91 · Des bêtas, puis le verrou du format

Un numéro de version porte une promesse. Les versions `v0.x`, socle et versions d'usage, sont des
**bêtas** : publiées par leur tag et utilisables, elles laissent le format du fichier libre de
changer d'une version à la suivante (D30), et le disent à l'utilisateur avant qu'il y
mette de vraies données (C4, C5). `v1` est la **première version publique** : elle pose le
**verrou** du format — à partir d'elle, tout changement de format fournit une migration ou reste
rétrocompatible (D30). Elle vient quand ce qui fait bouger le format a été exercé : son entrée dans
`docs/versions.md` le nomme.

### D93 · Un seul stockage ; le budget JSON, un format d'échange

Le porteur voulait reprendre un budget tenu ailleurs sans refaire l'assistant ni fabriquer un
fichier SQLite (#366). Séparer le stockage — le budget en JSON, les opérations en SQLite — a été
examiné et écarté : deux fichiers à sauvegarder ensemble (C5), des références d'une sous-opération ou
d'un rapprochement qui franchiraient la frontière, deux mécanismes de synchronisation (I8) et deux
formats à versionner (D30).

Il n'y a donc qu'**un seul stockage, le fichier SQLite** (D08, D58). Le **budget JSON** est un format
d'échange du budget sans ses opérations, aux mots des tables (D42), décrit dans
`docs/format-budget-json.md`. Le cœur le lit tout ou rien, par la même vérification qu'un fichier
ouvert (D58), et il **entre par l'assistant** (#367) : il n'est ni une sauvegarde ni un second
fichier. Son format porte son nom et sa version ; une version que l'application ne lit pas est
refusée en le disant, et le format est libre de changer jusqu'à `v1`, comme celui du fichier (D30,
D87, D91).

**Le budget JSON définit les parties qu'il contient** (#378, version 2 du format) : chaque table
présente, et chaque clé de réglage présente, définit entièrement cette partie du projet — une ligne
qu'elle ne nomme pas n'y existe pas —, et une partie absente n'est pas définie. Il se lit seul, sans
le projet ; un identifiant absent se déduit du nom. Il est aussi **le brouillon de l'assistant** :
l'assistant, complet ou partiel, garde l'état qu'il a lu des parties qu'il couvre, et **la
validation n'applique que la différence** entre le fichier et cet état lu — ajouts, modifications,
retraits en suppression logique —, au projet du moment ; pour un import, l'état lu est le projet du
moment. Ce qui a changé ailleurs entre-temps reste ; une ligne que la différence touche et que le
projet a changée depuis l'état lu est un conflit, qui **suit la règle de la synchronisation** (D58) :
la version de l'application, la plus récente, est retenue, et le conflit est rendu avec la ligne, la
version retenue et l'écartée. La différence et les conflits se lisent avant d'appliquer (I10), et le
projet qui en résulterait passe par la vérification d'un fichier ouvert, tout ou rien. La version 1,
où une ligne du projet absente du JSON restait, est refusée.

**Amendement du 23 décembre 2026 (#718) : une ligne retirée se désigne encore.** L'application d'un
budget vérifie le projet obtenu comme un fichier ouvert, lignes supprimées comprises : une ligne
qu'elle retire reste dans le fichier avec sa date de suppression (D58), et une ligne qui la désigne ne
fait pas refuser. La différence dit, avant d'appliquer, ce qui désigne encore chaque ligne retirée :
les opérations, les automatismes et les lignes du budget (I10). Cette règle remplace les exceptions
faites pour les ordres enregistrés (#407) et pour le solde initial (#483).

**Amendement du 24 décembre 2026 (#761) : le budget JSON porte aussi les automatismes.** Ils ne sont pas
du budget (D96) : le format les transporte, le plan ne les lit pas. L'ordre de leur liste est leur rang,
le premier l'emporte (D23, D31), sans clé dans le fichier. Ils se lisent à la différence, avec le reste,
sans étape de l'assistant ; un budget JSON qui ne les définit pas n'y change rien. La validation qui les
change les rejoue tous sur les opérations, après l'aperçu de celles qui changeront (D22, D23, D33, I10).

**Amendement du 27 décembre 2026 (#940) : un budget JSON peut être enveloppé.** Le fichier chiffré `.tirelire` (D107) le porte tel
quel, sans que son format ni sa version changent ; en clair, il entre toujours.

Amendé le 30 décembre 2026 (#1014) : l'écran Automatismes enregistre un budget JSON réduit à `automations`, que l'application reprend comme tout budget JSON. Il sort en clair, même d'un appareil protégé, après un avertissement (D107, amendement #1014).

### D94 · Une section par partie du budget, écrite une fois

Chaque partie du budget — comptes, revenus et charges fixes, tirelires, catégories, et plus tard les
ordres permanents — est une **section** : ses lignes, leur correction sur place, le formulaire
d'ajout et ses aides (#214), les raccourcis de l'exemple (D46) et l'aide qui explique le concept (D111).
Elle est écrite une fois, et sert à deux endroits : l'étape de l'assistant et l'écran de
Configuration. D'un endroit à l'autre ne changent que :

- **où elle écrit** : le brouillon de l'assistant (D40, #210), ou le projet ;
- **le garnissage d'office** : sur un projet vierge, dans l'assistant seulement (D46) ;
- **les champs montrés** : les simples dans l'assistant (I4) ; dans un écran, en plus, le panneau
  des champs avancés (D59) ;
- **le rangement des cartes et ce qu'une carte montre**, quand la partie en a : pour les tirelires,
  par genre de besoin, une étape chacun, dans l'assistant, chaque carte avec les besoins du genre de
  l'étape ; par compte de placement dans l'écran Tirelires, chaque carte avec tous ses besoins.

Rien d'autre ne diffère : ce que l'assistant fait se fait hors de lui par construction (I11), et ce
qui est proche partage le même code (principe 13). Ce qui se calcule sur les données de
l'utilisateur — le lissage proposé, l'évolution d'un ordre, l'adaptation du train de vie — ne passe
pas par une section. La section Tirelires est la première (#361) ; l'écran Tirelires l'emploie
(#369), les autres parties suivent.

**Depuis l'écran de sa partie, l'assistant s'ouvre sur la seule section de cet écran** (#363) : ses
étapes, puis le résumé qui valide. Il y garde ce qui distingue l'assistant — le brouillon (D40), le
garnissage d'office d'un projet vierge (D46), les champs simples (I4) —, et
sa validation n'écrit que ce que la section a changé (D93) : les autres parties du budget restent
ce que le projet porte. L'application ne tient qu'un assistant à la fois : quand l'un a des
changements non validés et qu'on en ouvre un autre, rien ne les remplace sans accord ; le même se
reprend. Une partie qui devient une section reçoit ce point d'entrée par la même règle.

### D95 · Une série se constate, et propose un flux

Une **série** est ce que l'historique montre d'un flux qui n'existe pas encore : des opérations de
même compte, même sens, même contrepartie et même motif de paiement qui se suivent à un écart
régulier (#456, #511). Elle se
constate sur des opérations enregistrées, elle ne se devine pas (principe 1.3) ; elle propose un flux,
que l'utilisateur corrige et valide, et ne s'enregistre jamais : elle se recalcule (D89). Écarter une
proposition n'enregistre rien.

**La contrepartie et le motif de paiement** se lisent du libellé et du libellé complet. La
contrepartie est ce qui suit `DE:`, `POUR:` ou `VERS:`, jusqu'au mot-clé suivant ; sans ces
marqueurs, pour une échéance de prêt, le prêt et son numéro, sinon les mots du libellé — pour un
prélèvement, son créancier. Le motif de paiement est ce qui suit `MOTIF:`. Des deux sont retirés le
vocabulaire bancaire que le motif proposé retire déjà (D39), les montants, les dates, les noms de
mois, en entier ou abrégés, et les références — les nombres et les mots qui portent des chiffres —,
le numéro d'un prêt excepté. Quand un libellé sans marqueur ne laisse aucun mot, sa contrepartie
garde ses mots qui mêlent lettres et chiffres ; un champ marqué qui reste vide ne donne aucune
contrepartie. Les opérations se groupent par compte, sens, contrepartie et motif de paiement. Le
motif de paiement n'entre dans le groupe que s'il est stable : celui qu'une seule opération de même
compte, même sens et même contrepartie porte ne compte pas. Une opération sans contrepartie lue
rejoint le groupe de même compte, même sens et même motif de paiement qui en a une, quand il n'y en
a qu'un ; sinon, elle reste dans le sien. Une opération dont rien ne se lit ne fonde aucune série.

**La série.** Trois opérations au moins — deux si l'écart est d'un an —, toutes bancaires, vivantes,
qui n'en rapprochent aucune autre, non marquées ponctuelles, du même groupe ; un virement interne
n'en fonde une que s'il peut devenir un ordre (#434). Leur écart est une semaine, un mois, trois
mois ou un an : la plus ancienne fixe les dates, chacune des suivantes tombe à la date suivante de
l'écart, à 1 jour près pour une semaine, à 5 jours près sinon, au calendrier de D47 ; et aucune
autre opération du même groupe, qui n'en rapproche aucune autre, ne tombe entre la première et la
dernière — sauf une opération d'un autre montant entre des opérations d'un même montant, au centime
: celles-ci forment la série qu'elles formeraient seules, et les séries du reste du groupe se
cherchent ensuite, sans elles, qui n'y sont ni membres ni intrus. Une opération par carte — son
libellé commence par `CARTE` ou `CB` — ne fonde une série qu'avec des opérations par carte du même
montant, au centime ; elles se cherchent des séries montant par montant, les autres montants ne les
coupant pas. Les opérations par carte d'un groupe et ses autres opérations ne se coupent pas :
aucune n'est l'intrus de l'autre. Chaque opération fonde au plus une série ; quand une suite plus
longue est possible en partant de la plus ancienne, elle l'emporte. Les opérations qui rapprochent
déjà une occurrence d'un flux n'en fondent aucune.

- **Trois, deux pour un an.** Un écart observé une seule fois ne dit rien d'un rythme ; trois
  opérations donnent deux écarts qui concordent. Une charge annuelle ne se montre que deux fois sur
  deux ans d'historique : sans cette exception, aucune provision ne naîtrait des séries d'un
  historique de 12 à 24 mois. Un écart isolé ne compte pas dans ces nombres (#953, ci-dessous), et une
  série hebdomadaire par carte en demande neuf.
- **Cinq jours.** C'est la fenêtre que le produit pose déjà aux flux qu'il propose. Pas davantage : la
  paie de décembre versée six jours avant le 25 n'entre pas dans la fenêtre du flux, et ne s'y rapproche
  que désignée, à la main (#445) ou avec la série dont elle est un écart isolé (#953, ci-dessous).
- **La même contrepartie, le même motif de paiement.** Une banque écrit dans le libellé ce qui change
  à chaque occurrence — le capital amorti d'une échéance, le mois d'une paie, une référence — et
  change parfois la forme du libellé en cours d'année : groupées par leur libellé entier, ces
  opérations ne formeraient pas de série. Ce qui ne change pas est à qui l'on paie, ou de qui l'on
  reçoit, et pour quoi : la contrepartie et le motif de paiement, lus des mots que la banque écrit,
  dont seuls les mots variables sont retirés ; rien ne se devine (principe 1.3). Un libellé qui change
  de forme forme une série quand sa contrepartie ou son motif de paiement se lit encore ; la sélection
  à la main reste ouverte pour le reste. Un motif de paiement porté une seule fois ne dit rien d'un
  flux : il ne sépare pas cette opération des autres de sa contrepartie. Une opération sans
  contrepartie ne rejoint un groupe que s'il est le seul à pouvoir l'accueillir. La notion de
  ressemblance reste celle de la sélection d'un flux (D24) : les opérations d'une série sont, une à
  une, celles que le flux proposé reconnaît (principe 13).
- **Les mots qui mêlent lettres et chiffres.** Ils sont d'ordinaire une référence, qui change à
  chaque occurrence, et se retirent. Mais quand le libellé n'a rien d'autre que le vocabulaire
  bancaire et ces mots — `PRLV ABONNEMENT3` —, les retirer ne laisserait rien à lire, et ces
  opérations, dont le repérage trouvait déjà la série (#458), n'en fonderaient plus : le mot qui
  reste est alors ce qui nomme le créancier. Un champ marqué vide ne se comble pas ainsi : la banque
  y a dit qu'il n'y a pas de contrepartie, et rien ne se devine (principe 1.3).
- **Des montants qui reviennent chacun à leur rythme.** Deux ordres vers le même bénéficiaire, le
  même jour, ou une prime au libellé d'une paie fixe, sont deux flux, que leur montant distingue :
  l'un ne coupe pas l'autre. Un montant qui change d'une période à l'autre — un loyer revalorisé —
  reste une seule série, variable : seule une opération d'un autre montant qui tombe entre des
  opérations d'un même montant perd son rôle d'intrus.
- **La carte.** Une dépense par carte de montant variable — les courses — relève d'une enveloppe,
  non d'un flux (#459) ; un abonnement par carte se paie au même montant chaque fois. Aucune série
  d'opérations par carte ne propose donc de flux variable. Une opération par carte et les autres
  opérations de son groupe ne se coupent pas : l'intrus coupe parce qu'il pourrait être une
  occurrence hors de son rythme, et une opération par carte, qui ne fonde de série qu'avec des
  opérations par carte, ne peut être l'occurrence d'un flux d'opérations qui ne sont pas par carte,
  ni l'inverse : elle ne dit rien de leur rythme. Un `CARTE … NETFLIX` de 3 € entre des `PRLV SEPA
  NETFLIX` ne coupe pas leur série. Une série hebdomadaire par carte compte au moins neuf opérations
  (#953, ci-dessous) : trois achats au même prix, à sept jours, sont des courses avant d'être une charge.
- **Un intrus ou un trou coupe la série.** Un écart isolé n'est ni l'un ni l'autre (#953, ci-dessous) :
  une opération y tient lieu de l'occurrence. Le repérage ne dit que ce qu'il constate : une série
  interrompue en donne deux, et le flux de la première reconnaît, par sa sélection, les opérations
  d'après la coupure qui tombent sur ses dates.

**Le flux qu'elle propose**, par le même code que le flux fait d'une opération ou de plusieurs
opérations désignées ensemble : son compte, son sens, son motif — ce qui est commun à toutes ses
opérations : les mots que portent tous leurs libellés, dans l'ordre, sans les mots variables, car
une série voit plusieurs opérations et peut seule dire ce qui y varie —, son nom, fait des mots de
ce motif, et la ventilation que portent ses opérations, toutes la même, sinon aucune (D24) ; pour
rythme, l'écart de la série, et pour fenêtre, 1 jour pour une semaine, 5 jours sinon. Quand ce qui
est commun ne garde que du vocabulaire bancaire ou des lettres seules, ou ne reconnaît pas chacune
de ses opérations, le motif est celui que propose un automatisme créé depuis chacune, s'il est le
même pour toutes (D39), sinon celui d'une sélection de ses opérations (D26), et le nom se tire du
motif comme pour une opération seule ; une série dont aucun de ces motifs ne reconnaît toutes les
opérations ne propose pas de flux, et n'est pas rendue. Sans série, le rythme est inconnu :
l'utilisateur le donne, et le flux ne s'enregistre pas avant. Les montants tous égaux au centime
font un flux fixe ; différents, un flux variable, à leur moyenne, avec la plus petite tolérance par
pas de 10 % qui les reconnaît tous (D12) — un loyer revalorisé passe ainsi en flux variable, à
confirmer à chaque ligne, ce qui est prudent et se corrige. Un virement du principal vers un compte
d'accueil est un ordre permanent (D57), décrit comme celui que le plan propose ; il est mensuel
quand aucune série n'en constate un autre, comme l'ordre que #434 fait d'un virement, et se fait
sans budget : sa ventilation est celle que le plan propose quand le budget demande un ordre vers ce
compte, celle de l'opération sinon (D21).

Ce repli tient au principe 13 : les opérations d'une série sont celles que son flux reconnaît. Un
motif fait de `PRLV` seul reconnaîtrait tous les prélèvements, et un motif qui manque une opération
de la série proposerait un flux qui ne reconnaît pas ce qui l'a fondé ; plutôt que l'un ou l'autre,
le motif que l'application propose déjà pour une opération ou pour une sélection, et, si aucun ne
convient, rien : la sélection à la main reste ouverte.

**L'ancrage** est dans D60 : la plus ancienne occurrence que l'utilisateur valide. C'est la date de
cette occurrence, qui se désigne par son flux et sa date (D88) — la date du rythme proposé que
rapproche la plus ancienne opération validée —, et non la date de cette opération ; sans
rapprochement validé, c'est la plus ancienne des opérations qui fondent le flux. Ancré sur la date
de l'opération, le flux décalerait son rythme de quelques jours et ne reconnaîtrait plus toute sa
série. Seul bord : un ancrage qu'un mois plus court a ramené (le 30 novembre d'un rythme du 31) fixe
le jour des dates suivantes, comme tout ancrage (D47) ; le format ne sait pas dire « le 31 »
autrement, et ne change pas.

**Une série arrêtée** (#532). Soit L la date de la dernière opération importée vivante du compte de
la série. La série est **arrêtée** quand la date de son rythme qui suit celle que réalise sa dernière
opération — les dates fixées par sa plus ancienne opération, au calendrier de D47 —, augmentée de sa
tolérance (1 jour pour une semaine, 5 jours sinon), est antérieure à L : une occurrence attendue
manque. Sinon, elle est **en cours**. Une série arrêtée ne se propose pas comme un flux en cours :
elle ne montre pas de date prochaine, le nombre de séries proposées ne la compte pas, et sa liste, à
part, ne s'ouvre qu'à la demande, avec les mêmes gestes. Gardée, elle donne un flux clos (D50) : sa
date de fin, F, est la plus tardive de la date de sa dernière opération et de celle de l'occurrence
que cette opération réalise ; toutes ses opérations sont reprises, et après F le flux ne produit
aucune occurrence, ni dans le plan ni dans les manques. Le panneau qui la garde dit cette fin avant
tout enregistrement, et offre de la refuser (« La série continue ») : le flux est alors gardé sans
date de fin, comme celui d'une série en cours. Être arrêtée ne s'enregistre pas : cela se recalcule,
comme la série.

- **Une seule occurrence manquée, une fois sa tolérance passée.** L'absence se relève dès la première
  fois (porteur, 20/12). Et parce qu'être arrêtée ne s'enregistre pas et que la fin présumée
  s'approuve ou se refuse en gardant la série, un report pris pour une fin ne coûte rien.
- **La dernière opération importée du compte.** Une série se constate, elle ne se devine pas
  (principe 1.3) : la date du jour arrêterait toutes les séries d'un import ancien, et la dernière
  opération d'un autre compte, celles d'un compte dont l'import s'arrête plus tôt. Le même historique
  lu à toute date donne les mêmes séries arrêtées.
- **F, la plus tardive des deux dates.** Une occurrence se désigne par son flux et sa date (D88) :
  ainsi la dernière reprise tient, que l'opération soit en avance ou en retard sur sa date, et
  l'occurrence suivante tombe après F.
- **Un trou coupe toujours la série.** Une série interrompue puis reprise en donne deux : le tronçon
  ancien, arrêté, se range avec les séries arrêtées, et le vivant se propose en cours. Quand le flux du
  tronçon vivant est gardé et que son motif reconnaît les opérations du tronçon ancien, celui-ci est
  porté par le budget et sort de la liste, comme toute série que le budget porte (#458, point 7) ;
  aucune règle de rassemblement ne s'ajoute (principe 13).

**Ce que le budget porte** (#458 ; précisé par #849). Un flux enregistré vivant, de son compte et de
son sens, dont le motif de libellé reconnaît toutes les opérations d'une série, la porte : elle ne se
propose plus, quels que soient ses montants et ses dates. Sauf quand elle est **une autre charge** : le
montant du flux ne la reconnaît pas (D12), et ce flux a déjà, à des occurrences de ses opérations
(à sa fenêtre près), d'autres opérations à lui — des opérations importées qui le rapprochent, ou de son
libellé et de son montant. Arrêtée ou non, elle suit la même règle.

Une série que le flux reconnaît par son libellé **et** son montant est aussi une autre charge (#861) quand,
aux occurrences de la plupart de ses opérations, ce flux a déjà d'autres opérations **rapprochées** de lui,
et aucune de celles de la série. Sans opération rapprochée à ces occurrences, le flux la porte.

- **Deux charges d'un même créancier.** Deux prélèvements de même libellé, le même jour, que seul leur
  montant distingue, sont deux flux : garder l'un ne fait pas disparaître l'autre. À un montant proche, dans la
  tolérance du flux (D12), ou égal, ce sont les opérations déjà rapprochées qui les distinguent : une
  occurrence qu'une autre opération réalise n'attend pas celle de la série.
- **La plupart, et non une seule.** Une occurrence isolée rapprochée d'une autre opération — un paiement
  fait deux fois, une opération désignée à la main — ne fait pas revenir la série du flux.
- **Un montant qui change reste porté.** Un loyer gardé puis revalorisé n'a pas, aux mêmes
  occurrences, une autre opération à l'ancien montant : le proposer à nouveau le compterait deux fois.

Amendé le 22 décembre 2026 (#513) : une série mensuelle peut sauter les mêmes mois deux années de suite.
Ses opérations tombent chacune, à 5 jours près, à la date suivante du rythme mensuel restreint aux mois
que portent les dates qu'elles rapprochent, et chaque mois sauté tombe au moins deux fois entre la
première et la dernière. Le flux qu'elle propose porte ces mois (D47). Un mois qui ne manque qu'une année
est un trou, qui coupe la série : une fois ne dit pas que le mois est sauté (principe 1.3). À longueur
égale, l'écart d'une semaine, d'un mois, de trois mois ou d'un an l'emporte. Un mois où le groupe porte
une opération d'un autre montant à la date du rythme n'est pas sauté, sauf si cette opération est d'une
série de son propre montant : un montant qui varie certains mois reste celui d'une seule série, variable.
L'arrêt (#532) se lit sur ces mêmes dates : un mois sauté n'est pas une occurrence manquante.

Amendé le 25 décembre 2026 (#850) : quatre cas où un flux régulier se lisait coupé, absent ou mêlé à un autre.
Aucune de ces règles ne touche les opérations par carte.

- **Le versement avancé ne fixe pas les dates.** La plus ancienne opération fixe les dates de la série, sauf quand la
  même série — le même écart —, partie de l'opération suivante, va plus loin, ou aussi loin avec un écart isolé de
  moins. Quand le relevé commence par une paie de décembre versée six jours avant le 25, cette paie, prise pour départ,
  décalait toutes les dates, et un salaire toujours versé se disait arrêté. Au milieu de la série, elle en est un écart
  isolé, et les mois d'avant n'en sont plus séparés (#953, ci-dessous).
- **Un motif répété porte la contrepartie.** Quand un libellé répète `MOTIF:` et ne donne pas de contrepartie, le
  dernier donne le motif de paiement, et les mots que le premier porte en plus donnent la contrepartie :
  `VT VERS : 900 … MOTIF: PROVISIONS M. DUPONT REF: 900 MOTIF: PROVISIONS` se lit `PROVISIONS`, à `DUPONT`, comme la
  forme `POUR: M. DUPONT`. Il faut que le premier reprenne tous les mots du dernier : c'est la banque qui, en répétant
  le motif, montre ce qui n'en est pas ; un seul motif, ou deux motifs différents, ne disent aucun nom (principe 1.3).
- **Un motif qui change ne sépare pas ce qui se suit comme un seul flux.** Des opérations de même compte, même sens,
  même contrepartie lue et même montant, au centime, dont les motifs de paiement diffèrent, forment une seule série
  quand, prises toutes ensemble, elles se suivent à un écart régulier. Celui qui paie écrit le motif et peut le
  changer d'un mois à l'autre. Si une seule n'y tombe pas, les motifs les séparent : un loyer le 5 et un garage le 20,
  au même montant, sont deux flux. Et quand l'une est, sans cette règle, d'une autre série, celle des deux qui
  prolonge l'autre l'emporte ; à défaut, la plus longue. Une série en prolonge une autre quand, au même écart, elle en
  reprend toutes les opérations depuis sa propre première, et va plus loin : un loyer augmenté puis au motif changé,
  ou l'inverse, est en cours, et l'ancien est une série arrêtée. Mais un virement ponctuel, du montant qu'une série
  variable portait un an plus tôt, ne lui retire pas une opération pour en faire une paire annuelle.
- **Le libellé entier avant le montant.** Les opérations d'un groupe au même libellé entier forment la série qu'elles
  formeraient seules quand elles se suivent toutes à un écart régulier, même si d'autres opérations du groupe tombent
  entre elles, le jour de la première et celui de la dernière compris ; les séries du reste se cherchent ensuite, sans
  elles. Deux contrats du même assureur ne diffèrent que par leur numéro, que la lecture retire ; le libellé entier
  les distingue, même quand le montant change. Mais un libellé peut aussi ne différer que par un mois, qui revient
  chaque année : là aussi, la série plus longue l'emporte, sauf si l'autre la prolonge, et une paie mensuelle au
  libellé `PAIE DE MARS` ne se défait pas en paires annuelles.

Le même jour, les opérations se rangent par leur montant, puis leur libellé, leur libellé complet et leur compte,
avant leur identifiant, qui change à chaque import et ne départage que des opérations en tout semblables : le même
relevé donne les mêmes séries, aux mêmes montants, dans le même ordre.

Amendé le 28 décembre 2026 (#953) : un écart isolé ne coupe pas une série. Une échéance majorée un seul mois, ou un
salaire avancé en décembre, donnait une série arrêtée puis une série en cours amputée, et une charge trimestrielle ou
annuelle s'y perdait. Aucune opération par carte ne tient lieu d'une occurrence, et leur série ne porte aucun écart ;
ces règles ne s'étendent pas non plus aux opérations que #850 réunit par-dessus des motifs différents, ni aux dates
d'une série qui saute des mois (#513) : un écart de date y coupe.

- **Un écart n'est pas un trou.** Dans l'écart, une opération, et une seule, tient lieu de l'occurrence ; dans le trou,
  il n'y en a aucune, et le trou coupe toujours. Rien ne se suppose donc sans opération (principe 1.3), et l'arrêt se
  dit toujours dès la première occurrence manquée (#532).
- **L'écart de date.** Une série continue par-dessus une opération qui tombe hors de sa tolérance quand cette opération
  est du même groupe, peut fonder une série, n'est d'aucune autre, porte un montant proche — entre la moitié et le
  double de celui de l'occurrence précédente, bornes comprises —, tombe à quinze jours au plus de la date attendue,
  trois pour une semaine, et est la seule dans ce cas pour cette date. Une opération que le relevé lu sans écart range
  avec la première de la série compte aussi dans ce nombre : une série ne perd pas sa première opération pour en choisir
  une de deux. N'y compte pas une opération au montant habituel d'une autre charge du groupe qui l'attend (« Plusieurs
  charges majorées ensemble », ci-dessous) : elle est à celle-ci. L'occurrence suivante revient à la date que fixe la
  plus ancienne opération ; ou bien l'écart est la dernière occurrence, et aucune opération du groupe, d'un montant
  proche, hors des autres séries, ne vient après. Quinze jours sont la demi-période d'un flux mensuel : au-delà,
  l'opération est plus près d'une autre occurrence. La fenêtre du flux proposé reste de 5 jours (#445).
- **L'écart de montant.** Une opération à la date attendue, d'un autre montant que la précédente et la suivante, égales
  entre elles au centime — à la dernière occurrence, que les deux précédentes, égales entre elles, si rien de proche
  n'y vient non plus après —, est un écart. Il ne
  coupe pas la série, même quand d'autres charges du groupe tombent entre ses opérations ; son montant doit alors être
  proche, sans quoi rien ne dirait qu'il est de cette charge plutôt que d'une autre ; et, faute d'opération au montant
  habituel, une opération à la date attendue passe avant celles qui en sont plus loin.
- **À qui va une opération que plusieurs charges peuvent prendre** : à celle dont elle est l'occurrence sans écart ; puis
  à celle dont elle porte le montant habituel ; puis à celle dont elle est à la date attendue ; puis aux autres ; à
  égalité, à aucune. Une opération au montant habituel d'une charge est la sienne, même en retard : une charge d'un
  autre montant ne la lui dispute pas, et deux contrats passés ensemble une semaine plus tard, chacun à son montant,
  gardent chacun leur série.
- **Plusieurs charges majorées ensemble.** Un créancier qui majore ses contrats le fait le même mois. Une charge attend
  à une date quand aucune opération à portée ne porte son montant, et que ce montant se lit à la date d'avant et à celle
  d'après, au même rythme — aux deux dates d'avant quand il ne revient plus. Les opérations qui peuvent tenir lieu et
  les charges qui attendent, reliées par un montant proche, directement ou de proche en proche, s'apparient dans l'ordre
  des montants quand elles sont en même nombre : une charge et une opération en sont le cas le plus simple. Si les nombres
  diffèrent, rien ne dit laquelle manque, et rien ne se joint. L'appariement ne dépend pas de la charge lue d'abord.
- **Isolé.** La série reprend ensuite à ses dates et à son montant : deux occurrences de suite au même nouveau montant,
  ou à la même nouvelle date, sont un changement, et deux écarts ne se suivent pas. Une opération qui commence une autre
  série n'est pas un écart de celle-ci. Hors de ses écarts, une série compte au moins trois occurrences, deux à l'année,
  quand toutes ses opérations, écarts compris, portent le même montant au centime ; au moins quatre, quel que soit le
  rythme, dès que ses montants diffèrent, que l'écart soit de montant ou de date seule : l'opération jointe par sa seule
  date n'a plus son montant pour dire de quelle charge elle est, et trois chèques à un an d'écart, ou des versements
  sans rythme, feraient une charge en cours. Elle porte au plus un écart, de date ou de montant, par douze occurrences
  entamées, écarts compris ; au-delà, elle se lit comme s'il n'y avait pas d'écarts. La paie de décembre avancée chaque
  année reste ainsi une exception ; un montant qui change tous les six mois varie.
- **À la dernière occurrence, l'écart se joint et se signale**, et le relevé suivant tranche. Un relevé d'une année civile
  finit justement sur la paie avancée de décembre : la couper dirait arrêté un salaire toujours versé.
- **Ce que l'écart change au flux.** Le montant du flux ne compte pas les écarts de montant : une échéance fixe le reste.
  Un écart de date au montant habituel y compte. Le motif du flux reconnaît toutes les opérations de la série, écarts
  compris ; l'écart sort de sa tolérance ou de sa fenêtre, et se rapproche parce qu'il est désigné avec la série, de
  l'occurrence dont il tient lieu, même quand une voisine est plus proche en jours.
- **L'écart se dit**, sans rien demander : la ligne de la série, au Bilan, et `series-reperees` rendent chacun, avec le
  jour de l'opération et, selon le cas, la date attendue, le montant habituel, ou les deux. Il se recalcule (D89).
- **Les deux lectures de la carte.** La règle du même montant (#511), l'intrus entre carte et hors carte, et la réunion
  de deux motifs (#850) lisent le libellé seul, commençant par `CARTE` ou `CB`. Les deux règles d'ici — aucun écart,
  neuf achats à la semaine — lisent aussi le libellé complet, et `CARTE` ou `CB` précédé ou non de `PAIEMENT`, `ACHAT`
  ou `FACTURE`, avec ou sans `PAR` : un export peut donner un libellé court, et mettre celui de la banque, qui dit la
  carte, dans une autre colonne. Étendre cette lecture à la règle du même montant couperait un abonnement en cours dont
  le prix change.
- **Neuf achats par carte, à la semaine.** C'est deux mois, la durée que demandent déjà trois mensualités. Un abonnement
  par carte se paie au mois ou à l'an, et garde ses minimums ; hors carte, un virement hebdomadaire garde le sien : son
  bénéficiaire et son motif le disent déjà.

### D96 · Le budget se déclare, le réel propose

Précise D29, D52 et D57 (#468). L'application a trois parties, chacune avec sa grandeur :

- **le budget** — des montants par période : revenus, charges fixes, dotations (D29), ordres
  permanents qu'elles demandent et leur ventilation (D60), marge. Aucun solde ;
- **l'historique** — les opérations et leurs états : import, saisie, ventilation, automatismes,
  rapprochements (D22, D88) ;
- **le suivi** — des soldes à une date et des écarts : soldes réels et prévus des comptes et des
  tirelires, non affecté, manques, attendus non reçus (D88), virements tirés du réel — complément
  exceptionnel, à rapatrier, écarts entre comptes (D20, D52), règlements (D04) —, et les propositions
  d'ajustement qu'il en tire. Le suivi vit dans le Bilan, sauf s'il l'alourdit au regard des standards
  ergonomiques.

**Le budget se déclare, et ne bouge pas avec le réel.** Il est ce que l'utilisateur a déclaré et
validé : un besoin compte, chaque période, sa croisière, plus la part d'un lissage décidé ; un
versement, sa part déclarée (D29, D48). Le placement voulu (D38) dit seulement où dort la dotation,
une part fixe y restant un plafond de position : c'est la seule lecture d'un solde dans ce que le
budget demande ; elle change l'ordre demandé, jamais la dotation, et l'écart avec un ordre enregistré
se propose sans réécriture (I10, D60).

**Ce que le budget compte d'un lissage décidé** — ajouté le 22 décembre 2026 (#666). Pour chaque période
et chaque tirelire vivante, le budget compte toutes les parts de lissage décidé datées dans la période
que le solde de la tirelire compte, une fois chacune, quel que soit leur signe : celles d'une échéance
en manque, de la suspension d'une provision, du rattrapage d'un déficit. Une tirelire qui s'ouvre en
cours de période n'y est pas dotée, mais ses parts y comptent, sans croisière.

- **La ligne qui porte la part** : celle du besoin que désigne la réponse, s'il est en vigueur dans la
  période ; sinon, celle du premier besoin en vigueur du même genre dans la tirelire, dans l'ordre des
  priorités ; sinon, et toujours pour un versement, une ligne propre à la tirelire.
- **La ligne propre à la tirelire** porte le nom de la tirelire et dit « lissage décidé », avec son
  montant. Elle n'a ni croisière, ni cible, ni priorité, et n'est pas un besoin : elle n'entre dans
  aucun nombre de besoins affiché. Une part négative y rend son montant au budget. Son rang de
  financement est à D06.

L'ordre permanent demandé ne change pas ; le virement de la période porte la part en complément
exceptionnel (D60).

**Ce qu'un flux ventile sur une tirelire** — amendé le 22 décembre 2026 (#585). Ce qu'un revenu ou une
charge fixe ventile sur une tirelire passe par cette tirelire, et ne compte dans le budget que par ce
qu'elle demande ou verse : ses dotations et ses versements. Le reste compte directement, en revenu ou
en charge fixe. La part en réserve est, pour chaque occurrence, ce que l'opération prévue du flux
apporte aux tirelires ou y prend, par le même calcul que les soldes (D24, D27, D88), tirelire par
défaut de la catégorie comprise (D32) ; la part directe est le reste, au centime. Une part qui vise
une tirelire retirée, ou pas encore ouverte à la date de l'occurrence, est directe. La règle est la
même quels que soient les besoins de la tirelire, et un revenu mis en réserve reste un revenu prévu.

**Le réel propose.** Ce que le réel dit du budget — une provision qui a déjà sa cible, un objectif
atteint, un déficit, une réserve qui ne tiendra pas, une marge sous le coussin, un manque — devient
une proposition d'ajustement, le plus tôt possible, que l'utilisateur valide ou refuse ; rien ne
change sans validation (principe 4, I10). De même ce que le réel contredit durablement : un besoin
récurrent, une échéance payée à un autre montant, un placement (#574, ci-dessous) ; et, dès la première
fois, un flux gardé que sa dernière occurrence contredit (#575, ci-dessous).

**Le seuil d'une proposition.** Une variation faible et sans impact gênant — un salaire qui varie
d'une centaine d'euros, une facture d'électricité réelle — ne produit pas de proposition. Une
proposition naît d'un écart qui gêne — un manque à venir, une marge sous le coussin, une réserve qui
ne tiendra pas — ou d'un écart qui dure d'une période à l'autre ; ~~sa durée se fixe avec le calcul
des propositions~~ — amendé le 4 décembre 2026 (#478) : un écart qui ne gêne pas dure quand il se
constate au début de la période lue et au début de la précédente, deux périodes de suite ; sans
période précédente depuis l'ouverture de la tirelire, il ne dure pas. En deçà, la tolérance de
montant et le flux variable absorbent déjà les petites
variations à l'import (D12), et le pas d'arrondi des ordres fait taire les petits écarts d'un ordre
permanent (I10, D60).

**La réserve en attente** — ajouté le 23 décembre 2026 (#665). Une réserve qui verse au budget (D48)
avance l'argent de la prime ou de la saison qu'elle attend ; une réserve que cet argent ramène à zéro ou
au-dessus tient, et son versement ne se propose pas à la baisse.

- **Réserve** : une tirelire dont un versement de part non nulle est en vigueur dans l'une des périodes
  lues ; au Bilan, la période en cours et les trois suivantes.
- **Passage sous zéro** : une suite de jours où son solde prévu (D88) est négatif ; celui qui est en
  cours commence à la date de lecture.
- **En attente** : elle a au moins un passage sous zéro qui commence dans les douze mois suivant la date
  de lecture, et chacun de ces passages revient à zéro ou au-dessus dans les douze mois qui suivent son
  début. Un rythme du versement plus long que douze mois les remplace.

Seul le solde prévu décide : une prime « attendue, non reçue » n'y compte plus (D12), donc ne met pas une
réserve en attente.

*Un point unique.* « À ajuster » dit une réserve en attente une fois, pour son premier passage sous zéro
qui touche une des périodes lues : la part qu'elle avance par période, ce qu'elle avancera au plus — le
point le plus bas du passage —, ce qu'elle attend et quand — ce qui entre dans la tirelire le jour où le
passage finit —, et que le budget ne change pas ; tant qu'elle n'a rien reçu depuis son ouverture, que ce
qui est « Déjà de côté » peut s'indiquer. Ce point n'a ni geste, ni réponse, et disparaît seul. Tant
qu'elle est en attente, ni baisse de sa part, ni rattrapage de son déficit, ni manque de cette tirelire,
ni avertissement « ne porte plus sa part déclarée » ne paraît ; les échéances en manque de la même
tirelire se signalent toujours. Pour toute autre réserve, cet avertissement ne paraît que dans une période
où le solde prévu de la tirelire est négatif.

*La part proposée* à une réserve qui ne tiendra pas — sous zéro sans être en attente — est la plus grande
des deux suivantes, sans dépasser la part déclarée : celle qui garde le solde prévu positif jusqu'à la
veille de la prochaine occurrence du versement ; celle avec laquelle la réserve est en attente, ou ne passe
pas sous zéro, sans que son solde prévu soit plus bas au bout du cycle — douze mois, ou le rythme du
versement s'il est plus long — qu'à la date de lecture. Zéro, avec un manque qui demeure, ne reste que si
aucune part ne remplit ni l'une ni l'autre condition. Limite : après une prime perdue, la part acceptée ne
remonte pas seule ; l'utilisateur la révise (D51).

**Ce que chaque acceptation écrit, et la réponse** (#547). Une proposition d'ajustement s'accepte ou
se refuse ; tant qu'elle attend, les calculs gardent le budget déclaré, et elle n'empêche aucun autre
geste. Chaque acceptation écrit l'une des deux formes déjà connues, à partir de `from`, le premier
jour d'une période qui n'a pas commencé (D50) — pour la marge sous le coussin, le premier jour de la
période lue ~~si elle commence après la date de lecture, sinon celui de la période qui suit la date de
lecture~~ — amendé le 24 décembre 2026 (#755) : elle ne se propose que pour une période qui n'a pas commencé,
c'est-à-dire dont le premier jour suit la date de lecture. La période en cours ne peut plus changer (D50), et
la suivante a déjà sa propre proposition, avec son propre écart :

- la **provision à sa cible** : un lissage (D88) en `s` parts de moins la croisière, au premier jour
  de chacune des `s` périodes à partir de `from` ; sa dotation y est nulle, puis reprend ; sa cible,
  son échéance et l'ordre permanent demandé ne changent pas. Exception (ajoutée le 22 décembre 2026,
  #624) : une tirelire qui porte une charge à montant variable — une échéance dont le flux est marqué
  « montant variable » (D12) — ne fait naître cette proposition pour aucune de ses échéances. Son montant
  est une moyenne : ce que la tirelire retient au-delà de la prochaine facture moyenne doit payer les
  factures fortes, et n'est pas une avance ; le solde étant commun (D28), ce qu'une autre échéance de la
  tirelire semble avoir d'avance peut être cette réserve. Suspendre la dotation après les factures faibles
  retirerait ce qui doit payer les suivantes, et « une facture d'électricité réelle » ne produit pas de
  proposition. Le manque, le déficit et les autres propositions ne changent pas ;
- l'**objectif atteint**, deux gestes : arrêter sa dotation — une nouvelle version de mensualité
  nulle et de même cible — ou relever sa cible — une nouvelle version de même mensualité et d'une
  cible qui dépasse celle en vigueur ; un objectif de croisière nulle ne fait plus naître de
  proposition ;
- la **réserve qui ne tiendra pas** : une nouvelle version du versement, au montant que donne la part
  proposée ; une part proposée égale à la part déclarée ne fait pas naître de proposition ;
- le **déficit** : un lissage d'une part, du déficit, sur la tirelire, au premier jour de la période
  suivante. Exception (ajoutée le 22 décembre 2026, #666) : une tirelire « remise à zéro » (D05) ne fait
  pas naître cette proposition, car la fin de la période efface son déficit (D29) ; une réponse déjà
  acceptée sur une telle tirelire reste comptée, et se retire ;
- la **marge sous le coussin** : d'un seul geste, une nouvelle version de chaque besoin baissé, à sa
  croisière proposée ; qui veut couper autrement révise ses besoins (D51) ; ce que devient la baisse d'un
  matelas est dit par D06. Les baisses comptent le reste d'arrondi (D29 ; ajouté le 24 décembre 2026, #755) :
  ce qu'un besoin demande dans la période lue est sa croisière et ce reste, et, en mois ou en années, la
  nouvelle version vaut exactement `N` croisières proposées, sans reste ; l'acceptation rend ainsi la marge
  au coussin ;
- le **matelas plein** (D98 ; ajouté le 22 décembre 2026, #633) : arrêter sa part — une nouvelle
  version de part nulle et de même montant ;
- le **matelas entamé** dont la part est arrêtée (D98 ; même date) : la reprendre — une nouvelle
  version à la croisière que donne son montant.

Pour ces deux dernières, la réponse concerne le besoin, et l'ampleur gardée au geste est la part pour
le matelas plein, ce qui manque au plafond pour le matelas entamé. La réponse à l'une ou à l'autre cesse
de valoir, comme pour la provision, quand la proposition a cessé de naître. Le cœur, la
ligne de commande et les écrans font le matelas (#756, #757).

Chaque geste qui accepte ou refuse l'une d'elles enregistre une **réponse** (glossaire), acceptée ou refusée, une
par proposition et par ce qu'elle concerne — le besoin pour la provision, l'objectif et le versement,
la tirelire pour le déficit, la période lue pour la marge sous le coussin —, avec l'**ampleur** de la
proposition au geste : `E` pour la provision, la croisière pour l'objectif, la part déclarée moins la
part proposée pour le versement, le déficit, `G` pour la marge. Répondre de nouveau remplace la
réponse ; un refus n'est pas une opération. Tant qu'elle vaut, la proposition reste rendue, marquée
d'elle, avec ses options, et aucun geste ne l'accepte de nouveau. Elle cesse de valoir quand l'ampleur
dépasse l'ampleur gardée de plus que le pas d'arrondi des ordres (un pas nul fait revenir toute
hausse, D60) ; pour la provision, l'objectif, le versement et le déficit, quand la proposition a
cessé de naître — la même qui renaît attend de nouveau ; quand le besoin concerné n'est plus en
vigueur à `from` ; pour une acceptation écrite comme un lissage, quand sa saisie n'existe plus. Un
refus se retire (« Revenir sur le refus ») ; une acceptation écrite comme un lissage aussi, avec sa
saisie (« Retirer le lissage ») ; une acceptation écrite comme une nouvelle version se révise comme
toute version (D51). Pour la marge sous le coussin, une acceptation cesse aussi de valoir dès qu'une
dotation peut de nouveau être baissée (ajouté le 24 décembre 2026, #755) : la proposition attend de nouveau,
et l'accepter remplace la réponse. Sans cela, un nouvel écart de la même période se lirait « acceptée », sans
geste. Une acceptation qui a tout baissé sans suffire vaut encore tant qu'aucune dotation ne peut être baissée,
dans la limite d'ampleur ci-dessus ; un refus n'est pas touché. Une réponse enregistrée pour une période
commencée reste dans le fichier, sans se lire ni rien changer. Les options de chaque proposition — chaque geste qui l'accepte, celui qui la
refuse, la réponse qui vaut et s'il est possible de la retirer — sont rendues par le cœur, de sorte
que toute interface les montre de même. Précisé le 24 décembre 2026 (#570) : une acceptation écrite comme une
nouvelle version remplace elle-même le besoin concerné ; sa réponse vaut jusqu'à la fin de la période du geste.

**Essayer plusieurs propositions, puis les accepter ensemble** — ajouté le 24 décembre 2026 (#570, #632). Au
Bilan, dans « À ajuster », l'utilisateur coche les propositions qu'il envisage et lit ce qu'elles donnent
ensemble, avant et après, sur la période en cours et les trois suivantes : la marge, l'ordre permanent que le
budget demande, ce qui gênerait. Cocher n'écrit rien et ne se garde pas ; seul un geste écrit (I10).

- **Un seul calcul** : les choix s'appliquent à une copie du budget, chacun par son propre geste, et le Plan de
  cette copie est ce qui se montre ; l'acceptation d'ensemble enregistre exactement cela, en une fois, avec une
  réponse par proposition. Si l'une est refusée, rien n'est écrit.
- **L'ordre** est celui de l'écran, chaque choix étant relu sur le budget que les précédents ont changé ; un choix
  qu'ils ont réglé n'écrit rien, et le dit.
- **La marge sous le coussin vient en dernier**, de la première période à la dernière : ses baisses se relisent sur
  ce que les autres choix laissent.
- **Deux propositions qui portent sur le même besoin se contredisent** : l'écran n'en laisse cocher qu'une, et le
  cœur refuse l'ensemble. Une correction de flux porte aussi sur le besoin qu'elle change (D53). La marge sous le
  coussin n'est pas concernée.
- La case d'un objectif atteint vaut « Arrêter la dotation » : relever la cible demande un montant, et ne change ni
  la marge ni les ordres.

« Adopter », dans « Ce qui a été dépensé », laisse place à la proposition de recalibrage quand il s'en lit une pour
la même tirelire : elle écrit la même dotation, et il n'y a qu'un geste (principe 13).

L'hypothèse écartée, une dotation qui suit le solde, ne tenait pas : un besoin à échéance ne
demandait plus rien quand sa tirelire retenait sa cible, un objectif demandait au plus ce qui lui
manquait, un versement ne versait que ce que la tirelire portait. Le budget changeait alors sans
validation, au fil du réel, et mêlait à des montants par période des soldes à une date — le non
affecté du compte principal en est venu à se lire dans le budget, alors que c'est un solde (I2). La
même information, une provision pleine ou une réserve qui s'épuise, devient ici une proposition :
l'utilisateur la voit et décide (#468).

**La saison où il a manqué de l'argent** — ajouté le 23 décembre 2026 (#626). Une fois finie la saison d'un
revenu saisonnier (D48), si le reçu est sous le déclaré, une seule proposition ramène le total de l'année à ce
total moins ce qui a manqué ; elle remplace, pour cette réserve, l'ajustement de la part et le rattrapage du
déficit, qui feraient payer deux fois la même saison faible, et, tant qu'elle attend une réponse, le point de la
réserve en attente. Elle naît si la baisse par période dépasse le pas d'arrondi des ordres, si le solde prévu de la
réserve passe sous zéro avant la fin de la saison suivante, et si le total n'a pas changé depuis la saison ; elle
cesse au premier jour de la saison suivante. L'accepter change le total du revenu, et son versement par une
nouvelle version à la période suivante (D50) ; elle ne renaît pas pour cette saison. Rien de reçu du tout,
l'accepter arrête le revenu et son versement à la fin de la période en cours. En attendant, une réserve en attente
d'une saison la nomme par ce qui en reste à recevoir et ses mois, jamais par une date de versement.

**Ce que le réel contredit durablement** — ajouté le 24 décembre 2026 (#574). Trois propositions de plus,
à partir de `from`, le premier jour de la période suivante. Aucune ne naît sans budget, ni sans opération.
En deçà du pas d'arrondi des ordres, une dotation ou un montant déclaré ne se propose pas à corriger.

- Le **besoin récurrent que les dépenses contredisent**, une proposition par tirelire qui n'a que des besoins
  récurrents. La règle de calibrage du Bilan (#459), lue sur ses six dernières périodes complètes au plus
  (D25), hors ponctuelles (D22), donne le montant proposé. Il se propose quand ce montant, la moyenne et
  chacune des deux dernières périodes sont du même côté de la dotation, et que l'écart dépasse le pas
  d'arrondi et 5 % de la dotation. Une période que l'import ne couvre pas ne se lit pas : elle finit au plus tard
  le jour jusqu'auquel les comptes qui paient les dépenses de la tirelire sont connus (D12). Ce sont ceux qui en
  ont payé pendant les six dernières périodes terminées, à défaut celui de la dernière dépense, à défaut le compte
  principal ; le moins à jour compte. Un compte suivi (D88) est connu jusqu'à sa dernière opération importée, un
  autre jusqu'à sa dernière saisie. Au-delà d'une période de retard, rien ne se propose avant le prochain
  import. Rien ne se propose tant qu'une dépense de ces périodes reste à classer, ou
  à rattacher à la tirelire (D32). Arrêter la dotation demande six périodes,
  sans dépense ou dont la règle de calibrage donne 0.
  L'accepter écrit une nouvelle version du besoin récurrent le plus lourd, au montant qui porte la dotation de
  la tirelire au montant proposé ; s'il n'y suffit pas, le suivant baisse à son tour ; un arrêt les met tous à
  zéro (D50). « Adopter », au Bilan, écrit le même montant quand il suggère la même dotation, mais ne change que
  le besoin le plus lourd.
- L'**échéance payée à un autre montant**, une proposition par besoin qui se répète, sur sa dernière échéance
  payée depuis vingt-quatre mois, dès le premier paiement différent : le prochain manquera d'autant. L'écart
  dépasse la tolérance du flux qui la paie (D12) et le pas d'arrondi ; un montant inférieur attend que la
  fenêtre soit close. Une opération ponctuelle, une dépense unique (D50) et une charge à montant variable
  n'en font pas naître. L'accepter écrit une nouvelle version du besoin au montant payé, et de son prélèvement
  s'il portait le montant déclaré (D51, D53) ; le lissage, s'il en faut un, se propose à part (D88).
- Le **placement que l'argent ne suit pas**, une proposition par tirelire : un écart « à faire » (D20), sans
  date limite, qui se lisait déjà, d'au moins le seuil des virements, au début de la période lue et de la
  précédente, avant leur dotation ; sans aucun virement qui ait apporté de son argent au compte où il manque
  depuis le début de la précédente ; l'un des deux comptes étant connu jusqu'à la période lue (D12, D88). Le
  placement proposé est la position réelle : « le reste » sur le compte où elle a le plus, une part fixe sur
  chacun des autres. L'accepter n'écrit que le placement (D38), sans date : aucun solde ne change. Le virement
  reste proposé.

L'accepter n'enregistre pas de réponse : le budget dit alors ce que le réel dit, et la proposition cesse de
naître. Une opération marquée ponctuelle fait taire les deux premières.

**Après un changement de dotation** — amendé le 25 décembre 2026 (#57). Un budget n'est contredit durablement que
par des dépenses faites sous lui. Une tirelire change de dotation à une période quand celle-ci diffère, de plus que le
pas d'arrondi des ordres, de celle de la période précédente, qui en avait une ; un budget qui naît n'est pas un budget
qui évolue, et un montant corrigé « aussi pour le passé » (D51) n'est pas un changement. Tant que l'une des deux
dernières périodes connues commence avant ce changement, la proposition de recalibrer ou d'arrêter cette dotation ne
se lit pas. À sa place, « Train de vie à tenir » dit, quand les dépenses dépassent la nouvelle dotation de plus que le
pas et de plus que 5 % de celle-ci : les deux montants, la date, la dépense lue (celle de la dernière période connue si
elle est sous le nouveau budget, sinon la moyenne d'avant), de combien dépenser en moins, et où en est la période lue.
Il se lit au Bilan, n'écrit rien et ne se refuse pas : il disparaît seul. Tenir le budget ou le revoir reste le choix
de l'utilisateur.

**Refuser ce que le réel contredit** — ajouté le 24 décembre 2026 (#748) ; amendé le 27 décembre 2026 (#930) :
le placement ne se refuse plus, il demande à quoi sert l'argent (plus bas). Le besoin récurrent et l'échéance se
refusent, et le refus se
retire (« Revenir sur le refus »), comme les autres propositions ; l'accepter demande d'abord de revenir sur le
refus. La réponse concerne la tirelire pour le besoin récurrent, le besoin pour l'échéance.
L'ampleur gardée est le montant proposé moins la dotation, ou le montant payé moins le montant déclaré, avec leur
signe. Le refus tient tant que la proposition ne change pas de fond ;
elle attend de nouveau une réponse :

- quand son ampleur, sans le signe, dépasse celle gardée de plus que le pas d'arrondi des ordres ;
- quand elle change de sens : baisser au lieu de monter ;
- quand, depuis le geste, le réel a cessé de contredire le budget, puis recommence : une période complète revenue
  dans la dotation, une échéance payée au montant déclaré. Corriger à la main le
  montant déclaré à celui qui a été payé le fait cesser aussi ; marquer le paiement ponctuel, non. Limite : la
  réponse ne garde pas l'échéance refusée. Si le refus est donné après une échéance qui n'est pas encore au
  relevé, et le montant corrigé ensuite à la main, un nouvel écart sur cette échéance, ou sur la suivante si
  celle-là n'est jamais payée, se lit déjà refusé ; la ligne reste visible, « Revenir sur le refus » la rouvre,
  et un écart qui dépasse l'ancien de plus que le pas d'arrondi fait tomber le refus ;
- pour l'échéance, quand le besoin n'est plus en vigueur au premier jour de la période suivante.


**Ne pas savoir n'est pas cesser** (D12) : une période où la proposition ne peut pas se lire — import en retard,
aucune opération ce jour-là, opération à classer, fenêtre de l'échéance encore ouverte — ne fait pas tomber le
refus ; seul un constat le fait. Accepter une proposition dont le refus ne tient plus le retire.

**À quoi sert l'argent** — ajouté le 27 décembre 2026 (#930). Hypothèse retenue pour coder, en attente de la
réponse du porteur. Le placement que l'argent ne suit pas pose une question, avec trois réponses et elles seules :

1. « Je vais les virer » : seule la réponse s'enregistre (`refused`, l'écart pour ampleur) ; le virement reste à faire.
2. « Ils restent sur ce compte » : l'acceptation, qui n'écrit que le placement.
3. « À autre chose » — une autre tirelire ouverte et non close, ou le non affecté : une saisie verrouillée de
   montant nul, à la date de lecture, sur le compte où l'argent est, avec deux parts fixes opposées en
   renflouement interne (D49), et la même réponse qu'en 1. Elle se retire comme toute saisie.

Une seule règle : la question ne se pose pas tant que la réponse date du premier jour de la période précédente ou
d'après ; elle revient donc seule à la deuxième période qui suit, quel que soit le montant. Changer le placement,
par tout geste, retire la réponse. Un refus gardé avant #930 se lit comme « je vais les virer » à sa date.
Reprendre sur le compte principal les tirelires d'un compte (D38, #514) enregistre la réponse 1 à la date de
lecture, pour l'argent qui dort encore sur ce compte.

**Un flux gardé que sa dernière occurrence contredit** — ajouté le 24 décembre 2026 (#575 ; porteur, 20 décembre
2026 : « l'absence ou l'évolution de montant ou date doit être relevée dès la première occurrence manquante ou
différente (apres le délai possible de retard d'opération). Cette modification doit être approuvée »). Une proposition
au plus par flux d'un compte suivi, sur sa dernière occurrence constatée — rapprochée, à confirmer, ou attendue, non
reçue (D12) — depuis vingt-quatre mois : corriger son montant, sa date, les deux, ou l'arrêter. Un revenu saisonnier
et un flux « une seule fois » n'en font pas naître.

- **Le seuil est la tolérance du flux, et elle seule**, dès la première occurrence : ni le pas d'arrondi, ni la durée.
  Une date se corrige hors de la fenêtre du flux. Un flux à montant variable ne corrige jamais son montant ; ni un flux
  dont les trois dernières occurrences arrivent hors tolérance à trois montants différents, dont aucun n'est plus vrai
  qu'un autre ; ni le prélèvement d'une échéance provisionnée, dont le montant est traité plus haut.
- **Dans le doute, rien** (D12) : deux opérations pour l'occurrence, une opération qui se propose ailleurs, un double
  rapprochement, une saisie qui corrige ou masque. Une occurrence attendue, non reçue, prend la date de la seule
  opération que le motif du flux reconnaît, au montant déclaré ; le flux se propose à arrêter quand aucune opération
  offerte n'a ni son libellé ni son montant.
- **L'accepter écrit** ce qu'écrivent les gestes qui existent, à partir du premier jour de la période suivante : la
  correction d'un revenu ou d'une charge fixe (D51) ; l'arrêt, à la fin de la période en cours, l'occurrence étant dite
  « N'aura pas lieu » (D88) ; pour une échéance provisionnée, le besoin et son prélèvement ensemble (D53). Le montant
  d'un ordre permanent, lui, s'enregistre aussitôt (D60). Le geste dit aussi que l'opération nommée est celle du flux :
  elle est rapprochée. Un changement de date qui passe de l'autre côté de la coupure laisse le cycle à cheval à l'ancien
  flux, qui se clôt alors ce jour-là, et le nouveau s'ouvre le lendemain ; une échéance provisionnée, qui ne se coupe
  qu'au premier jour d'une période (D50), n'a alors pas de proposition.
- **Aucune réponse ne s'enregistre**, et aucun refus ne s'offre : une exception la fait taire, l'opération marquée
  « ponctuelle » (D22) ou l'occurrence dite « N'aura pas lieu » ; une prime se tait à la paie suivante.
- **Cette fois seulement** (25 décembre 2026, #836) : quand l'occurrence n'est pas reçue et que la seule opération
  reconnue est à une autre date, la proposition offre aussi de reprendre cette opération — elle est rapprochée de
  l'occurrence et marquée « ponctuelle » —, sans changer le flux. C'est le seul cas où une seconde réponse s'offre. Elle ne s'offre pas quand l'opération date d'avant la fenêtre
  et qu'une occurrence antérieure du flux n'est pas reçue (D12).
  Amendé le 28 décembre 2026 (#951) : elle s'offre alors quand l'opération répond à la dernière occurrence, dont elle est la plus
  proche (D12). La même réponse s'offre hors d'une proposition, à toute occurrence non reçue à laquelle une opération répond hors de
  la fenêtre — plus ancienne que la dernière, à un montant hors de la tolérance, ou quand plusieurs opérations y répondent — : le
  flux n'y est pas contredit de façon à le corriger, mais l'occurrence est payée. Et l'arrêt du flux ne se propose pas quand une
  opération répond à sa dernière occurrence : elle est arrivée.

Amendé le 23 décembre 2026 (#588) : les ordres permanents du budget ne sont plus ceux que les seules dotations
demandent ; ce que le budget demande vers un compte est dit à D60. La part des charges ne lit aucun solde.

### D97 · Ranger écrit au clic, composer attend Enregistrer

Deux sortes de panneaux (#81), selon le porteur (13 septembre 2026) :

> L'idée est que l'enregistrement des actions utilisateurs se fait au clic du choix quand il y a une
> liste ou un bouton avec le choix et avec un bouton enregistrer quand c'est un champs libre

> Attention, je vois une différence entre un panneau dans un assistant ou d'une catégorie / comptes /
> tirelire / automatisme / flux et un panneau d'édition d'une opération

**Composer** — assistant, catégorie, compte, tirelire, automatisme, flux prévu, saisie manuelle, qui
crée une opération : les champs se tiennent ensemble, le panneau est un brouillon, « Enregistrer »
écrit et « Annuler » rend l'état d'avant. **Ranger** — le panneau d'une opération, à l'écran
Opérations : l'opération existe avant le panneau et après, et chaque choix y est un acte complet.

Dans le panneau d'une opération, un choix fermé écrit aussitôt la division du niveau ouvert, telle
que le panneau la montre, et l'opération se verrouille au premier choix écrit (D22) ; un choix que le
cœur refuse n'écrit rien. Un champ libre attend « Enregistrer » ; « Fermer » n'a rien à défaire. Ne
sont pas écrits au clic : « Montant fixe » et « Pourcentage », qui vont avec la valeur à taper, et
« Ajouter une ligne ». Le compte d'un virement n'y est pas écrit au clic non plus quand une répartition s'y propose, puisqu'elle va
avec des montants à lire et à corriger (#877, D21).

Amendé le 29 décembre 2026 (#991) : dès que le panneau a écrit la catégorie de l'opération, il propose
de classer de même ses semblables encore non traitées et de garder l'automatisme de leur groupe, dit en
clair (D99). Cette proposition n'écrit ni à l'ouverture, ni au retrait d'une opération, ni à la case :
elle va avec des opérations à lire et à retirer, et attend son bouton, comme l'action groupée (D26). Le
panneau ne porte ni case « Créer un automatisme », ni motif de libellé : un automatisme au motif libre se
crée depuis la recherche (D36, D39).

Amendé le 30 décembre 2026 (#1024) : frapper la ligne d'une opération la sélectionne, seule, et ouvre ce panneau ; sa case l'ajoute aux opérations sélectionnées, ou l'en retire. Le panneau est celui des opérations sélectionnées : il ne s'ouvre pas sous une ligne, mais reste fixé en bas de la fenêtre sur téléphone, à droite sur ordinateur (D59, amendement #1024). Pour une seule, il range comme ci-dessus. Pour plusieurs, il n'offre que ce qui vaut pour toutes (D26, amendement #1023), et aucun choix n'y écrit au clic : il va avec des opérations à lire, montre pour chacune l'avant et l'après, et attend son bouton, comme l'action groupée (D26).

Amendé le 30 décembre 2026 (#1038) : le libellé de l'utilisateur (D58) est un champ libre du panneau. Pour une opération, « Renommer » l'ouvre et il attend « Enregistrer » ; « Reprendre le libellé de la banque », un choix fermé, écrit au clic. Ni l'un ni l'autre ne verrouille l'opération : ce libellé ne change pas son état (D22). Pour plusieurs, rien ne s'écrit au clic : l'avant et l'après de chacune se lisent, puis le bouton écrit.

Amendé le 30 décembre 2026 (#1025) : un groupe d'opérations semblables (D99) n'a pas d'autre panneau. Frapper sa ligne sélectionne ses non traitées et montre leurs lignes sous la sienne ; le panneau des opérations sélectionnées les classe, et en retirer une du geste, c'est la désélectionner. Il s'ouvre sur la catégorie que le groupe propose (D99, D102) sans rien écrire, et porte l'automatisme du groupe (D26, D36). Un seul panneau vaut ainsi pour une opération, pour plusieurs et pour un groupe (principe 13).

Amendé le 31 décembre 2026 (#1054) : la proposition des semblables porte ce que le panneau a écrit à l'opération depuis son ouverture — son classement, catégorie, tirelire ou ventilation ; « Ponctuelle » et le libellé de l'utilisateur quand ils ont changé — et rien de ce qu'elle portait déjà (porteur : « il ne conserve que ce qui est modifié par ce filtre »). Elle se propose dès que le panneau a écrit l'une de ces choses, et son bouton est le geste d'opérations désignées (D26), sur les semblables. Un geste qui ne fait que nommer ne verrouille pas les semblables (D22). Pour plusieurs opérations, le champ « Libellé », tant qu'il porte un texte, fait partie du geste du panneau, et l'automatisme gardé le porte ; « Renommer » seul reste le geste qui ne touche pas à l'état.

Amendé le 2 janvier 2027 (#1073) : la proposition des semblables montre de même l'automatisme à enregistrer, et son bouton dit qu'il l'enregistre (porteur : l'application « a créé des automatismes sans me les faire valider »).

### D98 · Un matelas absorbe les aléas des charges

Précise D28, D29 et D96 (#633 ; porteur, 22 décembre 2026, dans la description). Une charge ne tombe
pas toujours au montant prévu, même mensuelle. Le budget prévoit donc, en plus des charges de l'année,
de quoi absorber leurs aléas, sans immobiliser plus que nécessaire hors de l'épargne.

**Le matelas est un besoin** (D28), d'un genre à lui, porté par une tirelire, une seule fois par
tirelire à une date donnée. Il se déclare par un montant pour l'année. Ce montant est aussi son
**plafond** : le matelas ne retient jamais davantage, d'une année sur l'autre. Sa croisière, sa
**part**, est ce montant réparti sur douze mois ; elle compte au budget et dans l'ordre permanent
comme celle de tout besoin annuel (D29, D60) — le reste d'arrondi compte au budget, hors de l'ordre
permanent —, sur une ligne distincte de celles des charges.

**Il couvre les charges de sa tirelire**, et le groupe n'est rien d'autre que la tirelire : une
tirelire qui porte une seule charge a un matelas pour elle seule ; une tirelire qui en porte
plusieurs a un matelas commun ; une tirelire par catégorie donne un matelas par catégorie. Il couvre :

- les **échéances** que la tirelire provisionne (D53) ;
- les **charges fixes** que l'utilisateur lui rattache, mensuelles comprises. Une charge fixe
  rattachée reste un flux directement sur son compte, compté en charge fixe pour son montant prévu et
  jamais doté ; seul ce qui dépasse ce montant, quand une opération rapproche son occurrence, se prend
  dans la tirelire. Une opération plus faible que prévu n'y verse rien.

**Un seul solde, un seul manque.** Le matelas n'a pas de solde à lui : la tirelire en a un seul (D28),
et un manque reste un solde prévu négatif à une date (D88). Un dépassement que la tirelire peut payer
n'en est donc pas un ; il s'annonce quand la réserve des charges et le matelas ne suffisent plus
ensemble.

**Ce que le matelas retient** se lit au suivi. La **réserve attendue** d'une échéance est ce que sa
tirelire doit déjà en avoir pour que les dotations à venir la complètent à temps : son montant moins
sa croisière pour chaque période qui reste à doter jusqu'à sa date, jamais moins de zéro. Le matelas
retient ce que la tirelire contient au-delà des réserves attendues de ses échéances, entre zéro et son
plafond ; un déficit se lit sur le solde de la tirelire, jamais sur le matelas. Ce qu'un dépassement lui a pris est la baisse de ce qu'il retient à la date de l'opération.

**Plein, il cesse de demander, sur proposition.** Sa part est déclarée et ne suit pas le solde
(D96). Quand le matelas est à son plafond, le suivi propose d'arrêter sa part ; quand il a été entamé
alors que sa part est arrêtée, il propose de la reprendre. Ce qui n'a pas servi reste dans le matelas
et ne s'ajoute pas à celui de l'année suivante.

**Toujours proposé, jamais imposé** (principe 4). L'application propose un matelas pour les charges
qui n'en ont pas, avec un montant calculé sur leur total de l'année, et dit lesquelles n'en ont pas ;
s'en passer est légitime et ne produit pas d'avertissement.

**Ce qu'il n'est pas.** Le **coussin** du compte principal est un seuil sous lequel la marge du budget
ne doit pas descendre : il ne met rien de côté et ne couvre aucune charge. La **marge** du budget est
ce que les revenus laissent après les charges fixes et les dotations, part du matelas comprise. Un
**objectif** est de l'épargne : le matelas s'en distingue partout où l'un et l'autre se totalisent.

**Rattacher une charge fixe, et ce que prend un dépassement** (ajouté le 24 décembre 2026, #756). Seule une
charge fixe qui compte directement au budget se rattache : celle qui passe déjà par une tirelire, par son
action ou par sa catégorie (D32, D96), est refusée en le disant ; si elle y passe plus tard, son
rattachement reste sans effet. Une nouvelle version du flux garde le rattachement (D50, D51) ; supprimer
la tirelire détache ses charges fixes. Le dépassement se prend au moment où une opération rapproche
l'occurrence, ou où une saisie la corrige (D88), par la ventilation de l'opération (D24, D27) : le montant
prévu reste sans tirelire, le reste va à la tirelire, et les deux gardent la catégorie du flux. Il ne se
prend que si un matelas, part arrêtée ou non, est en vigueur dans la tirelire à la date de l'occurrence ;
sinon l'opération compte entière sur le compte. Une opération verrouillée ne se reventile pas (D22), et une
opération déjà ventilée garde ce qui a été décidé sur elle (D24). Rattacher ou détacher laisse les
opérations déjà rapprochées telles quelles.

**Quand une échéance est payée** (ajouté le 24 décembre 2026, #756). La réserve attendue est celle de la
première échéance non payée ; une échéance passée que rien n'a payée est due entière. La paie la dépense
de la tirelire qui rapproche l'occurrence de son prélèvement, à quinze jours au plus de sa date ; à
défaut, une dépense que rien ne rapproche, à quinze jours au plus aussi, et qui vaut au moins la moitié du
montant prévu : sans elle, une facture payée resterait réservée. Le seuil de la moitié est une hypothèse,
en attente de la réponse du porteur (#756) ; il ne change que ce que les besoins retiennent et ce que le
suivi en propose, aucun solde ni aucune dotation. Une dépense ne paie qu'une échéance, celle dont elle est
la plus proche, et une échéance n'est payée que par une dépense : les couples se forment du plus proche au
plus éloigné, celles qui rapprochent une occurrence d'abord. Une échéance sans prélèvement est réputée
payée à sa date. Limite : la date décide, pas le montant ; entre deux échéances voisines, une dépense que
rien ne rapproche peut donc payer l'autre, et la rapprocher le corrige.

**Limite entre deux instances** (même date). Un second matelas est refusé par l'application, la ligne de
commande et le budget JSON, pas par le fichier : deux instances qui en déclarent un chacune avant de se
synchroniser les gardent tous les deux, car en refuser un à la réception le perdrait (I8). Leurs parts
comptent toutes les deux au budget, sur deux lignes, et l'argent de la tirelire ne se compte qu'une fois
dans ce qu'ils retiennent. On en clôt un ; l'autre se corrige ensuite à partir de la période suivante, seule la
version qui s'ouvre étant alors comparée. Pour le passé aussi, la correction reste refusée tant que les
deux s'y chevauchent.

**Le matelas proposé** (ajouté le 24 décembre 2026, #757). Il porte sur toutes les charges en vigueur qu'aucun
matelas ne couvre, échéances et charges fixes ; une dépense qui n'arrive qu'une fois n'en est pas, ni une charge
fixe déjà payée par une tirelire. Son montant est 5 % du total de l'année des seules charges qu'il couvrira — les
échéances de sa tirelire et les charges fixes retenues —, arrondi à la dizaine d'euros la plus proche, et jamais
moins de 10 €. Ce qu'il compte est tranché par le porteur le 24 décembre 2026 : à « Proposer un
matelas de 5 % : sur quelles charges le calculer ? », il a choisi « Celles que ce matelas couvrira ». L'autre
lecture comptait toutes les charges sans matelas, et une échéance d'une autre tirelire y pesait deux fois, ici et
dans le matelas de sa propre tirelire. Le taux reste une **hypothèse**, écrite à un seul endroit du code. Il est commun par défaut, dans la tirelire où il couvre le plus
d'échéances sur l'année ; on choisit une autre tirelire, ou une nouvelle. L'accepter crée le matelas et rattache
les charges fixes retenues. L'échéance d'une autre tirelire reste dans la liste et dans le total affiché, sans pouvoir
être retenue ni compter dans le montant proposé : seule la tirelire qui la porte peut la couvrir, et l'écran le dit. Il se lit à l'écran Tirelires
et à l'étape des échéances de l'assistant, jamais parmi les points « À ajuster ».

Les hypothèses écartées :

- **Une marge portée par chaque charge**, en plus de son montant : rien ne se mettrait en commun, et la
  somme des marges immobiliserait plus que ce qu'un aléa demande.
- **Un objectif dans la tirelire des charges.** Le solde de la tirelire absorbe bien le dépassement,
  mais D29 attribue ce solde aux échéances d'abord, jusqu'à leur cible entière : l'argent de l'objectif
  se lit comme une provision en avance, que le suivi propose de suspendre. La marge se viderait dans
  les charges qu'elle protège.
- **Une charge mensuelle passée entière par la tirelire.** Une charge fixe n'est pas une tirelire
  (glossaire) : ce serait virer chaque mois un montant connu pour couvrir son seul écart.
- **Une part qui s'arrête d'elle-même quand le matelas est plein** : le budget suivrait le réel (D96).

Le cœur, la ligne de commande et les écrans font le matelas (#756, #757).

### D99 · Un automatisme proposé se constate sur ce qui est classé à la main

Les opérations que l'utilisateur a classées lui-même montrent des automatismes qui n'existent pas
encore (#537). Un automatisme proposé se constate comme une série (D95) : il se recalcule à chaque
lecture, ne s'enregistre jamais, et l'écarter, le temps de la session, n'enregistre rien.

**Ce qui le fonde.** Seules comptent les opérations vivantes et verrouillées (D22), qui n'en rapprochent
aucune autre et ne sont pas un virement interne : une proposition apprend de ce que l'utilisateur a
décidé, jamais d'un classement malléable, ni de la catégorie de la banque, qui reste un indice affiché.
Elles se groupent par le groupement des séries : compte, sens, contrepartie et motif de paiement stable
(D95). Dans un groupe, la catégorie que portent le plus d'opérations fonde une proposition si trois au
moins la portent, chacune en une seule ligne de ventilation, et si aucune autre n'est portée par
autant. Celles qui portent une autre catégorie, ou plusieurs lignes, la contredisent ; une
sous-catégorie et sa parente sont deux catégories.

**Ce qu'il retient.** Le compte et le sens du groupe, et un motif de libellé formé comme celui du flux
d'une série (D95), qui reconnaît chacune des opérations qui le fondent ; ni date, ni autre borne de
montant. Rien ne se propose quand aucun motif ne les reconnaît toutes, quand un automatisme vivant de
même catégorie les retient déjà toutes, ni quand la sélection retiendrait une opération qui en rapproche
une autre — l'occurrence d'un flux, une saisie — ou un virement interne : les automatismes écrivent
par-dessus ce que le flux ou l'appariement a établi (D33), et le flux, qui classe déjà (D24), l'emporte.

Amendé le 24 décembre 2026 (#577) : une opération qui n'en rapproche qu'une importée d'une autre source,
elle-même sans flux ni saisie, fonde une proposition et n'en empêche aucune, comme si elle ne
rapprochait rien ; l'opération rapprochée n'y paraît pas.

Amendé le 29 décembre 2026 (#989) : les opérations non traitées (D22) d'un même groupe se lisent réunies, pour se
classer d'un geste. Ce geste est une action groupée (D26) sur les non traitées du groupe, moins celles que l'utilisateur
retire : il les classe dans la catégorie choisie et les verrouille. Le groupe propose son automatisme sans attendre
trois classements, puisque la catégorie vient du geste même : il retient le compte et le sens du groupe, et un motif de
libellé formé de même qui reconnaît chacune de ses opérations, quel que soit leur état ; il ne se propose pas quand aucun
motif ne les reconnaît toutes, ni quand sa sélection retiendrait une opération qui en rapproche une autre ou un virement
interne. Gardé dans le geste, il prend la catégorie du geste, classe sans verrouiller et s'enregistre au dernier rang, dans
la même écriture, puis les automatismes se rejouent. Une sélection qui se propose se dit en clair — ce que le libellé
contient, le compte, le sens —, sans expression régulière.

Amendé le 29 décembre 2026 (#992) : les opérations qui fondent proposent aussi leur catégorie au classement d'une
opération sans ventilation de leur groupe, et de ses non traitées réunies. La catégorie que portent le plus d'entre
elles, chacune en une seule ligne de ventilation, se propose dès qu'une seule la porte, si aucune autre n'est portée
par autant. Elle ne classe rien : l'utilisateur la prend d'un geste ou en choisit une autre. À défaut, la catégorie de
la banque se propose de même (D102) ; un automatisme proposé n'apprend toujours ni de l'une ni de l'autre.

**Ce qu'il fait.** Il classe sans verrouiller (D22, D23), dans la catégorie, et dans la tirelire quand
toutes les opérations qui le fondent portent la même ; sinon, celle de la catégorie s'applique (D32).
« Garder » l'enregistre tel quel, au dernier rang : les automatismes existants l'emportent sur lui.
Une proposition contredite ne se garde pas d'un geste : elle se modifie, par le chemin de création de
tout automatisme (D36, D39), ou s'écarte.

### D100 · Un jeu de données, une clé, un groupe

Avant le verrou du format (D91), ce que le multi-appareil, le foyer à plusieurs et le pot commun
entre amis (U6 à U8) demandent aux données et aux échanges est posé, pour que leur codage après `v1`
ne casse ni les fichiers ni la synchronisation (porteur, 23 décembre 2026, #667). L'application en
tient l'identité du jeu (#671), sa clé et son invitation (#740), plusieurs jeux dans un même navigateur (#299) et la tolérance entre versions (#43), et rien encore du reste (dette : #298 et les
versions d'U6 à U8, #300, après `v1`). Le protocole, sa clé et ses messages sont dans `docs/synchronisation.md`.

**Un jeu de données, une clé, un groupe de personnes.** Qui a la clé d'un jeu y lit et y modifie
tout ; il n'y a pas de droits à l'intérieur (D88, `docs/synchronisation.md`). Le secret se fait donc
par la séparation des jeux, jamais par des lignes cachées dans un jeu : la synchronisation résume ce
qu'une instance sait par une horloge par instance (D58), et retenir une ligne ferait croire à
l'autre qu'il l'a reçue. Un profil (D107) tient plusieurs jeux (#299), et de chacun une seule instance : un
fichier d'un jeu déjà tenu se restaure dans ce jeu, il n'en crée pas un second. Un jeu encore vierge
qui attend d'y entrer compte pour ce jeu-là (#965) : une autre invitation y revient, au lieu d'en ajouter un ; et si un autre jeu du profil a reçu ces
données depuis, l'approbation n'y fait pas entrer, et mène à lui. Deux profils d'un même
appareil qui tiennent le même jeu en ont chacun une, avec son identité et son horloge (D58). Tant que `datasetName`
n'existe pas, le nom donné à un jeu reste à l'appareil : ni dans le fichier, ni dans un échange, ni dans
une invitation.

| Cas | Jeux de données | Ce qui le porte |
|---|---|---|
| Une personne, plusieurs appareils | un jeu | la synchronisation |
| Couple ou colocation qui se montre tout | un jeu commun | comptes et tirelires **avec titulaire** (individuels) ou **sans** (communs) |
| Couple ou colocation qui garde des comptes pour soi | le jeu commun, et un jeu individuel par personne | un **compte lié** dans le jeu individuel |
| Vacances, pot commun sans banque | un jeu par groupe | des **comptes hors banque** : un par personne qui avance de l'argent, et le pot |

**La personne** (D88) est une donnée du jeu, pas un utilisateur identifié. Quelle personne tient
l'appareil est un choix de l'instance, gardé à côté du fichier : il ne sert qu'à préremplir.

**Un groupe est fait d'appareils de confiance** (#921). Chaque instance a une identité, propre au jeu, dont le secret ne la
quitte pas. Elle entre dans le groupe parce qu'un appareil de confiance l'approuve ; elle en sort quand un appareil de confiance
la radie : la clé du jeu change, et ceux qui restent la reçoivent sans geste. Elle entre aussi, sans qu'un autre appareil approuve, par une
passkey que le groupe a pour membre (#927), et qui se radie de même. Tous les appareils de confiance sont égaux. Un LLM est du groupe, mais n'y fait
entrer ni n'en radie personne ; ce qu'il écrit entre dans le jeu, et chaque appareil de confiance garde 90 jours ce qu'il a remplacé, pour revenir en
arrière (porteur, 27 décembre 2026, #926). La liste du
groupe se tient à côté du fichier, chez chacun, jamais dans le jeu ni dans une copie ; elle ne sait pas si un appareil sert encore, elle
dit son dernier passage connu. Approuver, radier et revenir en arrière se font dans l'application (#925, #926) et par la ligne de commande (#941, #926).

**Qui doit quoi** se calcule et ne se stocke pas (D89). Ce qui est dû à une personne : ce que ses
comptes ont payé pour le groupe ou versé aux autres comptes du jeu, moins ce qu'ils en ont reçu,
moins les parts qu'elle supporte. Rembourser est un virement entre deux comptes, pas une dépense.

**Le compte lié : pour un jeu individuel, le jeu commun se lit comme une banque.** Exemple, en
vacances à quatre : Ana paie 120 € de restaurant avec sa carte.

- Dans son jeu individuel, l'opération bancaire de −120 € est un virement vers son compte lié
  « Vacances », qui reçoit +120 €.
- Dans le jeu des amis, l'application écrit une opération de −120 € sur le compte hors banque d'Ana,
  répartie entre les quatre.
- Le compte lié reçoit, comme une ligne de relevé, la part d'Ana : −30 €. Son solde, 90 €, est ce
  que le groupe lui doit.
- Les amis ne voient que l'opération qu'Ana a partagée ; son jeu individuel ne reçoit du jeu des
  amis que ce qui la concerne.

Ce pont ne passe par aucun réseau : il se fait dans un profil qui tient les deux jeux, donc les
deux clés, et ce qu'il écrit se valide (I10). Le virement mensuel vers le compte joint suit la même
voie.

**Visible ou caché, au choix de chacun** (porteur, 23 décembre 2026) : un compte individuel se tient
dans le jeu commun, avec son titulaire, et tous le voient ; ou dans un jeu à soi, relié au commun
par un compte lié, et personne d'autre ne le voit.

**Partagée ou cachée, la tirelire suit le jeu où elle est** ; l'argent, lui, est toujours sur un compte (I2).

- **Tirelire commune, argent chez quelqu'un.** Dans le jeu commun, l'argent est sur le compte hors banque de la
  personne qui le garde ; ni sa banque, ni son compte, ni son solde réel n'y paraissent. Ce que chacun met est un
  **apport** : un revenu sur son propre compte hors banque, qui lui revient (`person_id`). Un apport ne change pas ce
  qui est dû : l'argent reste chez qui l'a mis, jusqu'à un virement vers un autre compte du jeu.
- **Tirelire cachée, argent sur un compte partagé.** Elle est dans le jeu à soi, placée sur le compte lié. Elle cache
  son nom et son but, pas l'argent : le solde du compte partagé et ses opérations, avec leur libellé, se voient.

**Les automatismes** (porteur, 24 décembre 2026, #762) appartiennent au jeu dont ils classent les
opérations. Les appareils d'une personne et les membres d'un jeu commun ont donc les mêmes, sans
geste, et aucun n'y est personnel : une opération commune n'a qu'un classement. Recevoir un
automatisme ne les rejoue pas ; le prochain passage, à l'import ou quand on enregistre une recherche
comme automatisme, le fait. D'un jeu à l'autre, un automatisme ne passe que par une **copie**, dans
un profil qui tient les deux jeux, après que la personne a vu tout ce qui partira et l'aperçu
(D23, I10). Le compte s'y retrouve par son numéro (D18), la catégorie par sa nature et son nom
(D61), la tirelire par son nom, jamais par l'identifiant ; ce qui ne se retrouve pas se choisit. La
copie prend le dernier rang, comme un automatisme proposé que l'on garde (D99), et ne suit plus
l'original. Son identité est `aut_` + 16 hexadécimaux du SHA-256 de (`dataset_id` de départ,
`dataset_id` d'arrivée, identifiant de l'automatisme), séparés par U+001F ; si la ligne existe déjà,
même supprimée, rien ne s'écrit. Le budget JSON ne sert pas à cette copie : il définit entièrement
ce qu'il porte (D93). Rien n'en est codé (dette : la version d'usage qui porte le compte lié, #300).

**L'identité du jeu** (#671).

- `meta` porte `dataset_id` : un UUID v4, tiré à la création du jeu. Un fichier fabriqué peut
  l'omettre ; l'ouverture le complète. Un tel fichier s'ouvre sur un seul appareil, qui invite les
  autres.
- Chaque paquet le porte. Un paquet d'un autre jeu est refusé avant toute écriture, en le disant.
- Une instance est **vierge** quand aucune ligne ni aucun réglage n'y a jamais été écrit : elle ne porte
  que le compte principal né à son défaut, sans horloge (D40). Une instance dont tout a été supprimé ligne par ligne n'est pas
  vierge ; une instance qui repart de « Tout effacer » l'est.
- L'identité d'un jeu ne se prend qu'en y entrant : une invitation donne de quoi le demander, sans la clé, et une instance vierge, une fois
  approuvée, en prend l'identité et la clé (#925) ; ses lignes viennent à la première synchronisation. Recevoir ne la
  change jamais. Entrer dans un jeu que
  le profil ouvert tient déjà lui en donne la clé, sans toucher aux données ; une invitation pour un autre jeu
  l'ouvre **à côté** (#299), sans toucher à celui qui était ouvert, et il s'en va si la demande est refusée ou annulée : deux jeux ne se fusionnent pas. Par la
  ligne de commande, un jeu est un fichier : rejoindre à côté, c'est donner un nouveau chemin. Reprendre des données de l'un dans l'autre
  est un import, à spécifier à part.
- Exporté puis ouvert ailleurs, un fichier garde l'identité du jeu ; l'instance, elle, est nouvelle
  (D58).
- Continuer chacun de son côté, après une séparation, c'est copier le jeu sous un nouveau
  `dataset_id` et une nouvelle clé.

**La tolérance entre versions** (C8, #43). Une version plus ancienne garde ce
qu'elle ne comprend pas. Elle sert à partir de `v1` : jusque-là, chaque changement du format refuse les paquets du précédent (D30, D91).

- Le fichier et les paquets portent deux nombres : `format_version`, la version du format où ils sont
  écrits, et `format_min`, la plus ancienne version du format qui suffit pour les lire **et les modifier**
  sans rien fausser. Celui d'un
  fichier est le plus grand entre la constante de la version qui l'écrit et ceux des paquets qu'il a
  reçus ; un message porte celui du fichier. Un appareil intermédiaire ne peut donc pas abaisser
  l'exigence d'un plus récent.
- Seul `format_min` fait refuser : s'il dépasse la version de l'application, elle demande de mettre
  à jour **cet** appareil. Une version récente accepte toujours les paquets d'une plus ancienne,
  depuis `v1`. En direct, une instance dont l'autre ne saurait pas lire le fichier le dit : c'est **l'autre**
  appareil qu'il faut mettre à jour.
- **Garder l'inconnu.** Une table, une colonne, un réglage ou un champ JSON inconnus sont gardés et
  retransmis. Une clé de `meta` inconnue se garde dans le fichier et ne voyage pas : ce qui doit
  voyager est un réglage. Dans le fichier, une colonne inconnue va dans la colonne `extra` (JSON) de
  sa ligne, une ligne d'une table inconnue dans la table `extra_rows` (clé `table`, `id`),
  un réglage inconnu aussi, sous `settings`, et une clé de `meta`, sous `meta`. D'un champ JSON inconnu, `extra` porte sous
  le nom de la colonne la valeur entière, telle que reçue ; la colonne garde ce que cette version en comprend. Un champ
  d'en-tête inconnu s'ignore, un type de message inconnu se passe.
- **Une seule forme en voyage.** Dans un paquet, une ligne porte toujours sa table d'origine et ses
  colonnes à plat ; `extra` et `extra_rows` ne sont qu'un rangement local. Dans un paquet, un nom
  inconnu se garde quelle que soit la version annoncée : un appareil ancien peut relayer ce qu'un
  plus récent a écrit. Les lignes d'`extra_rows` voyagent, se comparent et se datent comme les
  autres, et `extra` compte dans la comparaison d'un conflit.
- **Ranger.** À chaque ouverture et à chaque réception, l'application met à leur place les noms
  qu'elle connaît. Une valeur gardée qui ne passerait pas la vérification reste dans `extra`, voyage
  telle quelle et se signale : l'ouverture vérifiée et `verifier-fichier` la nomment (dette : la première version qui
  ajoute un nom la montre aussi à l'écran, et dit ce qu'elle fait d'une telle valeur **reçue** ; `v1` n'a aucun nom de
  ce genre). Ranger ne change ni l'horloge ni la valeur d'une ligne, et ne rend
  jamais illisible un fichier déjà tenu.
- **Modifier** une ligne garde son `extra`. Une valeur JSON se modifie champ par champ : les champs
  inconnus restent, y compris dans les éléments de liste conservés. Un élément est conservé s'il désigne les mêmes lignes ;
  parmi plusieurs qui désignent les mêmes, un élément inchangé se retrouve d'abord lui-même, et les autres se suivent
  dans l'ordre ; un élément qui n'en désigne aucune l'est s'il est inchangé.
- **Ne pas défaire une ventilation qu'on ne comprend pas.** Une ventilation dont une part porte un
  `extra` non vide ne se remplace ni ne se découpe, ni à la main ni par un automatisme :
  l'application le dit et demande de se mettre à jour. À la main, le geste est refusé, et rien ne s'écrit ; un automatisme,
  un import ou une action groupée laisse l'opération telle quelle, fait le reste et dit combien il en a laissées. Cela
  vaut pour le nombre des parts, leur répartition et leur niveau : corriger leur catégorie, leur tirelire ou leur date
  reste possible, comme supprimer l'opération entière et recevoir une ventilation plus récente. Sinon, reventiler sur un vieil appareil un
  restaurant partagé en quatre le ferait porter à une seule personne, sans rien dire.
- Un fichier de sa propre version ou d'une plus ancienne, que l'utilisateur ouvre, reste refusé s'il
  porte un nom inconnu hors d'`extra` : c'est une erreur de fabrication (D58).
- Ajouter une table, une colonne facultative, un réglage ou un champ facultatif laisse `format_min`
  inchangé, si l'ignorer ne fausse aucun montant. Ajouter une valeur à une énumération, rendre une
  colonne obligatoire ou changer un sens le relève.

**Ce que U6, U7 et U8 ajouteront.**

Les noms ci-dessous sont réservés. Ils n'entrent pas dans le fichier de `v1`, et la tolérance entre
versions permet de les y ajouter plus tard. L'issue qui code chaque ajout dit s'il relève
`format_min` ; le compte hors banque et le compte lié le feront si `v1`, qui les ignore, compte leur
solde comme de l'argent disponible.

| Où | Ajout | Sens |
|---|---|---|
| table `persons` | `id`, `name` | Les personnes du jeu. Une personne qui part ne se supprime pas : une répartition datée ne la compte plus. |
| table `splits` | `id`, `parts` (JSON `[{ personId, weight }]`), `tirelire_id`, `active_from` | La répartition par défaut à partir d'une date, jusqu'à la suivante ; `tirelire_id` vide, elle vaut pour tout le jeu. |
| `accounts` | `person_id` | Le titulaire ; vide, le compte est commun. |
| `accounts` | `off_bank` | Compte sans banque : ni import, ni virement permanent proposé, ni alerte s'il est négatif. |
| `accounts` | `linked_dataset_id`, `linked_person_id` | Compte lié : le jeu qu'il reflète, et la personne qu'on y est. |
| `tirelires` | `person_id` | Le titulaire ; vide, la tirelire est commune. |
| `sub_operations` | `person_id` | La personne qui supporte la part, ou à qui revient le revenu ; vide, celle du niveau qui la contient, sinon la répartition par défaut. |
| forme « action » | `personId`, `allocation[].personId` | La même chose, posée par un flux ou un automatisme. |
| réglage | `datasetName` | Le nom du jeu, pour le choisir parmi plusieurs. |

- **Une répartition est une ventilation** (D88) : 60/40 entre deux personnes, ce sont deux
  sous-opérations. Une application qui ignore la personne y voit deux parts dont la somme est juste.
- **Le passé ne se redivise pas.** Créer la deuxième personne écrit la répartition d'origine, à
  parts égales, `active_from` vide. Ajouter ou retirer une personne en écrit une nouvelle, datée.
  L'identifiant d'une répartition est `repartition:<tirelire ou jeu>:<active_from>` : deux appareils
  qui la créent écrivent la même ligne.
- **Partager une opération** l'écrit dans le jeu commun sous l'identité `pub_` + 16 hexadécimaux du
  SHA-256 de (`dataset_id` individuel, `dataset_id` commun, identifiant de l'opération), séparés par
  U+001F ; ses parts prennent l'identité `part_` de D09. Deux appareils d'Ana qui partagent la même
  opération écrivent les mêmes lignes. Le partage n'écrit rien si la ligne existe déjà, même
  supprimée : la suite se corrige dans le jeu commun. Le `dataset_id` individuel n'étant jamais
  communiqué, les amis ne peuvent pas remonter à l'opération bancaire.
- **Refléter le jeu commun** : le compte lié reçoit tout ce qui concerne la personne, ses parts (−),
  ce que ses comptes ont payé ou versé (+), ce qu'ils ont reçu (−). Une ligne reflétée a l'identité
  `lie_` + 16 hexadécimaux du SHA-256 de (`dataset_id` commun, identifiant de la ligne reflétée,
  rôle), séparés par U+001F, où le rôle est `part`, `paye` ou `recu` : corrigée ou supprimée dans le
  jeu commun, elle l'est au pont suivant, après validation. La ligne « payé » s'apparie à
  l'opération bancaire comme un virement entre deux comptes ; payée en espèces, elle reste seule, et
  le solde est juste. La catégorie du groupe arrive comme `suggested_category`. Le pont montre tout
  écart entre le solde du compte lié et le dû calculé.
- **Le compte principal** existe dans tout jeu (D40). Dans un jeu de vacances, c'est le pot commun ;
  sans pot, il reste vide.

**Hors d'ici.**

- **Les devises.** Un montant en devise mal compris fausse un solde : les ajouter relèvera
  `format_min`. À traiter avec U8 si le besoin est confirmé.
- **Des droits à l'intérieur d'un jeu** (lecture seule, administrateur) : contraires au modèle des
  pairs.
- **Les étiquettes libres**, qui restent à #298 ; la tolérance entre versions les permet sans casse.

### D107 · Ce que l'appareil garde est chiffré, et s'ouvre par une passkey ou un code de secours, sauf si l'on choisit de s'en passer

Tout se range par **profil** : ce qu'une personne tient dans l'application, sur un appareil. Un profil chiffre ce
qu'il garde — les jeux de données, l'état de leur instance, leur liste — avec une clé qui lui est propre, et qui ne sort
jamais ouverte de l'appareil. Une passkey l'ouvre ; un code de secours aussi, ou seul si on le choisit. Il n'y a ni compte, ni serveur qui vérifie : l'ouverture se fait sur l'appareil, et le code n'y demande aucun
réseau (D35).

- **Se protéger est un choix**, proposé d'abord. « Je voulais un mode non encrypté or je n'ai pas pu ne pas utiliser le code
  fourni » (porteur, 28 décembre 2026, #983) : cela remplace « obligatoire pour tous » (26 décembre 2026, #902), et rien
  d'autre de cette décision. S'en passer se choisit sur l'appareil, une fois lu ce que cela veut dire, et ne vaut que là : ni
  dans le fichier, ni dans la synchronisation. L'appareil garde alors ses données en clair, sans profil, passkey ni code ; il
  ne se verrouille pas, un fichier s'y enregistre en clair, et une confirmation simple approuve ou radie. Ce qui part vers un
  relais ou un autre appareil reste chiffré (I7, D100). Sans ce choix, rien ne s'ouvre ; une clé qui manque ou ne se lit pas
  n'en est jamais un. On protège, ou l'on retire le chiffrement, dans Réglages : tout passe, ou rien ne change. Écarté : une clé
  gardée à côté de ce qu'elle chiffre, qui ferait dire chiffrées des données que l'appareil ouvre seul.

- **Plusieurs profils.** Un appareil peut en tenir plusieurs, qui ne se voient pas ; tant qu'il n'y en a qu'un,
  l'application n'en parle pas (I4). Un profil tient de chaque jeu une seule instance ; deux profils qui tiennent le même
  jeu se synchronisent comme deux appareils (D100).
- **Du secret de la passkey dérivent aussi** un salon au relais et de quoi fermer ce qui y est déposé, le trousseau, pour faire
  entrer un appareil neuf dans les jeux dont elle est membre (D100, #927). Le nom de ce salon, et des clés publiques qui en
  viennent aussi, en partent ; le secret, jamais, et rien de ce qui part n'ouvre un appareil ni un fichier. Le code de secours
  ne fait entrer nulle part.
- **La clé d'un jeu ne chiffre pas ce que l'appareil garde** : elle sert aux échanges, se partage et se change (D100).
  Celle du profil ne se partage pas : deux profils qui tiennent le même jeu ne s'ouvrent pas l'un l'autre.
- **Un fichier que l'utilisateur enregistre** d'un appareil protégé, jeu de données ou budget JSON, est chiffré aussi, avec une clé propre au
  fichier, qu'ouvrent la passkey, le code ou la clé de son jeu ; passkey, code et appareils reliés perdus, il l'est avec
  eux (C5). Un fichier en clair s'ouvre toujours (D30).

  Amendé le 30 décembre 2026 (#1014) : une exception, et une seule, au tiret « Un fichier que l'utilisateur enregistre ». Le budget JSON réduit aux automatismes, que l'écran Automatismes enregistre, sort en clair même d'un appareil protégé : « Oui en clair. Mais il faut qu'elles soient compatibles avec le JSON de config de l'assistant » (porteur, 30 décembre 2026, #1014). Il ne sort que sur le geste de l'utilisateur, après un avertissement qui dit qu'il ne sera pas chiffré et ce qu'il porte, et qu'il confirme à chaque fois. Il ne porte ni opération, ni solde. Tout autre fichier enregistré d'un appareil protégé, le budget JSON entier compris, reste chiffré.
- **La page se verrouille après un délai sans geste** (#906) : 15 minutes, que l'on règle à 1, 5, 15 ou 60 minutes, ou à
  « seulement à l'ouverture » ; ce réglage est au profil, sur cet appareil, ni dans le fichier ni dans la synchronisation.
  Verrouillée, elle garde ce qui était en cours sans rien en montrer.
- **Refaire la protection** (#906) donne une nouvelle passkey et un nouveau code, sans autre condition que d'être ouvert.
  Les anciens n'ouvrent plus l'appareil ; ils ouvrent toujours les fichiers enregistrés avant. La clé du profil et les
  données ne changent pas, et ni appareil ni LLM n'est radié.
- **Un code que l'on a déjà.** « Je viens de tester la version fe3ce96 mais je ne trouvé pas de moyen de fournir un
  ancien code quand la passkey n'est pas compatible » (porteur, 2 janvier 2027). Là où le code protège seul, on peut
  donner un code de secours que l'on a déjà, à la place d'un neuf (#1060). Il ouvre alors chacun des appareils qu'il
  protège, et leurs fichiers ; chacun garde sa propre clé de profil. Refaire la protection de l'un, toujours avec un code
  neuf, ne change rien aux autres. Il ne fait pas venir les données : il ne fait toujours entrer nulle part.
- **Le code seul se choisit d'emblée.** « Je ne suis pas non plus parvenu à utiliser une passkey générée par
  bitwarden », puis « Ok, on simplifie pour un usage avec bitwarden ou keepass » (porteur, 2 janvier 2027, #1072). Un code
  de secours protège l'appareil à lui seul dès qu'on le choisit, sans qu'une passkey ait échoué, et un gestionnaire de
  mots de passe peut le garder et le remplir. La passkey reste proposée d'abord. Le code reste tiré par Tirelire : sa force
  en dépend. Un appareil protégé par le code seul n'a pas de passkey qui fasse entrer un appareil neuf (#927) : il
  s'approuve.
- **Un LLM lit ce qui est déchiffré, jamais avec le code** : par le copilote, dans l'application ouverte (D103) ; par la
  ligne de commande (D105), approuvé par un appareil du jeu (#926). « Je ne veux pas te fournir de code. A la limite, je
  suis ok pour te fournir une cle qui pourra être radiée » (porteur, 26 décembre 2026, #921). Un LLM ainsi autorisé
  modifie ; un appareil revient sur ce qu'il a changé, et le radie.

**Fait** : au cœur, la clé du profil, le code de secours et ce qui s'en chiffre (#903) ; dans la webapp, garder par profil et
protéger ce qui est déjà là (#908) ; les écrans qui font protéger au premier lancement, et ouvrir ensuite à chaque chargement
de la page, par la passkey ou par le code (#909). Protéger garde aussi, sous le profil, les clés tirées de ses secrets pour
fermer les fichiers. Au cœur aussi, fermer et ouvrir un fichier enregistré, jeu ou budget, et la ligne de commande qui l'ouvre par
la clé de son jeu (#940) ; dans la webapp, tout ce qu'un appareil protégé enregistre d'un jeu, budget compris, est chiffré, et les fichiers
s'ouvrent dans les deux formes (#905) ; la page se verrouille après le délai réglé ou sur demande, et la protection se
refait dans Réglages (#906) ; se passer de protection au premier lancement, protéger plus tard, et retirer le chiffrement en une
transaction (#983). Retirer se refuse, sans rien changer, tant que ce qu'il y a à rendre ne se lit pas en entier, ou qu'une
autre page n'a pas rendu la main ; une passkey membre d'un jeu y reste, à radier à part.

Un appareil s'approuve et se radie (#925), et, sur un appareil protégé, chacun de ces deux gestes se confirme par la passkey ou le code
du profil, à chaque fois et sur l'appareil : cela protège d'un appareil laissé ouvert.

La passkey qui protège l'appareil devient membre de chaque jeu relié à un relais, et fait entrer un appareil neuf sans approbation ; elle se
radie comme un appareil, et radier un appareil demande s'il peut encore en donner une (#927).

Un LLM s'autorise et se radie comme tel, par les mêmes gestes, confirmés de même ; revenir sur ce qu'il a changé, une écriture, ne demande ni passkey ni code (#926).

**Reste dû** : le deuxième profil vient avec les versions d'U6 à U8 (#300).

### D101 · Un rapport suit un modèle, qui est une donnée

Un **rapport** est la lecture d'un projet à une date (#628), selon un **modèle** : une liste ordonnée de
**blocs** pris dans un catalogue, leurs options, et un **périmètre** facultatif. Ajouter, retirer ou déplacer
un bloc ne demande pas de code ; un bloc nouveau en demande, à un seul endroit.

- **Aucune valeur recalculée à côté.** Ce que le Plan ou le Bilan donne déjà vient de la fonction du cœur qui
  le leur donne (D89, principe 13) ; l'évolution des tirelires et les versements réguliers, qu'ils ne donnent
  pas, se calculent au cœur, pour le rapport. Un rapport ne se stocke pas, n'écrit rien, et mène aux gestes,
  qui restent où ils sont (I10).
- **Un bloc dit quelque chose, ou ne paraît pas.** Celui qui ne peut pas conclure le dit, avec ce qui lui
  manque.
- **Trois parties** (#1028). Chaque bloc du catalogue appartient à une partie, et à une seule : « Ce qui se constate », ce qui se lit sans rien demander ; « À faire », ce qui demande un geste à la banque ou dans l'application, sans changer le budget ; « À ajuster », ce que le réel propose de changer au budget (D96). Un bloc qui constate ne porte aucun point ; un point à faire et un point à ajuster se comptent à part, jamais en un seul nombre. La partie est du catalogue, pas du modèle : le fichier n'en garde rien, et un modèle garde l'ordre de ses blocs.
- **Un modèle livré ne porte rien d'un projet** : aucun nom, aucun identifiant. Le sien n'est jamais
  réemployé. Un bloc, une option ou un genre de périmètre que la version ne connaît pas se nomment et se
  laissent de côté (C8).
- **Général ou dédié.** L'application livre un modèle général, qui se lit sans rien régler, et des modèles dédiés
  à un usage — travaux, gestion immobilière, enfants —, qui ne se lisent qu'avec un périmètre (#734). Ce qui reste
  à réunir d'un objectif compte ou non ce qui est déjà dépensé selon le modèle, pas selon une donnée du projet.
  Un modèle de l'utilisateur lié à un modèle dédié demande un périmètre lui aussi ; un modèle personnel, non :
  sans périmètre, il lit tout le projet (#631).
- **Ce qui complète un périmètre se propose d'après les liens que portent les données**, jamais d'après un nom
  (#631).
- **Le périmètre se lit par part** (D88). Il réunit des catégories avec leurs sous-catégories, des tirelires,
  des comptes et des flux ; chaque part y compte une fois. Une même dépense peut figurer dans plusieurs
  rapports : deux rapports ne s'additionnent pas.
- **L'évolution d'une tirelire** dans un rapport vient des seuls virements réels, par leur ventilation (D21) ;
  ce n'est pas un solde.
- **L'onglet Bilan affiche un bilan à la fois** (#895), choisi par un seul bouton : un rapport, selon son
  modèle, en pleine page (#629), ou l'une des lectures « Où j'en suis », « À ajuster », « Ce qui a été
  dépensé ». Il s'ouvre sur celui que l'appareil désigne, à défaut le dernier choisi, à défaut le Rapport
  général. Ces choix sont de l'instance, gardés hors du fichier : ils ne se synchronisent pas et ne se
  sauvegardent pas.
- **Les modèles de l'utilisateur sont dans le fichier** (#630), avec le jeu de données (D100). Un modèle **lié**
  garde le modèle fourni qu'il suit, son nom et son périmètre, et prend le reste à chaque lecture ; un modèle
  **personnel** garde tout, options par défaut comprises, et aucune mise à jour ne le change. Changer la
  composition d'un modèle lié le rend personnel. Ce qui est figé est la composition, pas le calcul d'un bloc.
- **L'application peut donc changer un modèle fourni** ; elle ne réemploie jamais l'identifiant d'un modèle, d'un
  bloc ou d'une option pour un autre sens. Une option ajoutée à un bloc a pour valeur par défaut ce que le bloc
  faisait avant elle, sans quoi elle changerait les modèles personnels.
- **Ce qu'un appareil ouvre d'office et ce qu'il a déjà montré** restent à l'instance (D58).

### D102 · Le fichier classe, sur demande

Un relevé peut porter des catégories, et celui qu'on a classé ailleurs, des tirelires et des virements
(#487). Le porteur, le 25 septembre 2026 : « Le fichier importé peut en effet porter des catégories et
sous catégories. Mais ces données ne sont pas fiables (meme si elles peuvent aider). L'outil devra
utiliser sa propre classification (catégorie multi niveau, tag, tirelires). Il faut donc prévoir que les
catégories importées soient conservées mais pas comme catégorie validées. » La catégorie et la
sous-catégorie de la source se gardent donc sur l'opération, à part l'une de l'autre, et ne classent que
sur un geste : la case, pour tout un fichier, ou la proposition du panneau, une opération à la fois. Rien
d'autre ne les lit comme un classement : ni l'import, ni la chaîne, ni l'ouverture du panneau, ni la
synchronisation.

**Les noms.** Seuls comptent ceux de la classification de l'application, vivants, comparés sans casse,
accents ni blancs autour (D61). Entre catégories homonymes, celle de la nature de l'opération ; seule de
son nom, elle vaut quelle que soit sa nature. Une même reconnaissance sert la case et la proposition. Un
nom qu'aucun élément ne porte, ou que rien ne départage, est inconnu : il se liste ou reste affiché, et
rien ne se crée.

Amendé le 2 janvier 2027 (#1097 ; porteur : « que les classifications (etiquettes et categories/sous-catégories) soient
importées aussi memes si elles doivent restées "Non validé" sur chaque opération importées tant que notre appli ne les a pas
catégorisé elle-meme ») : les catégories et sous-catégories du fichier se créent à l'import, sur une case à part. Créer une
catégorie n'est pas classer l'opération : le principe de cette décision tient.

- *La reconnaissance* lit le couple, la catégorie et la sous-catégorie du fichier, et sert la case, la proposition d'une
  opération, celle d'un groupe et ce qui reste à créer. Dans l'ordre : la sous-catégorie, sous la catégorie du fichier, ou nommée
  « sous-catégorie (catégorie) » (D61) ; la catégorie que désigne le seul nom de la sous-catégorie, sauf si elle est
  rangée sous une autre alors que celle du fichier est ici ; celle qui a été créée de ce couple, renommée depuis (D09) ;
  enfin la catégorie du fichier.
- *La case « Créer les catégories du fichier »* se montre quand des lignes à importer en nomment que l'application n'a pas. Elle
  est cochée d'office quand l'application n'a aucune catégorie, décochée sinon.
- *Ce qui se crée* : chaque catégorie, puis chaque sous-catégorie, rangée sous celle que le fichier nomme ; une
  sous-catégorie sans catégorie, au premier niveau. La nature est dépense si la somme des lignes du fichier qui portent
  la catégorie est négative ou nulle, revenu sinon ; une sous-catégorie prend celle de sa catégorie. Aucune n'a de tirelire (D32).
  Supprimée, elle ne revient pas au fichier suivant, ni ce qui se rangerait sous elle.
- *Rien n'est validé par là.* L'opération reste non traitée et sans ventilation ; sa ligne montre le couple suivi de « non
  validée » jusqu'à ce qu'elle soit classée. Une sous-catégorie inconnue se liste, même quand sa catégorie classe l'opération.

**La case « Classer d'après le fichier »** se coche à chaque import ; rien ne la mémorise.

- *Après la chaîne, qui l'emporte.* Le classement se joue sur les seules opérations que l'import ajoute,
  après l'appariement, la reconnaissance des virements, le rapprochement des flux et les automatismes
  (D33). Une opération sans ventilation reçoit une ligne, en part variable, avec la catégorie et la
  tirelire du fichier ; sans colonne de tirelire, celle que la catégorie propose (D32).
- *Un désaccord se liste.* Quand le fichier dit autre chose que ce que la chaîne a posé, rien ne change,
  et rien ne se tranche d'office (principe 4).
- *Un geste verrouille* (D22). Sans verrou, la chaîne de l'import suivant rejouerait les automatismes et
  retirerait la ventilation (D23).
- *Les virements.* Un compte de contrepartie, nommé ou désigné par son numéro (D18), fait de l'opération
  un virement interne vers lui ; vide, ou le compte de l'opération elle-même, il dit « pas de virement ».
  Deux opérations de l'import que le fichier désigne l'une vers l'autre, de montants opposés à deux jours
  près, s'apparient quand chacune est, pour l'autre, la plus proche en date et la seule à cette distance,
  et se verrouillent. Sans paire, chacun des deux côtés
  porterait la composante des deux comptes (D19), et leur non affecté serait faux (I2).

**La proposition du panneau.** Une opération sans ventilation propose la catégorie de l'application que
nomme la sous-catégorie de la source, sinon celle que nomme sa catégorie. L'accepter écrit aussitôt
(D97) ce qu'écrirait le choix de cette catégorie dans la liste, et verrouille (D22).

Amendé le 29 décembre 2026 (#992 ; porteur : « Oui, comme simple proposition ») : la proposition vaut aussi pour un
groupe d'opérations semblables (D99), quand toutes ses non traitées qui portent une catégorie de la source nomment la
même catégorie de l'application. Elle reste une proposition : le panneau du groupe s'ouvre sur elle, l'utilisateur la
prend par le geste du groupe ou en choisit une autre, et rien ne s'écrit avant. Pour une opération comme pour un
groupe, elle ne paraît qu'à défaut d'une catégorie proposée d'après les opérations classées à la main (D99).

Amendé le 30 décembre 2026 (#1025) : le panneau d'un groupe est celui des opérations sélectionnées (D97) ; il s'ouvre sur la proposition quand elles sont toutes des non traitées d'un même groupe, quel que soit le geste qui les a sélectionnées.

### D103 · Le copilote : un LLM que l'utilisateur renseigne, qui lit le moteur et propose

L'usage U10 met un LLM dans l'application. Il s'appelle le **copilote** : « assistant » désigne déjà ce
qui guide la construction du budget (D40, I11). C'est « un réglage avancé. Mais pas un usage
nécessaire » (porteur, #453) : aucun écran n'en dépend, et sans copilote renseigné seul son réglage le
nomme (C1, I3). L'application sait le renseigner, l'essayer et le retirer (#614), lui offrir les commandes
de sa portée (#615) et lui parler (#616) ; le parcours d'U10, de bout en bout, a son harnais et sa
vérification manuelle, au registre sous I3 (#617).

**Le moteur calcule, le copilote cite.** Il ne lit et ne fait rien que par les commandes de la table de
la ligne de commande, la seule liste (I12, principe 13), sur les données que la page tient, à la date de
lecture de l'écran. Une commande lui rend ce qu'elle rend à la ligne de commande. Il ne calcule rien ; il
peut se tromper en citant : l'application montre donc, avec chaque réponse, les lectures qui la fondent,
telles que le moteur les a rendues.

- **Ce qu'une commande prend.** Là où la ligne de commande demande le fichier où lire ou écrire, elle
  prend les données que la page tient. Un document que le copilote compose ou a déjà lu — le budget JSON
  d'`appliquer-budget`, la lecture dont il vient — se donne par son contenu, dans l'appel : il peut donc
  proposer un budget d'ensemble.
- **Hors de sa portée** : les commandes qui demandent un autre fichier de l'utilisateur ou qui en
  déposent un (vérifier un fichier, importer un relevé, recevoir ou faire un paquet, sauvegarder,
  remplacer les données), et celles qui décrivent l'instance. Ces gestes restent aux écrans. C'est la
  table qui le dit de chaque commande, avec sa raison, et non une seconde liste.
- **L'aide se lit commande par commande.** L'aide entière dépasse ce que beaucoup de LLM lisent en une
  fois : le copilote reçoit de la table le nom de chaque commande et une ligne sur ce qu'elle fait, puis
  l'aide de celle qu'il veut appeler. Le format du budget JSON se lit de même, à la demande : aucune aide
  ne le renvoie à un document, un clone ou un fichier, qu'il ne peut pas lire.

**Le copilote propose, l'utilisateur écrit** (principe 4, I10). Une commande qui écrit, appelée par le
copilote, rend sa proposition et n'écrit rien. Valider ne lui est pas offert, et une demande de sa part
qui le tenterait est refusée. L'application montre la proposition telle que la commande la rend — chaque
ligne, chaque valeur avant et après — ; l'utilisateur valide ou refuse, une proposition à la fois, et son
geste écrit exactement ce qui est montré, ou rien si les données ont changé depuis. Ce qui est écrit se
retrouve et se modifie par les écrans ordinaires (I11). La proposition se lit dans les mots de
l'application — les noms, les euros et les dates des écrans —, sans qu'une ligne ni une colonne soit tue.
Une seule attend à la fois : dans une même réponse, une seconde est refusée au copilote ; à un message
suivant, une nouvelle remplace celle qui attend, qui reste lisible et ne se valide plus. Une écriture qui
met fin au choix de garder un ordre permanent tel quel (#205) le dit aussitôt, en nommant l'ordre. Un
libellé de banque est un texte venu
d'ailleurs, que le copilote lit. Une consigne qui s'y glisserait peut fausser sa réponse, lui faire
proposer autre chose, ou lui faire lire, donc envoyer à l'adresse acceptée, plus que la question ne
demandait ; elle ne peut rien écrire, ni rien faire partir ailleurs.

**Ce qui part, et quand** (I7). Un échange porte la consigne de travail, l'aide, les messages de la
conversation et ce que les commandes ont rendu pour y répondre : soldes, montants, noms des comptes
et leurs numéros, libellés d'opérations. Il part **en clair pour le service qui le reçoit**, à la différence du relais, et
ce que ce service en garde ne dépend pas de Tirelire. Le porteur l'accepte : l'utilisateur renseigne
l'adresse et accepte après avertissement ; le fournisseur lit alors les données échangées et peut les
garder (porteur, #613). Donc :

- renseigner une adresse ne fait rien partir. L'application dit d'abord ce qui partira, vers quelle
  adresse, que ce service le lira en clair et peut le garder selon ses propres règles ; l'utilisateur
  l'accepte explicitement, essai compris. Changer d'adresse redemande l'accord ; retirer le copilote
  l'efface, avec la clé ;
- rien ne part sans un geste de l'utilisateur, un message ou l'essai du réglage : ni à l'ouverture, ni en
  arrière-plan. L'essai ne porte aucune donnée. Ce que le copilote lit pour répondre à un message part
  sans nouvel accord, et l'application le montre. Un message demande au plus vingt échanges avec le
  service : au vingtième sans réponse finale, l'application s'arrête et le dit. Valider ou refuser ne fait
  rien partir : le copilote l'apprend avec le message suivant ;
- rien ne part ailleurs qu'à l'adresse acceptée, sans suivre de redirection. Une réponse s'affiche comme
  du texte : elle ne charge ni image, ni page, et n'ouvre rien d'elle-même ;
- le fichier, une sauvegarde, un paquet, les secrets du relais et ce qui décrit l'instance ne partent
  jamais ;
- quand le LLM tourne sur la machine même, rien n'en sort par Tirelire ; l'application le dit ainsi, sans
  promettre ce que ce programme fait ensuite de ce qu'il reçoit.

**Le réglage et la clé** : l'adresse, le modèle, la clé et l'accord décrivent l'instance (D58). Ils se
gardent sur l'appareil, à côté du fichier, comme les secrets du relais ; ils ne sont ni dans le fichier,
ni dans une sauvegarde, ni dans un paquet, et se renseignent sur chaque appareil. La clé ne part qu'à
l'adresse acceptée, et n'entre pas dans ce que le copilote lit. Changer d'adresse oublie la clé avec
l'accord : la clé d'un service ne part jamais chez un autre. Remplacer les données — importer un fichier,
charger l'exemple — garde le copilote, qui décrit l'instance ; « Tout effacer » le retire, car un secret
ne survit pas à un effacement de l'appareil. Renseigner, essayer et retirer le copilote se font aussi par
la ligne de commande (I12, #790) : ce réglage-là est celui de l'instance de la ligne de commande, pas celui
de l'application, et ne sert qu'à l'essai. La clé s'y donne par un fichier que l'utilisateur pose lui-même,
et n'y passe ni par un argument ni par une sortie ; valider l'essai proposé y vaut l'accord pour cette
adresse. **La conversation** n'entre ni dans le fichier ni dans un paquet : elle dure le temps
de la page, d'un écran à l'autre. « Nouvelle conversation » l'efface, proposition en attente comprise ;
retirer le copilote, changer son adresse, ouvrir un autre jeu de données et remplacer les données
l'effacent aussi ; changer le modèle ou la clé la garde. Le format ne change pas.

**La consigne de travail est une seule source** (D78). Ce qui vaut pour tout LLM — le moteur calcule, il
cite ; l'application propose, l'utilisateur décide ; quoi dire avant chaque geste — s'écrit une fois,
dans le dépôt, à part de ce qui ne vaut que par la ligne de commande, sur une machine (les chemins, ce qui
sort, les relevés, les paquets), écrit une fois lui aussi (D105). La skill `lire-ecrire-fichier` renvoie aux
deux, l'archive de la ligne de commande les porte, et l'application n'embarque que la première à sa
construction, sans la recopier ni la demander à un serveur. Le copilote répond en français et vouvoie (D85).

**Les services qu'on peut brancher.** Un seul langage : celui des API dites compatibles OpenAI
(« chat completions »), appels d'outils compris, que parlent des fournisseurs et des LLM qui tournent
sur la machine, comme Ollama. Un second langage ne s'ajoute que si un besoin l'exige. La page appelle le
service elle-même : aucun serveur de Tirelire ne s'interpose, et le relais reste aveugle. Le service doit
donc (C3) accepter les appels venus de l'adresse de l'application, et se servir en HTTPS, ou tourner sur
la machine même. Un LLM sur un autre appareil de la maison demande donc HTTPS ; sur un téléphone, la
machine même est le téléphone. L'application ne tient pas de liste de fournisseurs, qui vieillirait :
l'essai du réglage dit si le service répond et s'il sait appeler une commande, et sinon ce qui manque.
Cibles : les deux webapps actives ; les autres, quand elles le deviennent.

### D104 · Un graphique sert une information

Le porteur, le 13 octobre 2026 (#475) : « Ajoute un ticket proposant d'ajouter des graphiques illustratifs, lisibles
et permettant d'avoir la lecture la plus directe et évidente des informations à faire comprendre ».

- **Ce qu'il montre.** Un graphique est illustratif, lisible, et donne de son information la lecture la plus directe
  et la plus évidente. Il montre une proportion, une comparaison ou une évolution qu'il faudrait sinon reconstituer
  de tête ; il ne décore pas, et ne répète pas un chiffre qui se lit déjà aussi bien.
- **Une même forme partout.** Un même graphique a une même forme au rapport (D101) et aux autres écrans : mêmes
  motifs, mêmes repères, même façon de dire l'échelle (principe 13).
- **Il se lit sans lui.** Ses chiffres se lisent en texte à côté ou dans le détail, jamais au seul survol ; il a un
  nom pour le lecteur d'écran, qui dit ce qu'il montre et ses valeurs utiles. Deux séries se distinguent par autre
  chose que la teinte.

### D105 · Le moteur se livre à un LLM extérieur en une archive, avec sa consigne

L'usage U9 : « Il faut que l'outil puisse servir de l'extérieur pour fournir un moteur de calcul déterministe
à un llm qui l'utiliserait » (porteur, 22 décembre 2026, #612). Un LLM qui n'a pas le dépôt reçoit donc, à
chaque version, « la ligne de commande et sa consigne, et n'a besoin que de Node. Cette archive devient une
cible à maintenir, construite à chaque push » (question posée au porteur, à laquelle il répond « Oui, une archive
à chaque version », 25 décembre 2026). C'est la cible « Ligne de commande sur ordinateur » (`cibles.md`).

- **La même interface que la ligne de commande.** L'archive en a toutes les commandes et leur aide,
  produites par la même table (I12, principe 13) : une forme livrée, et non une seconde interface. Ni MCP, ni
  serveur de calcul ; le relais reste aveugle. La webapp reste la voie de tous (C1).
- **Node seul** : rien à installer, pas de réseau, une seule commande, la même sous Linux, macOS et Windows.
  L'archive dit sa version, celle de l'application pour la même construction ; elle ne se met pas à jour
  seule, et un format qu'elle ne lit pas se refuse en disant quoi mettre à jour (D30, C8).
- **Le dossier de l'archive ne reçoit pas de données** : se mettre à jour, c'est le remplacer, et un fichier posé
  là se perdrait. La ligne de commande y refuse ce qu'elle refuse dans le clone du dépôt, où la raison est
  autre (D84). Partout ailleurs, elle l'accepte.
- **Une seule source de consigne** (D78). Elle a deux parties, écrites chacune une fois : ce qui vaut pour tout
  LLM (D103), puis ce qui vaut pour qui travaille par la ligne de commande sur une machine. L'archive porte les
  deux ; la skill `lire-ecrire-fichier` y renvoie, et ne garde que ce qui est propre à une session du dépôt ; le
  copilote ne reçoit que la première.
- **Un LLM entre dans un jeu par approbation** (#926), comme un membre du groupe d'une autre nature qu'un appareil (D100) : l'utilisateur
  choisit « Autoriser un LLM », colle l'invitation dans la conversation et compare un nombre. Il n'y faut ni code, ni passkey, ni clé, et le LLM n'en demande
  jamais. La validation reste dans la conversation, écriture par écriture ; ce qu'il écrit entre ensuite sans accord sur un appareil. Un appareil dit
  ce qu'il a changé, et peut y revenir pendant 90 jours (D58) ; il se radie à tout moment. Sa copie de travail est en clair, sur la machine où il tourne.
- **Un fichier chiffré** (D107, #940) ne s'ouvre que par la clé du jeu, à côté d'un fichier de travail entré dans le groupe :
  jamais par un code ni par une passkey, qui se refusent. Chaque fichier reste tel qu'il est : le fichier chiffré n'est que lu, et
  ce que la commande écrit reste en clair, ce qu'elle dit (« Garder chaque fichier tel quel », porteur, 26 décembre 2026, #902).
- **Ce qui sort** (I7) : rien de plus que depuis le clone. Ce que le LLM lit de la sortie, son client l'envoie
  à son fournisseur ; la consigne le fait dire à l'utilisateur avant de lire un fichier réel. Vers Enable Banking, et lui seul,
  sortent, sur validation, les requêtes qui lisent la banque que l'utilisateur a renseignée (D109).

### D106 · La page n'exécute que son code, et ne joint personne sans un choix

Le porteur, le 26 décembre 2026 (#912) : « Corrige ce qui doit l'être pour être private&secure by design ».

- **Son code seul.** La page n'exécute que les scripts et le WebAssembly que le site ou l'APK portent, et ne charge rien
  d'ailleurs. Cela réduit le risque d'un code qui s'introduirait dans la page ; non celui d'un code malveillant servi par le site.
- **Les adresses de l'utilisateur seules.** Elle ne peut joindre que la sienne, une adresse en HTTPS — le relais et le
  copilote qu'il renseigne — et la machine même (C3).
- **La règle est dans la page**, pour valoir sur tout serveur et dans l'APK ; le serveur y ajoute ce que lui seul peut dire
  (`docs/hebergement-web.md`, « Les règles données au navigateur »).
- **L'appel à la banque lui échappe** (D109, #1004). Dans l'APK, c'est Android qui le fait, et non la page : la règle ne le voit pas
  et ne s'est pas élargie pour lui. Seul le code le borne à l'adresse d'Enable Banking, sans suivre de redirection
  (`apps/web/src/lib/appelDeLaBanque.ts`).
- **Se relier sans relais ne joint aucun tiers.** Interroger le serveur public de Google, pour deux appareils qui ne sont pas sur le
  même réseau, est un choix, décoché, dit avec ce que ce serveur verra, sur chaque appareil, et qui ne vaut que pour cette fois
  (`docs/synchronisation.md`, « Se relier » ; principe 4).

### D109 · La banque se lit par Enable Banking, comme un relevé de plus

Le porteur, le 29 décembre 2026 (#999) : « Je veux […] que je puisse synchroniser depuis les différents plateforme et
instances sans que ca ne génère de doublons », et « Sans doublons depuis une autre synchro auto, on garde la gestion de
deduplication des import depuis les fichiers ». La ligne de commande le fait la première (#1000), l'APK ensuite (#1004).

- **Un relevé de plus.** Ce que la banque rend se lit comme un relevé et suit le chemin d'un fichier : la clé de D09, le
  détecteur de doublons probables, l'aperçu et « Importer » quand un geste la lit, l'enchaînement. Il n'y a ni second import, ni origine nouvelle, ni
  marque sur l'opération. `entry_reference` n'entre ni dans la clé ni dans la base, comme le `FITID` d'un OFX (D09).
- **Pas de doublon, par trois voies.** Lue deux fois, sur un ou plusieurs appareils : même clé, une seule ligne, sans question.
  Déjà importée d'un fichier : proposée à l'aperçu comme « même opération », case cochée d'avance quand elle est seule
  reconnue ; à l'ouverture, sans aperçu, proposée ensuite dans Opérations. Lue ici, importée d'un fichier ailleurs : proposée après la synchronisation, et les deux comptent jusqu'à la
  réponse (#578, D88).
- **La règle qui fait le libellé et la date fait l'identité.** Elle est la même sur toutes les plateformes, écrite dans
  `docs/formats-import.md`, et ne change plus une fois publiée : une instance qui la changerait relirait tout en double de
  l'autre (C8).
- **Un compte se lit en entier, ou pas du tout.** Si une page manque, rien de ce compte n'est importable : la lecture suivante
  repart de la dernière opération importée, et un import partiel la ferait repartir après le trou.
- **Sur un geste, ou à l'ouverture de l'APK si l'utilisateur l'a accepté** (I7, I10, C6). « La v0.8 doit inclure la synchro
  automatique à partir de enablebanking » (porteur, 29 décembre 2026, #1011). Sur un geste, rien ne s'écrit avant « Importer ». À
  l'ouverture, l'utilisateur a accepté d'avance l'import, une fois, à part de l'avertissement, sur cet appareil et pour ce jeu de
  données ; il le coupe d'un geste, et ce qui est arrivé se dit à l'accueil :
  - *la première lecture d'un compte reste un geste*, avec son aperçu, et changer son lien la redemande : un import de trop ne se
    défait pas d'un geste, et c'est là qu'un mauvais lien se voit avant d'écrire ;
  - *elle part quand les données viennent de se montrer* : au lancement, au déverrouillage, au retour au premier plan, jamais
    verrouillée, jamais dans l'application web, jamais pour un autre jeu de données que celui qui est ouvert ;
  - *elle s'espace* : huit heures au moins après la dernière lecture à laquelle le service a répondu, soit trois par jour au plus
    sans geste, sur les quatre que beaucoup de banques accordent ; une heure après une lecture interrompue ou sans réponse ;
  - *un doublon probable s'importe, et sa question reste ouverte* : il se propose dans Opérations, comme après une synchronisation
    (D88), et les deux comptent jusqu'à la réponse, que la lecture ne donne jamais. Laissé dehors, il se perdrait : la lecture
    suivante repart dix jours avant la dernière opération importée ;
  - *quand des opérations peuvent manquer* depuis la dernière importée, la banque refusant de remonter assez loin, rien de ce compte
    ne s'importe : un geste montre le trou.

  Application fermée, elle ne lit pas : sur un appareil protégé, la clé de la banque et les données ne s'ouvrent que par la passkey ou
  le code (D107), et lire sans l'utilisateur demanderait de garder une clé ouverte ; Android décide aussi seul de l'heure d'une tâche
  de fond. L'accord, l'heure des lectures, les comptes déjà lus et ce qui reste à dire se gardent à côté du fichier, comme le reste.
- **Ce qui est en attente ne s'importe pas, et se voit** (#1099). Le porteur, le 2 janvier 2027 : « pourquoi ne pas importer celles
  non comptabilisées (l'appli a la capacité de prévoir des opérations) ». Rien n'identifie une telle opération d'une lecture à
  l'autre : sa date, son libellé et son montant peuvent changer, et elle peut disparaître. Chaque lecture réussie d'un compte en
  remplace donc la liste entière, même par aucune, que l'import suive ou non ; une lecture qui échoue garde celle d'avant. La liste se
  garde à côté du fichier, sur l'appareil qui a lu, et le solde prévu la compte (D88). Elle ne se synchronise pas : le solde prévu
  d'un autre appareil peut différer jusqu'à la comptabilisation. Elle s'efface avec le lien du compte, sa banque, ou les données.
- **Le format du fichier ne change pas.** L'identifiant de l'application déclarée, sa clé privée, la session, la fin de l'accord
  et le lien entre comptes de la banque et comptes de Tirelire se gardent à côté du fichier, par jeu de données, comme le réglage
  du copilote (D103) et la clé du jeu : chiffrés par le profil sur un appareil protégé (D107), jamais dans le fichier, une
  sauvegarde, un budget JSON, ce que lit un LLM, ni un message.
- **La clé signe sur l'appareil**, et ne part pas. Ne part que le jeton, valable dix minutes au plus.
- **Une voie de plus, jamais la seule** (C1) : la mise en place chez Enable Banking est un geste technique. L'import de fichier
  reste la voie de tous ; sans banque renseignée, rien ne change nulle part, hormis l'entrée qui la propose.
- **Un seul service**, Enable Banking, écrit dans le code. L'adresse ne se règle pas : aucune autre ne peut recevoir le jeton.
- **Où la banque se lit** (#1004) : par la ligne de commande et dans l'APK, qui appellent le service en direct. L'application web ne
  le peut pas : Enable Banking refuse (`401`) la requête préalable `OPTIONS` par laquelle un navigateur demande s'il peut l'appeler
  d'une autre page. Il faudrait qu'un serveur s'interpose, et il lirait les opérations (I7). Elle reçoit donc ce qu'un autre
  appareil a lu, par la synchronisation (I8), et le dit d'une phrase.
- **La page de la banque s'ouvre dans le navigateur du téléphone**, jamais dans l'application. La demande s'enregistre avant, et
  attend le retour, même si Android ferme l'application ou si elle se verrouille (D107).
- **Le retour passe par une page de Tirelire**, `banque.html`, que le site sert (D35). Enable Banking veut une adresse de retour en
  `https://` : l'APK propose celle du site que sa construction a reçu (`TIRELIRE_SITE_URL`), et l'utilisateur peut en donner une
  autre. La page dit si la banque a donné son accord ; son bouton « Revenir dans Tirelire » ouvre l'application Android, et elle
  seule, avec l'adresse entière ; celle-ci se copie aussi, pour l'application ou la ligne de commande. La page ne joint personne,
  ne garde rien et ne ramène pas d'elle-même. Son serveur voit passer un code d'accord, sans donnée des comptes, que rien
  n'ouvre sans la clé.
- **Un geste finit l'accord.** Toute page ou application peut fabriquer un tel lien : l'application vérifie que l'adresse répond à la
  demande en cours, nomme la banque, et n'envoie le code que si l'utilisateur choisit « Finir l'accord ». L'adresse n'est ni
  ouverte, ni gardée, ni remontrée.

### D110 · Une liste longue se replie sous son nombre et son total

Le porteur, le 29 décembre 2026 (#988) : « des rapports lisibles sur l'etat de ses tirelires et des comptes. […] Tout doit être simple ».

- **Le chiffre d'abord.** Un bloc d'un rapport (D101), une section du Plan ou d'une lecture du Bilan montre d'abord son chiffre : le nombre de ses lignes et leur total. L'explication s'ouvre dans l'aide (D111).
- **Le repli.** Une liste de plus de cinq lignes se montre repliée sous son chiffre, et se déplie entière ; jusqu'à cinq, elle se montre. Un repli s'ouvre fermé. Rien de ce qui se lisait n'est retiré. Ce que le parcours simple fait franchir ne se replie pas (I4).
- **Le total.** La somme des montants que les lignes montrent, chacune une fois. Une ligne sans montant n'y entre pas, et le chiffre dit combien il y en a. Des lignes de sens opposés donnent deux totaux, jamais leur seule différence. Des soldes s'additionnent avec leur signe : un solde est un niveau, pas un mouvement.
- **Le groupe.** Des lignes qui se traitent ensemble se regroupent par ce qui les rend traitables d'un geste : les virements entre comptes à confirmer, par couple de comptes et par sens. Le geste d'un groupe mène où il se fait (D101, I10).
- **Le cœur compte.** Les nombres, les totaux et les groupes se lisent au cœur (D89), donc par la ligne de commande (I12).
- **Une seule valeur.** Le seuil est le même partout où une liste se replie (D78, principe 13).

### D111 · L'écran montre, l'aide explique, et les mots de l'écran sont ceux de l'utilisateur

Le porteur, le 2 janvier 2027 (#1061) : « l'application doit rester simple et intuitive sans l'aide. L'idéal serait qu'un nouvel utilisateur n'ai jamais besoin de l'aide pour ses premieres actions dans l'appli, et qu'il puisse approfondir et complexifier son usage grâce aux aides ».

- **Ce qui reste à l'écran.** Un titre ; un chiffre avec son libellé ; un bouton qui nomme son geste ; un état ; une ligne de détail ; et la phrase qui porte un fait propre à ce que l'utilisateur regarde — un montant, une date, un nom, un nombre, une alerte, une proposition, un refus : elle change quand les données changent. Restent aussi, là où le geste se fait : ce que l'utilisateur doit savoir avant un geste qui ne se défait pas ou qui fait sortir des données de l'appareil (I7, I10, D107) ; sur un écran vide, ce qui le remplirait (I5) ; sous un point d'entrée, une ligne qui dit à quoi il sert (I5).
- **Ce qui passe dans l'aide.** La phrase qui se lirait mot pour mot quelles que soient les données : une définition, la façon de lire ou de calculer un chiffre, ce que fait un réglage, ce qu'un usage avancé demande.
- **L'aide.** Une seule forme (principe 13). Son repère est un bouton « ? », le même partout, à la suite du titre ou du libellé qu'il explique, nommé « Aide : » suivi du titre de l'aide. Il ouvre l'aide par-dessus la page, dans le panneau de la ligne des signaux : le reste de la page est hors d'atteinte et ne défile pas. L'aide porte un titre, un texte et, s'il y a lieu, une partie « Pour aller plus loin », qui présente ce qu'un usage avancé demande et nomme l'écran et le bouton où il se fait. Elle ne porte aucun geste que « Fermer ». Elle se referme par « Fermer », par Échap ou d'un toucher hors du panneau, et quand l'écran change ou que l'application se verrouille (D107) ; le clavier revient alors à son repère. Ni repli, ni attribut `title` ne porte une explication : un repli replie une liste (D110) ou des champs, et un bouton d'un seul signe tient son nom de son libellé accessible.
- **Sans l'aide.** Le parcours simple (I4) et les premiers gestes — protéger ou non l'appareil, charger l'exemple ou construire son budget, importer un relevé, classer une opération, lire l'accueil et le Plan — se font sans l'ouvrir ; sur ces chemins, un écran dit en une ligne au plus ce qu'il attend. Aucun geste, et aucun fait propre aux données, ne se trouve que dans l'aide.
- **L'écriture.** Un libellé est un groupe nominal, sans point final. Un bouton est un verbe à l'infinitif et son objet (« Importer un relevé »), ou le seul verbe quand l'objet est la ligne qui le porte (« Modifier »). Une ligne de détail aligne des faits de sa ligne, séparés par « · », sans phrase. Un nom s'accorde avec son nombre, sans « (s) ». Ni formule, ni phrase entre parenthèses hors de l'aide.
- **Les mots.** Le porteur, le 2 janvier 2027 (#1063) : « Il ne faut pas forcément utiliser le vocabulaire technique qu'on a définit pour distinguer les classes et concept dans l'interface. Il faut peser la clarté du vocabulaire au regard de la norme du vocabulaire bancaire et comptable pour les particuliers » ; « Meme si on garde au moins le concept de Tirelire dans l'interface ». Un mot de l'écran se pèse par sa clarté pour un particulier, au regard des mots de sa banque et des applications de comptes ; il peut s'écarter du terme du glossaire, qui distingue les classes et les concepts. « Tirelire » reste, et l'aide la définit. Un objet a un seul nom à l'écran, et deux objets n'y portent pas le même. La correspondance est dans le glossaire, section « Les mots de l'écran », et là seulement (D78). Elle vaut pour les phrases que le cœur écrit pour l'utilisateur (D89), qui sont les mêmes à l'écran et par la ligne de commande (I12) ; les noms des commandes, leurs options, les clés de ce qu'elles rendent, le code et la documentation gardent les termes du glossaire.
- **Ce qui tient la règle.** Un test échoue quand un écran porte un attribut `title`, un repli qui ne contient ni ligne de liste, ni champ, ni bouton, ou un mot que la correspondance écarte ; quand un repère n'ouvre pas l'aide, ou que l'aide ne se referme pas par chacune de ses trois voies. Qu'une phrase porte un fait propre, que l'aide dise ce qu'il faut, qu'un mot soit clair : cela se relit.
