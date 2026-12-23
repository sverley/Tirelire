#!/bin/sh
# Livraison de Tirelire (#121, #232, #237, #264, #266) : la pré-fusion, le pré-push et la demande
# jugent l'état commis.
#
#   livraison.sh fusion
#       `pre-merge-commit`, et `pre-commit` pendant une fusion (conflit) : juge l'index.
#   livraison.sh push <ref locale> <sha local> <ref distante> <sha distant> [<dépôt distant>]
#       une ligne du pré-push : juge le commit poussé ; le dépôt distant reçoit l'attestation.
#   livraison.sh demande [--navigateur]
#       la demande du codeur ou de l'auditeur (`pnpm livraison --navigateur`, #264) : juge le dernier
#       commit de la branche comme un premier push et, avec `--navigateur`, y joue aussi les tests
#       navigateur de non-régression, qui sinon se jouent la nuit, sur `main` (#307) ; l'attestation
#       part sur `origin`.
#
# 1. Arbre jugé. L'index (fusion) ou le commit (push, demande), jamais la copie de travail : les tests
#    tournent sur place si la copie est identique à cet arbre, sinon dans une extraction à part
#    (`extraire.mjs`), dont les dépendances pointent vers celles du clone.
# 2. Ce qui se joue (#726), le moins cher d'abord, et rien d'autre — le reste de la suite se joue au
#    Ready, sur GitHub, et la livraison le dit :
#    - le typecheck de tout le dépôt, sauf si la branche ne change que `docs/` et des `*.md` ; rouge,
#      rien d'autre ne se joue ;
#    - puis les fichiers de test de la branche — ceux qu'elle ajoute ou modifie depuis sa base commune
#      avec `main` ; ceux que `main` apporte par une fusion n'en sont pas —, au seuil 2, et le harnais du
#      besoin, en entier ;
#    - puis, seulement si tout cela est vert, ceux de ces fichiers qui vivent dans le navigateur
#      (`apps/web/test/navigateur/`), en entier (seuil 4) : les tests navigateur de l'issue (#307,
#      `tests-de-l-issue.sh`) et le harnais du besoin ; et, sur demande seulement, la non-régression dans
#      le navigateur, sans eux, au seuil 2 : sans demande, elle se joue la nuit, sur `main`. Un harnais du
#      besoin rouge qui ne bloque pas ne les retient pas.
# 3. Empreintes (`attestation.mjs`, #266, #302). Le lanceur saute chaque fichier de test vert sur son
#    empreinte, d'après ce qui couvre l'arbre jugé (`attestation.mjs couverture`, passé par
#    `--attestation`), et le dit ; le harnais du besoin, et la non-régression demandée dans le
#    navigateur, ne se lancent pas s'ils sont déjà verts sur la leur (`attestation.mjs plan`).
# 4. Harnais du besoin (`harnais-du-besoin.sh` : le fichier de l'auditeur, qui porte le numéro de
#    l'issue). Joué à part, en entier (seuil 4), quelle que soit sa finalité. Il bloque si ce qui
#    arrive (commits absents de `main` et de la branche d'arrivée) touche autre chose que le harnais
#    et la documentation (`**/test/**`, `**/*.test.*`, `docs/**`, `**/*.md`) ; sinon son verdict
#    s'affiche. Les autres fichiers de test de la branche bloquent toujours.
# 5. Sous-branche (`<branche>--codeur`, `<branche>--auditeur`) : le typecheck et les fichiers de test de
#    la branche, sans distinguer le harnais, sans attestation.
# 6. Bilan et attestation (#237, #266, #302) : chaque lancement est dit, avec son seuil et son verdict
#    (`attestation.mjs bilan`). N'entrent à l'attestation locale que les fichiers joués verts, un à un
#    (`--bilan` du lanceur), le harnais du besoin vert et la non-régression demandée dans le navigateur,
#    sans les fichiers joués à part (`<ensemble>.sauf`, #648) : jamais l'ensemble dont les fichiers de la
#    branche font partie, que la CI joue au Ready. Une livraison verte l'envoie sur
#    `<branche>--attestation` (`attestation.mjs envoyer`), même quand rien ne s'est rejoué. La CI la lit
#    pour ne jouer que le manque (D83). Une branche `…--attestation` n'est jamais jugée.
# Limite : une résolution de fusion qui ajoute du code (commit de fusion) ne compte pas comme code
# qui arrive ; la CI la juge.
set -u

