/**
 * Les failles publiées des dépendances livrées (#914). Chaque nuit, `nuit.yml` confronte ce que le
 * dépôt livre aux avis publics du registre npm (`pnpm audit`). Un avis de gravité haute ou critique
 * ouvre une issue qui le nomme, ou complète, d'un commentaire, celle encore ouverte : elle ne redit
 * pas un avis qu'elle nomme déjà. Rien n'en dépend, ni une PR, ni une fusion, ni la nuit des tests.
 * Un registre injoignable se dit dans le journal, sans issue.
 *
 *   node avis.mjs
 *
 * Lit `GH_TOKEN`, `GH_REPO` (propriétaire/dépôt) et `EXECUTION` (l'adresse de l'exécution).
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const TITRE = 'Faille connue dans une dépendance livrée';
/** La marque de l'issue, dans son corps : elle la retrouve sans étiquette. */
export const MARQUE = '<!-- avis : dépendances livrées -->';

/**
 * Livrées sans être dans les `dependencies` : ce que la construction de l'application met dans le site
 * et dans son service worker. `workbox-build`, qui le fabrique, reste au poste.
 */
export const CONSTRUITES = /^(?:svelte|clsx|esm-env|workbox-(?!build$).+)$/;

const GRAVITES = { high: 'haute', critical: 'critique' };

/**
 * Les avis graves de ce qui se livre. `production` et `developpement` : les rapports JSON de
 * `pnpm audit`, `--prod` et `--dev`. Rend des `{ id, gravite, module, versions, titre, corrige, adresse }`, triés.
 */
export function avisLivres(production, developpement) {
  const de = (rapport) => Object.values(rapport.advisories ?? {}).filter((a) => a.severity in GRAVITES);
  const trouves = new Map();
  for (const a of [...de(production), ...de(developpement).filter((x) => CONSTRUITES.test(x.module_name))]) {
    const cle = `${a.github_advisory_id} ${a.module_name} ${a.vulnerable_versions}`;
    trouves.set(cle, {
      id: a.github_advisory_id,
      gravite: GRAVITES[a.severity],
      module: a.module_name,
      versions: [...new Set(a.findings.map((f) => f.version))].sort(),
      titre: a.title,
      // Le registre dit « <0.0.0 » quand il ne connaît aucune version corrigée.
      corrige: a.patched_versions && a.patched_versions !== '<0.0.0' ? a.patched_versions : null,
      adresse: a.url,
    });
  }
  return [...trouves.values()].sort((a, b) => a.module.localeCompare(b.module) || String(a.id).localeCompare(String(b.id)));
}

/** Un avis, sur une ligne. Le texte du registre vient d'ailleurs : entre accents graves, il ne mentionne ni ne lie rien. */
const ligne = (a) => {
  const cite = (t) => `\`${String(t).replace(/[`\s]+/g, ' ').trim()}\``;
  return `- ${cite(`${a.module} ${a.versions.join(', ')}`)} · gravité ${a.gravite} · ${cite(a.titre)} · ${a.corrige ? `corrigé par ${cite(a.corrige)}` : 'aucune version corrigée au registre npm'} · ${a.id} : ${a.adresse}`;
};

/**
 * Ce qu'il y a à dire. `issue` : celle encore ouverte, ou `null` ; `textes` : son corps et ses
 * commentaires. Rend `{ action: 'creer' | 'commenter' | 'rien', titre?, corps? }`.
 */
export function suiteDesAvis({ avis, issue = null, textes = [], execution }) {
  const nouveaux = issue ? avis.filter((a) => !textes.some((t) => String(t ?? '').includes(a.id))) : avis;
  if (!nouveaux.length) return { action: 'rien' };
  const corps = [
    'Avis publics de gravité haute ou critique sur des dépendances livrées, au dernier commit de `main` :',
    '',
    ...nouveaux.map(ligne),
    '',
    `Exécution : ${execution}`,
    '',
    'Aucune PR ni aucune fusion n’en dépend (#914). Tant que cette issue reste ouverte, un avis nouveau s’y ajoute en commentaire.',
  ].join('\n');
  return issue ? { action: 'commenter', corps } : { action: 'creer', titre: TITRE, corps: `${MARQUE}\n${corps}` };
}

