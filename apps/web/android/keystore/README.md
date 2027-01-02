# Clés de signature

Android n'installe une mise à jour que si elle porte la même signature que l'application déjà là. La
signature dit donc d'où vient un APK : elle ne vaut que si une seule personne peut la faire.

- **La clé de test**, `tirelire-test.jks` (mot de passe `tirelire-test`, alias `tirelire`), est dans ce
  dépôt, donc publique. Elle signe les APK d'essai construits en local et, **provisoirement, en attendant
  la clé du porteur**, l'APK publié quand aucun des quatre secrets ci-dessous n'est renseigné : la signature
  ne dit alors pas d'où vient l'APK.
- **La clé de publication** est celle du porteur, et personne d'autre ne l'a. Elle ne passe ni par le
  dépôt, ni par une session, ni par un message. L'intégration continue la lit dans quatre secrets du dépôt,
  le temps de signer l'APK d'une version. Si aucun des quatre n'est renseigné, l'APK est signé par la clé
  de test. S'il en manque un parmi les quatre, si la clé ne s'ouvre pas ou si les secrets portent la clé de
  test, la version sort sans APK. Dans les deux cas, le résumé du job « Clé de signature de l'APK » le dit.

## Créer la clé de publication

Une seule fois. Il ne faut que Git : sous Windows, il installe **Git Bash**, qui a tout le nécessaire ;
sous macOS et Linux, le terminal suffit.

1. Ouvrir Git Bash (menu Démarrer → « Git Bash »), ou le terminal.
2. Créer un dossier hors de tout dépôt, et s'y placer :

   ```sh
   mkdir -p ~/tirelire-cle && cd ~/tirelire-cle
   ```

3. Créer un mot de passe au hasard, et l'afficher :

   ```sh
   export MDP=$(openssl rand -hex 24) && echo "$MDP"
   ```

   Le copier tout de suite dans un gestionnaire de mots de passe : il ne se retrouve pas.
4. Dans la même fenêtre, créer la clé, valable environ cent ans :

   ```sh
   export MSYS_NO_PATHCONV=1
   openssl req -x509 -newkey rsa:4096 -sha256 -days 36500 -subj "/CN=Tirelire" -passout env:MDP -keyout cle.pem -out certificat.pem
   openssl pkcs12 -export -name cle-publication -inkey cle.pem -passin env:MDP -in certificat.pem -passout env:MDP -out tirelire-publication.p12
   rm cle.pem certificat.pem
   ```

   La première commande écrit des points pendant quelques secondes. Il reste un seul fichier,
   `tirelire-publication.p12` : c'est la clé.
5. L'écrire en texte, pour la donner à GitHub :

   ```sh
   openssl base64 -A -in tirelire-publication.p12 -out tirelire-publication.txt
   ```

## La garder

- Mettre `tirelire-publication.p12` en deux endroits sûrs, hors de cet ordinateur pour l'un d'eux : une
  pièce jointe du gestionnaire de mots de passe, une clé USB rangée. Le mot de passe se garde à part du
  fichier sur la clé USB.
- **Perdue, elle ne se refait pas** : plus aucune mise à jour ne s'installerait par-dessus l'application,
  et il faudrait la réinstaller avec une nouvelle clé. GitHub ne rend pas un secret une fois enregistré.
- **Copiée par quelqu'un d'autre**, elle ne vaut plus rien : en créer une nouvelle, et réinstaller.

## Renseigner les secrets

Sur GitHub, dans le dépôt : **Settings → Secrets and variables → Actions → New repository secret**, quatre
fois, avec exactement ces noms :

| Nom | Valeur |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | tout le contenu de `tirelire-publication.txt`, une seule longue ligne |
| `ANDROID_KEYSTORE_PASSWORD` | le mot de passe de l'étape 3 |
| `ANDROID_KEY_ALIAS` | `cle-publication` |
| `ANDROID_KEY_PASSWORD` | le même mot de passe |

Pour copier le contenu du fichier : `clip < tirelire-publication.txt` sous Windows,
`pbcopy < tirelire-publication.txt` sous macOS ; sous Linux, l'ouvrir dans un éditeur de texte.

Effacer ensuite le texte, `rm tirelire-publication.txt`, vider le presse-papiers en copiant autre chose,
et fermer la fenêtre. L'APK de la prochaine version est signé par cette clé : le job « Clé de signature de l'APK » le dit.

## Quand la clé change

Android refuse d'installer une application signée par une clé par-dessus la même signée par une autre.
Passer de la clé de test à la clé de publication demande donc, **une seule fois sur chaque téléphone**, de
réinstaller. Désinstaller efface les données de l'application : la copie passe avant.

1. **Enregistrer une copie.** C'est la seule étape où les données peuvent se perdre.
   - Dans Tirelire, Réglages → Données → « Exporter le fichier SQLite ». Le téléphone ouvre un panneau de
     partage : **rien n'est encore enregistré**. Fermé sans rien y choisir, il ne laisse la copie que dans
     Tirelire, et la désinstallation l'efface.
   - Y choisir où ranger le fichier, hors de Tirelire : l'application de fichiers du téléphone (« Files »,
     « Mes fichiers », selon la marque), dans les téléchargements, ou un envoi direct vers un ordinateur ou
     un autre téléphone à soi. Le fichier n'est pas chiffré : éviter le courriel et les messageries.
   - S'il y a plusieurs jeux de données, recommencer pour chacun.
   - Fermer Tirelire, ouvrir l'application de fichiers, ou l'autre appareil, et y **retrouver chaque
     fichier**, dont le nom finit par `.sqlite`. Ne passer à l'étape 2 qu'ensuite.
2. **Désinstaller** Tirelire.
3. **Installer** le nouvel APK, joint à la release de la version sur GitHub (autoriser les sources
   inconnues si Android le demande).
4. **Rouvrir la copie.** Réglages → Données → « Importer un fichier… ». Une copie `.sqlite` s'ouvre
   sans code. Vérifier les comptes, puis refaire les réglages propres à l'appareil, dont la synchronisation s'il en avait une.

Les versions suivantes s'installent par-dessus, sans rien refaire.

Si la clé de publication changeait un jour, les mêmes étapes vaudraient, à partir d'une version qui
chiffre ses copies. Le bouton s'y nomme « Enregistrer une copie », et le nom du fichier finit par
`.tirelire`. Avant de désinstaller, **avoir son code de secours sous la main** : l'étape 4 le demande, et
sans lui la copie ne s'ouvre qu'avec la passkey d'avant ou sur un appareil déjà relié.

## Construire un APK d'essai

En local, sans rien régler, la clé de test sert : voir « Android » dans le `README.md` du dépôt. Cet APK
ne s'installe pas par-dessus une version publiée signée par la clé de publication.
