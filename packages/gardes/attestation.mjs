/**
 * Empreintes et attestation des tests (#237, #266, #302, D83).
 *
 * Chaque ensemble de tests — garde, cœur, relais, hébergement, interface sans navigateur, interface
 * dans le navigateur, harnais du besoin — a une empreinte : l'état, dans l'arbre jugé, des chemins
 * qu'il lit. Elle couvre tout le dépôt, sauf les chemins que la liste de l'ensemble écarte, chacun
 * avec sa raison ; un chemin oublié de la liste fait jouer plus, jamais moins.
 *
 * Un ensemble ne se rejoue pas sur une empreinte déjà trouvée verte, à un seuil au moins égal : par
 * l'outillage sur la branche (un crochet, ou la demande du codeur ou de l'auditeur), par la CI sur une
 * tête de la branche dont toute la CI a fini verte au Ready, ou parce que `main` a la même (la branche
 * ne change rien de ce qu'il lit). Aucun moment ne fait exception (porteur, 28/09 : « si l'empreinte
 * est verte, on ne joue pas les tests, c'est universel »), le Ready non plus. L'attestation
 * porte les empreintes trouvées vertes par l'outillage : seul l'outillage l'écrit (le lanceur,
 * `.githooks/attestation.mjs`), elle voyage sur `<branche>--attestation` et s'enrichit d'un push et
 * d'une session à l'autre. Le risque visé est l'erreur, pas la fraude (porteur, 27/09). Ce qui se
 * saute se décide fichier de test par fichier de test (#302) : un fichier se saute s'il est attesté
 * vert lui-même, par un lancement des tests, sur son empreinte — ce qu'il lit : son ensemble sans les
 * autres fichiers de test, plus lui-même (#304) —, ou vert avec tout son ensemble, sur l'empreinte de
 * l'ensemble. Un ensemble que la livraison ou la demande joue sans des fichiers qu'elle joue à part — le
 * harnais du besoin, les tests navigateur de l'issue — n'est attesté que sans eux (`sauf`, #648) : son
 * vert ne les couvre pas, seul celui de leur propre lancement les couvre.
 *
 * Ce module ne fait que lire et décider, sans git ni réseau :
 * - `ENSEMBLES`, `lit`, `empreinteDe`, `empreintes` : ce que chaque ensemble lit, et son empreinte ;
 * - `texteDeLAttestation`, `lireLAttestation`, `fusionner` : l'attestation, un message de commit ;
 * - `planifier`, `verdictDuLancement` : ce qu'un crochet joue ou saute, et pourquoi ; ce qu'un
 *   lancement a donné ;
 * - `couvertureAuReady`, `couvertureApresFusion`, `couvertureLocale`, `couvre` : ce qui couvre un
 *   lancement — en CI, à la livraison, à la main —, et s'il est couvert en entier ;
 * - `fichiersCouverts`, `fichiersDuLancement` : la décision du lanceur (`lanceur.mjs`), fichier par
 *   fichier, et ce que chaque fichier a donné.
 */
import { createHash } from 'node:crypto';
import { niveauDesTitres } from './niveaux.mjs';

/**
 * Version 3 (#302) : une empreinte verte peut porter un `fichier` — le fichier de test, depuis la
 * racine, que tout lancement de l'outil de test atteste quand tous ses tests de niveau au plus le
 * seuil ont tourné et fini verts ; sans `fichier`, elle vaut pour tout l'ensemble.
 * Version 4 (#648) : l'empreinte verte d'un ensemble joué sans des fichiers joués à part les nomme dans
 * `sauf`, et ne vaut pas pour eux. Une attestation de version 2 ou 3 se lit encore, mais ne disait pas ces
 * fichiers : l'empreinte verte d'un ensemble n'y est pas retenue, sauf celle du harnais du besoin et
 * celles de la nuit (`LA_NUIT`), qui joue chaque ensemble en entier.
 */
export const VERSION = 4;
const VERSIONS_LUES = [2, 3, VERSION];
/** Le moment que l'attestation de la nuit nomme (`nuit.yml`). */
const LA_NUIT = 'la nuit';
export const TITRE = 'Attestation de livraison de la branche';
/** Le statut que `apercu.yml` termine au Ready, sur la tête de la PR (#168). */
export const STATUT_DU_READY = 'Toute la CI sur ce commit';

// ─── Ce que chaque ensemble lit ─────────────────────────────────────────────────────────────────

const DOCUMENTATION = { motifs: ['docs/', '*.md', '.gitignore'], raison: 'la documentation : ses tests ne la lisent pas' };
/** La documentation, pour un ensemble dont des tests lisent `lus` : écartée quand même, et la raison le dit (#314). */
const documentationLue = (lus) => ({
  motifs: DOCUMENTATION.motifs,
  raison: `la documentation : des tests lisent ${lus}, et un changement de documentation ne les rejoue pas (#314)`,
});
const OUTILLAGE_CI = { motifs: ['.github/', '.githooks/'], raison: 'les workflows et les crochets lancent ses tests, qui ne les lisent pas' };
/** Un test de l'interface sans navigateur lit deux workflows (`version-affichee-ecran.test.ts`) : ils restent lus (#429, #668). */
const OUTILLAGE_CI_SAUF_LE_NOM_DES_BUILDS = {
  motifs: [...OUTILLAGE_CI.motifs, '!.github/workflows/ci.yml', '!.github/workflows/version-forcee.yml'],
  raison:
    "les crochets et les autres workflows : ses tests ne les lisent pas ; `ci.yml` et `version-forcee.yml`, dont un test tire le nom de chaque sorte de build, restent lus",
};
/**
 * De la garde, un ensemble d'un autre paquet ne lit que son lanceur et ce que celui-ci charge
 * (`lanceur.mjs`, `niveaux*.mjs`, `sans-sortie*.mjs`, `gardes.mjs`…) : ces modules restent lus, et un
 * module que le lanceur chargerait demain l'est déjà. Seuls les tests de la garde et ses tests de
 * développement, qu'aucun lanceur ne charge, sont écartés.
 */
