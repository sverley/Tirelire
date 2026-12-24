/**
 * Un fichier de test a-t-il un test à jouer à ce seuil ? (#267, D83) Le lanceur ne lance pas celui
 * dont tous les tests, lus dans le fichier sans l'exécuter, sont au-dessus du seuil.
 *
 * Tout ce qui ne se lit pas avec certitude fait lancer le fichier, et `doute` dit quoi : un titre
 * calculé, assemblé ou sans marque, un exécuteur renommé ou passé en valeur, un test qu'un module
 * importé peut inscrire. Le découpage du texte en appels (`appelsDeTests`) ne suffit pas non plus : une
 * marque au plus au seuil, écrite n'importe où dans le fichier, commentaire compris, le fait lancer.
 * Lancer un fichier pour rien ne coûte que du temps ; ne pas lancer un test à jouer le tairait.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { appelsDeTests, masquer } from './gardes.mjs';
import { niveauDesTitres, niveauDuTitre } from './niveaux.mjs';

const EXECUTEUR = /^(?:vitest|node:test)$/;
const NOMME_L_EXECUTEUR = /['"`](?:vitest|node:test)['"`]/;
/** Ce qui inscrit un test ou une suite, et que `appelsDeTests` lit. */
const INSCRIT = /^(?:describe|suite|it|test)$/;
/** Ce qui s'importe d'un exécuteur sans pouvoir inscrire de test. */
const N_INSCRIT_RIEN = /^(?:type\s.+|expect|vi|assert|mock|before|after|beforeAll|afterAll|beforeEach|afterEach)$/;

