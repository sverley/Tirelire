/**
 * Harnais d'audit de #1077 (1/3), hors registre ; les autres : `apps/web/test/mots-1077-ecran-harnais` et `consigne-mots-1077-harnais`.
 * Le test des mots écartés (#1077, points 4 et 5 ; D111, « Ce qui tient la règle ») : aucun texte que l'interface
 * montre, ni aucune phrase que le cœur écrit pour l'utilisateur, ne porte un mot que la troisième colonne du
 * tableau de `docs/glossaire.md` (« Les mots de l'écran ») écarte. Les mots se lisent là, et là seulement (D78).
 * Il vit à la garde parce qu'elle lit tout le dépôt : il se rejoue quand le glossaire change.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { motsDeLEcran, sectionDesMots } from '../core/mots-de-l-ecran.ts';
import { RACINE } from './gardes.mjs';
import { textesAffiches } from './textes-affiches.mjs';

/**
 * Les termes qui restent à poser, par leur ligne du tableau (point 5) : chacune des trois sous-issues suivantes de
 * #1064 retire les siens, la dernière n'en laisse aucun.
 */
const RESTE_A_POSER = [
  'Flux prévu', "Occurrence d'un flux", 'Ordre permanent', // #1078
  'Automatisme', "Non traitée (état d'une opération)", // #1079
  'Jeu de données', 'Instance', 'Paquet', // #1080
];

/**
 * Ce que la phrase « Ne sont pas ces termes, et restent » laisse passer, chaque exception sous les mots mêmes de la
 * phrase : retirée du glossaire, une exception ne vaut plus, et le test le dit.
 */