const TESTS_DE_LA_GARDE = {
  motifs: ['packages/gardes/*.test.mjs', 'packages/gardes/dev/'],
  raison: "les tests de la garde et ses tests de développement : il ne lit de la garde que son lanceur et ce que celui-ci charge, qui restent lus",
};

/**
 * Les ensembles de tests, hors harnais du besoin. `ecartes` : les chemins que l'ensemble ne lit pas,
 * ou dont ce qu'il lit est vérifié par ce qui se joue quand ils changent, chacun avec sa raison.
 * Syntaxe des motifs, celle de `.gitignore` en plus petit : `dossier/` vaut pour tout ce qu'il
 * contient, un motif sans `/` vaut pour un nom de fichier partout, `*` ne franchit pas de `/`, et `!`
 * réintègre un chemin écarté ; le dernier motif qui s'applique décide.
 */
export const ENSEMBLES = Object.freeze([
  {
    // Ses tests de niveau 0 et 1 — harnais du registre, règle des niveaux (D81) — lisent le code, les
    // tests et les documents de tout le dépôt : rien n'est écarté. Le Ready saute ce qui est vert sur son
    // empreinte (#266, point 4) : tout ce qu'ils lisent doit la changer.
    id: 'garde',
    nom: 'garde',
    dossier: 'packages/gardes',
    ecartes: [],
  },
  {
    id: 'coeur',
    nom: 'cœur',
    dossier: 'packages/core',
    ecartes: [
      documentationLue('`docs/format-budget-json.md` et `docs/format-depot-sqlite.md`'),
      OUTILLAGE_CI,
      { motifs: ['apps/'], raison: "le cœur ne dépend d'aucune application (D89) ; des tests lisent des fichiers d'`apps/web/`, et un changement de ces fichiers ne les rejoue pas" },
      TESTS_DE_LA_GARDE,
    ],
  },
  {
    id: 'relais',
    nom: 'relais',
    dossier: 'apps/relay',
    ecartes: [
      DOCUMENTATION,
      OUTILLAGE_CI,
      { motifs: ['apps/web/', 'apps/hebergement/', 'packages/core/'], raison: "le relais n'importe ni l'interface, ni l'hébergement, ni le cœur" },
      TESTS_DE_LA_GARDE,
    ],
  },
  {
    // Ses tests lisent les workflows et parcourent tous les fichiers suivis (#141) : rien n'est écarté.
    id: 'hebergement',
    nom: 'hébergement',
    dossier: 'apps/hebergement',
    ecartes: [],
  },
  {
    id: 'interface',
    nom: 'interface sans navigateur',
    dossier: 'apps/web',
    navigateur: false,
    ecartes: [
      documentationLue('`docs/format-budget-json.md`'),
      OUTILLAGE_CI_SAUF_LE_NOM_DES_BUILDS,
      { motifs: ['apps/relay/', 'apps/hebergement/'], raison: "l'interface ne les importe pas ; ses tests tiennent le relais en mémoire" },
      { motifs: ['apps/web/test/navigateur/'], raison: 'les tests navigateur : sans navigateur, le lanceur les écarte' },
      TESTS_DE_LA_GARDE,
    ],
  },
  {
    // La liste du point 9 de #237, telle quelle (#266, point 1).
    id: 'navigateur',
    nom: 'interface dans le navigateur',
    dossier: 'apps/web',
    navigateur: true,
    ecartes: [
      documentationLue('`docs/format-budget-json.md`'),
      {
        motifs: OUTILLAGE_CI.motifs,
        raison:
          "les workflows et les crochets : des workflows, les tests navigateur ne lisent que `ci.yml` (`version-affichee.test.ts`), et l'interface sans navigateur, la garde et l'hébergement, qui le lisent, se rejouent quand il change (D83)",
      },
      {
        motifs: ['apps/hebergement/', 'apps/relay/'],
        raison:
          "les tests navigateur ne lisent pas le relais ; `version-affichee.test.ts` joue l'assemblage du site d'`apps/hebergement/`, et l'hébergement, qui lit tout, se rejoue quand il change (D83)",
      },
      {
        motifs: ['packages/gardes/'],
        raison:
          "la garde : les tests navigateur la lisent par leur lanceur, mais l'interface sans navigateur, qui la lit par le même lanceur, et la garde, qui lit tout, se rejouent quand elle change (D83)",
      },
    ],
  },
]);

export const HARNAIS = Object.freeze({ id: 'harnais', nom: 'harnais du besoin' });
/** Tous les ensembles, harnais du besoin compris, dans l'ordre où les moments les disent. */
export const TOUS = Object.freeze([...ENSEMBLES.map((e) => e.id), HARNAIS.id]);
export const nomDe = (id) => (id === HARNAIS.id ? HARNAIS.nom : (ENSEMBLES.find((e) => e.id === id)?.nom ?? id));
const ensemble = (id) => ENSEMBLES.find((e) => e.id === id);

const MOTIFS = new Map();
/** Un motif s'applique-t-il à un chemin ? (`!` retiré par l'appelant.) */
export function correspond(motif, chemin) {
  let m = MOTIFS.get(motif);
  if (!m) {
    const echappe = (s) => s.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\?/g, '[^/]').replace(/\*/g, '[^/]*');
    const nom = !motif.endsWith('/') && !motif.includes('/');
    m = { nom, motif: new RegExp(motif.endsWith('/') ? `^${echappe(motif)}` : `^${echappe(motif)}$`) };
    MOTIFS.set(motif, m);
  }
  return m.motif.test(m.nom ? chemin.split('/').at(-1) : chemin);
}

const LUS = new WeakMap();
/** L'ensemble lit-il ce chemin ? Tout chemin qu'aucun motif n'écarte est lu. Mis en cache par ensemble. */
export function lit(ensembleOuId, chemin) {
  const e = typeof ensembleOuId === 'string' ? ensemble(ensembleOuId) : ensembleOuId;
  let cache = LUS.get(e);
  if (!cache) LUS.set(e, (cache = new Map()));
  let lu = cache.get(chemin);
  if (lu !== undefined) return lu;
  lu = true;
  for (const { motifs } of e.ecartes) {
    for (const m of motifs) {
      const reintegre = m.startsWith('!');
      if (correspond(reintegre ? m.slice(1) : m, chemin)) lu = reintegre;
    }
  }
  cache.set(chemin, lu);
  return lu;
}

