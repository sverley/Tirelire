/**
 * Les failles publiées des dépendances livrées (#914). Chaque nuit, `nuit.yml` confronte ce que le
 * dépôt livre aux avis publics du registre npm (`pnpm audit`). Un avis de gravité haute ou critique
 * ouvre une issue qui le nomme, ou complète, d'un commentaire, celle encore ouverte : elle ne redit
 * pas un avis qu'elle nomme déjà. Rien n'en dépend, ni une PR, ni une fusion, ni la nuit des tests.
 * Un registre injoignable se dit dans le journal, sans issue ; un registre qui refuse la demande pour de
 * bon, comme toute panne de l'outil, fait échouer le job.
 *
 *   node avis.mjs
 *
 * Lit `GH_TOKEN`, `GH_REPO` (propriétaire/dépôt) et `EXECUTION` (l'adresse de l'exécution).
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = fileURLToPath(new URL('../../', import.meta.url));

export const TITRE = 'Faille connue dans une dépendance livrée';
/** La marque de l'issue, dans son corps : elle la retrouve sans étiquette. */
export const MARQUE = '<!-- avis : dépendances livrées -->';

/**
 * Livrées sans être dans les `dependencies` : ce que la construction de l'application met dans le site
 * et dans son service worker. `workbox-build`, qui le fabrique, reste au poste.
 */
export const CONSTRUITES = /^(?:svelte|clsx|esm-env|workbox-(?!build$).+)$/;

/**
 * Les dépendances republiées sous un autre nom, et leur nom d'origine : c'est lui que nomment les avis
 * publics. Y ajouter toute autre dépendance de ce genre.
 */
export const REPUBLIEES = { '@e965/xlsx': 'xlsx' };

/** Le compte dont les workflows signent ce qu'ils écrivent. Personne d'autre ne peut le porter. */
export const AUTOMATE = 'github-actions[bot]';

const GRAVITES = { high: 'haute', critical: 'critique' };

/**
 * Les avis graves de ce qui se livre. `production` et `developpement` : les rapports JSON de
 * `pnpm audit`, `--prod` et `--dev`. `origines` : pour chaque dépendance republiée, `{ paquet, rapport }`,
 * le rapport obtenu sous son nom d'origine ; l'avis se rend sous le nom livré, et `origine` dit l'autre.
 * Rend des `{ id, gravite, module, versions, titre, corrige, adresse, origine? }`, triés.
 */
export function avisLivres(production, developpement, origines = []) {
  const de = (rapport) => Object.values(rapport.advisories ?? {}).filter((a) => a.severity in GRAVITES);
  const trouves = new Map();
  const republies = origines.flatMap(({ paquet, rapport }) =>
    de(rapport).filter((a) => a.module_name === REPUBLIEES[paquet]).map((a) => ({ ...a, module_name: paquet, origine: a.module_name })),
  );
  for (const a of [...de(production), ...de(developpement).filter((x) => CONSTRUITES.test(x.module_name)), ...republies]) {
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
      ...(a.origine && { origine: a.origine }),
    });
  }
  return [...trouves.values()].sort((a, b) => a.module.localeCompare(b.module) || String(a.id).localeCompare(String(b.id)));
}

/** Les dépendances republiées que nomme un `pnpm-lock.yaml` : `[{ paquet, origine, version }]`. */
export function republieesDe(verrou) {
  const trouvees = new Map();
  for (const [, paquet, version] of verrou.matchAll(/^ {2}'?((?:@[^@/\s]+\/)?[^@/\s']+)@([^\s'():]+)(?:\([^\s']*\))?'?:/gm)) {
    if (Object.hasOwn(REPUBLIEES, paquet)) trouvees.set(`${paquet} ${version}`, { paquet, origine: REPUBLIEES[paquet], version });
  }
  return [...trouvees.values()];
}

/** Un avis, sur une ligne. Le texte du registre vient d'ailleurs : entre accents graves, il ne mentionne ni ne lie rien. */
const ligne = (a) => {
  const cite = (t) => `\`${String(t).replace(/[`\s]+/g, ' ').trim()}\``;
  return `- ${cite(`${a.module} ${a.versions.join(', ')}`)}${a.origine ? ` (republication de ${cite(a.origine)})` : ''} · gravité ${a.gravite} · ${cite(a.titre)} · ${a.corrige ? `corrigé par ${cite(a.corrige)}` : 'aucune version corrigée au registre npm'} · ${a.id} : ${a.adresse}`;
};

/**
 * Ce qu'il y a à dire. `issue` : celle encore ouverte, ou `null` ; `textes` : ce que l'automate y a déjà
 * écrit (`textesDeLAutomate`). Rend `{ action: 'creer' | 'commenter' | 'rien', titre?, corps? }`.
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

/** Ce que l'automate a écrit lui-même : le dépôt est public, et n'importe qui peut ouvrir une issue ou commenter. */
const deLAutomate = (ecrit) => ecrit.user?.login === AUTOMATE;

