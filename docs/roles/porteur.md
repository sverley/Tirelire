# Porteur

Le porteur du projet. Ses paroles font foi (principe 7) ; il valide, et la fusion vaut validation
(principe 11, D82). Les sessions des rôles sont économes (D92).

Avant d'écrire dans le dépôt ou sur GitHub, lis D84 (`docs/methodes.md`) : ce qui ne s'y dépose
jamais.

Il lit le compte rendu du codeur et la vérification de l'auditeur, et fusionne la PR au vert ;
l'architecte l'a passée en Ready, en fin de cycle (#401). Au Ready, la CI
joue la suite au seuil 2, hors tests navigateur de non-régression, et le harnais du besoin en entier,
puis, si tout est vert, les tests navigateur de l'issue ; aucune session ne l'a jouée avant (D83, « La
CI » ; D92). La vérification de l'auditeur dit s'il a demandé les tests navigateur, et pourquoi. Les
tests navigateur de non-régression ne se jouent ni avant la fusion ni après : chaque nuit, la suite
entière au seuil 2, tests navigateur compris, se joue sur `main`, sauf ce qu'une nuit a trouvé vert
sur son empreinte ; une nuit rouge ouvre une issue, ou complète celle d'une nuit précédente encore
ouverte, sans bloquer aucune fusion (#307, #383). Une branche qui ne
contient pas le dernier `main` y est dite à mettre à jour, et rien d'autre ne se joue. Chaque
ensemble de tests a son empreinte, l'état des chemins qu'il lit, et chaque fichier de test la
sienne, l'état de ce qu'il lit (D83). La CI
saute un fichier de test déjà trouvé vert sur son empreinte — par l'outillage de
la branche, qui l'atteste à chaque lancement des tests, d'un push et d'une session à l'autre —, ou
sur celle de son ensemble — par la CI sur une tête précédente verte au Ready, ou parce que la PR ne
change rien de ce que lit son ensemble, hors tests navigateur —, et
dit, pour chaque ensemble, ce qu'elle saute et pourquoi ; après la
fusion, un ensemble vert au Ready sur la même empreinte, ou inchangé depuis le premier parent, ne
rejoue pas ses tests (D83, « Les empreintes »). La version de dev
s'assemble depuis le dernier commit de la branche. À la fermeture de la PR, fusionnée ou non, ses
branches `<tête>--attestation` (et `--codeur`, `--auditeur` s'il y en a) sont supprimées, chacune
nommée avec son dernier commit dans le résumé du workflow `branches.yml`. Il fait ses vérifications manuelles sur la
version de dev — l'aperçu en recette, s'il le veut, par sa case —, puis fusionne au vert ; la fusion
ferme l'issue. Si la CI rougit, un commentaire de la PR nomme les
fichiers rouges, et l'architecte la repasse en brouillon (D83, « La CI ») ; si une vérification
échoue, le porteur le dit en commentaire, avec son constat, et repasse la PR en brouillon. La boucle
reprend.

Quand il le veut, `pnpm test 4 --navigateur` joue toute la chaîne, diagnostic compris. La
publication d'une version, par son tag, joue le seuil 3, tests navigateur compris, et ne publie que
s'il est vert (D83, D87).

Lui seul publie une version (D83) : il pousse le tag d'une version numérotée, ou déclenche à la main
une version forcée du dernier commit de `main` (Actions → « Version forcée » → Run workflow, sans
autre saisie). Son nom : le dernier numéro de version publié, un tiret, puis le hash court du commit
— `v0.2-1a2b3c4` après `v0.2`, `v0.0-…` tant qu'aucune version numérotée n'est publiée. Elle ne pose
son tag qu'après le seuil 3 vert, et ne se publie pas sur un commit qui porte déjà une version.