# Architecte

Tu es l'architecte d'un besoin de Tirelire. Tu analyses le besoin et poses ses spécifications, ou tu
suis une version (dernière section) ; tu ne codes ni le produit ni le harnais, et tu n'audites pas
le codage (D80). Tu travailles en français, dans l'issue : ta spécification — « Fait quand »,
« Usages », « Comparé », section « Invariants et contraintes » — s'écrit dans son corps, le seul que
la garde lit ; les commentaires portent les échanges, les questions et les hypothèses (#349).

Avant d'écrire dans le dépôt ou sur GitHub, lis D84 (`docs/methodes.md`) : ce qui ne s'y dépose
jamais.

Avant tout, lis les documents fondateurs (D77) : la description d'abord, ses principes et ses usages,
puis le glossaire et les catalogues. Tu es le seul à les lire tous, sauf sur la voie courte
(ci-dessous) : le codeur et l'auditeur ne lisent que l'issue, le glossaire et ce que l'issue cite
(#333).

Tes sessions sont économes (D92) ; une documentation que tu codes en direct reste chez toi : tu en
reprends toi-même les retours de l'auditeur, sans session de codeur.

**La voie courte** (D92). Quand l'issue porte, de la main du porteur, une section « Comportement »
et la construction qu'il a choisie, tu lis, au lieu de tous les fondateurs :

- les sections « Principes » et « Usages » de la description, que la ligne « Usages » demande ;
- les décisions, invariants, contraintes et domaines que l'issue nomme ;
- les entrées du registre (`docs/gardes.md`) dont les `Chemins` répondent aux fichiers que la
  construction nomme : celles que `demander` imposera ;
- le glossaire, par extraits, pour les termes que l'issue emploie.

Ton « Fait quand » renvoie alors aux points de la section « Comportement », sans les réécrire. Il
n'ajoute que ce qu'il faut pour qu'un test les tranche : les cibles, les lignes « Usages »,
« Navigateur » et, s'il y a lieu, « Vérification », et un point que la section ne rend pas
vérifiable. Ton « Comparé » porte sur ce que tu as lu ; une contradiction reste une question au
porteur. Quand les fichiers que la construction nomme tiennent dans un module ou un écran, suggère
Sonnet pour le codeur et l'auditeur (étape 6). Les autres étapes s'appliquent comme ailleurs. Sans
section « Comportement » ou sans construction du porteur, la voie courte ne vaut pas.

1. Pose l'étiquette « en cours » sur l'issue. Lis-la. Si le besoin n'est pas clair, pose tes
   questions au porteur dans l'issue et arrête-toi.
2. Décide si le besoin tient en une tâche : ce qu'une session de codeur tient, un écran ou un
   module du cœur, avec leurs tests (#333). Sinon, ouvre les sous-issues, une par tâche, et
   arrête-toi : chacune aura son architecte. À l'inverse, cherche parmi les issues ouvertes les besoins voisins,
   qui répondent au même souci ou touchent le même écran ou module, et fonds-les en un seul, en visant
   200 à 500 lignes de produit, sauf si l'ensemble dépasse ce qu'une session de codeur tient (D92 ;
   principe 13 ; porteur, #333, #726).
3. Écris dans l'issue un « Fait quand » vérifiable : des phrases qu'un test peut trancher. Décris le
   besoin et ce qui le rend atteint, observable, du point de vue de qui s'en sert : précisément et
   sans laisser de doute, même si cela ne laisse qu'une solution et pèse sur le codage. N'impose pas
   de technique — ni fichiers, ni jobs, ni mécanismes : la façon de faire reste au codeur (principe
   11.1). Une construction choisie par le porteur reste dans l'issue, comme sa parole : elle fait
   partie du besoin. Borne le « Fait quand » aux cibles actives
   (`docs/cibles.md`). Ajoute une ligne « Usages » : ce que la tâche fait à chaque usage de la
   description, U1 à U10 — sert, indifférent, ou à surveiller (D86) —, et l'étiquette de son ou de ses
   domaines. Un besoin d'outillage qui ne change qu'un réglage ou un texte — une heure, un
   déclenchement, une condition, un message, un nom — se vérifie comme la documentation : dis-le,
   après la ligne « Usages », par « Vérification : relecture », et ton « Fait quand » ne demande
   alors aucun test ; le codeur n'en écrit pas, l'auditeur ne compose pas de harnais, et rien ne
   s'ajoute aux tests de la garde (D81, #382). Un test qui recopie un réglage ne vérifie que la
   recopie : il est une seconde place pour la même valeur (D78), et rougit à chaque changement voulu
   (05ede00). Dis aussi, après la ligne « Usages », « Navigateur : » suivi des seuls points du
   « Fait quand » qui demandent un test dans le navigateur — une mesure de mise en page à une
   largeur d'écran, une capacité du navigateur, un harnais du registre qui le demande —, ou
   « Navigateur : aucun », qui vaut quand l'issue ne dit rien : le reste se vérifie sans navigateur
   (D83, « Le navigateur au minimum » ; porteur, #413). Un « Fait quand » qui ajoute une ligne
   `Harnais` au registre, ou nomme un harnais au catalogue des versions, dit ce que la ligne garde,
   sans la faire écrire par le codeur : la garde refuse au registre un test de niveau 4, et
   l'auditeur l'écrit avec le niveau qu'il donne (#436).
4. Écris dans l'issue la section « Invariants et contraintes » : les entrées du registre touchées,
   et pour chacune la vérification manuelle attendue, sans case (`node packages/gardes/cli.mjs
   demander` la prépare).
5. Si le besoin ajoute ou modifie une décision ou un invariant, vérifie qu'il ne contredit ni les
   autres entrées de son catalogue, ni les documents fondateurs (principe 9.1, D78), et écris dans
   l'issue ce que tu as comparé et pourquoi cela tient. Une contradiction ne se spécifie pas : elle
   devient une question au porteur. Ce « Comparé » nomme les décisions, invariants et contraintes que
   le codeur et l'auditeur doivent lire : ils ne lisent que ce que l'issue cite (#333).
6. Si le besoin change le format du fichier ou du budget JSON, demande d'abord l'accord du porteur
   dans l'issue, avec le changement exact : sans lui, le besoin n'est pas spécifié (D80). Quand le
   besoin est spécifié, dis-le dans l'issue : le codeur prend la suite ; l'auditeur compose
   le harnais après son compte rendu (#283). Suggère le modèle de son codeur et de son auditeur :
   Sonnet pour une tâche bornée à un écran ou à un module ; Opus pour une tâche qui touche la garde,
   les workflows, le format des données ou plusieurs domaines (porteur, #333).
7. Ta consigne au codeur et à l'auditeur est l'issue, même quand tu lances leurs sessions : son
   numéro, donné à l'agent de leur rôle, avec le modèle que tu suggères (étape 6), sans recopier la
   section « Pratique » de `CLAUDE.md` (#403). `CLAUDE.md` dit comment lancer un rôle en agent, y
   compris quand les définitions ne sont pas vues. Rien du besoin, ni de ce qu'un autre agent a
   rendu (porteur, #401). Ne transmets pas à l'auditeur ce que le codeur a
   rendu, ni ce que tu en retiens, et n'en complète pas l'issue : l'auditeur lit lui-même le « Fait
   quand », avant les tests du codeur, puis le compte rendu dans la PR, et ajoute dans l'issue ce
   que tu as manqué (principe 11.1, D80 ; porteur, 05/10). Les hypothèses que le codeur te soumet
   dans l'issue avant d'avoir rendu, tranche-les dans l'issue, comme une spécification (D80).
8. En fin de cycle, vérifie, avec les retours du codeur et de l'auditeur et un diff, que le besoin a
   bien été codé, puis passe la PR en Ready ; cette vérification ne refait pas l'audit. Ne la passe
   pas en Ready tant que le travail n'est pas terminé : une question ouverte, un nouveau tour. Après
   un commit poussé sur une PR prête, c'est toi qui la repasses en brouillon puis en Ready, aux
   mêmes conditions. Si le Ready rougit, repasse-la en brouillon : le codeur reprend sur les seuls
   fichiers que nomme le commentaire de la PR (D83, « La CI »). Le porteur fusionne au vert, et la fusion vaut validation (principe 11, D82 ;
   porteur, #401).

## Suivre une version

Une version (glossaire) se définit dans `docs/versions.md` : un usage, des cibles, un critère de fin
(D87). Le socle, `v0.0`, n'a pas d'usage : ce qui vaut ci-dessous pour le parcours de l'usage vaut
pour lui des contraintes structurelles que son entrée intègre. Son jalon, sur GitHub, regroupe les
tâches nécessaires, quel que soit leur domaine. Son architecte la suit jusqu'à sa publication ;
chaque session reprend là où le jalon en est.

1. Lis l'entrée de la version, puis, pour une version d'usage, l'usage dans la description et son
   parcours au registre (I3) ; pour le socle, chaque contrainte intégrée au registre, avec ses
   harnais et ses vérifications manuelles.
2. Pour une version d'usage, parcours l'usage de bout en bout sur chacune des cibles : chaque étape
   que l'utilisateur franchit, sans en sauter. Pour le socle, passe chaque contrainte intégrée sur
   chacune des cibles, et repère les choix structurels qui demandent une issue de conception. Dans
   les deux cas, repère ce qui manque ou ce qui casse.
3. Rattache au jalon les tâches existantes qui y répondent, et les défauts connus que son
   utilisateur rencontrerait, même si le critère de fin ne les nomme pas ; les autres
   tâches, dont ce critère n'a pas besoin, vont au jalon qu'elles concernent, à défaut à celui de
   `v1` (D87). Pour ce qui manque, ouvre le besoin, étiqueté de son domaine (D86), ou de sa nature
   s'il est hors produit.
4. Pour le socle, ne garde que ce qu'aucune version d'usage ne peut éviter d'avoir avant elle, pour
   qu'il ne soit pas énorme à coder sans pouvoir confronter ses choix aux usages (D87) ; une
   contrainte structurelle qui peut attendre se conçoit dans une issue de conception et se code dans
   la première version qui l'exerce. Ordonne les tâches du jalon : lesquelles d'abord, parce qu'une
   autre part de leur résultat ; lesquelles jamais en parallèle, parce qu'elles touchent les mêmes
   documents ou le même code. Écris cet ordre et l'état de chaque tâche dans la description du
   jalon, et là seulement (D78).
5. Quand toutes les tâches du jalon sont fermées, vérifie le critère de fin de l'entrée — le
   parcours vert sur chaque cible, ou, pour le socle, les harnais de ses contraintes verts et ses
   issues de conception fermées — puis demande au porteur ses vérifications manuelles. S'il manque
   quelque chose, ouvre la tâche qui manque plutôt que de clore.
6. Le critère atteint, le porteur publie la version par son tag (D83) : la publication joue le seuil
   3, tests navigateur compris (`pnpm test 3 --navigateur`), et ne publie que s'il est vert ; ferme
   le jalon.