/** Le module nommé par la chaîne qui s'ouvre en `debut` est-il importé, et comment ? */
function clauseDImport(masque, debut) {
  const avant = masque.slice(Math.max(0, debut - 2000), debut);
  const m = avant.match(/\b(?:import|export)\b\s*([^;'"`()]*?)\s*\bfrom\s*$/);
  if (m) return { clause: m[1] };
  return /\b(?:from|import|require)\s*\(?\s*$/.test(avant) ? { clause: null } : null;
}

/** Les noms que ce texte importe d'un exécuteur ; `null` si l'un de ces imports ne se lit pas. */
function nomsDeLExecuteur({ masque, chaines }) {
  const noms = [];
  for (const [debut, { valeur }] of chaines) {
    if (!EXECUTEUR.test(valeur ?? '')) continue;
    const i = clauseDImport(masque, debut);
    if (!i) continue;
    if (/^type\b/.test(i.clause ?? '')) continue;
    const m = i.clause?.match(/^(?:([A-Za-z_$][\w$]*)\s*,?\s*)?(?:\{([^}]*)\})?$/);
    if (!m) return null;
    if (m[1]) noms.push(m[1]);
    noms.push(...(m[2] ?? '').split(',').map((n) => n.trim()).filter(Boolean));
  }
  return noms;
}

const lireTexte = (f) => {
  try {
    return readFileSync(f, 'utf8');
  } catch {
    return null;
  }
};

/** Les modules relatifs que ce texte importe : `{ ecrit, chemin }`, `chemin` à `null` s'il est introuvable. */
function modulesImportes(source, chemin) {
  const r = [];
  for (const m of source.matchAll(/\b(?:from|import|require)\s*\(?\s*(['"`])(\.{1,2}\/[^'"`\n]+)\1/g)) {
    const cible = resolve(dirname(chemin), m[2].replace(/\?.*$/, ''));
    const trouve = [cible, cible.replace(/\.([mc]?)js$/, '.$1ts'), `${cible}.ts`, `${cible}.mjs`, `${cible}.js`, `${cible}/index.ts`].find((f) => existsSync(f));
    r.push({ ecrit: m[2], chemin: trouve ?? null, debut: m.index + m[0].length - m[2].length - 2 });
  }
  // Un import introuvable n'en est un que hors des chaînes et des commentaires.
  if (r.some((x) => x.chemin === null)) {
    const { chaines } = masquer(source);
    return r.filter((x) => x.chemin !== null || chaines.has(x.debut));
  }
  return r;
}

/** Ce que chaque module importé dit de lui-même, lu une fois par lancement : ce qui en fait douter, et ses imports. */
const modules = new Map();
function lireLeModule(chemin) {
  if (!modules.has(chemin)) {
    let doute = false;
    let importes = [];
    if (/\.[mc]?[jt]sx?$/.test(chemin)) {
      const source = lireTexte(chemin);
      if (source === null) doute = true;
      else {
        const noms = NOMME_L_EXECUTEUR.test(source) ? nomsDeLExecuteur(masquer(source)) : [];
        doute = !noms || noms.some((n) => !N_INSCRIT_RIEN.test(n));
        importes = modulesImportes(source, chemin);
      }
    }
    modules.set(chemin, { doute, importes });
  }
  return modules.get(chemin);
}

/** Le module, importé de proche en proche, qui pourrait inscrire un test ; `null` sans. */
function moduleQuiInscrit(source, chemin) {
  const vus = new Set([resolve(chemin)]);
  const aVoir = modulesImportes(source, chemin);
  while (aVoir.length) {
    const m = aVoir.pop();
    if (m.chemin === null) return m.ecrit;
    if (vus.has(m.chemin)) continue;
    vus.add(m.chemin);
    const lu = lireLeModule(m.chemin);
    if (lu.doute) return m.ecrit;
    aVoir.push(...lu.importes);
  }
  return null;
}

/** Chaque parenthèse, crochet et accolade du texte masqué se referme-t-il ? Sinon, le découpage s'est trompé. */
function seReferme(masque) {
  const pile = [];
  for (const c of masque) {
    if ('([{'.includes(c)) pile.push(c);
    else if (')]}'.includes(c) && pile.pop() !== '([{'[')]}'.indexOf(c)]) return false;
  }
  return !pile.length;
}

/**
 * Lit un fichier de test : `{ tests, doute }`. `doute` à `null` : le fichier n'a rien à jouer au seuil,
 * et `tests` compte ses tests tels qu'ils sont écrits. Sinon il se lance, et `doute` dit pourquoi.
 */
export function lireAuSeuil(chemin, seuil) {
  const lance = (doute) => ({ tests: 0, doute });
  const source = lireTexte(chemin);
  if (source === null) return lance('le fichier ne se lit pas');
  for (const [, n] of source.matchAll(/\[niveau (.)/g)) {
    if (/[0-4]/.test(n) ? Number(n) <= seuil : /[$'"`]/.test(n)) return lance('une marque au plus au seuil, ou calculée, écrite dans le fichier');
  }
  const lu = masquer(source);
  const { masque, chaines } = lu;
  if (!seReferme(masque)) return lance('le texte ne se découpe pas');

  const noms = nomsDeLExecuteur(lu);
  if (!noms) return lance("un import de l'exécuteur ne se lit pas");
  const inconnu = noms.find((n) => !INSCRIT.test(n) && !N_INSCRIT_RIEN.test(n));
  if (inconnu) return lance(`« ${inconnu} », importé de l'exécuteur`);
  const inscrivent = noms.filter((n) => INSCRIT.test(n));
  if (!inscrivent.length) return lance("aucun import de l'exécuteur");

  const appels = appelsDeTests(source);
  const debuts = new Set(appels.map((a) => a.debut));
  // Un nom qui inscrit ne sert qu'à appeler : passé en valeur ou renommé, il inscrirait sans être lu.
  const code = masque.replace(/\bimport\b[^;()]*?\bfrom\b/g, (t) => ' '.repeat(t.length));
  for (const m of code.matchAll(new RegExp(`(?<![\\w$.])(?:${inscrivent.join('|')})(?![\\w$])`, 'g'))) {
    if (debuts.has(m.index)) continue;
    // La clé d'un objet (`{ test: 1 }`) n'est pas ce nom.
    if (/^\s*:/.test(code.slice(m.index + m[0].length)) && /[{,]\s*$/.test(code.slice(0, m.index))) continue;
    return lance(`« ${m[0]} » hors d'un appel`);
  }

  for (const a of appels) {
    const appele = masque.slice(a.debut, a.ouvrante);
    if (/\.\s*(?:only|extend)\b/.test(appele)) return lance('un appel « only » ou « extend »');
    const debut = a.ouvrante + 1 + masque.slice(a.ouvrante + 1).match(/^\s*/)[0].length;
    const chaine = chaines.get(debut);
    if (!chaine) return lance('un titre calculé');
    if (!/^\s*[,)]/.test(masque.slice(chaine.fin + 1))) return lance('un titre assemblé');
    a.ecrit = source.slice(debut + 1, chaine.fin);
    // Un caractère échappé hors de l'ASCII (`\u202f`) ne peut pas écrire une marque.
    if (/\\(?!['"`\\]|u(?!00[0-7])[0-9a-f]{4})/i.test(a.ecrit)) return lance('un titre échappé');
    // La dernière marque l'emporte : ce qui se calcule après elle pourrait en porter une autre.
    const calcule = source[debut] === '`' ? a.ecrit.lastIndexOf('${') : -1;
    const repete = /\.\s*(?:each|for)\b/.test(appele) ? Math.max(a.ecrit.lastIndexOf('%'), a.ecrit.lastIndexOf('$')) : -1;
    if (Math.max(calcule, repete) > a.ecrit.lastIndexOf('[niveau ')) return lance('un titre en partie calculé');
  }
  const tests = appels.filter((a) => !a.suite);
  if (!tests.length) return lance('aucun test écrit');
  for (const t of tests) {
    const titres = [...t.englobantes, t].map((a) => a.ecrit);
    if (titres.every((x) => niveauDuTitre(x) === null)) return lance('un test sans marque');
    if (niveauDesTitres(titres) <= seuil) return lance('un test au seuil');
  }
  const ailleurs = moduleQuiInscrit(source, chemin);
  if (ailleurs) return lance(`${ailleurs}, importé, peut inscrire un test, ou ne se lit pas`);
  return { tests: tests.length, doute: null };
}