const RESTENT = [
  // « n'a aucun besoin », « a un besoin » parlent du terme, non du verbe : seul un adverbe s'intercale.
  ['« avoir besoin de »', /\b(?:avoir|ayez|a|as|ai|ont|avez|avons|aura|aurez|auront|avait|avaient|aurait|auraient)(?: (?:pas|plus|jamais|toujours|encore|aussi|donc|bien))? besoin\b|\b(?:si|au) besoin\b|\bpas besoin d/giu],
  ["« Accueil », l'onglet", /\bAccueil\b|\b(?:l|à l|de l)['’]accueil\b/gu],
  ["l'« écran d'accueil » d'un appareil", /écrans? d['’]accueil\b/giu],
  ["l'« ordre » d'une liste, de dates ou de rangs", /\b(?:mauvais|bon|même|dans l['’]|par) ?ordre\b/giu],
  // Une option s'écrit « --tirelire », une clé composée « reponse:<besoin>:<date> ».
  ['une clé ou une option citée', /--[\w-]+|«\s*[a-z]+:[^»]*»/gu],
];

const GLOSSAIRE = readFileSync(join(RACINE, 'docs/glossaire.md'), 'utf8');
const plat = (s) => s.replace(/\s+/g, ' ').replace(/’/g, "'");

/** Chaque mot écarté, au singulier et au pluriel, au masculin et au féminin, avec ou sans majuscule ; un trait d'union ou un signe de code le lie à autre chose. */
function interdits(glossaire, reste = []) {
  const pluriel = (m) => plat(m).split(' ').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]") + (/[sx]$/.test(x) ? '' : '(?:e?s|e|x)?')).join(' ');
  return motsDeLEcran(glossaire)
    .filter((m) => !reste.includes(m.terme))
    .flatMap((m) => m.ecartes.map((ecarte) => ({ ecarte, mot: m.mot, motif: new RegExp(`(?<![\\p{L}\\d_#-])${pluriel(ecarte)}(?![\\p{L}\\d_=-])`, 'iu') })));
}

/** Les manquements d'un fichier : où, le mot écarté, celui de l'écran. */
function manquements(fichier, source, mots) {
  return textesAffiches(fichier, source).flatMap(({ ligne, texte }) => {
    const lu = RESTENT.reduce((t, [, motif]) => t.replace(motif, ' · '), texte.replace(/\s+/g, ' '));
    return mots.filter((m) => m.motif.test(lu)).map((m) => `${fichier}:${ligne} · « ${m.ecarte} » ; l'écran dit : ${m.mot} · ${texte.slice(0, 160)}`);
  });
}

const fichiers = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'apps/web/src', 'apps/web/index.html', 'apps/web/vite.config.ts', 'packages/core/src'], { cwd: RACINE, encoding: 'utf8' })
  .trim()
  .split('\n')
  .filter((f) => /\.(ts|svelte|html)$/.test(f));

describe('#1077 · les mots que l’écran ne dit plus', () => {
  test('point 4 · aucun texte de l’interface ni phrase du cœur ne porte un mot écarté [niveau 2]', () => {
    assert.ok(fichiers.length > 250, 'les fichiers ne se lisent plus');
    const mots = interdits(GLOSSAIRE, RESTE_A_POSER);
    assert.deepEqual(fichiers.flatMap((f) => manquements(f, readFileSync(join(RACINE, f), 'utf8'), mots)), []);
  });

  test('point 4 · ce que le copilote a lu se dit, à l’écran, sans mot écarté [niveau 2]', () => {
    // « portee.dit » titre chaque lecture de l'écran Conversation ; le reste de la table n'est lu que par la ligne de commande.
    const table = readFileSync(join(RACINE, 'packages/core/bin/commandes.ts'), 'utf8');
    const dits = [...table.matchAll(/\bportee: \{\s*dit:\s*'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]);
    assert.ok(dits.length > 60, `${dits.length} lus`);
    const mots = interdits(GLOSSAIRE, RESTE_A_POSER);
    assert.deepEqual(dits.filter((d) => mots.some((m) => m.motif.test(d))), []);
  });

  test('point 4 · ce qu’il laisse passer est dans la phrase du glossaire, et rien d’autre [niveau 2]', () => {
    const phrase = plat(sectionDesMots(GLOSSAIRE)).split('Ne sont pas ces termes, et restent : ')[1];
    assert.ok(phrase, 'la phrase manque');
    for (const [dite] of RESTENT) assert.ok(phrase.includes(dite), dite);
  });

  test('point 5 · ce qui reste à poser est nommé par des lignes du tableau [niveau 2]', () => {
    const termes = motsDeLEcran(GLOSSAIRE).map((m) => m.terme);
    for (const t of RESTE_A_POSER) assert.ok(termes.includes(t), t);
  });

  test('témoins rouges · chaque façon d’afficher un mot, et le mot de l’écran nommé [niveau 2]', () => {
    const mots = interdits(GLOSSAIRE, RESTE_A_POSER);
    const vus = (fichier, source) => manquements(fichier, source, mots).length;
    for (const source of [
      '<p>Aucun besoin</p>',
      '<p>« {nom} » n’a aucun besoin</p>',
      '<p>Cette tirelire a un besoin</p>',
      '<p>provisionnée par « {nom} »</p>',
      '<p>{n} besoin{n > 1 ? "s" : ""}</p>',
      '<p>Les\n  dotations</p>',
      '<button aria-label="Retirer ce besoin">×</button>',
      '<p>{seul ? "provision" : "autre"}</p>',
      '<Bloc titre="Marges" />',
      "<Liste noms={['besoin', 'besoins']} />",
      '{#if vide}<p>Comptes d’accueil</p>{/if}',
      '<script lang="ts">const t: string = `Non affecté : ${x}`;</script>',
      "<script lang=\"ts\">const P: Record<Genre, string> = { a: 'provision' };</script>",
    ])
      assert.ok(vus('a.svelte', source) >= 1, source);
    for (const source of ["throw new Error('La marge minimum manque.');", "const message = 'Situation ' + 'au besoin' + nom + ' : aucune dotation';", 'f({ label: "dotation" });']) assert.ok(vus('a.ts', source) >= 1, source);
    assert.match(manquements('a.ts', "f('Aucune dotation');", mots)[0], /^a\.ts:1 · « dotation » ; l'écran dit : mise de côté/);
  });

  test('témoins verts · les noms du code, et ce que la phrase laisse passer [niveau 2]', () => {
    const mots = interdits(GLOSSAIRE);
    for (const source of [
      '// Une dotation.\nconst dotation = x.kind === "besoin" ? y["marge"] : ordre("flux");',
      "import { besoin } from './besoin';",
      "f('Vous n’en avez plus besoin.', 'Ouvrez Accueil.', 'depuis votre écran d’accueil', 'Les dates sont dans le mauvais ordre.', 'une réponse, « reponse:<besoin>:<date> »', 'avec --tirelire-accueil');",
    ])
      assert.deepEqual(manquements('a.ts', source, mots), [], source);
    assert.deepEqual(manquements('a.svelte', '<p class="marge" data-besoin="x">Bonjour</p>', mots), []);
  });

  test('une ligne ajoutée au tableau est gardée sans toucher au test [niveau 2]', () => {
    const avec = GLOSSAIRE.replace('| Paquet |', "| Mot d'essai | bon mot | « vieux mot » |\n| Paquet |");
    assert.deepEqual(manquements('a.ts', "f('Deux Vieux mots');", interdits(avec)).length, 1);
    assert.deepEqual(manquements('a.ts', "f('Deux Vieux mots');", interdits(GLOSSAIRE)), []);
  });
});
