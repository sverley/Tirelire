#!/usr/bin/env bash
# Ce qu'un aperçu dépose de l'archive de sa PR (#945) : ses fichiers statiques seulement. Le PHP d'un
# aperçu s'exécute sous le même compte que la production : tout ce que le serveur exécute ou lit comme
# réglage vient du dossier `serveur/` voisin de ce script, celui de `main` au moment du dépôt.
#
#   bash apps/hebergement/trier-apercu.sh <archive.zip> <dossier>   # <dossier> : absent ou vide
#
# Ouvre l'archive dans <dossier>, refuse ce qui n'a pas à y être, puis pose les fichiers du serveur. Au
# moindre refus, sortie non nulle, chaque fichier en cause nommé : l'appelant ne dépose rien.
set -euo pipefail

ici="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
serveur="$ici/serveur"
archive="${1:?archive de la PR manquante}"
site="${2:?dossier de sortie manquant}"

# Les seules extensions de l'application construite. Tout le reste est refusé, `.php` et `.user.ini`
# comme une extension inconnue : une nouvelle s'ajoute ici, et ne vaut qu'une fois sur `main`.
PERMISES='^(html|js|css|svg|wasm|webmanifest)$'
# Apache regarde toutes les extensions d'un nom : `x.php.js` peut s'exécuter. Celles-ci sont refusées
# avant la dernière ; les autres passent (`workbox-window.prod.es5-….js`).
EXECUTABLES='^(php.*|pht.*|phar|[fs]?cgi|pl|py.*|rb|sh|bash|lua|asp.*|jsp.*|[xs]html?|inc|asis|var)$'

arreter() {
  echo "Aperçu : $*" >&2
  echo "Aperçu : rien n'est déposé." >&2
  exit 1
}

# Les fichiers du serveur, hors ce qu'un poste y laisse et que le dépôt ne suit pas.
declare -A du_serveur=()
while IFS= read -r -d '' f; do
  du_serveur["${f#./}"]=oui
done < <(cd "$serveur" && find . -type f ! -path './relais.config.php' ! -path './donnees/*.jsonl' -print0)
for f in relais.php .htaccess donnees/.htaccess; do
  [ -n "${du_serveur[$f]:-}" ] || arreter "« $f » manque dans « $serveur »."
done

mkdir -p "$site"
[ -z "$(ls -A "$site")" ] || arreter "« $site » n'est pas vide."
unzip -q "$archive" -d "$site" || arreter "l'archive de la PR ne s'ouvre pas."
# Un dossier illisible cacherait son contenu au tri.
find "$site" > /dev/null || arreter "un dossier de l'archive de la PR ne se lit pas."

# Dit pourquoi un chemin de l'archive est refusé ; rien s'il est admis.
refus() {
  local rel="$1" nom="${1##*/}" parties i
  # Un lien ferait téléverser ce qu'il désigne sur cette machine, identifiants compris.
  if [ -L "$site/$rel" ] || ! { [ -f "$site/$rel" ] || [ -d "$site/$rel" ]; }; then
    echo "ni fichier ni dossier"
  elif [ -d "$site/$rel" ]; then
    [[ "$nom" != *.* ]] || echo "dossier dont le nom porte un point"
  elif [ -n "${du_serveur[$rel]:-}" ]; then
    return 0 # remplacé plus bas par celui de main
  elif [[ "$nom" == .* ]]; then
    echo "fichier caché"
  elif [[ "$nom" != *.* ]] || ! [[ "${nom##*.}" =~ $PERMISES ]]; then
    echo "extension qui n'est pas permise"
  else
    mapfile -d . -t parties < <(printf '%s' "${nom,,}")
    for ((i = 1; i < ${#parties[@]} - 1; i++)); do
      if [[ "${parties[i]}" =~ $EXECUTABLES ]]; then
        echo "extension double, dont « ${parties[i]} »"
        return 0
      fi
    done
  fi
}

refuses=0
while IFS= read -r -d '' f; do
  raison="$(refus "${f#./}")"
  if [ -n "$raison" ]; then
    # %q : un nom inventé n'écrit pas de ligne à lui dans le journal.
    printf 'Aperçu : refusé, %s : %q\n' "$raison" "${f#./}" >&2
    refuses=$((refuses + 1))
  fi
done < <(cd "$site" && find . -mindepth 1 -print0)
[ "$refuses" -eq 0 ] || arreter "l'archive de la PR contient $refuses élément(s) qu'un aperçu ne dépose pas."
[ -f "$site/index.html" ] || arreter "l'archive de la PR n'a pas de page d'accueil (index.html)."

# Ceux de main, à la place de ceux de la PR. Sans garder leur date : `mirror` (deposer.sh) ne remplace
# pas un fichier distant de même taille et plus récent.
for f in "${!du_serveur[@]}"; do
  mkdir -p "$site/$(dirname "$f")"
  cp -f "$serveur/$f" "$site/$f"
done
echo "Aperçu : fichiers statiques de la PR, et ${#du_serveur[@]} fichiers du serveur, ceux de main."