mode=${1:-}
[ $# -gt 0 ] && shift
crochets=$(cd "$(dirname "$0")" && pwd) || exit 1
racine=$(git rev-parse --show-toplevel) || exit 1
cd "$racine" || exit 1
niveau=livraison
[ "$mode" = fusion ] && niveau=pré-fusion
[ "$mode" = push ] && niveau=pré-push
[ "$mode" = demande ] && niveau=demande

nul() { case $1 in '' | *[!0]*) return 1 ;; *) return 0 ;; esac; }
dit() { echo "$niveau : $*"; }

travail=$(mktemp -d) || exit 1
# Le détail du lancement (#352, point 3) reste lisible jusqu'à la livraison suivante, dans le dossier de git.
detail="$(git rev-parse --absolute-git-dir)/tirelire-detail/$niveau"
conserver() { [ -d "$travail/journaux" ] && rm -rf "$detail" && mkdir -p "$(dirname "$detail")" && cp -R "$travail/journaux" "$detail" 2>/dev/null; rm -rf "$travail"; }
trap conserver EXIT
trap 'exit 130' INT TERM
journaux="$travail/journaux"
mkdir -p "$journaux" || exit 1
: >"$journaux/lances"
main=''
git rev-parse -q --verify 'refs/remotes/origin/main^{commit}' >/dev/null && main=refs/remotes/origin/main