/** Les textes, parmi une issue et ses commentaires, qui disent quels avis sont déjà nommés. */
export const textesDeLAutomate = (issue, commentaires) => [issue, ...commentaires].filter(deLAutomate).map((e) => e.body);

/** L'issue de l'automate encore ouverte parmi des issues de l'API, ou `null` : la plus ancienne. */
export function issueDesAvis(issues) {
  return issues.filter((i) => deLAutomate(i) && !i.pull_request && i.title === TITRE && String(i.body ?? '').includes(MARQUE)).sort((a, b) => a.number - b.number)[0] ?? null;
}

/**
 * Le rapport d'un `pnpm audit --json`, à partir de sa sortie : `{ rapport }`, ou `{ injoignable }`, la
 * raison, quand le registre n'a pas répondu, ou pas pour l'instant (5xx, 408, 425, 429). Tout le reste
 * est une panne de l'outil, et se lève : aucun fichier de versions, une sortie qui ne se lit pas, un
 * registre qui refuse la demande pour de bon (404, 410 et les autres 4xx), car plus rien ne serait
 * confronté, chaque nuit, sans que personne le voie.
 */
export function lireAudit(sortie) {
  let lu;
  try {
    lu = JSON.parse(sortie);
  } catch {
    throw new Error(`\`pnpm audit\` n'a pas rendu de rapport lisible : ${String(sortie).slice(0, 500)}`);
  }
  if (lu.advisories) return { rapport: lu };
  const refus = /responded with (\d{3})/.exec(lu.error?.message)?.[1];
  const pourDeBon = /ENDPOINT_NOT_EXISTS/.test(lu.error?.code) || (/^4/.test(refus) && !['408', '425', '429'].includes(refus));
  if (!lu.error || pourDeBon || /LOCKFILE/.test(lu.error.code)) throw new Error(`\`pnpm audit\` a échoué : ${lu.error?.message ?? 'rapport sans avis ni erreur'}`);
  return { injoignable: `${lu.error.code} : ${lu.error.message}` };
}

/** `pnpm audit` d'un dossier, `portee` valant `--prod` ou `--dev` : ce que `lireAudit` en rend. */
function auditer(portee, dossier) {
  const { stdout, stderr } = spawnSync('pnpm', ['audit', portee, '--json'], { cwd: dossier, encoding: 'utf8', maxBuffer: 2 ** 28 });
  return lireAudit(stdout || stderr);
}

/** L'audit d'un seul paquet, à une version donnée, sans l'installer : un projet jetable qui ne dépend que de lui. */
function auditerSeul(nom, version) {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-avis-'));
  try {
    writeFileSync(join(dossier, 'package.json'), JSON.stringify({ name: 'origine', version: '0.0.0', private: true, dependencies: { [nom]: version } }));
    // Du JSON est du YAML. L'empreinte n'est pas lue : rien ne s'installe.
    writeFileSync(join(dossier, 'pnpm-lock.yaml'), JSON.stringify({
      lockfileVersion: '9.0',
      importers: { '.': { dependencies: { [nom]: { specifier: version, version } } } },
      packages: { [`${nom}@${version}`]: { resolution: { integrity: 'sha512-AAAA' } } },
      snapshots: { [`${nom}@${version}`]: {} },
    }));
    return auditer('--prod', dossier);
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

async function confronter() {
  const { GH_TOKEN: jeton, GH_REPO: depot, EXECUTION: execution } = process.env;
  if (!jeton || !depot) throw new Error('usage : GH_TOKEN=… GH_REPO=propriétaire/dépôt EXECUTION=adresse node avis.mjs');
  const republiees = republieesDe(readFileSync(join(RACINE, 'pnpm-lock.yaml'), 'utf8'));
  const rapports = [];
  for (const lire of [() => auditer('--prod', RACINE), () => auditer('--dev', RACINE), ...republiees.map((r) => () => auditerSeul(r.origine, r.version))]) {
    const lu = lire();
    if (lu.injoignable) {
      console.log(`::warning::Registre des avis injoignable, rien n'est confronté cette nuit : ${lu.injoignable}`);
      return;
    }
    rapports.push(lu.rapport);
  }
  const [production, developpement, ...origines] = rapports;
  const avis = avisLivres(production, developpement, origines.map((rapport, i) => ({ paquet: republiees[i].paquet, rapport })));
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
  const textes = issue ? textesDeLAutomate(issue, await tout(`issues/${issue.number}/comments?`)) : [];
  const suite = suiteDesAvis({ avis, issue, textes, execution });
  if (suite.action === 'creer') console.log(`Issue #${(await api('issues', { title: suite.titre, body: suite.corps })).number} ouverte.`);
  else if (suite.action === 'commenter') {
    await api(`issues/${issue.number}/comments`, { body: suite.corps });
    console.log(`Issue #${issue.number} complétée.`);
  } else console.log(`L'issue #${issue.number} nomme déjà ces avis.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await confronter();
