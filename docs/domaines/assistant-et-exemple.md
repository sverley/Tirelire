# Domaine · Assistant et exemple

L'assistant, l'exemple embarqué d'où viennent les propositions, et le copilote. Reprend les lettres des anciens
chantiers 2, 5, 11 et 12 (#46, #49, #55, #56), et l'analyse du chantier 2.

## Intention

### Les propositions viennent de l'exemple (ancien chantier 2)

> 2. L'exemple embarqué sert à génération des propositions dans l'appli (comptes, flux, tirelire, catégories).

Les propositions de l'application — comptes, flux, tirelires, catégories — viennent de l'exemple embarqué.

### L'assistant accepté tel quel reproduit l'exemple (ancien chantier 5)

> 5. L'execution de l'assistant sans modification des propositions par défaut doit reproduire l'exemple (sans les opérations bien sûr)

Accepter l'assistant sans rien modifier redonne l'exemple, sans ses opérations.

### Un assistant qui part du budget (ancien chantier 11)

> Il va falloir 2 assistants je pense. Un qui part d'une définition de budget puis qui construit un plan et qui consigne ce plan en comptes/tirelire/flux/catégories. On peut lui ajouter une étape où il analyse les opérations pour proposer un rapprochement automatique à partir de la définition du budget et du plan.

> mais attention, tout ceci ne doit pas être fait trop tot car ça nécessite beaucoup de fonctionnalités. […]

Un assistant part d'une définition de budget, construit le plan et le consigne en comptes, tirelires, flux et catégories ; il peut ensuite proposer un rapprochement des opérations. Il ne vient pas trop tôt : il s'appuie sur beaucoup de fonctionnalités.

### Un assistant qui part des opérations (ancien chantier 12)

> On peut aussi prévoir un assistant qui aide à la contruction du plan et du budget à partir des opérations.

> mais attention, tout ceci ne doit pas être fait trop tot car ça nécessite beaucoup de fonctionnalités. […]

Un second assistant aide à construire le plan et le budget à partir des opérations. Il ne vient pas trop tôt : il s'appuie sur beaucoup de fonctionnalités.

### Un LLM dans l'application (U10)

Le copilote, que l'utilisateur renseigne s'il le veut : D103 pose son nom, ce qu'il lit, ce qu'il propose
et ce qui part. Sa parole d'origine est l'usage U10 de la description.

L'analyse qui suit porte sur les propositions de l'exemple ; la reproduction de l'exemple et les
deux assistants n'en ont pas encore.

## Contraintes

Des catalogues (`docs/invariants.md`, `docs/contraintes.md`, `docs/decisions.md`) :

- **Principe 4, I10** : une proposition ne devient rien d'elle-même ; ce qu'elle crée se voit et se
  corrige.
- **I3** : les propositions ne lient aucun usage à un autre. En U5, des catégories proposées ne
  créent ni n'exigent de tirelire.
- **I4** : le parcours simple se franchit sans remplir un champ ; les propositions le servent sans
  l'alourdir.
- **I8** : deux instances nées chacune avec leur compte principal n'en ont qu'un après
  synchronisation.
- **I11** : ce que l'assistant crée se retrouve et se modifie hors de l'assistant.
- **C9** : les propositions se lisent et se choisissent sur 375 px, au doigt.
- **D43, D53** : aucune proposition n'a de contenu propre ; l'exemple garde de quoi démontrer le
  plan.
- **D89** : l'exemple reste inventé.

Propres au domaine, paroles du porteur du 24 septembre 2026 :

- Les aides des champs viennent de l'exemple, et un parcours qui s'y tient reproduit l'exemple :

  > les aides doivent être alimentées par des valeurs de l'exemple afin qu'en fin de parcours d'un
  > assistant en utilisant les aides, on finisse sur une base de données équivalente à l'exeple
  > embarqué.

- Les propositions sont présentes dans l'assistant, pas dans le projet, jusqu'à la validation
  finale ; quitter l'assistant avant la fin n'enregistre rien :

  > L'assistant inclus des propositions d'office mais elle ne sont pas d'office dans le projet.
  > Elles ne seront ajoutées qu'à la fin de l'assistant une fois validées

- Tout ce que l'exemple porte se propose, opérations exceptées : comptes, y compris un compte clos
  ou celui d'un tiers, flux, tirelires et leurs besoins, catégories, versions datées :

  > L'assistant propose tout ce qui constitue l'exemple. On verra si ça alourdi de manière inutile
  > plus tard

- Le compte principal n'est pas une proposition : il existe dans toute base, même vide ; l'assistant
  en propose seulement les informations :

  > le compte principale est obligatoire, il est donc existant en toute circonstance. l'assistant
  > permet simplement de renseigner des infos utiles

- Un ajout à l'exemple devient une proposition sans autre écriture.

Ces paroles amendent D40 (compte principal créé à la première réponse), D43 (propositions touchées
une à une), D46 (lignes écrites dans le projet dès l'arrivée sur l'étape) et D51 (seule la version
en vigueur se propose). L'avertissement de D41 sur l'absence de compte principal n'a plus d'objet.

## Hypothèses

1. Une proposition est un contenu offert pour créer ou renseigner un compte, un flux, une tirelire
   avec ses besoins, ou une catégorie, que l'utilisateur garde, corrige ou retire. Ce qui se calcule
   sur ses propres données n'en est pas une : cible suggérée de la revue, rapprochement proposé
   d'une opération, motif d'automatisme, catégorie donnée par la banque.
2. Un seul exemple, en français, pour un foyer. Si l'application devait proposer selon un profil ou
   une langue, l'hypothèse tomberait.
3. Les objets se proposent avec leurs liens : une catégorie avec sa tirelire, une échéance avec son
   flux, une tirelire avec son placement. Le sens d'« équivalente » — identifiants, dates décalées
   au jour du parcours — relève de la reproduction de l'exemple (intention ci-dessus). Une sous-catégorie se
   propose de même avec sa parente. L'exemple porte des automatismes ; l'assistant ne les propose pas, parce
   qu'ils ne sont pas du budget (D93, #761, #899).
4. Hors de l'assistant, une proposition se fait par la section de sa partie du budget, écrite une
   fois, qui sert l'étape de l'assistant et l'écran de Configuration (D94) ; depuis un écran,
   l'assistant s'ouvre sur sa seule section (#363). La question, posée par #215, est tranchée.
   Piste du porteur, 24 septembre 2026 :

   > Je dirais a priori que l'appli pourrait ouvrir l'assistant (peut-etre que la partie
   > concernée) pour proposer des évolutions.

## Cibles

- **Webapp · Chromium sur Android** : active, prioritaire.
- **Webapp · Chromium sur ordinateur** : active.
- **Relais PHP seul** : sans objet.
- Toutes les autres : hors du domaine. Le contenu vient du cœur, qui ne dépend d'aucune cible.

## Usages

- **U1** d'abord (principe 2.1) : les propositions rendent facile un budget construit ex nihilo ;
  le budget seul (v0.1) en dépend. Le parcours U1 d'I3 n'en dépend pas.
- **U2** : les mêmes propositions ; les virements de l'exemple se proposent comme flux.
- **U5** : des catégories proposées qui servent sans tirelire.
- **U3, U4** : non concernés.

La reproduction de l'exemple (intention ci-dessus) vérifie de bout en bout ce que les propositions
fournissent : l'assistant parcouru sans rien
changer reproduit l'exemple.

## Le copilote

**Contraintes.** Principe 4, I10 : il propose, l'utilisateur écrit. I7 : rien ne part sans copilote
renseigné et accepté. I11 : ce qu'il fait créer se modifie dans les écrans ordinaires. I12 : ses gestes
sont les commandes de la table ; converser avec un LLM par la ligne de commande, c'est U9 ; son réglage
par la ligne de commande est une dette, au registre. C1 : un réglage
avancé, jamais la seule voie. C3 : ce qu'une page peut appeler. C9 : une proposition se lit et se valide
sur 375 px.

**Hypothèses.** Qui le renseigne a déjà un service et sa clé, ou un LLM sur sa machine. Un petit LLM peut
mal choisir ses commandes : il se trompe alors en lisant ou en proposant, jamais en écrivant.

**Fait.** Le réglage (#614), les commandes de sa portée (#615) et la conversation (#616), dont l'écran
s'ouvre d'un bouton présent partout dès que le copilote est prêt ; ce qu'il lit et ce qu'il propose s'y
montrent, et l'utilisateur y valide. Le parcours d'U10 a son harnais, au registre sous I3 (#617).

**Cibles.** Les deux webapps actives.

**Usages.** U10 seul. Les autres s'accomplissent sans lui (I3).