const hache = (texte) => createHash('sha256').update(texte).digest('hex');
const ligneDEntree = (x) => `${x.mode} ${x.objet}\t${x.chemin}`;

/**
 * Les entrées d'un arbre, telles que `git ls-tree -r -z <arbre>` les écrit :
 * `<mode> <type> <objet>\t<chemin>`, séparées par NUL (ou par des retours à la ligne).
 */
export function lireLesEntrees(texte) {
  return String(texte ?? '')
    .split(/\0|\n/)
    .filter(Boolean)
    .map((l) => {
      const tab = l.indexOf('\t');
      const [mode, , objet] = l.slice(0, tab).split(' ');
      return { mode, objet, chemin: l.slice(tab + 1) };
    });
}

/** L'empreinte d'un ensemble : l'état des chemins qu'il lit, dans ces entrées. */
export function empreinteDe(ensembleOuId, entrees) {
  const e = typeof ensembleOuId === 'string' ? ensemble(ensembleOuId) : ensembleOuId;
  const lignes = entrees.filter((x) => lit(e, x.chemin)).map(ligneDEntree).sort();
  return hache(`${e.id}\n${lignes.join('\n')}\n`);
}

/** L'ensemble du paquet d'un fichier du harnais du besoin, ou `null` hors de tout paquet. */
export function ensembleDuFichier(chemin) {
  if (chemin.startsWith('apps/web/test/navigateur/')) return 'navigateur';
  return ENSEMBLES.find((e) => !e.navigateur && chemin.startsWith(`${e.dossier}/`))?.id ?? null;
}

/**
 * L'empreinte du harnais du besoin : ses fichiers, et ce que lisent les ensembles de leurs paquets ;
 * `null` sans harnais. Un fichier hors de tout paquet compte comme lisant tout le dépôt.
 */
export function empreinteDuHarnais(fichiers, entrees) {
  const liste = [...new Set(fichiers ?? [])].filter(Boolean).sort();
  if (!liste.length) return null;
  const ids = [...new Set(liste.map(ensembleDuFichier))].sort();
  const parties = ids.map((id) => `${id ?? 'tout'}=${id ? empreinteDe(id, entrees) : hache(entrees.map(ligneDEntree).sort().join('\n'))}`);
  return hache(`harnais\n${liste.join('\n')}\n${parties.join('\n')}\n`);
}

/** Les empreintes de tous les ensembles dans ces entrées : `{ id: empreinte }`, `harnais` compris (ou `null`). */
export function empreintes(entrees, harnais = []) {
  const r = {};
  for (const e of ENSEMBLES) r[e.id] = empreinteDe(e, entrees);
  r[HARNAIS.id] = empreinteDuHarnais(harnais, entrees);
  return r;
}

/** Un fichier de test : un fichier `*.test.*`, que joue un lanceur. */
export const estUnFichierDeTest = (chemin) => /\.test\.[cm]?[jt]sx?$/.test(chemin);

/**
 * Les ensembles dont les tests lisent les autres fichiers de test comme des données — marques des
 * niveaux, harnais du registre, fichiers suivis parcourus (#141) : un fichier de test y garde
 * l'empreinte de son ensemble (#304, point 1).
 */
export const LISENT_LES_TESTS = Object.freeze(['garde', 'hebergement']);

/**
 * L'empreinte de chaque fichier de test (#304) : ce que lit son ensemble, sans les fichiers de test
 * autres que lui, plus lui-même. Un fichier de test ne lit pas les autres (aucun n'en importe un
 * autre, ce que vérifie un test de la garde), et un fichier de test modifié se rejoue lui-même. Dans
 * la garde et l'hébergement, c'est l'empreinte de l'ensemble. `fichiers` : chemins depuis la racine ;
 * rend `{ fichier: empreinte }`, sans les fichiers hors de tout ensemble.
 */
export function empreintesDesFichiers(fichiers, entrees) {
  const r = {};
  const bases = new Map();
  const parChemin = new Map(entrees.map((x) => [x.chemin, x]));
  for (const fichier of new Set(fichiers)) {
    const id = ensembleDuFichier(fichier);
    if (!id) continue;
    if (LISENT_LES_TESTS.includes(id)) {
      if (!bases.has(id)) bases.set(id, empreinteDe(id, entrees));
      r[fichier] = bases.get(id);
      continue;
    }
    const cle = `${id} sans tests`;
    if (!bases.has(cle)) {
      const e = ensemble(id);
      bases.set(cle, hache(entrees.filter((x) => lit(e, x.chemin) && !estUnFichierDeTest(x.chemin)).map(ligneDEntree).sort().join('\n')));
    }
    const lui = parChemin.get(fichier);
    r[fichier] = hache(`${id}\nfichier ${fichier}\n${lui ? ligneDEntree(lui) : 'absent'}\n${bases.get(cle)}\n`);
  }
  return r;
}

// ─── L'attestation ──────────────────────────────────────────────────────────────────────────────

/** Combien d'empreintes vertes l'attestation garde par ensemble : les plus récentes. */
export const GARDEES = 30;

/** Le message du commit d'attestation : un titre, puis l'attestation en JSON. */
export function texteDeLAttestation({ branche, verts }) {
  const corps = { version: VERSION, branche, verts: fusionner(verts ?? []) };
  return `${TITRE} ${branche}\n\n${JSON.stringify(corps, null, 2)}\n`;
}

