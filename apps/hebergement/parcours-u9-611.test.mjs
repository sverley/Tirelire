// Le parcours d'U9 (#611, points 6 à 14) : un LLM fait les comptes d'une base vide par la seule ligne de commande de
// l'archive livrée, sans LLM. L'exemple, inventé (D84), est dans `apps/ligne-de-commande/exemple-u9/` ; les montants
// attendus sont calculés à la main, jamais repris du moteur. Ici, parce que cet ensemble de tests lit tout le dépôt.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { COEUR, NOM, RACINE, assembler, lancer } from './ligne-de-commande-612-outils.mjs';

const EXEMPLE = path.join(RACINE, 'apps/ligne-de-commande/exemple-u9');
const RELEVES = ['releve-janvier.csv', 'releve-fevrier.csv'];
let tmp, programme;

before(() => {
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'parcours-u9-')));
  assembler(path.join(tmp, 'construite'), {});
  const z = spawnSync('unzip', ['-q', path.join(tmp, 'construite', `${NOM}.zip`), '-d', path.join(tmp, 'ouverte')], { encoding: 'utf8' });
  assert.equal(z.status, 0, z.stderr);
  programme = path.join(tmp, 'ouverte', NOM, 'tirelire.mjs');
});
after(() => rmSync(tmp, { recursive: true, force: true }));

/** L'archive, lancée par `node` seul et sans réseau, depuis le dossier des données. */
const archive = (donnees) => (args) => lancer(args, { cwd: donnees, programme });
const octets = (f) => (existsSync(f) ? readFileSync(f) : null);
/** À l'octet près ; sans le diff de deux fichiers entiers qu'`assert.deepEqual` composerait à l'échec. */
const memesOctets = (a, b, dit) => assert.ok(a === null || b === null ? a === b : a.equals(b), dit);

/** Ce qu'une proposition ou une validation montre : ses lignes, sans l'horloge que chacune tire. */
const lignes = (r) => r.changes.map(({ hlc, ...c }) => c);

/**
 * Le parcours, sur la ligne de commande `cli`, dans un dossier neuf. Rend ce que les lectures ont rendu aux deux dates,
 * et le fichier.
 */