/** L'issue encore ouverte parmi des issues de l'API, ou `null` : la plus ancienne. */
export function issueDesAvis(issues) {
  return issues.filter((i) => !i.pull_request && i.title === TITRE && String(i.body ?? '').includes(MARQUE)).sort((a, b) => a.number - b.number)[0] ?? null;
}

/**
 * Le rapport d'un `pnpm audit --json`, à partir de sa sortie : `{ rapport }`, ou `{ injoignable }`, la
 * raison, quand le registre n'a pas répondu. Tout le reste — aucun fichier de versions, une sortie qui
 * ne se lit pas — est une panne de l'outil, et se lève.
 */
export function lireAudit(sortie) {
  let lu;
  try {
    lu = JSON.parse(sortie);
  } catch {
    throw new Error(`\`pnpm audit\` n'a pas rendu de rapport lisible : ${String(sortie).slice(0, 500)}`);
  }
  if (lu.advisories) return { rapport: lu };
  if (!lu.error || /LOCKFILE/.test(lu.error.code)) throw new Error(`\`pnpm audit\` a échoué : ${lu.error?.message ?? 'rapport sans avis ni erreur'}`);
  return { injoignable: `${lu.error.code} : ${lu.error.message}` };
}

async function confronter() {
  const { GH_TOKEN: jeton, GH_REPO: depot, EXECUTION: execution } = process.env;
  if (!jeton || !depot) throw new Error('usage : GH_TOKEN=… GH_REPO=propriétaire/dépôt EXECUTION=adresse node avis.mjs');
  const rapports = [];
  for (const portee of ['--prod', '--dev']) {
    const { stdout, stderr } = spawnSync('pnpm', ['audit', portee, '--json'], { encoding: 'utf8', maxBuffer: 2 ** 28 });
    const lu = lireAudit(stdout || stderr);
    if (lu.injoignable) {
      console.log(`::warning::Registre des avis injoignable, rien n'est confronté cette nuit : ${lu.injoignable}`);
      return;
    }
    rapports.push(lu.rapport);
  }
  const avis = avisLivres(...rapports);
  console.log(avis.length ? avis.map(ligne).join('\n') : 'Aucun avis de gravité haute ou critique sur une dépendance livrée.');
  if (!avis.length) return;

  const api = async (chemin, envoi) => {
    const r = await fetch(`${process.env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${depot}/${chemin}`, {
      method: envoi ? 'POST' : 'GET',
      body: envoi && JSON.stringify(envoi),
      headers: { authorization: `Bearer ${jeton}`, accept: 'application/vnd.github+json', 'content-type': 'application/json' },
    });
    if (!r.ok) throw new Error(`${chemin} : ${r.status} ${await r.text()}`);
    return r.json();
  };
  const tout = async (chemin) => {
    const liste = [];
    for (let page = 1; ; page++) {
      const lot = await api(`${chemin}per_page=100&page=${page}`);
      liste.push(...lot);
      if (lot.length < 100) return liste;
    }
  };
  const issue = issueDesAvis(await tout('issues?state=open&'));
  const textes = issue ? [issue.body, ...(await tout(`issues/${issue.number}/comments?`)).map((c) => c.body)] : [];
  const suite = suiteDesAvis({ avis, issue, textes, execution });
  if (suite.action === 'creer') console.log(`Issue #${(await api('issues', { title: suite.titre, body: suite.corps })).number} ouverte.`);
  else if (suite.action === 'commenter') {
    await api(`issues/${issue.number}/comments`, { body: suite.corps });
    console.log(`Issue #${issue.number} complétée.`);
  } else console.log(`L'issue #${issue.number} nomme déjà ces avis.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await confronter();
