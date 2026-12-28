# Format du fichier chiffré (`.tirelire`)

Aucune donnée réelle ici : les clés et le code de ce document sont inventés (D84).

Le fichier chiffré est ce que l'application enregistre d'un appareil protégé (D107) : un **jeu de données**, le fichier SQLite que décrit
`format-depot-sqlite.md`, ou un **budget JSON**, que décrit `format-budget-json.md`, tel quel, dans une enveloppe. Ce document
suffit pour écrire un programme qui en ouvre et en ferme un. Le cœur le fait dans `packages/core/src/fichier-chiffre.ts` ;
des tests gardent un exemplaire figé, et l'ouvrent par un second programme, écrit d'après ce document.

## La forme

Un texte JSON, un objet, encodé en UTF-8 :

| Clé | Forme |
|---|---|
| `format` | `"tirelire-fichier"` |
| `v` | `1`, la version de l'enveloppe |
| `serrures` | une liste d'au moins une serrure ; chacune porte, fermée, la même clé du fichier |
| `iv` | 12 octets |
| `blob` | le contenu, compressé puis chiffré |

Une serrure est un objet :

| Clé | Forme |
|---|---|
| `par` | par quoi elle s'ouvre : `"code"`, `"passkey"` ou `"jeu"` |
| `kid` | pour `jeu` seulement, l'empreinte de la clé du jeu : 16 octets, celle des échanges (`synchronisation.md`, « La clé ») |
| `iv` | 12 octets |
| `cle` | la clé du fichier, chiffrée : 48 octets |

Les octets s'écrivent en **base64url** (RFC 4648, § 5), sans `=` à la fin, dans leur écriture exacte : des bits perdus qui
ne valent pas zéro font un champ illisible. L'ordre des clés et les espaces ne comptent pas.

## Les clés

- **La clé du fichier** : 32 octets tirés au sort à chaque fermeture. Elle ne s'écrit que dans les serrures.
- **La clé d'une serrure** : 32 octets, HKDF-SHA-256 (RFC 5869) d'un secret, sans sel ; `info` est l'étiquette, en UTF-8 :

| `par` | Le secret | L'étiquette (`info`) |
|---|---|---|
| `code` | le code de secours en majuscules, sans espace ni tiret : 28 caractères, en ASCII | `tirelire/fichier/code/v1` |
| `passkey` | les 32 octets que rend la passkey | `tirelire/fichier/passkey/v1` |
| `jeu` | les 32 octets de la clé du jeu | `tirelire/fichier/jeu/v1` |

Le même code, ou la même passkey, donne la même clé dans tous les fichiers ; seul l'`iv` les distingue.

**L'empreinte de la clé du jeu**, `kid` : 16 octets, HKDF-SHA-256 de cette clé, sans sel ; `info` est `tirelire/empreinte/v1`, en
UTF-8. Elle s'écrit en base64url, 22 caractères.

## Les chiffrements

Tous sont AES-256-GCM. L'`iv`, 12 octets, est tiré au sort à chaque fois. Le chiffré est suivi de sa marque d'authenticité,
16 octets. Ce que chaque chiffrement **authentifie** (AAD) est un texte en UTF-8, une valeur par ligne, séparées par un saut de
ligne (U+000A), sans saut à la fin :

| Ce qui se chiffre | Avec | Authentifié |
|---|---|---|
| la clé du fichier, dans une serrure `code` ou `passkey` | la clé de cette serrure | `tirelire-fichier`, `1`, puis `par` |
| la clé du fichier, dans une serrure `jeu` | la clé de cette serrure | `tirelire-fichier`, `1`, `jeu`, puis `kid` tel qu'il s'écrit |
| le contenu | la clé du fichier | `tirelire-fichier`, puis `1` |

Le contenu se compresse d'abord, en **deflate-raw** (RFC 1951, sans en-tête ni somme), puis se chiffre.

## Fermer

1. Tirer la clé du fichier.
2. Pour chaque clé donnée, une serrure. Sans aucune, on ne ferme rien. Plusieurs serrures peuvent être de la même sorte.
3. Compresser le contenu, le chiffrer, écrire l'objet.

Un fichier enregistré ne se récrit pas à sa place : enregistrer de nouveau, c'est fermer un autre fichier, avec une autre clé.

## Ouvrir

1. Un `v` plus grand se refuse, en demandant la mise à jour (D30). Un autre `v`, un `format` changé, un champ qui manque
   ou ne se lit pas : le fichier est abîmé.
2. Une clé donnée essaie les serrures de sa sorte ; pour `jeu`, celles de son `kid`. Une seule qui s'ouvre suffit.
3. Déchiffrer le contenu, le décompresser. L'enveloppe ne dit pas ce qu'elle porte : un fichier SQLite se reconnaît à ses 16
   premiers octets, `SQLite format 3` et un octet nul ; un budget JSON, à son `format`, `tirelire-budget`.

Un **champ**, ou une **sorte de serrure**, que l'on ne connaît pas s'ignore, et les autres serrures ouvrent. Une serrure abîmée
n'empêche pas les autres d'ouvrir. Celle d'un code ou d'une passkey échoue comme un mauvais secret, et les deux ne se distinguent
pas ; celle d'un jeu se sait abîmée, puisque son `kid` dit qu'elle est à cette clé.

## Ce qui s'en lit sans clé

`format`, `v`, les sortes de serrures et le `kid`, et la taille. Ni s'il porte un jeu ou un budget, ni un nom, ni une clé.

## Sa version

`v` est celle de l'enveloppe seule : ni celle du fichier SQLite, ni celle du budget JSON, qui changent sans elle, et elle sans
eux. Ce qu'une version publiée a enregistré reste ouvert, sous la même règle que le fichier (D30) ; une référence le garde
(`format-depot-sqlite.md`, « Les références des formats publiés »).

## Un exemple

Le budget `{"format":"tirelire-budget","version":11}`, fermé par le code `ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2-3456`, par une passkey
qui rend les octets `ff`, `fe`, … `e0`, et par la clé de jeu `AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8` (sur une seule ligne) :

```json
{"format":"tirelire-fichier","v":1,"serrures":[{"par":"code","iv":"9XYK3E7gWF6yAELu","cle":"wCe7oCKoYAP6SNTSTqrUJMzGwf1ET_BVAfXfoEWulQzPRVkX404Q7Q_T62mSWsnX"},{"par":"passkey","iv":"QKpeKvNUbSf0QdHt","cle":"ylySYpwMa247B0JLsDpJ5t3I4i6yLegnKjTBz39zEEyMK95lABXZnWBvuaFk3clp"},{"par":"jeu","kid":"yXg5hrdg2NB4lGBIC9Yq6w","iv":"QfnZKg3LDREFxy9T","cle":"vPzJuxWAYF7j1HLnSlOPnLA3G2hMMKei-eahzw74PyNQI3tjatW-Yo5HloFe5JNh"}],"iv":"tA8AQWXq0HRm4oWL","blob":"Cizk_Z9bQA8pDcOo_h7T_4FwfLQx5xkDdnh5Snqu_3ecZzBmcxig4m8Fj761LRQnWfYaXwfpuuIERN4"}
```