# ─── Lecture de git : tout ce qui dépend de l'index ou du dépôt se lit ici ───────────────────────
sous='' demande_nav=non commit=- depot=''
case $mode in
  fusion)
    # Têtes fusionnées : MERGE_HEAD pendant un conflit ; pendant `pre-merge-commit`, git ne l'a pas
    # encore écrit et les nomme dans l'environnement (`GITHEAD_<sha>`).
    tetes=$(env | sed -n 's/^GITHEAD_\([0-9a-f]\{40,64\}\)=.*/\1/p' | while read -r t; do
      git cat-file -e "$t^{commit}" 2>/dev/null && echo "$t"
    done)
    if [ -z "$tetes" ] && git rev-parse -q --verify MERGE_HEAD >/dev/null; then
      tetes=$(cat "$(git rev-parse --git-path MERGE_HEAD)")
    fi
    [ -n "$tetes" ] || { dit "aucune fusion en cours"; exit 0; }
    arbre=$(git write-tree) || exit 1
    branche=$(git symbolic-ref --short -q HEAD) || branche=''
    [ "$branche" = main ] && surmain=1 || surmain=''
    git remote get-url origin >/dev/null 2>&1 && depot=origin
    # Base commune de main et de l'arbre fusionné (HEAD et les têtes).
    # shellcheck disable=SC2086
    hbase=$([ -n "$main" ] && git merge-base "$main" HEAD $tetes 2>/dev/null) || hbase=''
    # shellcheck disable=SC2086
    git log --no-merges --no-renames --format= --name-only $tetes --not HEAD $main >"$travail/entrants" || exit 1
    surplace=''
    git diff --quiet && [ -z "$(git ls-files --others --exclude-standard | head -n 1)" ] && surplace=1
    ;;
  push | demande)
    if [ "$mode" = push ]; then
      lsha=${2:-} rref=${3:-} rsha=${4:-} depot=${5:-}
      case $rref in refs/heads/*) ;; *) exit 0 ;; esac
      nul "$lsha" && exit 0
      branche=${rref#refs/heads/}
      # L'attestation voyage sur sa propre branche : rien à y juger.
      case $branche in *--attestation) exit 0 ;; esac
    else
      case ${1:-} in
        '') ;;
        --navigateur) demande_nav=oui ;;
        *) echo "usage : livraison.sh demande [--navigateur]" >&2; exit 2 ;;
      esac
      branche=$(git symbolic-ref --short -q HEAD) || { dit "aucune branche extraite : rien à juger" >&2; exit 2; }
      lsha=$(git rev-parse HEAD) || exit 1
      git remote get-url origin >/dev/null 2>&1 && depot=origin
      # Jugé comme au premier push de la branche : tout ce qu'elle apporte depuis `main` (#264).
      rsha=''
    fi
    commit=$lsha
    case $branche in *--codeur | *--auditeur) sous=1 ;; esac
    arbre=$(git rev-parse "$lsha^{tree}") || exit 1
    distant=''
    nul "$rsha" || { git cat-file -e "$rsha^{commit}" 2>/dev/null && distant=$rsha; }
    [ "$branche" = main ] && surmain=1 || surmain=''
    hbase=$([ -n "$main" ] && git merge-base "$main" "$lsha" 2>/dev/null) || hbase=''
    # shellcheck disable=SC2086
    git log --no-merges --no-renames --format= --name-only "$lsha" --not $distant $main >"$travail/entrants" || exit 1
    surplace=''
    git diff --quiet "$lsha" -- && [ -z "$(git ls-files --others --exclude-standard | head -n 1)" ] && surplace=1
    ;;
  *)
    echo "usage : livraison.sh fusion | push <ref locale> <sha local> <ref distante> <sha distant> [<dépôt distant>] | demande [--navigateur]" >&2
    exit 2
    ;;
esac

# Le code qui arrive : un fichier hors du harnais et de la documentation.
code=$(grep -Ev '(^|/)test/|\.test\.[^/]+$|^docs/|\.md$|^$' "$travail/entrants" | sort -u | head -n 3 | tr '\n' ' ')

# Ce que la branche change, et ses fichiers de test (#726) : depuis sa base commune avec `main` ; sans
# base commune, tout ce que porte l'arbre — un oubli fait jouer plus, jamais moins.
: >"$journaux/harnais.txt"
: >"$journaux/issue.txt"
if [ -n "$hbase" ]; then
  git -c core.quotePath=false diff --name-only --no-renames "$hbase" "$arbre" -- >"$travail/changes" || exit 1
  git -c core.quotePath=false diff --name-only --no-renames --diff-filter=AM "$hbase" "$arbre" -- >"$travail/presents" || exit 1
else
  [ -n "$main" ] && dit "aucune base commune avec origin/main : la branche porte tous les fichiers de test" ||
    dit "origin/main introuvable (git fetch origin main) : la branche porte tous les fichiers de test"
  git -c core.quotePath=false ls-tree -r --name-only "$arbre" >"$travail/changes" || exit 1
  cp "$travail/changes" "$travail/presents"
fi
grep -E '\.test\.[cm]?[jt]sx?$' "$travail/presents" >"$travail/candidats"
# Le harnais du besoin et les tests navigateur de l'issue, par leur définition commune avec la CI.
# shellcheck source=tests-de-l-issue.sh
. "$crochets/tests-de-l-issue.sh"
if [ -n "$surmain" ]; then
  dit "sur main, aucun harnais du besoin"
elif [ -n "$hbase" ] && [ -z "$sous" ]; then
  [ -n "$branche" ] || branche=$(branche_du_besoin)
  harnais_retenus "$travail/candidats" "$journaux/harnais.txt" "$arbre:" "$branche" || exit 1
fi
# Hors harnais du besoin, qui se joue à part : ceux qui vivent dans le navigateur, puis les autres.
tests_de_l_issue_parmi "$travail/candidats" "$journaux/harnais.txt" "$journaux/issue.txt"
grep -v '^apps/web/test/navigateur/' "$travail/candidats" | grep -vxF -f "$journaux/harnais.txt" >"$journaux/branche.txt"

# Les empreintes vertes de la branche, puis ce qui se joue (#264).
echo '[]' >"$travail/verts"
attester=''
if [ -z "$sous" ] && [ -z "$surmain" ] && [ -n "$branche" ]; then
  attester=1
  # shellcheck disable=SC2086 # sans dépôt distant, l'argument manque
  dit "$(node "$crochets/attestation.mjs" verts "$branche" "$travail/verts" $depot 2>&1)"
fi
node "$crochets/attestation.mjs" plan "$arbre" 2 "$travail/verts" "$journaux/harnais.txt" "${hbase:--}" "$demande_nav" "$travail/plan" "$niveau" "$journaux/issue.txt" harnais,navigateur || exit 1
# Ce qui couvre chaque lancement, fichier par fichier (#302) : le lanceur y saute ce qui est vert sur
# son empreinte, et dit, pour chaque ensemble, combien il en joue et en saute, et pourquoi ; le détail est conservé (#352).
node "$crochets/attestation.mjs" couverture "$arbre" "$travail/verts" "$journaux/harnais.txt" "${hbase:--}" "$travail/couverture" || exit 1
joue() { awk -F '\t' -v id="$1" '$1 == id && $2 == 1 { ok = 1 } END { exit !ok }' "$travail/plan"; }

# Arbre jugé : sur place, ou extrait à part.
if [ -n "$surplace" ]; then
  juge=$racine
else
  juge="$travail/arbre"
  mkdir -p "$juge" || exit 1
  GIT_INDEX_FILE="$travail/index" git read-tree "$arbre" &&
    GIT_INDEX_FILE="$travail/index" git checkout-index -a --prefix="$juge/" || exit 1
fi

# Git est lu : les tests ne doivent plus rien en hériter.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX GIT_OBJECT_DIRECTORY GIT_COMMON_DIR GIT_QUARANTINE_PATH GIT_REFLOG_ACTION
# Les têtes de cette fusion ne doivent pas passer pour celles d'une fusion lancée par un test.
for v in $(env | sed -n 's/^\(GITHEAD_[0-9a-f]*\)=.*/\1/p'); do unset "$v"; done