/** Lit un message de commit d'attestation ; rend `{ attestation }`, ou `{ raison }` s'il ne se lit pas. */
export function lireLAttestation(message) {
  const texte = String(message ?? '');
  if (!texte.startsWith(TITRE)) return { raison: "le commit ne porte pas d'attestation de cette forme" };
  let a;
  try {
    a = JSON.parse(texte.slice(texte.indexOf('{')));
  } catch {
    return { raison: "l'attestation ne se lit pas (JSON)" };
  }
  if (!VERSIONS_LUES.includes(a?.version)) return { raison: `version d'attestation inconnue (${a?.version})` };
  if (!Array.isArray(a.verts)) return { raison: "l'attestation ne liste pas ses empreintes vertes" };
  const verts = a.verts.filter(
    (v) =>
      // Avant la version 4, un ensemble joué sans des fichiers joués à part passait pour vert en entier (#648).
      (a.version === VERSION || v?.fichier !== undefined || v?.ensemble === HARNAIS.id || v?.par === LA_NUIT) &&
      (v?.sauf === undefined || (Array.isArray(v.sauf) && v.sauf.every((f) => typeof f === 'string'))) &&
      TOUS.includes(v?.ensemble) &&
      /^[0-9a-f]{64}$/.test(v?.empreinte ?? '') &&
      Number.isInteger(v?.seuil) &&
      // Un fichier n'est attesté que dans l'ensemble de son paquet, jamais dans le harnais du besoin.
      (v.fichier === undefined || (typeof v.fichier === 'string' && ensembleDuFichier(v.fichier) === v.ensemble)),
  );
  return { attestation: { ...a, verts } };
}

/** Combien d'empreintes vertes l'attestation garde par fichier de test : les plus récentes. */
export const GARDEES_PAR_FICHIER = 3;
/** Combien d'empreintes vertes de fichiers l'attestation garde par ensemble, au plus. */
export const FICHIERS_GARDES = 600;

/**
 * Réunit des listes d'empreintes vertes : une par ensemble, fichier (s'il y en a un), empreinte et
 * fichiers joués à part (`sauf`), au plus haut seuil trouvé ; les `GARDEES` plus récentes de chaque ensemble, et, pour les fichiers, les
 * `GARDEES_PAR_FICHIER` plus récentes de chacun, `FICHIERS_GARDES` au plus par ensemble. Rien ne se
 * perd d'un push ou d'une session à l'autre, sinon les plus anciennes.
 */
export function fusionner(...listes) {
  const parCle = new Map();
  for (const v of listes.flat()) {
    if (!v) continue;
    const cle = `${v.ensemble} ${v.fichier ?? ''} ${v.empreinte} ${[...(v.sauf ?? [])].sort().join(' ')}`;
    const deja = parCle.get(cle);
    if (!deja || v.seuil > deja.seuil || (v.seuil === deja.seuil && String(v.date ?? '') > String(deja.date ?? ''))) parCle.set(cle, v);
  }
  const recents = (a, b) => String(b.date ?? '').localeCompare(String(a.date ?? ''));
  const garde = [];
  for (const id of TOUS) {
    const siens = [...parCle.values()].filter((v) => v.ensemble === id).sort(recents);
    garde.push(...siens.filter((v) => v.fichier === undefined).slice(0, GARDEES));
    const parFichier = new Map();
    const fichiers = [];
    for (const v of siens) {
      if (v.fichier === undefined) continue;
      const n = parFichier.get(v.fichier) ?? 0;
      if (n >= GARDEES_PAR_FICHIER) continue;
      parFichier.set(v.fichier, n + 1);
      fichiers.push(v);
    }
    garde.push(...fichiers.slice(0, FICHIERS_GARDES));
  }
  return garde;
}

const court = (sha) => String(sha ?? '').slice(0, 10);

/** Qui a trouvé cette empreinte verte, sur quoi, à quel seuil. */
export function raisonDuVert(v) {
  const sur = v.commit ? `le commit ${court(v.commit)}` : `l'arbre ${court(v.arbre)}`;
  if (v.fichier !== undefined) return `fichier attesté vert par ${v.par ?? "l'outillage"}, sur ${sur}, au seuil ${v.seuil}`;
  return `empreinte trouvée verte par ${v.par ?? "l'outillage"}, sur ${sur}, au seuil ${v.seuil}${v.sauf?.length ? `, sans ${v.sauf.length} fichier(s) joué(s) à part` : ''}`;
}

/**
 * Ce qui dit un ensemble vert, sur cette empreinte, à un seuil au moins égal : `{ raison, sauf }`, ou
 * `null`. `sauf` : les fichiers joués à part que ce vert ne couvre pas (#648), c'est-à-dire ceux
 * qu'aucune des empreintes vertes trouvées ne couvre ; vide quand l'ensemble est vert en entier.
 */
function vertDeLEnsemble({ id, empreinte, seuil, verts = [], references = [] }) {
  if (!empreinte) return null;
  // Une empreinte verte d'un fichier ne vaut que pour lui (#302) : jamais pour tout l'ensemble.
  const trouves = verts.filter((x) => x.fichier === undefined && x.ensemble === id && x.empreinte === empreinte && x.seuil >= seuil).sort((a, b) => b.seuil - a.seuil);
  const sauf = (trouves[0]?.sauf ?? []).filter((f) => trouves.every((x) => x.sauf?.includes(f)));
  if (trouves.length && !sauf.length) return { raison: raisonDuVert(trouves.find((x) => !x.sauf?.length) ?? trouves[0]), sauf };
  // Ni le harnais du besoin, ni les tests navigateur de non-régression, que rien ne joue avant la
  // fusion (#307) : l'empreinte de `main`, ou du premier parent, ne les dit pas verts.
  if (id !== HARNAIS.id && id !== 'navigateur') {
    const r = references.find((x) => x.empreintes?.[id] === empreinte && x.seuil >= seuil);
    if (r) return { raison: r.raison, sauf: [] };
  }
  return trouves.length ? { raison: raisonDuVert(trouves[0]), sauf } : null;
}

/**
 * Une empreinte est-elle déjà trouvée verte, pour cet ensemble, à un seuil au moins égal ?
 * `verts` : les empreintes vertes (attestation, CI) ; `references` : `[{ empreintes, seuil, raison }]`,
 * des états dont chaque empreinte compte comme verte jusqu'à `seuil` — `main`, le premier parent. Le
 * harnais du besoin n'en a pas. `aPart` : les fichiers que le moment joue à part ; un ensemble trouvé
 * vert sans un fichier qui n'en est pas se joue (#648). Rend la raison du saut, ou `null` : l'ensemble
 * se joue.
 */
