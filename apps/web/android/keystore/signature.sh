#!/usr/bin/env bash
# La signature d'un APK publié (#914, #1090) : la clé de publication que portent les quatre secrets
# `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` et `ANDROID_KEY_PASSWORD` ;
# provisoirement, en attendant la clé du porteur, la clé de test du dépôt, qui est publique, quand aucun
# des quatre n'est renseigné. Un réglage raté ne retombe jamais sur la clé de test.
#
#   signature.sh cle <fichier>   rend `publiable=oui|non` et, à `oui`, `signature=test|publication`.
#       Aucun secret : n'écrit rien, `signature=test`, et le dit au résumé du job. Les quatre, avec une
#       clé qui s'ouvre et n'est pas la clé de test : l'écrit dans <fichier>, `signature=publication`.
#       Sinon (un secret manque, la clé ne s'ouvre pas, ou c'est la clé de test) : n'écrit rien,
#       `publiable=non`, et dit pourquoi au résumé. Aucun de ces cas n'est une erreur.
#   signature.sh apk <fichier> test|publication   échoue si l'APK n'est pas signé, ou ne l'est pas par
#       la clé attendue : `test`, la clé de test et elle seule ; `publication`, une autre.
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

mode_d_emploi() {
  echo "[mode d'emploi de la clé](${GITHUB_SERVER_URL:-https://github.com}/${GITHUB_REPOSITORY:-sverley/Tirelire}/blob/main/apps/web/android/keystore/README.md) (\`apps/web/android/keystore/README.md\`)"
}

sans_apk() {
  {
    echo "### Release publiée sans APK"
    echo
    echo "$1 Un réglage raté ne retombe pas sur la clé de test du dépôt, qui est publique : la release sort sans APK, avec ses autres fichiers."
    echo
    echo "Pour le publier : $(mode_d_emploi)."
  } | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
  echo "publiable=non" >> "${GITHUB_OUTPUT:-/dev/null}"
  exit 0
}

# Aucun secret (#1090) : l'APK se publie signé par la clé de test, que `build.gradle` prend par défaut.
avec_la_cle_de_test() {
  {
    echo "### APK signé par la clé de test"
    echo
    echo "Aucun secret \`ANDROID_*\` n'est renseigné : l'APK est signé par la clé de test du dépôt, qui est publique, en attendant celle du porteur. Cette signature ne dit pas d'où vient l'APK."
    echo
    echo "Pour le signer par la clé du porteur : $(mode_d_emploi)."
  } | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
  printf 'publiable=oui\nsignature=test\n' >> "${GITHUB_OUTPUT:-/dev/null}"
  exit 0
}

cle() {
  local sortie=$1 manquants='' nom dossier
  [ -n "${ANDROID_KEYSTORE_BASE64:-}${ANDROID_KEYSTORE_PASSWORD:-}${ANDROID_KEY_ALIAS:-}${ANDROID_KEY_PASSWORD:-}" ] || avec_la_cle_de_test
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
  printf 'publiable=oui\nsignature=publication\n' >> "${GITHUB_OUTPUT:-/dev/null}"
  echo "Les secrets portent une clé de publication."
}

apk() {
  local attendue=$2 apksigner publiques test
  apksigner=$(command -v apksigner || printf '%s\n' "${ANDROID_HOME:?ANDROID_HOME manque}"/build-tools/*/apksigner | sort -V | tail -n 1)
  publiques=$("$apksigner" verify --verbose --print-certs "$1" | sed -n 's/.*public key SHA-256 digest: *//p')
  test=$(empreinte_de_test)
  if [ -z "$publiques" ]; then
    echo "APK refusé : il n'est pas signé." >&2
    exit 1
  fi
  if [ "$attendue" = test ]; then
    if grep -qvixF "$test" <<< "$publiques"; then
      echo "APK refusé : il n'est pas signé par la clé de test du dépôt seule, attendue sans secret." >&2
      exit 1
    fi
    echo "APK signé par la clé de test du dépôt, attendue sans secret."
  else
    if grep -qixF "$test" <<< "$publiques"; then
      echo "APK refusé : il est signé par la clé de test du dépôt." >&2
      exit 1
    fi
    echo "APK signé par une autre clé que celle du dépôt."
  fi
}

case "${1:-}:${2:+fichier}:${3:-}" in
  cle:fichier:) cle "$2" ;;
  apk:fichier:test | apk:fichier:publication) apk "$2" "$3" ;;
  *) echo "usage : signature.sh cle <fichier> | signature.sh apk <fichier> test|publication" >&2; exit 2 ;;
esac
