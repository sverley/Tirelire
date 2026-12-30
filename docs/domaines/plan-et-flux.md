# Domaine · Plan et flux

Le calcul du plan, les flux prévus, les virements permanents. Reprend les lettres des anciens
chantiers 4 et 8 (#48, #52), et l'analyse du chantier 4.

## Intention

### Un plan de virements permanents lié au budget (ancien chantier 4)

> 4. l'appli propose un plan de virement permanent en lien avec le budget (les liens sont perennes, si un budget évolue, on doit "proposer et jamais faire de manière cachée" (invariant) des évolutions du plan

L'application propose un plan de virements permanents lié au budget, d'un lien durable. Quand le budget évolue, elle propose les évolutions du plan et n'en fait jamais aucune de manière cachée : le porteur en fait un invariant (I10).

### Le plan à partir des opérations (ancien chantier 8)

> 8. l'app doit permettre la création du plan à partir des opérations

L'application permet de créer le plan à partir des opérations.

L'analyse qui suit porte sur le plan de virements lié au budget ; le plan à partir des opérations
n'en a pas encore.

## Contraintes

Des fondements :

- **I10** : le budget et les flux ne changent que sur une validation ; calculer le plan ne modifie
  rien ; quand le budget évolue, chaque écart avec un ordre enregistré, montant ou part fixe de sa
  ventilation, qui dépasse le pas d'arrondi des ordres se signale, ancien et nouveau montant, sans
  le réécrire. C'est le cœur du domaine.
- **Principe 4.1, U2** : l'utilisateur pose ses ordres lui-même chez sa banque, l'application n'y a
  pas accès. Elle ne connaît un ordre que parce que l'utilisateur en valide la mise en place ; il est
  alors enregistré avec sa ventilation sur les tirelires.
- **Principe 1.2** : le plan n'évolue que sur un changement de fond.
- **D96** : le budget de la période ne compte que des montants par période, déclarés et validés —
  dotations, ordres permanents que le budget demande (D60), marge ; ce que le réel en dit — soldes, non
  affecté, virements tirés du réel, manques — vit au suivi (domaine rapprochement et bilan) et y
  devient une proposition.
- **Principe 1.4, D60** : le rattrapage n'entre jamais dans un ordre permanent ; une dépense trop
  proche se signale par le montant qui manquera, en plus des ordres calculés sur la période complète.
- **I3** : U2 tient seul, sans import ; U1 lit le plan de virements sans jamais avoir à valider un
  ordre.
- **I4** : un ordre par compte d'accueil par défaut ; le diviser est une souplesse sur demande, offerte
  dans « Détail » seulement (D60, #25). Un compte sans ordre, ou qui n'en a qu'un, se lit et se dit sans rien
  de plus.
- **I11** : ce que l'assistant fait des ordres se fait et se modifie aussi hors assistant.
- **I2, D19** : une tirelire répartie sur plusieurs comptes partage sa dotation entre leurs ordres,
  sans l'exiger deux fois.
- **I5, C9** : les ordres à poser et leurs évolutions se trouvent depuis l'accueil, se lisent et se
  recopient sur un téléphone de 375 px.
- **C2** : recopier un libellé ou un montant garde une voie qui ne dépend d'aucune capacité propre à
  une plateforme.
- **C8, I8** : un ordre enregistré est un fait synchronisé ; deux instances à des versions
  différentes ne le perdent ni ne le dédoublent.
- **Domaine assistant et exemple, D43** : ce que l'assistant propose vient de l'exemple, ses virements compris, et
  n'entre dans le projet qu'à la validation finale de l'assistant. Un ordre proposé par l'assistant
  ne s'enregistre qu'à cette validation.
- **D53, D60** : l'exemple garde de quoi démontrer le plan ; il porte un ordre enregistré en écart
  avec le budget, au-delà du pas d'arrondi, et doit en démontrer aussi la ventilation.

Propres au domaine :

- Ce que le budget demande se recalcule et ne se stocke pas ; ce que l'utilisateur a validé — le
  montant de l'ordre chez la banque et sa ventilation — s'enregistre, et rien ne le réécrit (D57,
  D60).
- Ce que le budget demande vers un compte compte les tirelires qui y sont placées et les charges fixes
  qui s'y paient, nettes des revenus du compte (D60).
- Des ordres vers un même compte, chacun pour ses tirelires, se comparent, se confirment et se gardent un
  par un ; ceux qui ne disent pas quoi comparer à quoi — une même tirelire dans deux ordres, un ordre sans
  ventilation — se lisent en somme, et l'application ne devine rien (D60, #844).
- Diviser ou regrouper les ordres d'un compte, c'est ranger chacune de ses tirelires, et la part de ses
  charges, dans un ordre et un seul ; ce qui est à faire chez la banque se dit avant d'écrire, et tout
  s'écrit ensemble. Un ordre vidé s'arrête, et le passé ne change pas (D60, #25).
- Deux ordres ne portent pas des libellés qui se confondent : l'import doit savoir lequel a viré (D11, #25).
- Un ordre se compare par son équivalent mensuel, et se propose au montant de son occurrence (D47, D60).
- Un ordre que le budget ne demande plus est signalé, jamais supprimé d'office : il continue de virer
  tant que personne n'y a touché (D60).
- L'écran Plan montre d'abord ce qui est à faire — un ordre à créer, à corriger ou à supprimer, une tirelire à ranger — et ne le replie jamais ; un ordre en place, ou gardé tel quel, s'y réduit à une ligne qui dit son état et son montant, et qui rouvre sa carte (D110, I4, #988).

## Hypothèses

1. L'application ne voit jamais la banque : un ordre enregistré est ce que l'utilisateur déclare
   avoir posé. Seul l'import (domaine rapprochement et bilan) peut confirmer qu'il vire ; sans import, le plan le tient
   pour exact.
2. L'ordre enregistré porte sa ventilation sur les tirelires qu'il sert, en parts librement choisies
   (D27, D60) : fixes, un montant, ou flottantes, un pourcentage ou la part variable, qui prend le
   reste. Elle s'écrit comme l'action d'un automatisme (D24) ; à l'import comme au solde prévu,
   l'opération prend ses parts, et ce qu'elles n'absorbent pas reste non affecté (D21). Les parts
   flottantes se recalculent sur le montant constaté ; l'écart d'une part fixe avec ce que le budget
   demande se propose comme toute évolution. 24 septembre 2026, à la question de ce
   qu'« enregistrés avec leur ventilation » demande :

   > H2 : les ventilations sont assez libres. Elles peuvent être fixes ou flottantes. Quand elles sont flottantes, elles peuvent être en pourcentage ou la part "restante"

3. Le lien entre budget et ordre est pérenne parce qu'il tient aux comptes et aux tirelires, pas à
   leurs noms ni à un montant : renommer, ajouter ou retirer un besoin, déplacer une tirelire ne
   rompt pas le lien, et fait au plus naître une proposition. Le libellé déjà posé chez la banque
   reste celui enregistré.
4. Un changement de fond (principe 1.2) est un écart qui dépasse le pas d'arrondi des ordres, un
   réglage unique, dans un sens comme dans l'autre. En deçà, rien ne se propose, sauf pour un ordre
   que le budget ne demande plus, signalé à tout montant (D60). Validé par le porteur le
   24 septembre 2026 : « H4 ok ».
5. Proposer, c'est laisser choisir : accepter, c'est enregistrer le nouveau montant ou la nouvelle
   ventilation une fois l'ordre modifié chez la banque ; ne pas accepter est légitime (D20), l'écart
   reste lisible sans bloquer. Une évolution d'ordre se calcule sur les données de l'utilisateur :
   ce n'est pas une proposition au sens du domaine assistant et exemple, qui vient de l'exemple (son
   hypothèse 1). Elle ne passe donc pas par une section (D94) ; hors de l'écran Plan, l'assistant ne
   propose ni n'enregistre l'ordre que le plan calcule — premier ordre ou évolution — ; il dit les
   ordres à poser (U2) et renvoie à l'écran Plan, où l'utilisateur les enregistre (D94, #13).
6. Sans ordre enregistré, le plan qui change n'est pas une action cachée : c'est un résultat
   recalculé (I10). Le signaler reste à évaluer.
7. Trois sources proposent un ordre : le plan, qui propose ce que le budget demande ; l'assistant,
   qui propose l'ordre de l'exemple (domaine assistant et exemple) ; un virement importé qui ne
   rapproche aucune occurrence d'un flux, dont on fait un flux (#16, U3, U4), prérempli par ce que
   le plan demande quand un budget existe, par la ventilation de l'opération sinon (D21, D24). Un ordre est un flux de
   virement du principal vers un compte d'accueil, quelle que soit sa source (D57). Suivre l'exemple
   jusqu'au bout enregistre l'ordre de l'exemple, écart compris, et le plan en propose aussitôt
   l'évolution : c'est la démonstration que l'exemple porte (D53, D60).

## Cibles

- **Webapp · Chromium sur Android** : active ; c'est là que le porteur utilise l'application, et
  d'où un ordre se recopie vers l'application de sa banque.
- **Webapp · Chromium sur ordinateur** : active.
- **Relais PHP seul** : sans objet ; il transporte les ordres enregistrés comme toute donnée (I8),
  sans travail propre au domaine.
- Toutes les autres : hors du domaine.

## Usages

- **U2** : l'usage premier du domaine. De la base vide : budget, ordres proposés par le plan ou, depuis
  l'exemple, par l'assistant, mise en place validée, ordres enregistrés avec leur ventilation, puis
  évolutions proposées quand le budget change.
- **U1** : partage la proposition du plan de virements, le virement à faire du parcours U1 ; le
  domaine ne lui ajoute aucune étape.
- **U3** : le virement importé qui ne rapproche aucune occurrence d'un flux devient un ordre par le
  geste de U4, prérempli par ce que le plan demande (hypothèse 7, D21) ; le rapprochement relève du domaine
  rapprochement et bilan.
- **U4** : un plan tiré des opérations (intention ci-dessus : le plan à partir des opérations) garde
  le même lien au budget ; un flux créé depuis une opération en prend la ventilation (D24), et vers
  un compte d'accueil, c'est un ordre (D57).
- **U5** : sans objet, ni tirelire ni budget.