if [ "$juge" != "$racine" ]; then
  node "$crochets/extraire.mjs" "$racine" "$juge" || exit 1
  dit "copie de travail différente de l'arbre jugé : tests joués sur une extraction"
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "$niveau : pnpm introuvable, les tests ne peuvent pas être joués." >&2
  exit 1
fi

# ─── Lancements ────────────────────────────────────────────────────────────────────────────────────
dans() { grep -E "^$1/" "$journaux/harnais.txt" | sed "s#^$1/##"; }
vitest_de() { grep -q '"test": *"[^"]*vitest' "$juge/$1/package.json" 2>/dev/null; }
lance() { # nom dossier commande…
  nom=$1 dossier=$2
  shift 2
  (cd "$juge/$dossier" && "$@" >"$journaux/$nom.log" 2>&1; echo $? >"$journaux/$nom.code") &
}
rapports_node() { echo "--test-reporter=tap" "--test-reporter-destination=stdout" "--test-reporter=$crochets/rapport-node.mjs" "--test-reporter-destination=$journaux/$1.rapport"; }
rapports_vitest() { echo "--reporter=default" "--reporter=json" "--outputFile.json=$journaux/$1.rapport"; }
# Ce qui couvre le lancement, et le bilan de ses fichiers, que lit `attestation.mjs bilan` (#302).
couvert() { echo "--attestation" "$travail/couverture" "--bilan" "$journaux/$1.bilan" "--detail" "$journaux/$1.detail"; }
lances=''
ajoute() { # ensemble nom dossier lanceur : pour le verdict, et pour le bilan de l'ensemble
  lances="$lances $2:$3:$4"
  printf '%s\t%s\t%s\n' "$1" "$2" "$4" >>"$journaux/lances"
}
# Un de ces lancements a-t-il rougi ?
rouge() { for n in "$@"; do [ "$(cat "$journaux/$n.code" 2>/dev/null)" = 0 ] || return 0; done; return 1; }
harnais_nav() { grep -q '^apps/web/test/navigateur/' "$journaux/harnais.txt"; }

# Les fichiers de test de la branche, dans un paquet, au seuil 2 (#726) : chacun ne s'atteste que lui-même.
de_la_branche() { # dossier
  d=$1 n="branche-$(basename "$1")"
  [ -f "$juge/$d/package.json" ] || { dit "$d n'a pas de paquet dans cet arbre : ses fichiers de test ne se jouent pas"; return 0; }
  liste=$(grep -E "^$d/" "$journaux/branche.txt" | sed "s#^$d/##")
  if vitest_de "$d"; then
    # shellcheck disable=SC2046,SC2086
    lance "$n" "$d" pnpm run test 2 $(couvert "$n") $(rapports_vitest "$n") $liste
    ajoute branche "$n" "$d" vitest
  else
    # shellcheck disable=SC2046,SC2086
    lance "$n" "$d" pnpm run test 2 $(couvert "$n") $(rapports_node "$n") $liste
    ajoute branche "$n" "$d" node
  fi
}