export function dejaVert({ aPart = [], ...recherche }) {
  const v = vertDeLEnsemble(recherche);
  return v?.sauf.every((f) => aPart.includes(f)) ? v.raison : null;
}

// ─── Ce que joue un crochet ─────────────────────────────────────────────────────────────────────

/**
 * Pourquoi les tests navigateur de non-régression ne se jouent pas à la livraison sans demande (#264,
 * #307) : ils se jouent la nuit, sur `main` (`nuit.yml`) ; ceux de l'issue se jouent à part.
 */
export const JOUES_LA_NUIT = 'les tests navigateur de non-régression se jouent la nuit, sur main (nuit.yml)';
export const SANS_DEMANDE ='tests navigateur de non-régression joués la nuit sur main, sauf demande (pnpm livraison --navigateur)';

/**
 * Ce qu'un crochet joue ou saute. `seuil` : celui du moment (0 au pré-commit, 2 à la livraison) ;
 * `navigateur` : les tests navigateur de non-régression sont-ils demandés ? ; `harnais` : les
 * fichiers du harnais du besoin ; `issue` : les tests navigateur de l'issue, joués à part comme lui. Rend `[{ id, nom, jouer, seuil, empreinte, raison }]`, dans l'ordre
 * de `TOUS` ; le harnais du besoin se joue en entier (seuil 4).
 */
export function planifier({ empreintes: e, seuil, verts = [], references = [], navigateur = false, harnais = [], issue = [] }) {
  return TOUS.map((id) => {
    const s = id === HARNAIS.id ? 4 : seuil;
    const base = { id, nom: nomDe(id), seuil: s, empreinte: e[id] ?? null };
    if (id === HARNAIS.id && !harnais.length) return { ...base, jouer: false, raison: 'aucun harnais du besoin' };
    if (id === 'navigateur' && !navigateur) return { ...base, jouer: false, raison: SANS_DEMANDE };
    const raison = dejaVert({ id, empreinte: e[id], seuil: s, verts, references, aPart: [...harnais, ...issue] });
    return raison ? { ...base, jouer: false, raison } : { ...base, jouer: true, raison: '' };
  });
}

/**
 * Ce qu'un lancement a donné (#266, point 3) : `{ etat }`, `etat` valant `vert`, `rouge`, `sauté`
 * (des tests se sont sautés faute d'outil : `docs/gardes.md`, « Un test qui se saute faute d'outil
 * compte comme un test qui tourne », donc pas vert sur son empreinte) ou `illisible`. `sorte` :
 * `vitest` ou `node` ; `journal` : sa sortie ; `rapport` : le rapport JSON de vitest, lu ou `null` ;
 * `seuil` : celui du lancement. Sous vitest, un test sauté ne compte que s'il est de niveau au plus
 * le seuil : ceux que le seuil écarte passent pour sautés dans le rapport.
 */
