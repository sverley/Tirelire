/**
 * Le projet inventé (D84) des références de formats (#821), écrit par les fonctions du cœur donné. Il porte tout ce que le
 * format a : quand le format gagne une table, une colonne, une valeur, un champ ou un réglage, il s'ajoute ici.
 */
import { lecteur } from './paquet.ts';

export const LU_LE = '2026-03-20';
/** La clé du jeu, inventée : elle n'ouvre que le paquet d'à côté. */
export const CLE = 'Zm9ybWF0cy1wdWJsaWVzLWNsZS1pbnZlbnRlZS04MjE';
/** Le code de secours et le secret de passkey, inventés, des références chiffrées (#940) ; la clé du jeu est celle du projet. */
export const SECRETS = { code: 'TJRK-9QXV-4HWC-M7ZE-2NBD-YF6S-P3GA', passkey: Uint8Array.from({ length: 32 }, (_, i) => (i * 73 + 11) % 256) };
const JEU = '8d21c0de-0821-4821-8821-0123456789ab';
const SITE = 'aaaaaaaaaaaa';

/** Le paquet de ce projet. D'une version qui n'échange que dans un groupe (#942), il vient d'un double entré dans un groupe, avec le lecteur de `paquet.ts`. */
async function ecrireLePaquet(c, SQL, garantie) {
  const nom = 'Appareil inventé';
  if (!c.startGroup) return (await c.makeBundleFile(garantie, undefined, nom)).text;
  const membre = await c.LedgerStore.create({ sqlJs: SQL, bytes: garantie.export(), instance: garantie.instanceState() });
  const { sign, seal } = c.instanceIdentity(lecteur(await c.LedgerStore.create({ sqlJs: SQL }), membre.datasetId, CLE));
  c.startGroup(membre, nom);
  c.addMember(membre, { sign, seal, site: 'cccccccccccc', name: 'Lecteur inventé', kind: 'appareil' });
  return (await c.makeBundleFile(membre, undefined, nom)).text;
}

/** Les lectures gardées : l'usage de la ligne de commande, et le rapport de chaque patron, ceux du projet compris. */
export async function COMMANDES(octets, c, sqlJs) {
  const store = await c.LedgerStore.create({ sqlJs, bytes: octets, verifier: true });
  const { reportTemplates } = store.load();
  store.close();
  const perimetre = { works: ['--tirelires', 'voyage'], rental: ['--categories', 'logement'], children: ['--categories', 'alimentation', '--flux', 'f-cantine'] };
  const { patterns } = c.reportCatalogue();
  return {
    soldes: ['soldes'],
    plan: ['plan'],
    operations: ['operations', '--filtre', 'all'],
    'opérations non traitées': ['operations'],
    alertes: ['alertes'],
    bilan: ['bilan', '--tout', '--revenus'],
    budget: ['budget'],
    ...Object.fromEntries(patterns.map((p) => [`rapport ${p.id}`, ['rapport', '--patron', p.id, ...(p.requiresScope ? perimetre[p.id] : [])]])),
    ...Object.fromEntries(reportTemplates.filter((p) => !p.deletedAt).map((p) => [`rapport ${p.id}`, ['rapport', '--patron', p.id]])),
  };
}

/** Fait `f` sans l'heure de la machine ni le tirage au sort : deux écritures rendent les mêmes octets. */
async function sansHasard(f) {
  const { now } = Date;
  const { crypto } = globalThis;
  const tirer = crypto.getRandomValues;
  let heure = Date.UTC(2026, 2, 20, 8);
  let n = 0;
  Date.now = () => (heure += 1000);
  crypto.getRandomValues = (t) => t.map((_, i) => (t[i] = (n += 37) % 251));
  try {
    return await f(Date.now);
  } finally {
    Date.now = now;
    crypto.getRandomValues = tirer;
  }
}

export const ecrireLeProjet = (c, SQL) => sansHasard((now) => projet(c, SQL, now));

