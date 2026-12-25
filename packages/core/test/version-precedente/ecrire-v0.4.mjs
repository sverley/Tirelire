/**
 * Écrit, avec le code du tag `v0.4`, le projet inventé (D84) dont la reprise s'essaie (#818) : le fichier, en texte SQL,
 * et ce que la ligne de commande de la `v0.4` en rendait. À relancer seulement pour changer le projet :
 *
 *     git worktree add <dossier> v0.4 && (cd <dossier> && pnpm install)
 *     node --experimental-transform-types --no-warnings --import <dossier>/packages/core/bin/resolution-ts.mjs \
 *       packages/core/test/version-precedente/ecrire-v0.4.mjs <dossier>/packages/core
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const v04 = resolve(process.argv[2]);
const ici = import.meta.dirname;
const c = await import(pathToFileURL(join(v04, 'src/index.ts')).href);
const { executer } = await import(pathToFileURL(join(v04, 'bin/commandes.ts')).href);
const initSqlJs = createRequire(join(v04, 'package.json'))('sql.js');
if (c.FORMAT_VERSION !== 11) throw new Error(`Ce n'est pas la v0.4 : format ${c.FORMAT_VERSION}.`);
const LU_LE = '2026-03-20';

const SQL = await initSqlJs();
let heure = Date.UTC(2026, 2, 20, 8);
const store = await c.LedgerStore.create({ sqlJs: SQL, siteId: 'aaaaaaaaaaaa', now: () => (heure += 1000) });
const poser = (table, ...lignes) => lignes.forEach((l) => store.upsert(table, l));
const appliquer = (p) => {
  if (!p.operations.length) throw new Error('Un geste n’a rien écrit.');
  c.writeEcriture(store, p);
};
const mois = (anchorDate, interval = 1, plus = {}) => ({ interval, unit: 'month', anchorDate, ...plus });
const op = (id, accountId, date, label, amount, plus = {}) => ({ id, accountId, origin: 'manual', date, label, normalizedLabel: c.normalizeLabel(label), amount, state: 'untreated', ...plus });

for (const [cle, valeur] of [['periodStartDay', 3], ['principalCushion', 30000], ['orderRounding', 500], ['transferThreshold', 1000]]) store.setSetting(cle, valeur);
poser('devices', { id: 'aaaaaaaaaaaa', name: 'Téléphone', user: 'Camille', lastSeen: '2026-03-20T08:00:00.000Z' }, { id: 'bbbbbbbbbbbb', name: 'Ordinateur' });
poser(
  'accounts',
  { ...store.load().accounts[0], name: 'Courant', bank: 'Banque inventée', openingBalance: 150000, openingDate: '2026-01-01' },
  { id: 'livret', name: 'Livret', kind: 'epargne', accountNumber: '00012345678', openingBalance: 500000, openingDate: '2026-01-01' },
  { id: 'reserve', name: 'Réserve', kind: 'epargne', openingBalance: 80000, openingDate: '2026-01-01', activeFrom: '2026-01-01' },
  { id: 'joint', name: 'Joint', kind: 'courant', openingBalance: 0, openingDate: '2026-01-01', tracksSettlement: true, settlementThreshold: 5000, settlementDirection: 'toThird' },
  { id: 'sans-solde', name: 'Ancien livret', kind: 'epargne' },
  { id: 'retire', name: 'Compte retiré', kind: 'courant', openingBalance: 0, openingDate: '2026-01-01' },
);
const surLivret = [{ accountId: 'livret', share: { kind: 'variable' } }];
const tirelire = (id, name, solde, plus = {}) => ({ id, name, placement: surLivret, openingBalances: solde ? [{ accountId: 'livret', amount: solde }] : [], openingDate: '2026-01-03', ...plus });
poser(
  'tirelires',
  tirelire('courses', 'Courses', 0, { placement: [], rollover: { mode: 'none' } }),
  tirelire('sante', 'Santé', 9000, { rollover: { mode: 'capped', months: 3 } }),
  tirelire('voyage', 'Voyage', 60000, { rollover: { mode: 'unlimited' }, placement: [{ accountId: 'reserve', share: { kind: 'percent', pct: 40 } }, ...surLivret] }),
  tirelire('impots', 'Impôts', 20000),
  tirelire('primes', 'Primes', 90000),
  tirelire('retiree', 'Tirelire retirée', 0),
);
poser(
  'needs',
  { id: 'b-courses', tirelireId: 'courses', kind: 'recurring', amount: 30000, periodicity: mois('2026-01-01'), priority: 20 },
  { id: 'b-sante', tirelireId: 'sante', kind: 'recurring', name: 'Pharmacie', amount: 3000, periodicity: mois('2026-01-01'), priority: 20, activeFrom: '2026-01-03' },
  { id: 'b-voyage', tirelireId: 'voyage', kind: 'goal', amount: 200000, monthlyAmount: 10000, priority: 40 },
  { id: 'b-impots', tirelireId: 'impots', kind: 'dueDate', amount: 90000, periodicity: mois('2026-10-15', 12), priority: 10 },
  { id: 'b-toiture', tirelireId: 'impots', kind: 'dueDate', name: 'Toiture', amount: 160000, periodicity: mois('2026-06-20', 12), priority: 10 },
  { id: 'b-primes', tirelireId: 'primes', kind: 'payout', amount: 15000, periodicity: mois('2026-01-01'), priority: 30 },
  { id: 'b-clos', tirelireId: 'sante', kind: 'recurring', name: 'Avant', amount: 2000, periodicity: mois('2025-01-01'), priority: 20, activeTo: '2026-01-02' },
);
const cat = (id, name, nature = 'expense', plus = {}) => ({ id, name, nature, ...plus });
poser('categories', cat('logement', 'Logement'), cat('loyer', 'Loyer', 'expense', { parentId: 'logement' }), cat('alimentation', 'Alimentation', 'expense', { tirelireId: 'courses' }), cat('maison', 'Maison'), cat('salaire', 'Salaire', 'income'), cat('vieille', 'Catégorie retirée'));
const flux = (id, name, kind, amount, plus = {}) => ({ id, name, kind, amount, accountId: 'acc-principal', periodicity: mois('2026-01-05'), dateWindowDays: 5, ...plus });
poser(
  'plannedFlows',
  flux('f-salaire', 'Salaire', 'income', 240000, { labelPattern: 'SALAIRE ATELIER', action: { categoryId: 'salaire' } }),
  flux('f-prime', 'Prime', 'income', 60000, { periodicity: mois('2026-06-25', 6), variable: true, action: { tirelireId: 'primes' } }),
  flux('f-loyer', 'Loyer', 'fixedCharge', -70000, { labelPattern: 'BAILLEUR INVENTE', amountTolerance: { pct: 5 }, periodicity: mois('2026-01-06'), action: { categoryId: 'loyer', state: 'lock' } }),
  flux('f-cantine', 'Cantine', 'fixedCharge', -5500, { periodicity: mois('2026-01-28', 1, { months: [1, 2, 3, 4, 5, 6, 9, 10, 11, 12] }), activeFrom: '2026-01-01', activeTo: '2026-12-31' }),
  flux('f-impots', 'Taxe', 'dueDate', -90000, { periodicity: mois('2026-10-15', 12), action: { tirelireId: 'impots' } }),
  flux('f-toiture', 'Toiture', 'dueDate', -160000, { periodicity: mois('2026-06-20', 12), action: { tirelireId: 'impots' } }),
  flux('f-ordre-livret', 'Virement Livret', 'transfer', -25000, {
    counterpartAccountId: 'livret',
    periodicity: mois('2026-01-07'),
    labelPattern: 'EPARGNE MENSUELLE',
    amountTolerance: { pct: 20 },
    action: { allocation: [{ tirelireId: 'impots', share: { kind: 'fixed', amount: -15000 } }, { tirelireId: 'sante', share: { kind: 'fixed', amount: -3000 } }, { tirelireId: 'voyage', share: { kind: 'variable' } }] },
  }),
  flux('f-ordre-reserve', 'Virement Réserve', 'transfer', -6000, { counterpartAccountId: 'reserve', periodicity: mois('2026-01-09'), action: { tirelireId: 'voyage' } }),
  flux('f-retire', 'Flux retiré', 'fixedCharge', -1000),
);
poser(
  'automations',
  { id: 'a-halles', name: 'Halles', selection: { labelPattern: 'HALLES', accountId: 'acc-principal', amountMax: 0 }, action: { categoryId: 'alimentation' }, rank: 'a0', validFrom: '2026-01-01' },
  { id: 'a-cafe', selection: { labelPattern: 'CAFE' }, action: { state: 'none' }, rank: 'a1' },
  { id: 'a-retire', selection: { labelPattern: 'RIEN' }, action: { categoryId: 'vieille', oneOff: true }, rank: 'a2' },
);

// Le relevé inventé, importé comme l'écran l'importe, chaque doublon probable gardé à part.
const releve = await readFile(join(ici, 'releve-v0.4.txt'), 'utf8');
const rows = c.lireCsv(releve).rows;
const lu = c.relireReleve(store.load(), rows, { ...c.profilDuReleve(store.load(), rows, 'releve-v0.4.csv', 'profil-banque').profile, accountId: 'acc-principal' });
const prep = c.preparerReleve(store.load(), lu);
if (!prep.ok || lu.parsed.errors.length) throw new Error(prep.message ?? JSON.stringify(lu.parsed.errors));
const decisions = Object.fromEntries(Object.keys(prep.decisions).map((l) => [l, true]));
c.ecrireImport(store, c.ecritureImport(store.load(), { prep: prep.prep, decisions, profile: lu.profile, comptes: {}, remember: {} }));
const importee = (label, date) => store.load().operations.find((o) => o.origin === 'imported' && o.label === label && (!date || o.date === date));

// L'autre côté des virements vers le livret, des opérations d'une seconde banque, et un achat que deux sources ont décrit.
const importer = (accountId, date, label, amount, plus = {}) => {
  const normalized = c.normalizeLabel(label);
  const id = c.operationKey(accountId, date, amount, normalized, plus.rang ?? 0);
  const { rang: _rang, ...reste } = plus;
  poser('operations', op(id, accountId, date, label, amount, { origin: 'imported', ...reste }));
  return id;
};
const credit = importer('livret', '2026-01-08', 'VIR RECU DE COURANT', 25000);
importer('livret', '2026-02-08', 'VIR RECU DE COURANT', 25000, { suggestedCategory: 'Virements / Internes' });
importer('acc-principal', '2026-02-20', 'PAIEMENT GRAND MAGASIN', -12000, { suggestedCategory: 'Maison / Divers / Autres' });
importer('acc-principal', '2026-03-12', 'LIBRAIRIE DES QUAIS', -1890, { suggestedCategory: 'Culture', oneOff: true });
importer('acc-principal', '2026-03-12', 'LIBRAIRIE DES QUAIS', -1890, { suggestedCategory: 'Culture / ', rang: 1 });
const debit = importee('VIR EPARGNE MENSUELLE', '2026-01-07');
if (!store.load().operations.find((o) => o.id === debit.id).transferOperationId) appliquer(c.designateTransfer(store.load(), debit.id, 'livret'));

// Des saisies : une que le relevé reprend, une verrouillée, une sur le compte tiers, une occurrence rapprochée à la main.
poser('operations', op('s-cheque', 'acc-principal', '2026-02-16', 'Chèque plombier', -6000), op('s-especes', 'acc-principal', '2026-03-02', 'Espèces', -2000, { state: 'locked' }), op('s-joint', 'joint', '2026-03-04', 'Courses à deux', -4400), op('s-tirelires', 'acc-principal', '2026-03-05', 'Entre tirelires', 0, { state: 'locked' }), op('s-retiree', 'acc-principal', '2026-03-06', 'Saisie retirée', -100));
const part = (id, operationId, share, plus = {}) => ({ id, operationId, share, ...plus });
const reste = { kind: 'variable' };
const fixe = (amount) => ({ kind: 'fixed', amount });
poser('subOperations', part('p-cheque', 's-cheque', reste, { categoryId: 'maison' }), part('p-especes', 's-especes', reste, { categoryId: 'alimentation', tirelireId: 'courses' }), part('p-joint', 's-joint', reste, { categoryId: 'alimentation' }), part('p-t1', 's-tirelires', fixe(-2500), { tirelireId: 'voyage', replenishment: 'internal' }), part('p-t2', 's-tirelires', reste, { tirelireId: 'sante', replenishment: 'internal' }));
appliquer(c.resumeEntry(store.load(), importee('CHEQUE 12').id, 's-cheque'));
// Deux niveaux, dont une part en pour cent.
const magasin = importee('CARTE GRAND MAGASIN');
poser('operations', { ...magasin, state: 'locked' });
poser('subOperations', part('p-m1', magasin.id, fixe(-8000), { categoryId: 'maison' }), part('p-m2', magasin.id, reste), part('p-m21', magasin.id, { kind: 'percent', pct: 25 }, { parentId: 'p-m2', categoryId: 'alimentation', tirelireId: 'courses' }), part('p-m22', magasin.id, reste, { parentId: 'p-m2', tirelireId: 'sante' }));
if (!store.load().operations.some((o) => o.plannedFlowId === 'f-loyer')) throw new Error('Aucune occurrence rapprochée.');

// Le manque d'une échéance lissé, l'autre refusé ; une réponse à chaque proposition d'ajustement.
const manque = c.dueDateShortfalls(store.load(), LU_LE).find((m) => m.needId === 'b-toiture');
if (!manque) throw new Error(`Aucun manque à lisser : ${JSON.stringify(c.dueDateShortfalls(store.load(), LU_LE))}`);
c.writeSmoothingAnswer(store, c.smoothingAnswer(store.load(), manque.needId, manque.dueDate, [{ date: '2026-04-03', amount: 8000 }, { date: '2026-05-03', amount: 7000 }]));
poser('shortfallAnswers', c.refusalAnswer('b-impots', '2026-10-15'));
const reponse = (kind, sujet, valeur, response, magnitude) => ({ id: `ajustement:${kind}:${valeur}`, kind, [sujet]: valeur, response, magnitude, date: '2026-03-18' });
poser(
  'adjustmentAnswers',
  reponse('provisionAtTarget', 'needId', 'b-impots', 'refused', 2500),
  reponse('goalReached', 'needId', 'b-voyage', 'refused', 10000),
  reponse('payoutAdjustment', 'needId', 'b-primes', 'accepted', 1500),
  reponse('deficitCatchUp', 'tirelireId', 'courses', 'refused', 4000),
  reponse('cushionCut', 'periodStart', '2026-03-03', 'refused', 7000),
);
// L'ordre vers la réserve, gardé tel quel.
const plan = c.computePlan(store.load(), LU_LE);
const garde = plan.transfers.map((t) => c.keepStandingOrder(t, store.load().plannedFlows.find((f) => f.id === 'f-ordre-reserve'))).find(Boolean);
if (!garde) throw new Error('Aucun ordre à garder tel quel.');
poser('plannedFlows', garde);
for (const [table, id] of [['accounts', 'retire'], ['tirelires', 'retiree'], ['categories', 'vieille'], ['plannedFlows', 'f-retire'], ['automations', 'a-retire'], ['operations', 's-retiree'], ['subOperations', 'p-joint'], ['needs', 'b-clos']]) store.remove(table, id);

// ── Ce qui se garde ──
const octets = store.export();
const db = new SQL.Database(octets);
const litteral = (v) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`);
const sql = [];
for (const [nom, creation] of db.exec(`SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name`)[0].values) {
  sql.push(`${creation};`);
  for (const r of db.exec(`SELECT * FROM ${nom}`)[0]?.values ?? []) sql.push(`INSERT INTO ${nom} VALUES (${r.map(litteral).join(', ')});`);
  if (!db.exec(`SELECT 1 FROM ${nom}`)[0]) throw new Error(`Table vide : ${nom}.`);
}
await writeFile(join(ici, 'projet-v0.4.sql'), `-- Écrit par la v0.4 (ecrire-v0.4.mjs) ; projet inventé (D84). Ne pas corriger à la main.\n${sql.join('\n')}\n`);
const dossier = await mkdtemp(join(tmpdir(), 'projet-v04-'));
await writeFile(join(dossier, 'projet.sqlite'), octets);
const lectures = {};
for (const commande of ['soldes', 'plan', 'operations', 'alertes']) {
  const dit = [];
  const code = await executer([commande, 'projet.sqlite', '--date', LU_LE], { cwd: dossier, sortie: (t) => dit.push(t), erreur: (t) => dit.push(t) });
  if (code !== 0) throw new Error(dit.join('\n'));
  lectures[commande] = JSON.parse(dit.join('\n'));
}
await rm(dossier, { recursive: true });
await writeFile(join(ici, 'lectures-v0.4.json'), `${JSON.stringify(lectures, null, 1)}\n`);