export function verdictDuLancement({ code, sorte, journal = '', rapport = null, seuil }) {
  if (String(code).trim() !== '0') return { etat: 'rouge' };
  let sautes = 0;
  if (sorte === 'vitest') {
    if (!Array.isArray(rapport?.testResults)) return { etat: 'illisible' };
    for (const f of rapport.testResults) {
      for (const a of f.assertionResults ?? []) {
        if ((a.status === 'skipped' || a.status === 'pending') && niveauDesTitres([...(a.ancestorTitles ?? []), a.title]) <= seuil) sautes++;
      }
    }
  } else {
    // node --test, rapporteur TAP : « ok N - titre # SKIP raison ».
    sautes = (String(journal).match(/^\s*(?:not )?ok \d+ .*# SKIP\b/gm) ?? []).length;
  }
  return sautes ? { etat: 'sauté', sautes } : { etat: 'vert' };
}

// ─── Ce que saute la CI ─────────────────────────────────────────────────────────────────────────

/**
 * Les seuils que la CI joue au Ready, donc ceux qu'une tête verte au Ready couvre (D83). Les tests
 * navigateur de non-régression n'y sont pas : ils se jouent la nuit, sur `main` (#307) ; une tête
 * verte au Ready ne les dit donc pas verts.
 */
export const SEUILS_DU_READY = Object.freeze({ garde: 2, coeur: 2, relais: 2, hebergement: 2, interface: 2, harnais: 4 });
/**
 * Le seuil jusqu'auquel l'empreinte de `main`, ou du premier parent sur `main`, compte comme verte :
 * 2, celui que la CI joue au Ready, avant la fusion (`SEUILS_DU_READY`, D83).
 * Au tag, le seuil 3 n'est donc jamais couvert par `main`. Les tests navigateur de non-régression,
 * joués la nuit et non avant la fusion (#307), n'en profitent pas (`dejaVert`).
 */
export const SEUIL_DE_MAIN = 2;
/**
 * Le seuil de la nuit (#307, #383) : chaque nuit, une CI joue la suite entière — chaque ensemble, tests
 * navigateur compris — sur le dernier commit de `main`, au seuil 2, sauf ce qu'une nuit précédente a
 * trouvé vert sur la même empreinte (`nuit.yml`).
 */
export const SEUIL_DE_LA_NUIT = 2;

/**
 * Ce que joue la nuit (#383) : chaque ensemble de la suite, tests navigateur compris, hors harnais du
 * besoin, au seuil de la nuit, sauf celui dont l'empreinte est trouvée verte par une nuit précédente à
 * un seuil au moins égal. Aucune référence : ce que `main` couvre ne vaut pas pour la nuit. Rend
 * `[{ id, nom, dossier, jouer, seuil, empreinte, raison }]`, dans l'ordre de `ENSEMBLES`.
 */
export function planDeLaNuit({ empreintes: e, verts = [] }) {
  const plan = planifier({ empreintes: e, seuil: SEUIL_DE_LA_NUIT, verts, navigateur: true });
  return ENSEMBLES.map((x) => ({ ...plan.find((p) => p.id === x.id), dossier: x.dossier }));
}

/**
 * Les empreintes vertes qu'apporte une tête dont toute la CI a fini verte au Ready : chaque ensemble
 * au seuil que la CI y joue (`SEUILS_DU_READY`). `tete` : `{ sha, statut, empreintes }`.
 */
export function vertsDuReady(tete) {
  if (tete?.statut !== 'success' || !tete.empreintes) return [];
  return TOUS.filter((id) => tete.empreintes[id] && SEUILS_DU_READY[id] !== undefined).map((id) => ({
    ensemble: id,
    empreinte: tete.empreintes[id],
    seuil: SEUILS_DU_READY[id],
    par: `la CI au Ready (statut « ${STATUT_DU_READY} » vert)`,
    commit: tete.sha,
  }));
}

/**
 * Pour chaque ensemble couvert, sur son empreinte, le plus haut seuil couvert, sa raison, et, s'il y en a,
 * les fichiers joués à part que ce vert ne couvre pas (`sauf`, #648) ; pour
 * chaque fichier attesté vert sur son empreinte à lui (`ef`, #304), de même, avec cette empreinte.
 */
function couvertureDe({ origine, arbre, empreintes: e, fichiers: ef = {}, verts, references, harnais, ids }) {
  const ensembles = {};
  for (const id of ids) {
    for (const s of [4, 3, 2, 1, 0]) {
      const v = vertDeLEnsemble({ id, empreinte: e[id], seuil: s, verts, references });
      if (v) {
        ensembles[id] = { seuil: s, raison: v.raison, ...(v.sauf.length ? { sauf: v.sauf } : {}) };
        break;
      }
    }
  }
  // Un fichier attesté vert l'est sur son empreinte à lui (#304) : `ef`, celles de l'arbre jugé.
  const fichiers = {};
  for (const v of verts ?? []) {
    if (v.fichier === undefined || !ids.includes(v.ensemble) || !ef[v.fichier] || v.empreinte !== ef[v.fichier]) continue;
    if (fichiers[v.fichier]?.seuil >= v.seuil) continue;
    fichiers[v.fichier] = { ensemble: v.ensemble, seuil: v.seuil, empreinte: v.empreinte, raison: raisonDuVert(v) };
  }
  const empreintesLues = {};
  for (const id of ids) if (e[id]) empreintesLues[id] = e[id];
  return { version: VERSION, origine, arbre, harnais: [...(harnais ?? [])].sort(), empreintes: empreintesLues, ensembles, fichiers };
}

const referenceDe = (quoi, commit, e) => ({ empreintes: e, seuil: SEUIL_DE_MAIN, raison: `rien de ce qu'il lit n'a changé depuis ${quoi} (${court(commit)})` });

/**
 * Ce que la CI peut sauter au Ready (#266, point 4) : ce que l'attestation, une tête
 * de la branche verte au Ready ou `main` couvre. `tetes` : `[{ sha, statut, empreintes }]` ; `main` :
 * `{ commit, empreintes }` ; `harnais` : ses fichiers ; `fichiers` : les empreintes des fichiers de
 * test de la tête (`empreintesDesFichiers`), sur lesquelles valent les fichiers attestés (#304).
 */
export function couvertureAuReady({ arbre, empreintes: e, fichiers = {}, verts = [], tetes = [], main = null, harnais = [] }) {
  const references = main ? [referenceDe('main', main.commit, main.empreintes)] : [];
  return couvertureDe({ origine: 'ready', arbre, empreintes: e, fichiers, verts: [...verts, ...tetes.flatMap(vertsDuReady)], references, harnais, ids: TOUS });
}

/**
 * Sur `main`, après la fusion (point 4) : un ensemble ne se rejoue pas si son empreinte est celle
 * qu'il a sur la tête d'une PR dont toute la CI a fini verte au Ready, ou sur le premier parent du
 * commit arrivé. Le harnais du besoin ne s'y joue pas.
 */
export function couvertureApresFusion({ arbre, empreintes: e, tetes = [], parent = null }) {
  const references = parent ? [referenceDe('le premier parent', parent.commit, parent.empreintes)] : [];
  return couvertureDe({ origine: 'main', arbre, empreintes: e, verts: tetes.flatMap(vertsDuReady), references, harnais: [], ids: ENSEMBLES.map((x) => x.id) });
}

/** L'état du statut « Toute la CI sur ce commit » parmi les statuts d'un commit (API), ou `null`. */
export function etatDuStatut(statuts) {
  return (statuts ?? []).find((s) => s?.context === STATUT_DU_READY)?.state ?? null;
}

/** Options du lanceur qui prennent une valeur dans l'argument suivant. */
const AVEC_VALEUR = new Set(['--dir', '-t', '--testNamePattern', '--test-name-pattern', '--exclude', '--reporter', '--outputFile', '--config', '-c', '--root', '-r', '--project', '--test-reporter', '--test-reporter-destination', '--import']);

/**
 * Sépare les arguments d'un lancement : `options`, les options et leurs valeurs, dans l'ordre ;
 * `cibles`, les autres, telles qu'écrites.
 */
export function separerLesCibles(args) {
  const options = [];
  const cibles = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith('-')) {
      options.push(a);
      if (AVEC_VALEUR.has(a) && i + 1 < args.length) options.push(args[++i]);
      continue;
    }
    cibles.push(a);
  }
  return { options, cibles };
}