/** Le jeu et le budget chiffrés, chacun fermé par les trois serrures. */
export const chiffrerLeProjet = (c, octets, budget) =>
  sansHasard(async () => {
    const cles = [{ code: c.fileKeyFromSecret({ code: SECRETS.code }) }, { passkey: c.fileKeyFromSecret({ passkey: SECRETS.passkey }) }, { jeu: CLE }];
    return { jeu: await c.sealFile(octets, cles), budget: await c.sealFile(budget, cles) };
  });

async function projet(c, SQL, now) {
  // L'identité du jeu se tire au sort : le projet part d'un fichier qui a déjà la sienne.
  const vide = new SQL.Database((await c.LedgerStore.create({ sqlJs: SQL, siteId: SITE, now })).export());
  vide.run(`UPDATE meta SET value = '${JEU}' WHERE key = 'dataset_id'`);
  const store = await c.LedgerStore.create({ sqlJs: SQL, bytes: vide.export(), siteId: SITE, now });
  const poser = (table, ...lignes) => lignes.forEach((l) => store.upsert(table, l));
  const faire = (geste) => {
    if (!geste.operations.length) throw new Error('Un geste n’a rien écrit.');
    c.writeEcriture(store, geste);
  };
  const mois = (anchorDate, interval = 1, plus = {}) => ({ interval, unit: 'month', anchorDate, ...plus });
  const fixe = (amount) => ({ kind: 'fixed', amount });
  const reste = { kind: 'variable' };
  const pourCent = (pct) => ({ kind: 'percent', pct });

  for (const [cle, valeur] of [['periodStartDay', 3], ['principalCushion', 30000], ['orderRounding', 500], ['transferThreshold', 2000]]) store.setSetting(cle, valeur);
  const compte = (id, name, kind, solde, plus = {}) => ({ id, name, kind, ...(solde === undefined ? {} : { openingBalance: solde, openingDate: '2025-12-01' }), ...plus });
  poser(
    'accounts',
    { ...store.load().accounts[0], name: 'Courant', bank: 'Banque inventée', openingBalance: 150000, openingDate: '2025-12-01', tracksSettlement: false },
    compte('livret', 'Livret', 'epargne', 500000, { accountNumber: '00012345678' }),
    compte('reserve', 'Réserve', 'epargne', 80000, { activeFrom: '2026-01-01' }),
    compte('joint', 'Joint', 'courant', 0, { tracksSettlement: true, settlementThreshold: 5000, settlementDirection: 'toThird' }),
    compte('voisin', 'Compte du voisin', 'courant', 0, { tracksSettlement: true, settlementDirection: 'fromThird' }),
    compte('club', 'Compte du club', 'courant', 0, { tracksSettlement: true, settlementDirection: 'both' }),
    compte('sans-solde', 'Ancien livret', 'epargne', undefined, { activeTo: '2026-02-28' }),
    compte('retire', 'Compte retiré', 'courant', 0),
  );
  const surLivret = [{ accountId: 'livret', share: reste }];
  const tirelire = (id, name, solde, plus = {}) => ({ id, name, placement: surLivret, openingBalances: solde ? [{ accountId: 'livret', amount: solde }] : [], openingDate: '2025-12-03', ...plus });
  poser(
    'tirelires',
    tirelire('courses', 'Courses', 0, { placement: [], rollover: [{ mode: 'none' }, { from: '2026-02-03', mode: 'unlimited' }, { from: '2026-03-03', mode: 'none' }] }),
    tirelire('sante', 'Santé', 9000, { rollover: [{ mode: 'capped', months: 3 }, { from: '2026-06-03', mode: 'capped', months: 6 }] }),
    tirelire('voyage', 'Voyage', 60000, { rollover: [{ mode: 'unlimited' }], placement: [{ accountId: 'reserve', share: pourCent(40) }, { accountId: 'livret', share: fixe(5000) }, { accountId: 'acc-principal', share: reste }] }),
    tirelire('impots', 'Impôts', 20000),
    tirelire('primes', 'Primes', 90000),
    tirelire('energie', 'Énergie', 6000),
    tirelire('retiree', 'Tirelire retirée', 0),
  );
  poser(
    'needs',
    { id: 'b-courses', tirelireId: 'courses', kind: 'recurring', amount: 30000, periodicity: mois('2026-01-01'), priority: 20 },
    { id: 'b-sante', tirelireId: 'sante', kind: 'recurring', name: 'Pharmacie', amount: 3000, periodicity: mois('2026-01-01'), priority: 20, activeFrom: '2026-01-03' },
    { id: 'b-hebdo', tirelireId: 'sante', kind: 'recurring', name: 'Piscine', amount: 400, periodicity: { interval: 1, unit: 'week', anchorDate: '2026-01-05' }, priority: 25, activeTo: '2026-12-31' },
    { id: 'b-jours', tirelireId: 'sante', kind: 'recurring', name: 'Lentilles', amount: 900, periodicity: { interval: 45, unit: 'day', anchorDate: '2026-01-10' }, priority: 26 },
    { id: 'b-voyage', tirelireId: 'voyage', kind: 'goal', amount: 200000, monthlyAmount: 10000, priority: 40 },
    { id: 'b-impots', tirelireId: 'impots', kind: 'dueDate', amount: 90000, periodicity: { interval: 1, unit: 'year', anchorDate: '2026-10-15' }, priority: 10 },
    { id: 'b-toiture', tirelireId: 'impots', kind: 'dueDate', name: 'Toiture', amount: 200000, periodicity: mois('2026-06-20', 12), priority: 10 },
    { id: 'b-primes', tirelireId: 'primes', kind: 'payout', amount: 15000, periodicity: mois('2026-01-01'), priority: 30 },
    { id: 'b-matelas', tirelireId: 'energie', kind: 'buffer', amount: 24000, periodicity: mois('2026-01-01', 12), priority: 15 },
    { id: 'b-clos', tirelireId: 'sante', kind: 'recurring', name: 'Avant', amount: 2000, periodicity: mois('2025-01-01'), priority: 20, activeTo: '2026-01-02' },
  );
  const cat = (id, name, nature = 'expense', plus = {}) => ({ id, name, nature, ...plus });
  poser('categories', cat('logement', 'Logement'), cat('loyer', 'Loyer', 'expense', { parentId: 'logement' }), cat('alimentation', 'Alimentation', 'expense', { tirelireId: 'courses' }), cat('maison', 'Maison'), cat('salaire', 'Salaire', 'income'), cat('vieille', 'Catégorie retirée'));
  const flux = (id, name, kind, amount, plus = {}) => ({ id, name, kind, amount, accountId: 'acc-principal', periodicity: mois('2026-01-05'), dateWindowDays: 5, ...plus });
  poser(
    'plannedFlows',
    flux('f-salaire', 'Salaire', 'income', 260000, { labelPattern: 'SALAIRE ATELIER', action: { categoryId: 'salaire' } }),
    flux('f-prime', 'Prime', 'income', 60000, { periodicity: mois('2026-06-25', 6), variable: true, action: { tirelireId: 'primes' } }),
    flux('f-loyer', 'Loyer', 'fixedCharge', -70000, { labelPattern: 'BAILLEUR INVENTE', amountTolerance: { abs: 500, pct: 5 }, periodicity: mois('2026-01-06'), variable: false, action: { categoryId: 'loyer', state: 'lock' } }),
    flux('f-cantine', 'Cantine', 'fixedCharge', -5500, { periodicity: mois('2026-01-28', 1, { months: [1, 2, 3, 4, 5, 6, 9, 10, 11, 12] }), activeFrom: '2026-01-01', activeTo: '2026-12-31' }),
    flux('f-energie', 'Énergie', 'fixedCharge', -8000, { labelPattern: 'ENERGIE INVENTEE', amountTolerance: { pct: 60 }, periodicity: mois('2026-01-11'), bufferTirelireId: 'energie' }),
    flux('f-marche', 'Marché', 'fixedCharge', -1500, { periodicity: { interval: 2, unit: 'week', anchorDate: '2026-01-10' }, action: { state: 'reconcile', allocation: [{ categoryId: 'alimentation', share: pourCent(80) }, { share: reste }] } }),
    flux('f-licence', 'Licence', 'fixedCharge', -4500, { periodicity: { interval: 1, unit: 'year', anchorDate: '2026-09-12' } }),
    flux('f-parcmetre', 'Parcmètre', 'fixedCharge', -200, { periodicity: { interval: 10, unit: 'day', anchorDate: '2026-01-04' } }),
    flux('f-impots', 'Taxe', 'dueDate', -90000, { periodicity: mois('2026-10-15', 12), action: { tirelireId: 'impots' } }),
    flux('f-toiture', 'Toiture', 'dueDate', -200000, { periodicity: mois('2026-06-20', 12), action: { tirelireId: 'impots' } }),
    flux('f-ordre-livret', 'Virement Livret', 'transfer', -25000, {
      counterpartAccountId: 'livret',
      periodicity: mois('2026-01-07'),
      labelPattern: 'EPARGNE MENSUELLE',
      amountTolerance: { pct: 20 },
      action: { allocation: [{ tirelireId: 'impots', share: fixe(-15000) }, { tirelireId: 'sante', share: fixe(-3000) }, { tirelireId: 'voyage', share: reste }] },
    }),
    flux('f-ordre-reserve', 'Virement Réserve', 'transfer', -6000, { counterpartAccountId: 'reserve', periodicity: mois('2026-01-09'), action: { allocation: [{ tirelireId: 'voyage', share: fixe(-6000) }] } }),
    flux('f-retire', 'Flux retiré', 'fixedCharge', -1000),
  );
  poser(
    'automations',
    { id: 'a-halles', name: 'Halles', selection: { labelPattern: 'HALLES', accountId: 'acc-principal', amountMin: -20000, amountMax: 0, dateFrom: '2026-01-01', dateTo: '2026-12-31' }, action: { categoryId: 'alimentation', state: 'reconcile' }, rank: 'a0', validFrom: '2026-01-01', validTo: '2026-12-31' },
    { id: 'a-cafe', selection: { labelPattern: 'CAFE' }, action: { state: 'none', userLabel: 'Café de la gare' }, rank: 'a1' },
    { id: 'a-mutuelle', selection: { labelPattern: 'MUTUELLE' }, action: { tirelireId: 'sante', oneOff: false, state: 'lock' }, rank: 'a2' },
    { id: 'a-avoir', selection: { labelPattern: 'AVOIR' }, action: { allocation: [{ categoryId: 'maison', share: fixe(500) }, { tirelireId: 'courses', share: pourCent(20) }, { share: reste }], state: 'unlock' }, rank: 'a3' },
    { id: 'a-retire', selection: { labelPattern: 'RIEN' }, action: { categoryId: 'vieille', oneOff: true }, rank: 'a4' },
  );
  const profil = (id, name, plus) => ({ id, name, source: 'bank', encoding: 'auto', delimiter: 'auto', headerRow: 0, columns: { date: 'Date', label: 'Libellé', amount: 'Montant' }, dateFormat: 'DMY', accountMap: {}, ...plus });
  poser(
    'importProfiles',
    profil('p-banque', 'Banque', { encoding: 'utf-8', delimiter: ';', columns: { date: 'Date', valueDate: 'Date de valeur', label: 'Libellé', fullLabel: 'Libellé complet', debit: 'Débit', credit: 'Crédit', category: 'Catégorie', subCategory: 'Sous-catégorie' }, debitPositive: false, accountId: 'acc-principal' }),
    profil('p-linxo', 'Linxo', { source: 'linxo', encoding: 'windows-1252', delimiter: '\t', headerRow: 2, columns: { date: 'Date', label: 'Libellé', amount: 'Montant', account: 'Compte', tirelire: 'Tirelire', transferAccount: 'Vers', tags: 'Labels', checkNumber: 'N° de chèque', accountBank: 'Nom de la connexion' }, dateFormat: 'YMD', accountMap: { 'Livret inventé': 'livret', 'Compte ignoré': '' } }),
    profil('p-autre', 'Autre', { source: 'other', delimiter: ',', dateFormat: 'MDY', debitPositive: true }),
    profil('p-barre', 'Barres', { delimiter: '|' }),
    profil('p-auto', 'Tout reconnu', {}),
    profil('p-retire', 'Profil retiré', {}),
  );
  poser(
    'reportTemplates',
    { id: 'r-lie', name: 'Mon logement', follows: 'rental', scope: { categories: ['logement'], accounts: ['acc-principal'] } },
    { id: 'r-perso', name: 'Mes tirelires', description: 'Ce que mes tirelires sont devenues', blocks: [{ block: 'durationTotals', options: { periods: 4 } }, { block: 'goalProgress' }, { block: 'budgetComparison', options: { periods: 3 } }, { block: 'tirelireTransfers', options: { periods: 'all' } }, { block: 'categorySpending' }], scope: { tirelires: ['voyage', 'courses'], flows: ['f-ordre-livret'] } },
    { id: 'r-retire', name: 'Patron retiré', follows: 'general' },
  );

  // Les opérations : trois mois d'un relevé inventé, l'autre côté des virements, et des saisies.
  const importer = (accountId, date, label, amount, plus = {}) => {
    const { rang = 0, ...reste } = plus;
    const normalizedLabel = c.normalizeLabel(label);
    const id = c.operationKey(accountId, date, amount, normalizedLabel, rang);
    poser('operations', { id, accountId, origin: 'imported', date, label, normalizedLabel, amount, state: 'untreated', ...reste });
    return id;
  };
  const courant = (...args) => importer('acc-principal', ...args);
  for (const m of ['2025-12', '2026-01', '2026-02', '2026-03']) {
    courant(`${m}-05`, 'VIR SALAIRE ATELIER', 260000, { postingDate: `${m}-06`, details: 'SALAIRE ATELIER INVENTE', suggestedCategory: 'Revenus', suggestedSubcategory: 'Salaire' });
    courant(`${m}-06`, 'PRLV BAILLEUR INVENTE', -70000, { suggestedCategory: 'Logement' });
    courant(`${m}-11`, 'PRLV ENERGIE INVENTEE', m === '2026-02' ? -11000 : -8000);
    courant(`${m}-14`, 'CARTE HALLES CENTRE', -12000 - 1000 * Number(m.slice(5)));
    if (m !== '2026-03') courant(`${m}-07`, 'VIR EPARGNE MENSUELLE', -25000);
  }
  const credit = importer('livret', '2026-01-08', 'VIR RECU DE COURANT', 25000);
  importer('livret', '2026-02-08', 'VIR RECU DE COURANT', 25000);
  const cafe = [courant('2026-01-15', 'CARTE CAFE DE LA GARE', -320), courant('2026-01-15', 'CARTE CAFE DE LA GARE', -320, { rang: 1 }), courant('2026-01-16', 'CARTE CAFE DE LA GARE', -320)];
  const cheque = courant('2026-02-18', 'CHEQUE 12', -6000, { suggestedTags: ['Travaux', 'Maison inventée'], checkNumber: '0000012' });
  const magasin = courant('2026-02-19', 'CARTE GRAND MAGASIN', -12000, { details: 'TOUT POUR LA MAISON', state: 'locked' });
  courant('2026-03-10', 'REMBOURSEMENT MUTUELLE', 3500);
  courant('2026-03-11', 'AVOIR MAGASIN', 1500);
  courant('2026-03-12', 'LIBRAIRIE DES QUAIS', -1890);
  poser('distinctPairs', c.distinctPair(cafe[0], cafe[1]), c.distinctPair(cafe[1], cafe[2]));
  // Ce que l'import fait ensuite : rapprocher, reconnaître les virements, classer.
  const statementIds = store.load().operations.map((o) => o.id);
  c.ecrireImport(store, { accounts: [], operations: [], resumptions: [], distinctPairs: [], statementIds, from: '2025-12-03', to: '2026-03-20' });
  const une = (label, date) => store.load().operations.find((o) => o.label === label && o.date === date);
  const debit = une('VIR EPARGNE MENSUELLE', '2026-01-07');
  if (debit.transferOperationId !== credit) faire(c.designateTransfer(store.load(), debit.id, 'livret'));

  poser('operations', { ...une('LIBRAIRIE DES QUAIS', '2026-03-12'), oneOff: true, state: 'locked' }, { ...une('AVOIR MAGASIN', '2026-03-11'), oneOff: false, state: 'locked' });

  // Renommée par l'utilisateur (#1026) : son libellé, à côté de celui de la banque.
  poser('operations', { ...une('REMBOURSEMENT MUTUELLE', '2026-03-10'), userLabel: 'Remboursement des lunettes' });

  const saisie = (id, accountId, date, label, amount, plus = {}) => ({ id, accountId, origin: 'manual', date, label, normalizedLabel: c.normalizeLabel(label), amount, state: 'locked', ...plus });
  poser('operations', saisie('s-cheque', 'acc-principal', '2026-02-16', 'Chèque plombier', -6000), saisie('s-especes', 'acc-principal', '2026-03-02', 'Espèces', -2000), saisie('s-joint', 'joint', '2026-03-04', 'Courses à deux', -4400), saisie('s-tirelires', 'acc-principal', '2026-03-05', 'Entre tirelires', 0), saisie('s-retiree', 'acc-principal', '2026-03-06', 'Saisie retirée', -100), saisie('s-gardee', 'acc-principal', '2026-03-13', 'Repas partagé', -3000));
  const part = (id, operationId, share, plus = {}) => ({ id, operationId, share, ...plus });
  poser(
    'subOperations',
    part('p-cheque', 's-cheque', reste, { categoryId: 'maison' }),
    part('p-especes', 's-especes', reste, { categoryId: 'alimentation', tirelireId: 'courses' }),
    part('p-joint', 's-joint', reste, { categoryId: 'alimentation' }),
    part('p-t1', 's-tirelires', fixe(-2500), { tirelireId: 'voyage', replenishment: 'internal' }),
    part('p-t2', 's-tirelires', reste, { tirelireId: 'sante', replenishment: 'external' }),
    part('p-m1', magasin, fixe(-8000), { categoryId: 'maison' }),
    part('p-m2', magasin, reste),
    part('p-m21', magasin, pourCent(25), { parentId: 'p-m2', categoryId: 'alimentation', tirelireId: 'courses' }),
    part('p-m22', magasin, reste, { parentId: 'p-m2', tirelireId: 'sante' }),
    part('p-g1', 's-gardee', pourCent(50), { categoryId: 'alimentation' }),
    part('p-g2', 's-gardee', reste),
  );
  faire(c.resumeEntry(store.load(), cheque, 's-cheque'));
  if (!store.load().operations.some((o) => o.plannedFlowId === 'f-loyer')) throw new Error('Aucune occurrence rapprochée.');

  // Le manque d'une échéance lissé, un autre refusé, une réponse retirée ; une réponse à chaque proposition d'ajustement.
  const manque = c.dueDateShortfalls(store.load(), LU_LE).find((m) => m.needId === 'b-toiture');
  if (!manque) throw new Error('Aucun manque à lisser.');
  c.writeSmoothingAnswer(store, c.smoothingAnswer(store.load(), manque.needId, manque.dueDate, [{ date: '2026-04-03', amount: 8000 }, { date: '2026-05-03', amount: 7000 }]));
  poser('shortfallAnswers', c.refusalAnswer('b-impots', '2026-10-15'), c.refusalAnswer('b-impots', '2027-10-15'));
  const reponse = (kind, sujet, valeur, response, magnitude, plus = {}) => ({ id: `ajustement:${kind}:${valeur}`, kind, [sujet]: valeur, response, magnitude, date: '2026-03-18', ...plus });
  poser(
    'adjustmentAnswers',
    reponse('provisionAtTarget', 'needId', 'b-impots', 'refused', 2500),
    reponse('goalReached', 'needId', 'b-voyage', 'refused', 10000),
    reponse('payoutAdjustment', 'needId', 'b-primes', 'accepted', 1500, { operationId: 's-tirelires' }),
    reponse('deficitCatchUp', 'tirelireId', 'courses', 'refused', 4000),
    reponse('cushionCut', 'periodStart', '2026-03-03', 'refused', 7000),
    reponse('recurringAdjustment', 'tirelireId', 'courses', 'refused', -3000),
    reponse('dueDateAdjustment', 'needId', 'b-toiture', 'refused', 1200),
    reponse('placementAdjustment', 'tirelireId', 'voyage', 'refused', 6000),
    reponse('bufferFull', 'needId', 'b-matelas', 'refused', 2000),
    reponse('bufferSpent', 'needId', 'b-matelas', 'accepted', 3000),
    reponse('goalReached', 'needId', 'b-clos', 'refused', 100),
  );
  // Un ordre permanent gardé tel quel, avec la part demandée de sa tirelire.
  const ordre = store.load().plannedFlows.find((f) => f.id === 'f-ordre-livret');
  const garde = c.computePlan(store.load(), LU_LE).transfers.map((t) => c.keepStandingOrder(t, ordre)).find((f) => f?.kept?.parts?.length);
  if (!garde) throw new Error('Aucun ordre à garder tel quel.');
  poser('plannedFlows', garde);
  for (const [table, id] of [['accounts', 'retire'], ['tirelires', 'retiree'], ['categories', 'vieille'], ['plannedFlows', 'f-retire'], ['automations', 'a-retire'], ['operations', 's-retiree'], ['subOperations', 'p-joint'], ['needs', 'b-clos'], ['shortfallAnswers', 'reponse:b-impots:2027-10-15'], ['adjustmentAnswers', 'ajustement:goalReached:b-clos'], ['distinctPairs', c.distinctPair(cafe[1], cafe[2]).id], ['importProfiles', 'p-retire'], ['reportTemplates', 'r-retire']]) store.remove(table, id);

  // Une version plus récente est passée par ce fichier : ce que celle-ci n'en comprend pas, elle le garde (D100).
  const db = new SQL.Database(store.export());
  db.run(`UPDATE meta SET value = '${c.FORMAT_VERSION + 1}' WHERE key = 'format_version'`);
  db.run(`INSERT INTO meta VALUES ('invente_meta', 'gardé')`);
  const horloge = () => `${String(now()).padStart(13, '0')}:0000:bbbbbbbbbbbb`;
  const [recentes] = db.exec(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT IN ('meta', 'extra_rows')`);
  for (const [nom] of recentes.values) {
    db.run(`ALTER TABLE "${nom}" ADD COLUMN invente_teinte TEXT`);
    const cle = nom === 'settings' ? 'key' : 'id';
    const laquelle = nom === 'sub_operations' ? `id = 'p-g1'` : `rowid = (SELECT min(rowid) FROM "${nom}" WHERE ${nom === 'settings' ? '1' : 'deleted_at IS NULL'})`;
    db.run(`UPDATE "${nom}" SET invente_teinte = 'bleu ' || ${cle}, hlc = '${horloge()}' WHERE ${laquelle}`);
  }
  db.run(`UPDATE automations SET action = json_set(action, '$.inventeEffet', json('{"force":2}')), hlc = '${horloge()}' WHERE id = 'a-halles'`);
  db.run(`INSERT INTO settings (key, value, hlc) VALUES ('inventeReglage', '"doux"', '${horloge()}')`);
  db.run(`CREATE TABLE inventes (id TEXT PRIMARY KEY, nom TEXT, deleted_at TEXT, extra TEXT, hlc TEXT)`);
  db.run(`INSERT INTO inventes (id, nom, hlc) VALUES ('inv-1', 'Une chose inventée', '${horloge()}')`);
  const garantie = await c.LedgerStore.create({ sqlJs: SQL, bytes: db.export(), verifier: true, siteId: SITE, now });
  garantie.setLocal('dataset_key', CLE);
  garantie.setLocal('derniere_sauvegarde', JSON.stringify({ date: LU_LE, marque: c.marqueDesDonnees(garantie) }));

  return { octets: garantie.export(), instance: garantie.instanceState(), paquet: await ecrireLePaquet(c, SQL, garantie), budget: c.ecrireBudgetJson(garantie.load()) };
}