# La non-régression dans le navigateur, demandée, au seuil 2, sans les fichiers joués à part — ceux du
# harnais du besoin et ceux de l'issue —, notés pour que le bilan ne les dise pas verts avec elle (#648).
non_regression_nav() {
  [ -f "$juge/apps/web/package.json" ] || { echo "apps/web n'a pas de paquet dans cet arbre" >"$journaux/navigateur.retenu"; return 0; }
  { grep '^apps/web/' "$journaux/harnais.txt"; cat "$journaux/issue.txt"; } >"$journaux/navigateur.sauf"
  # shellcheck disable=SC2046
  set -- 2 $(couvert navigateur) --passWithNoTests $(rapports_vitest navigateur) --navigateur test/navigateur
  for f in $(sed 's#^apps/web/##' "$journaux/navigateur.sauf"); do set -- "$@" --exclude "$f"; done
  lance navigateur apps/web pnpm run test "$@"
  ajoute navigateur navigateur apps/web vitest
}

# Harnais du besoin d'un paquet, en entier (seuil 4) : ses fichiers sans navigateur, ou ceux du navigateur.
harnais() { # dossier sans|nav
  d=$1
  if [ "$2" = nav ]; then liste=$(dans "$d" | grep '^test/navigateur/'); n="harnais-$(basename "$d")-navigateur"
  else liste=$(dans "$d" | grep -v '^test/navigateur/'); n="harnais-$(basename "$d")"; fi
  [ -n "$liste" ] && [ -f "$juge/$d/package.json" ] || return 0
  if vitest_de "$d"; then
    # shellcheck disable=SC2046,SC2086
    lance "$n" "$d" pnpm run test 4 $(couvert "$n") $([ "$2" = nav ] && echo --navigateur) $(rapports_vitest "$n") $liste
    ajoute harnais "$n" "$d" vitest
  else
    # shellcheck disable=SC2046,SC2086
    lance "$n" "$d" pnpm run test 4 $(couvert "$n") $(rapports_node "$n") $liste
    ajoute harnais "$n" "$d" node
  fi
}

# Les tests navigateur de l'issue, en entier (seuil 4), hors harnais du besoin (#307) : ils bloquent, et
# ne s'attestent que fichier par fichier.
issue_nav() {
  [ -s "$journaux/issue.txt" ] && [ -f "$juge/apps/web/package.json" ] || return 0
  # shellcheck disable=SC2046
  lance issue-navigateur apps/web pnpm run test 4 $(couvert issue-navigateur) --navigateur $(rapports_vitest issue-navigateur) $(sed 's#^apps/web/##' "$journaux/issue.txt")
  ajoute issue issue-navigateur apps/web vitest
}

bloque=affiche
if [ -n "$sous" ]; then
  :
elif [ -n "$code" ]; then
  bloque=bloque
  [ -s "$journaux/harnais.txt" ] && dit "ce qui arrive apporte du code ($code) : le harnais du besoin bloque"
elif [ -s "$journaux/harnais.txt" ]; then
  dit "ce qui arrive n'apporte que du harnais ou de la documentation : le harnais du besoin s'affiche sans bloquer"
fi
autres=$(cat "$journaux/harnais.txt" "$journaux/branche.txt" | grep -Ev '^(apps|packages)/[^/]+/' | tr '\n' ' ')
[ -z "$autres" ] || dit "fichier(s) de test hors de tout paquet, non joué(s) : $autres"
[ -s "$travail/candidats" ] || dit "la branche n'ajoute ni ne modifie aucun fichier de test"
dit "le reste de la suite se joue au Ready, sur GitHub (seuil 2)"

debut=$(date +%s)
# Un lancement retenu par un palier moins cher rouge : il n'a pas lieu, et le bilan le dit.
retient() { # ensemble nom
  printf '%s\t%s\tvitest\n' "$1" "$2" >>"$journaux/lances"
  echo retenu >"$journaux/$2.code"
  echo "$retenu" >"$journaux/$2.retenu"
}
# Palier 1 : le typecheck de tout le dépôt.
typechecks=''
if grep -qEv '^docs/|\.md$|^$' "$travail/changes"; then
  for d in $(cd "$juge" && ls -d apps/*/ packages/*/ 2>/dev/null | sed 's#/$##'); do
    grep -q '"typecheck":' "$juge/$d/package.json" 2>/dev/null || continue
    n="typecheck-$(basename "$d")"
    lance "$n" "$d" pnpm run typecheck
    lances="$lances $n:$d:typecheck"
    typechecks="$typechecks $n"
  done
