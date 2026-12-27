#!/usr/bin/env bash
# La signature d'un APK publié (#914) : jamais celle de la clé de test du dépôt, qui est publique.
#
#   signature.sh cle <fichier>   écrit dans <fichier> la clé que portent les quatre secrets
#       `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` et
#       `ANDROID_KEY_PASSWORD`, si elle s'ouvre et n'est pas la clé de test ; sinon n'écrit rien et dit
#       pourquoi, au résumé du job. Rend `publiable=oui|non` ; l'absence de clé n'est pas une erreur.
#   signature.sh apk <fichier>   échoue si l'APK n'est pas signé, ou l'est par la clé de test.
#
# On compare les clés publiques, pas les fichiers ni les certificats : la clé de test rangée dans un
# autre fichier, ou sous un autre nom, reste la clé de test. Aucune valeur de secret n'est écrite, ni ce
# que `keytool` en dirait.
set -euo pipefail

ICI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
export MDP_TEST=tirelire-test

# L'empreinte SHA-256 de la clé publique (SPKI), telle qu'`apksigner` la donne.
empreinte() { # <fichier> <alias> <variable du mot de passe>
  keytool -exportcert -rfc -keystore "$1" -alias "$2" -storepass:env "$3" 2> /dev/null |
    openssl x509 -noout -pubkey 2> /dev/null | openssl pkey -pubin -outform DER 2> /dev/null | openssl dgst -sha256 -r | cut -d ' ' -f 1
}
empreinte_de_test() { empreinte "$ICI/tirelire-test.jks" tirelire MDP_TEST; }

sans_apk() {
  {
    echo "### Release publiée sans APK"
    echo
    echo "$1 Un APK publié ne se signe pas avec la clé de test du dépôt, qui est publique : la release sort sans APK, avec ses autres fichiers."
    echo
    echo "Pour le publier : [mode d'emploi de la clé](${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-sverley/Tirelire}/blob/main/apps/web/android/keystore/README.md) (\`apps/web/android/keystore/README.md\`)."
  } | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
  echo "publiable=non" >> "${GITHUB_OUTPUT:-/dev/null}"
  exit 0
}

cle() {
  local sortie=$1 manquants='' nom dossier
  for nom in ANDROID_KEYSTORE_BASE64 ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_ALIAS ANDROID_KEY_PASSWORD; do
    [ -n "${!nom:-}" ] || manquants="$manquants${manquants:+, }\`$nom\`"
  done
  [ -z "$manquants" ] || sans_apk "Secret non renseigné : $manquants."

  umask 077
  dossier=$(mktemp -d)
  # shellcheck disable=SC2064
  trap "rm -rf '$dossier'" EXIT
  # Ouvrir la clé pour de bon, avec ses deux mots de passe : une copie jetée aussitôt.
  if ! printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 -d > "$dossier/cle" 2> /dev/null ||
    ! keytool -importkeystore -noprompt -srckeystore "$dossier/cle" -srcstorepass:env ANDROID_KEYSTORE_PASSWORD \
      -srcalias "$ANDROID_KEY_ALIAS" -srckeypass:env ANDROID_KEY_PASSWORD \
      -destkeystore "$dossier/copie" -deststoretype PKCS12 -deststorepass:env MDP_TEST -destkeypass:env MDP_TEST > /dev/null 2>&1; then
    sans_apk "La clé des secrets \`ANDROID_*\` ne s'ouvre pas : fichier, mot de passe ou nom de la clé à revoir."
  fi
  local publique test
  publique=$(empreinte "$dossier/copie" "$ANDROID_KEY_ALIAS" MDP_TEST)
  test=$(empreinte_de_test)
  [ "$publique" != "$test" ] || sans_apk "Les secrets \`ANDROID_*\` désignent la clé de test du dépôt."

  mv "$dossier/cle" "$sortie"
  echo "publiable=oui" >> "${GITHUB_OUTPUT:-/dev/null}"
  echo "Les secrets portent une clé de publication."
}

apk() {
  local apksigner publiques test
  apksigner=$(command -v apksigner || printf '%s\n' "${ANDROID_HOME:?ANDROID_HOME manque}"/build-tools/*/apksigner | sort -V | tail -n 1)
  publiques=$("$apksigner" verify --verbose --print-certs "$1" | sed -n 's/.*public key SHA-256 digest: *//p')
  test=$(empreinte_de_test)
  if [ -z "$publiques" ] || grep -qixF "$test" <<< "$publiques"; then
    echo "APK refusé : il n'est pas signé, ou l'est par la clé de test du dépôt." >&2
    exit 1
  fi
  echo "APK signé par une autre clé que celle du dépôt."
}

case "${1:-}:${2:+fichier}" in
  cle:fichier) cle "$2" ;;
  apk:fichier) apk "$2" ;;
  *) echo "usage : signature.sh cle|apk <fichier>" >&2; exit 2 ;;
esac