async function parcours(cli) {
  const donnees = mkdtempSync(path.join(tmp, 'donnees-'));
  const fichier = path.join(donnees, 'u9.sqlite');
  for (const r of RELEVES) copyFileSync(path.join(EXEMPLE, r), path.join(donnees, r));
  const lancer_ = cli(donnees);
  const lire = (...args) => {
    const r = lancer_(args);
    assert.equal(r.code, 0, `${args.join(' ')} : ${r.erreur}`);
    return JSON.parse(r.sortie);
  };
  /** Propose, montre que rien n'a bougé, puis valide ce qui a été montré. */
  const ecrire = (commande, ...args) => {
    const avant = octets(fichier);
    const proposition = lire(commande, 'u9.sqlite', ...args);
    assert.equal(proposition.written, false, `${commande} : la proposition se dit écrite`);
    memesOctets(octets(fichier), avant, `${commande} : la proposition a changé le fichier`);
    const valide = lire(commande, 'u9.sqlite', ...args, '--valider', proposition.proposal);
    assert.equal(valide.written, true, commande);
    assert.deepEqual(lignes(valide), lignes(proposition), `${commande} : la validation n’écrit pas ce qui a été montré`);
    return proposition;
  };

  // Le budget, déclaré le 1er janvier, sur un fichier qui n'existe pas encore.
  const le1 = ['--date', '2026-01-01'];
  assert.ok(!existsSync(fichier));
  ecrire('remplacer-donnees', '--par-rien');
  const principal = lire('comptes', 'u9.sqlite', ...le1).accounts.find((a) => a.main).accountId;
  ecrire('corriger-compte', ...le1, '--compte', principal, '--nom', 'Compte courant', '--solde', '200000');
  ecrire('ajouter-compte', ...le1, '--nom', 'Livret', '--genre', 'epargne', '--solde', '0');
  const livret = lire('comptes', 'u9.sqlite', ...le1).accounts.find((a) => a.name === 'Livret').accountId;
  ecrire('ajouter-flux', ...le1, '--genre', 'income', '--nom', 'Salaire', '--montant', '200000', '--jour', '2', '--variable', 'oui', '--motif', 'SALAIRE');
  ecrire('ajouter-flux', ...le1, '--genre', 'fixedCharge', '--nom', 'Loyer', '--montant', '70000', '--jour', '5', '--motif', 'LOYER');
  ecrire('ajouter-tirelire', ...le1, '--genre', 'budget', '--nom', 'Courses', '--montant', '30000', '--garder', 'oui');
  ecrire('ajouter-tirelire', ...le1, '--genre', 'echeance', '--nom', 'Assurance', '--montant', '24000', '--tous-les-mois', '12', '--echeance', '2026-12-10', '--prelevement', 'oui', '--compte', principal);
  ecrire('ajouter-tirelire', ...le1, '--genre', 'objectif', '--nom', 'Vacances', '--mensualite', '10000', '--cible', '120000');
  const tirelires = Object.fromEntries(lire('soldes', 'u9.sqlite', ...le1).tirelires.map((t) => [t.tirelireName, t.tirelireId]));
  for (const [nom, compte] of [['Courses', principal], ['Assurance', livret], ['Vacances', livret]])
    ecrire('panneau-tirelire', ...le1, '--tirelire', tirelires[nom], '--placement', JSON.stringify([{ accountId: compte, kind: 'variable' }]));

  // Le plan : ce qui se propose pour le livret, puis l'ordre enregistré.
  const propose = lire('plan', 'u9.sqlite', ...le1);
  const propositions = propose.cards.filter((c) => c.proposal);
  assert.equal(propositions.length, 1);
  assert.equal(propositions[0].accountId, livret);
  assert.equal(propositions[0].proposal.amount, 12000);
  assert.deepEqual(propositions[0].proposal.allocation.lines.map((l) => [l.tirelireName, l.amount]), [['Assurance', 2000], ['Vacances', 10000]]);
  const { totals } = propose.plan;
  assert.deepEqual([totals.incomes, totals.fixedCharges, totals.requested, totals.margin], [200000, 70000, 42000, 88000]);
  assert.deepEqual(propose.warningsShown, []);
  assert.deepEqual(propose.shortfalls, []);
  const dotations = Object.fromEntries(lire('bilan', 'u9.sqlite', ...le1, '--periodes', '1').budget.periods[0].needs.map((n) => [n.tirelireName, n.requested]));
  assert.deepEqual(dotations, { Courses: 30000, Assurance: 2000, Vacances: 10000 });
  ecrire('enregistrer-ordre', ...le1, '--compte', livret);
  const libelle = lire('plan', 'u9.sqlite', ...le1).cards.find((c) => c.accountId === livret).recordedOrders[0].instruction.label;
  assert.equal(libelle, 'TIRELIRE LIVRET');
  for (const r of RELEVES) assert.ok(readFileSync(path.join(donnees, r), 'utf8').includes(libelle), `${r} ne porte pas le libellé de l’ordre`);

  /** Importe un relevé ; le salaire proposé est accepté par l'utilisateur. */
  const importer = (releve, date) => {
    const p = ecrire('importer', '--releve', releve, '--compte-cible', principal);
    const flux = p.report.autoMatchedList.map((m) => m.flowName).sort();
    assert.deepEqual(flux, ['Loyer', 'Virement Livret']);
    assert.deepEqual(p.report.proposals.map((x) => x.flowName), ['Salaire']);
    const [salaire] = p.report.proposals;
    ecrire('accepter-reprise', '--date', date, '--operation', salaire.operationId, '--flux', salaire.flowId);
    return p;
  };
  const lecture = (date) => ({
    soldes: lire('soldes', 'u9.sqlite', '--date', date),
    plan: lire('plan', 'u9.sqlite', '--date', date),
    bilan: lire('bilan', 'u9.sqlite', '--date', date, '--periodes', '2'),
    aTraiter: lire('operations', 'u9.sqlite', '--date', date, '--filtre', 'untreated').count,
  });

  // Janvier, lu le 31.
  const j = importer('releve-janvier.csv', '2026-01-31');
  assert.equal(j.preview.new, 6);
  const le31 = ['--date', '2026-01-31'];
  ecrire('ajouter-categorie', ...le31, '--nom', 'Santé', '--nature', 'expense');
  ecrire('ajouter-categorie', ...le31, '--nom', 'Alimentation', '--nature', 'expense');
  const categories = Object.fromEntries(lire('categories', 'u9.sqlite', ...le31).natures.flatMap((n) => n.categories).map((c) => [c.categoryName, c.categoryId]));
  const pharmacie = lire('operations', 'u9.sqlite', ...le31, '--libelle', 'PHARMACIE', '--filtre', 'all').operations[0].operationId;
  ecrire('ventiler', ...le31, '--operation', pharmacie, '--parts', JSON.stringify([{ kind: 'variable', categoryId: categories['Santé'] }]));
  const automatisme = ecrire('automatisme', '--libelle', 'SUPERMARCHE', '--categorie', categories.Alimentation, '--tirelire', tirelires.Courses);
  assert.equal(automatisme.touched, 2);
  const janvier = lecture('2026-01-31');

  // Février, lu le 12.
  const f = importer('releve-fevrier.csv', '2026-02-12');
  assert.deepEqual([f.preview.new, f.preview.exact], [4, 1]);
  const fevrier = lecture('2026-02-12');
  const alertes = lire('alertes', 'u9.sqlite', '--date', '2026-02-12').alerts;
  const aAjuster = lire('a-ajuster', 'u9.sqlite', '--date', '2026-02-12').count;
  return { donnees, fichier, cli: lancer_, propose, janvier, fevrier, alertes, aAjuster };
}