else
  dit "typecheck non joué : la branche ne change que docs/ et des *.md"
fi
wait
retenu=''
# shellcheck disable=SC2086
[ -n "$typechecks" ] && rouge $typechecks && retenu="le typecheck, palier moins cher, a rougi"

if [ -z "$retenu" ]; then
  # Palier 2 : les fichiers de test de la branche et le harnais du besoin, hors navigateur.
  for d in $(grep -Eo '^(apps|packages)/[^/]+/' "$journaux/branche.txt" | sed 's#/$##' | sort -u); do de_la_branche "$d"; done
  if joue harnais; then
    for d in $(grep -Eo '^(apps|packages)/[^/]+/' "$journaux/harnais.txt" | sed 's#/$##' | sort -u); do harnais "$d" sans; done
  fi
  wait
  nr=$(awk -F '\t' '$1 != "harnais" { print $2 }' "$journaux/lances" | tr '\n' ' ')
  ha=$(awk -F '\t' '$1 == "harnais" { print $2 }' "$journaux/lances" | tr '\n' ' ')
  # shellcheck disable=SC2086
  if [ -n "$nr" ] && rouge $nr; then
    retenu="un test sans navigateur, palier moins cher, a rougi"
  elif [ "$bloque" = bloque ] && [ -n "$ha" ] && rouge $ha; then
    retenu="le harnais du besoin, qui bloque, a rougi sans navigateur"
  fi
  # Palier 3 : les tests navigateur, seulement si tout le reste est vert : ceux de la branche, puis,
  # s'ils sont verts, la non-régression demandée.
  if [ -z "$retenu" ]; then
    issue_nav
    joue harnais && harnais_nav && harnais apps/web nav
    wait
    if joue navigateur; then
      if [ -s "$journaux/issue.txt" ] && rouge issue-navigateur; then
        echo "un test navigateur de l'issue a rougi" >"$journaux/navigateur.retenu"
      elif [ "$bloque" = bloque ] && joue harnais && harnais_nav && rouge harnais-web-navigateur; then
        echo "le harnais du besoin, qui bloque, a rougi dans le navigateur" >"$journaux/navigateur.retenu"
      else
        non_regression_nav
        wait
      fi
    fi
  else
    joue navigateur && echo "$retenu" >"$journaux/navigateur.retenu"
    [ -s "$journaux/issue.txt" ] && retient issue issue-navigateur
    joue harnais && harnais_nav && retient harnais harnais-web-navigateur
  fi
else
  for id in navigateur harnais; do joue "$id" && echo "$retenu" >"$journaux/$id.retenu"; done
  [ -s "$journaux/branche.txt" ] && retient branche branche
  [ -s "$journaux/issue.txt" ] && retient issue issue-navigateur
fi
if [ -n "$retenu" ] && { joue navigateur || [ -s "$journaux/issue.txt" ] || { joue harnais && harnais_nav; }; }; then
  dit "tests navigateur non joués : $retenu"
fi

# shellcheck disable=SC2086 # les lancements n'ont pas d'espace
TIRELIRE_NIVEAU=$niveau TIRELIRE_HARNAIS=$bloque node "$crochets/verdict.mjs" "$juge" "$journaux" "$debut" $lances
verdict=$?
node "$crochets/attestation.mjs" bilan "$travail/plan" "$journaux" "$niveau" "$arbre" "$commit" "${branche:-?}" "$travail/verts" ${attester:+--enregistrer}
dit "détail — chaque fichier joué ou sauté, et la sortie de chaque lancement : $detail/ (*.detail, *.log)"
if [ "$verdict" -eq 0 ] && [ -n "$attester" ] && [ -n "$depot" ] && [ "$mode" != fusion ]; then
  dit "$(node "$crochets/attestation.mjs" envoyer "$depot" "$branche" 2>&1)"
fi
exit "$verdict"