/** Les cibles d'un lancement : ses arguments qui ne sont ni des options, ni leurs valeurs. */
export function ciblesDesArguments(args) {
  return separerLesCibles(args).cibles.map((a) => a.replace(/^\.\//, '').replace(/\/+$/, ''));
}

const sousNavigateur = (c) => c === 'test/navigateur' || c.startsWith('test/navigateur/');

/**
 * Les ensembles qu'un lancement joue : `demande` = `{ dossier, navigateur, cibles }`, le paquet
 * relatif à la racine. Des cibles qui sont toutes des fichiers du harnais du besoin le désignent ;
 * dans l'interface, `--navigateur` ajoute l'ensemble du navigateur, seul si toutes les cibles sont
 * sous `test/navigateur/`. Rend `null` pour un paquet qui n'est celui d'aucun ensemble.
 */
export function ensemblesDeLaDemande(demande, harnais = []) {
  const { dossier, navigateur, cibles } = demande;
  if (cibles.length && cibles.every((c) => harnais.includes(`${dossier}/${c}`))) return [HARNAIS.id];
  const paquet = ENSEMBLES.find((e) => e.dossier === dossier && !e.navigateur);
  if (!paquet) return null;
  if (dossier !== 'apps/web' || !navigateur) return [paquet.id];
  if (cibles.length && cibles.every(sousNavigateur)) return ['navigateur'];
  return [paquet.id, 'navigateur'];
}

/** Les fichiers joués à part de cet ensemble que rien ne dit verts à ce seuil : ni le harnais du besoin, ni eux-mêmes (#648). */
function aPartSansVert(couverture, id, seuil) {
  const vertAuHarnais = (f) => couverture.harnais?.includes(f) && couverture.ensembles?.[HARNAIS.id]?.seuil >= seuil;
  return (couverture.ensembles?.[id]?.sauf ?? []).filter((f) => !vertAuHarnais(f) && !(couverture.fichiers?.[f]?.seuil >= seuil));
}

/**
 * La décision du lanceur. `couverture` : le fichier de la CI, `null` sans fichier ; `demande` :
 * `{ arbre, dossier, seuil, navigateur, cibles, nomme }`. Rend `{ couvert, raison }` : couvert, le
 * lancement se saute.
 */
export function couvre(couverture, demande) {
  if (!couverture || couverture.version !== VERSION) return { couvert: false, raison: 'aucune empreinte verte pour cet arbre : tout se joue' };
  if (couverture.arbre !== demande.arbre) {
    return { couvert: false, raison: `les empreintes visent l'arbre ${court(couverture.arbre)}, l'arbre extrait est ${court(demande.arbre)} : tout se joue` };
  }
  if (demande.nomme) return { couvert: false, raison: 'appel nommé : il se joue' };
  const ids = ensemblesDeLaDemande(demande, couverture.harnais ?? []);
  if (!ids) return { couvert: false, raison: `${demande.dossier} n'est le paquet d'aucun ensemble : tout se joue` };
  const manque = ids.filter((id) => !(couverture.ensembles?.[id]?.seuil >= demande.seuil));
  if (manque.length) return { couvert: false, raison: `${manque.map(nomDe).join(', ')} : aucune empreinte verte au seuil ${demande.seuil}, tout se joue` };
  const aPart = ids.flatMap((id) => aPartSansVert(couverture, id, demande.seuil));
  if (aPart.length) return { couvert: false, raison: `joué(s) à part, sans empreinte verte au seuil ${demande.seuil} : ${aPart.join(', ')}` };
  return { couvert: true, raison: ids.map((id) => `${nomDe(id)} : ${couverture.ensembles[id].raison}`).join(' ; ') };
}

/**
 * Ce qu'un lancement de l'outil de test hors CI saute (#302) : ce que l'attestation de la branche
 * (locale, et distante telle que le dernier crochet l'a lue) ou `main` — la base commune de la
 * branche avec `main` — couvre. `origine` : `local` pour un lancement à la main, `livraison` pour la
 * livraison, qui passe le fichier au lanceur. Mêmes entrées que `couvertureAuReady`, sans têtes ;
 * `fichiers` : les empreintes des fichiers de test de l'arbre (`empreintesDesFichiers`).
 */
export function couvertureLocale({ origine = 'local', arbre, empreintes: e, fichiers = {}, verts = [], main = null, harnais = [] }) {
  const references = main ? [referenceDe('main', main.commit, main.empreintes)] : [];
  return couvertureDe({ origine, arbre, empreintes: e, fichiers, verts, references, harnais, ids: TOUS });
}

/**
 * Ce qu'un lancement saute, fichier par fichier (#302, points 4 et 6). `couverture` : celle de la
 * CI, de la livraison ou du lancement local (`null` sans) ; `demande` : `{ dossier, seuil,
 * navigateur, cibles, nomme }` ; `fichiers` : les fichiers de test que le lancement jouerait, depuis
 * la racine ; `jouees` et `fichiersJoues` : les empreintes du contenu joué, des ensembles et des
 * fichiers (`empreintesDesFichiers`), ou `null` quand il ne se lit pas (la livraison joue alors
 * l'extraction de l'arbre qu'elle juge, et sa couverture vaut pour lui).
 *
 * Un fichier se saute s'il est vert sur la même empreinte à un seuil au moins égal : attesté vert
 * lui-même, sur l'empreinte de ce qu'il lit (#304), ou couvert avec tout son ensemble, sur celle de
 * l'ensemble (ce que D83 saute par ensemble vaut pour tous ses fichiers), sauf s'il a été joué à part de
 * lui (`sauf`, #648). Un fichier du harnais du besoin est aussi couvert par ce qui couvre le harnais ;
 * dans un lancement du harnais, seul cela, ou le fichier lui-même, le couvre. Un appel nommé ne saute rien. Rend `[{ fichier, ensemble, couvert, raison }]`.
 */
export function fichiersCouverts(couverture, demande, fichiers, jouees = null, fichiersJoues = null) {
  const harnais = couverture?.harnais ?? [];
  const lancementDuHarnais = ensemblesDeLaDemande(demande, harnais)?.[0] === HARNAIS.id;
  return fichiers.map((fichier) => {
    const ensemble = ensembleDuFichier(fichier);
    const joue = (raison) => ({ fichier, ensemble, couvert: false, raison });
    const saute = (raison) => ({ fichier, ensemble, couvert: true, raison });
    if (demande.nomme) return joue('appel nommé : il se joue');
    if (!couverture || couverture.version !== VERSION) return joue('aucune empreinte verte');
    if (!ensemble) return joue("hors de tout ensemble : il se joue");
    // Ce qui couvre tout l'ensemble vaut sur l'empreinte de l'ensemble ; ce qui couvre le fichier
    // lui-même, sur la sienne (#304).
    const memeEnsemble = !jouees || couverture.empreintes?.[ensemble] === jouees[ensemble];
    let aPart = false;
    if (memeEnsemble && harnais.includes(fichier)) {
      const h = couverture.ensembles?.[HARNAIS.id];
      const memeHarnais = !jouees || couverture.empreintes?.[HARNAIS.id] === jouees[HARNAIS.id];
      if (h?.seuil >= demande.seuil && memeHarnais) return saute(`harnais du besoin : ${h.raison}`);
    }
    if (memeEnsemble && !lancementDuHarnais) {
      const c = couverture.ensembles?.[ensemble];
      aPart = Boolean(c?.sauf?.includes(fichier));
      if (c?.seuil >= demande.seuil && !aPart) return saute(c.raison);
    }
    const f = couverture.fichiers?.[fichier];
    const memeFichier = !fichiersJoues || (f && fichiersJoues[fichier] === f.empreinte);
    if (f && memeFichier && f.ensemble === ensemble && f.seuil >= demande.seuil) return saute(f.raison);
    if (!memeEnsemble && !memeFichier) return joue(`le contenu joué n'a pas l'empreinte des empreintes vertes (${nomDe(ensemble)})`);
    return joue(`aucune empreinte verte au seuil ${demande.seuil}${aPart ? " : joué à part, son ensemble ne le couvre pas" : ''}`);
  });
}

/**
 * Ce que chaque fichier a donné dans un lancement (#302, points 1 et 2) : `Map(fichier → { etat,
 * seuil })`, `etat` valant `vert`, `rouge` ou `sauté` (un test de niveau au plus le seuil s'est
 * sauté, faute d'outil par exemple : pas vert sur son empreinte) ; `seuil` : 4 si aucun de ses tests
 * n'a été écarté par le seuil (joué en entier, niveau 4 compris), sinon celui du lancement. Rend
 * `null` si le lancement ne se lit pas : rouge sans qu'aucun fichier le soit, ou rapport absent.
 *
 * - vitest : `rapport`, son rapport JSON ; un test `todo` ne compte pas, comme dans
 *   `verdictDuLancement`.
 * - node : `lignes`, celles du rapporteur `rapport-fichiers.mjs`, qui nomme chaque fichier lancé ;
 *   `ecartes`, `Map(fichier → nombre)` des tests que le seuil n'a pas inscrits.
 */
export function fichiersDuLancement({ code, sorte, rapport = null, lignes = [], ecartes = new Map(), seuil }) {
  const r = new Map();
  if (sorte === 'vitest') {
    if (!Array.isArray(rapport?.testResults)) return null;
    for (const f of rapport.testResults) {
      let etat = f.status === 'failed' ? 'rouge' : 'vert';
      let ecarte = 0;
      for (const a of f.assertionResults ?? []) {
        const niveau = niveauDesTitres([...(a.ancestorTitles ?? []), a.title]);
        if (a.status === 'failed') etat = 'rouge';
        else if (a.status === 'skipped' || a.status === 'pending') {
          if (niveau > seuil) ecarte++;
          else if (etat !== 'rouge') etat = 'sauté';
        }
      }
      r.set(f.name, { etat, seuil: ecarte ? seuil : 4 });
    }
  } else {
    for (const l of lignes) {
      if (l.type === 'lance' && !r.has(l.fichier)) r.set(l.fichier, { etat: 'vert', seuil: ecartes.get(l.fichier) ? seuil : 4 });
    }
    for (const l of lignes) {
      const x = r.get(l.fichier);
      if (!x) continue;
      if (l.type === 'echec') x.etat = 'rouge';
      else if (l.type === 'saute' && x.etat !== 'rouge') x.etat = 'sauté';
    }
  }
  if (String(code).trim() !== '0' && ![...r.values()].some((x) => x.etat === 'rouge')) return null;
  return r;
}

/** Les lignes qui disent, dans la CI, ce que la couverture permet de sauter, ensemble par ensemble. */
export function resume(couverture) {
  if (!couverture) return ['Aucune empreinte verte pour cet arbre : la CI joue tout ce que D83 prévoit.'];
  const lignes = [];
  const ids = couverture.origine === 'main' ? ENSEMBLES.map((e) => e.id) : TOUS;
  for (const id of ids) {
    const c = couverture.ensembles?.[id];
    // Les fichiers attestés verts un à un (#302) : le lanceur les saute, et dit lesquels.
    const attestes = Object.entries(couverture.fichiers ?? {}).filter(([f, x]) => x.ensemble === id || (id === HARNAIS.id && couverture.harnais?.includes(f)));
    const seuils = [...new Set(attestes.map(([, x]) => x.seuil))].sort();
    const fichiers = attestes.length ? ` ; ${attestes.length} fichier(s) attesté(s) vert(s) sur son empreinte, au seuil ${seuils.join(' ou ')}, que le lanceur saute en les nommant` : '';
    if (id === HARNAIS.id && !couverture.harnais?.length) lignes.push(`- ${nomDe(id)} : aucun.`);
    // La CI au Ready et sur `main` ne joue pas la non-régression dans le navigateur (#307).
    else if (id === 'navigateur' && couverture.origine === 'main') lignes.push(`- ${nomDe(id)} : non joué — ${JOUES_LA_NUIT}.`);
    else if (id === 'navigateur' && couverture.origine === 'ready') {
      lignes.push(`- ${nomDe(id)} : non-régression non jouée — ${JOUES_LA_NUIT} ; les tests navigateur de l'issue se jouent en entier${fichiers}.`);
    } else if (c) {
      // Un fichier joué à part et pas trouvé vert se joue : son ensemble ne le couvre pas (#648).
      const aPart = aPartSansVert(couverture, id, c.seuil);
      lignes.push(`- ${nomDe(id)} : sauté jusqu'au seuil ${c.seuil} — ${c.raison}${aPart.length ? ` ; se joue(nt), sans empreinte verte à ce seuil : ${aPart.join(', ')}` : ''}${fichiers}.`);
    }
    else lignes.push(`- ${nomDe(id)} : se joue — aucune empreinte verte${attestes.length ? " pour tout l'ensemble" : ''}${fichiers}.`);
  }
  return lignes;
}