const soldes = ({ soldes: s }) => ({
  comptes: Object.fromEntries(s.accounts.map((a) => [a.accountName, a.balance])),
  tirelires: Object.fromEntries(s.tirelires.map((t) => [t.tirelireName, t.balance])),
  nonAffecteDuLivret: s.accounts.find((a) => a.accountName === 'Livret').unallocated,
});
const parCategorie = (bilan) => Object.fromEntries(bilan.rows.filter((r) => r.categoryId).map((r) => [r.categoryName, r.periods.map((p) => p.spent)]));
const duPlan = ({ totals }) => [totals.incomes, totals.fixedCharges, totals.requested, totals.funded, totals.margin];

/** Une ligne de commande qui écrirait dès la proposition. */
const ecritDesLaProposition = (donnees) => (args) => {
  const r = archive(donnees)(args);
  if (r.code !== 0 || args.includes('--valider')) return r;
  const lu = (() => { try { return JSON.parse(r.sortie); } catch { return {}; } })();
  if (lu.written === false && lu.proposal) archive(donnees)([...args, '--valider', lu.proposal]);
  return r;
};

describe('[niveau 4] U9 · un LLM fait les comptes par la seule ligne de commande (#611)', () => {
  let joue;
  before(async () => (joue = await parcours(archive)));

  test('parcours U9 · par l’archive, d’une base vide : le budget et le plan, l’ordre, deux relevés, chaque écriture proposée puis validée', () => {
    const { janvier, fevrier, propose, alertes, aAjuster } = joue;
    // Janvier.
    assert.equal(janvier.aTraiter, 0);
    assert.deepEqual(soldes(janvier), {
      comptes: { 'Compte courant': 286500, Livret: 12000 },
      tirelires: { Courses: 3000, Assurance: 2000, Vacances: 10000 },
      nonAffecteDuLivret: 0,
    });
    // Février.
    assert.equal(fevrier.aTraiter, 0);
    assert.deepEqual([soldes(fevrier).comptes, soldes(fevrier).tirelires], [{ 'Compte courant': 373500, Livret: 24000 }, { Courses: 2000, Assurance: 4000, Vacances: 20000 }]);
    assert.deepEqual(duPlan(fevrier.plan.plan), duPlan(propose.plan));
    const ordres = fevrier.plan.cards.filter((c) => c.bankOrder).map((c) => [c.accountName, c.bankOrder.amount, c.bankOrder.status.kind]);
    assert.deepEqual(ordres, [['Livret', 12000, 'atBudget']]);
    assert.deepEqual(alertes, []);
    assert.equal(aAjuster, 0);
    // Le bilan des deux mois, tel que la commande le rend.
    const { total } = fevrier.bilan.summary;
    assert.deepEqual([total.income, total.expense, total.setAside], [400000, 202500, 24000]);
    assert.deepEqual(parCategorie(fevrier.bilan), { Alimentation: [27000, 31000], Santé: [4500, 0] });
  });

  test('parcours U9 · une proposition qui n’est pas validée ne laisse rien ; elle ne se valide plus quand la demande ou le fichier a changé', () => {
    const { donnees, cli } = joue;
    const fichier = path.join(donnees, 'u9.sqlite');
    const demande = (nom) => ['ajouter-categorie', 'u9.sqlite', '--date', '2026-02-12', '--nom', nom, '--nature', 'expense'];
    const proposer = (nom) => JSON.parse(cli(demande(nom)).sortie).proposal;
    let avant = readFileSync(fichier);
    const p = proposer('Loisirs');
    memesOctets(readFileSync(fichier), avant);
    const autre = cli([...demande('Sorties'), '--valider', p]);
    assert.equal(autre.code, 1, autre.erreur);
    memesOctets(readFileSync(fichier), avant);
    const q = proposer('Cadeaux');
    assert.equal(cli([...demande('Sorties'), '--valider', proposer('Sorties')]).code, 0);
    avant = readFileSync(fichier);
    const perimee = cli([...demande('Cadeaux'), '--valider', q]);
    assert.equal(perimee.code, 1, perimee.erreur);
    memesOctets(readFileSync(fichier), avant);
  });

  test('parcours U9 · ce que l’application montrerait du fichier est ce que la ligne de commande a rendu', () => {
    const { donnees, fevrier } = joue;
    const copie = path.join(mkdtempSync(path.join(tmp, 'app-')), 'u9.sqlite');
    // Le fichier a reçu depuis deux écritures de catégorie, qui ne changent ni soldes, ni plan, ni bilan lus ici.
    copyFileSync(path.join(donnees, 'u9.sqlite'), copie);
    const p = spawnSync(process.execPath, ['--experimental-transform-types', '--no-warnings', '--import', path.join(COEUR, 'bin/resolution-ts.mjs'), path.join(import.meta.dirname, 'parcours-u9-611-ecrans.mjs'), copie, '2026-02-12', '2'], { encoding: 'utf8' });
    assert.equal(p.status, 0, p.stderr);
    const app = JSON.parse(p.stdout);
    assert.deepEqual(Object.fromEntries(app.comptes), soldes(fevrier).comptes);
    assert.deepEqual(Object.fromEntries(app.tirelires), soldes(fevrier).tirelires);
    assert.deepEqual(app.plan, fevrier.plan.plan.totals);
    assert.deepEqual(app.bilan, fevrier.bilan.summary.total);
    assert.deepEqual(Object.fromEntries(app.categories), parCategorie(fevrier.bilan));
  });

  test('témoin rouge · une ligne de commande qui écrit dès la proposition', async () => {
    await assert.rejects(parcours(ecritDesLaProposition), /la proposition a changé le fichier/);
  });
});

describe('[niveau 4] U9 · l’exemple, et la liste que l’archive rend (#611)', () => {
  test('la fiche et les deux relevés sont dans le dépôt, et la fiche ne nomme aucune commande', () => {
    assert.deepEqual(readdirSync(EXEMPLE).sort(), ['fiche.md', ...RELEVES].sort());
    assert.doesNotMatch(readFileSync(path.join(EXEMPLE, 'fiche.md'), 'utf8'), /tirelire\.mjs|--[a-z]|\b(ajouter|corriger|enregistrer|importer)-/);
  });

  test('la liste de l’archive tient en 20 000 caractères', () => {
    const r = lancer(['aide'], { cwd: tmp, programme });
    assert.equal(r.code, 0, r.erreur);
    assert.ok(r.sortie.length <= 20000, `${r.sortie.length} caractères`);
  });
});
