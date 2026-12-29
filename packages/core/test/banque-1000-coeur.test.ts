/**
 * Lire la banque par Enable Banking (#1000), le cœur : la règle (points 6, 7), depuis quand et le compte lu en entier
 * (points 9 à 11), pas de doublon (points 13 à 15). La banque est simulée, et ses opérations inventées (D84).
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  JOUR_DE_L_EXEMPLE,
  LedgerStore,
  accountBalance,
  addDays,
  alive,
  bankFileAccounts,
  bankReadingPlan,
  bankRow,
  bankStatement,
  computePlan,
  ecrireImport,
  ecrireLeProjet,
  ecritureImport,
  exampleLedger,
  exportBundleFor,
  importBundle,
  linkBankAccount,
  lireReleve,
  openBankSession,
  preparerReleve,
  profilDuReleve,
  readBankAccounts,
  readBankFile,
  readBankKey,
  relireReleve,
  requestBankAccess,
  sameOperationPairs,
  acceptSamePair,
  writeEcriture,
  saveBankApp,
  type BankTransaction,
  type Ledger,
} from '../src/index.js';
import { APP, BanqueSimulee, op, PEM, RETOUR } from './banque-simulee-1000.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
const BANQUE = { name: 'Banque inventée', country: 'FR' };
const MAINTENANT = Date.parse(`${JOUR_DE_L_EXEMPLE}T12:00:00Z`);

async function deuxInstances(): Promise<[LedgerStore, LedgerStore]> {
  const origine = await relie({ sqlJs: SQL, siteId: 'origine' });
  ecrireLeProjet(origine, exampleLedger());
  const octets = origine.export();
  const ouvrir = (siteId: string) => relie({ sqlJs: SQL, bytes: octets, instance: { siteId } });
  return [await ouvrir('aaaa'), await ouvrir('bbbb')];
}
const vers = (de: LedgerStore, a: LedgerStore) => importBundle(a, JSON.parse(JSON.stringify(exportBundleFor(de, undefined, 'X')))).conflicts;
const synchroniser = (a: LedgerStore, b: LedgerStore) => [...vers(a, b), ...vers(b, a), ...vers(a, b)];

/** Renseigne l'application, donne l'accord, et rattache le premier compte au compte principal. */
async function accorder(store: LedgerStore, banque: BanqueSimulee) {
  const cle = await readBankKey(PEM);
  if (!cle.ok) throw new Error(cle.message);
  expect(saveBankApp(store, { appId: APP, key: cle.key, redirectUrl: RETOUR })).toEqual({ ok: true });
  const sending = { fetch: banque.fetch, now: () => MAINTENANT };
  await requestBankAccess(store, BANQUE, sending);
  await openBankSession(store, store.load(), banque.retour(), sending);
}
const plan = (store: LedgerStore, since?: string) => bankReadingPlan(store, store.load(), JOUR_DE_L_EXEMPLE, MAINTENANT, since);
const lire = (store: LedgerStore, banque: BanqueSimulee, since?: string) => readBankAccounts(store, plan(store, since), { fetch: banque.fetch, now: () => MAINTENANT });
/** L'utilisateur dit « même opération » de chaque doublon probable. */
const oui = (d: Record<number, boolean>) => Object.fromEntries(Object.keys(d).map((k) => [k, true]));
/** Lit, puis importe comme un relevé ; rend l'aperçu et le nombre d'opérations importées. */
async function lireEtImporter(store: LedgerStore, banque: BanqueSimulee, since?: string) {
  const { reading } = await lire(store, banque, since);
  const { lecture, accounts } = readBankFile(new TextEncoder().encode(JSON.stringify(reading)))!;
  const ledger = store.load();
  const comptes = bankFileAccounts(store, ledger, accounts);
  const p = preparerReleve(ledger, { ofx: lecture, comptes });
  if (!p.ok) throw new Error(p.message);
  const e = ecritureImport(ledger, { prep: p.prep, decisions: oui(p.decisions), comptes, remember: {} });
  if (e.operations.length) ecrireImport(store, e);
  return { counts: p.prep.counts, importees: e.operations.length };
}
async function importerCsv(store: LedgerStore, lignes: Array<[string, string, string]>) {
  const texte = ['Date;Libellé;Montant', ...lignes.map(([d, l, m]) => `${d.split('-').reverse().join('/')};${l};${m.replace('.', ',')}`)].join('\n');
  const releve = await lireReleve(new TextEncoder().encode(texte), 'r.csv');
  if (releve.format === 'ofx') throw new Error('OFX');
  const ledger = store.load();
  const r = relireReleve(ledger, releve.rows, profilDuReleve(ledger, releve.rows, 'r.csv', 'profil').profile);
  const profile = { ...r.profile, accountId: P };
  const p = preparerReleve(ledger, { parsed: r.parsed, profile });
  if (!p.ok) throw new Error(p.message);
  ecrireImport(store, ecritureImport(ledger, { prep: p.prep, decisions: oui(p.decisions), profile, comptes: {}, remember: {} }));
  return p.prep.counts;
}
const solde = (l: Ledger) => accountBalance(l.accounts.find((a) => a.id === P)!, l, JOUR_DE_L_EXEMPLE);
const J = (n: number) => addDays(JOUR_DE_L_EXEMPLE, -n);

/** Une banque dont le premier compte est, par son numéro, le compte principal de l'exemple. */
async function decor(operations: unknown[]) {
  const banque = new BanqueSimulee();
  const [a, b] = await deuxInstances();
  for (const s of [a, b]) s.upsert('accounts', { ...s.load().accounts.find((x) => x.id === P)!, accountNumber: 'FR7600000000000000000000001' });
  synchroniser(a, b);
  banque.comptes = [{ hash: 'h-courant', iban: 'FR7600000000000000000000001', operations }];
  return { banque, a, b };
}

describe('[niveau 4] #1000 · 6, 7. la règle : ce qu’une opération devient', () => {
  const T = op('2026-03-05', '-12.30', 'CARTE X1 EPICERIE') as BankTransaction;
  const ligne = (plus: Record<string, unknown>) => bankRow({ ...T, ...plus } as BankTransaction, 7, 'h');

  it('6 · la date, sa comptabilisation, le montant et le sens', () => {
    expect(ligne({})).toEqual({ row: { line: 7, date: '2026-03-05', label: 'CARTE X1 EPICERIE', amount: -1230, accountKey: 'h' } });
    expect(ligne({ transaction_date: '2026-03-02' })).toMatchObject({ row: { date: '2026-03-02', valueDate: '2026-03-05' } });
    expect(ligne({ transaction_date: null })).toMatchObject({ row: { date: '2026-03-05' } });
    expect(ligne({ transaction_date: null, booking_date: '', value_date: '2026-03-06' })).toMatchObject({ row: { date: '2026-03-06' } });
    expect(ligne({ credit_debit_indicator: 'CRDT' })).toMatchObject({ row: { amount: 1230 } });
    for (const [amount, cents] of [['5', 500], ['5.1', 510], ['5.10000', 510], [5.1, 510], ['0.00', 0]] as const) expect(ligne({ transaction_amount: { amount, currency: 'EUR' }, credit_debit_indicator: 'CRDT' })).toMatchObject({ row: { amount: cents } });
  });

  it('6 · le libellé, dans l’ordre des défauts, et le libellé complet', () => {
    const autre = { creditor: { name: 'Épicerie du Coin' }, debtor: { name: 'M. Inventé' } };
    expect(ligne({ ...autre, remittance_information: [' VIR ', '', 'LOYER '] })).toMatchObject({ row: { label: 'VIR LOYER', fullLabel: 'VIR LOYER Épicerie du Coin' } });
    expect(ligne({ ...autre, credit_debit_indicator: 'CRDT' })).toMatchObject({ row: { fullLabel: 'CARTE X1 EPICERIE M. Inventé' } });
    expect(ligne({ ...autre, remittance_information: ['CB EPICERIE DU COIN 12'] })).not.toHaveProperty('row.fullLabel');
    expect(ligne({ ...autre, remittance_information: [] })).toEqual({ row: { line: 7, date: '2026-03-05', label: 'Épicerie du Coin', amount: -1230, accountKey: 'h' } });
    expect(ligne({ remittance_information: null, bank_transaction_code: { description: 'Frais' } })).toMatchObject({ row: { label: 'Frais' } });
    expect(ligne({ remittance_information: [' '] })).toMatchObject({ row: { label: 'Opération sans libellé' } });
  });

  it('7 · ce qui n’est pas comptabilisé s’écarte ; ce qui ne se lit pas se dit, avec sa raison', () => {
    for (const status of ['PDNG', 'HOLD', undefined]) expect(ligne({ status })).toEqual({ notBooked: true });
    expect(ligne({ transaction_date: null, booking_date: null })).toEqual({ error: 'Date absente.' });
    expect(ligne({ transaction_date: '2026-02-31' })).toMatchObject({ error: expect.stringContaining('2026-02-31') });
    expect(ligne({ transaction_date: null, booking_date: '2026-02-31', value_date: '2026-03-01' })).toHaveProperty('error');
    expect(ligne({ booking_date: '2026-02-31' })).toEqual({ row: { line: 7, date: '2026-03-05', label: 'CARTE X1 EPICERIE', amount: -1230, accountKey: 'h' } });
    for (const amount of [undefined, '', '12,30', '12.345', 'abc', '1e3']) expect(ligne({ transaction_amount: { amount, currency: 'EUR' } })).toMatchObject({ error: expect.stringContaining('Montant') });
    expect(ligne({ transaction_amount: { amount: '5.00', currency: 'USD' } })).toMatchObject({ error: expect.stringContaining('USD') });
    expect(ligne({ credit_debit_indicator: undefined })).toMatchObject({ error: expect.stringContaining('Sens absent') });
    const { lecture, notBooked } = bankStatement([{ bank: BANQUE, key: 'h', name: 'C', currency: 'EUR', transactions: [T, { ...T, status: 'PDNG' }, { ...T, transaction_date: 'x' }, T] }]);
    expect([lecture.rows.map((r) => r.line), lecture.errors.map((e) => e.line), notBooked]).toEqual([[1, 4], [3], 1]);
  });
});

describe('[niveau 4] #1000 · 9 à 11. lire un compte en entier, ou pas du tout', () => {
  it('9 · depuis dix jours avant la dernière importée, sinon le solde initial, sinon tout ; une date donnée ne fait que remonter', async () => {
    const { banque, a } = await decor([]);
    await accorder(a, banque);
    const derniere = alive(a.load().operations).filter((o) => o.origin === 'imported' && o.accountId === P).map((o) => o.date).sort().at(-1)!;
    expect(plan(a)[0]).toMatchObject({ accountId: P, lastImported: derniere, from: addDays(derniere, -10) });
    expect(plan(a, '2020-01-01')[0]!.from).toBe('2020-01-01');
    expect(plan(a, derniere)[0]!.from).toBe(addDays(derniere, -10));
    for (const o of alive(a.load().operations)) if (o.origin === 'imported' && o.accountId === P) a.remove('operations', o.id);
    const compte = a.load().accounts.find((x) => x.id === P)!;
    expect(plan(a)[0]!.from).toBe(compte.openingDate);
    const { openingDate: _d, openingBalance: _s, ...sans } = compte;
    a.upsert('accounts', sans);
    expect(plan(a)[0]).not.toHaveProperty('from');
    await lire(a, banque);
    expect(banque.appels.at(-1)!.query).toEqual({ strategy: 'longest' });
  });

  it('9 · la banque refuse de remonter aussi loin : relue au plus loin permis, et dit', async () => {
    const { banque, a } = await decor([op(J(100), '-1.00', 'TROP VIEUX'), op(J(20), '-2.00', 'GARDE')]);
    await accorder(a, banque);
    banque.plusLoin = J(90);
    const { reading } = await lire(a, banque, J(200));
    expect(reading.accounts[0]).toMatchObject({ from: J(200), shortened: true, transactions: [expect.objectContaining({ remittance_information: ['GARDE'] })] });
  });

  it('10 · toutes les pages se lisent, une vide au milieu comprise ; une page manque : rien de ce compte, les autres restent', async () => {
    const { banque, a } = await decor([1, 2, 3, 4, 5].map((n) => op(J(n), `-${n}.00`, `PAIEMENT ${n}`)));
    banque.comptes.push({ hash: 'h-livret', operations: [op(J(1), '3.00', 'INTERETS')] });
    await accorder(a, banque);
    const autre = alive(a.load().accounts).find((x) => x.id !== P)!.id;
    expect(linkBankAccount(a, a.load(), BANQUE, 'h-livret', autre)).toBeUndefined();
    banque.taillePage = 2;
    banque.interception = (x) => (x.query['continuation_key'] === '2' ? BanqueSimulee.json({ transactions: [], continuation_key: '2bis' }) : undefined);
    const repondre = banque.interception;
    banque.interception = (x) => (x.query['continuation_key'] === '2bis' ? BanqueSimulee.json({ transactions: banque.comptes[0]!.operations.slice(2), continuation_key: null }) : repondre(x));
    expect((await lire(a, banque)).reading.accounts.map((c) => c.transactions.length)).toEqual([5, 1]);
    for (const [panne, raison] of [
      ['coupe', 'unreachable'],
      [BanqueSimulee.erreur('ASPSP_RATE_LIMIT_EXCEEDED', 429), 'limit'],
      [BanqueSimulee.erreur('EXPIRED_SESSION', 401), 'ended'],
      [BanqueSimulee.json({ transactions: [], continuation_key: '2' }), 'unreadable'],
      [new Response('<html>'), 'unreadable'],
    ] as const) {
      const [x, y] = [a.getLocal('banque'), plan(a)];
      banque.interception = (q) => (q.query['continuation_key'] ? (typeof panne === 'string' ? panne : panne.clone()) : undefined);
      const { reading, outcomes } = await readBankAccounts(a, y, { fetch: banque.fetch, now: () => MAINTENANT });
      expect(outcomes[0]).toMatchObject({ failure: { reason: raison } });
      expect(reading.accounts.map((c) => c.key)).toEqual(raison === 'limit' || raison === 'unreadable' ? ['h-livret'] : []);
      a.setLocal('banque', x);
    }
  });
});

describe('[niveau 4] #1000 · 13 à 15. pas de doublon', () => {
  const JOURS = [op(J(3), '-9.90', 'CAFE INVENTE'), op(J(3), '-9.90', 'CAFE INVENTE', { entry_reference: 'autre' }), op(J(2), '-41.20', 'CARTE LIBRAIRIE INVENTEE'), op(J(1), '15.00', 'REMBOURSEMENT INVENTE')];

  it('13 · relire ne propose rien et ne change pas une ligne ; deux paiements identiques restent deux ; ni la référence ni l’ordre ne comptent', async () => {
    const { banque, a } = await decor(JOURS);
    await accorder(a, banque);
    expect((await lireEtImporter(a, banque)).importees).toBe(4);
    const avant = Buffer.from(a.export());
    for (const suivantes of [JOURS, [...JOURS].reverse().map((o, i) => ({ ...o, entry_reference: i % 2 ? undefined : `neuve-${i}` }))]) {
      banque.comptes[0]!.operations = suivantes;
      expect(await lireEtImporter(a, banque)).toMatchObject({ importees: 0, counts: { exact: 4, new: 0, probable: 0 } });
    }
    expect(Buffer.from(a.export()).equals(avant)).toBe(true);
    expect(alive(a.load().operations).filter((o) => o.label === 'CAFE INVENTE')).toHaveLength(2);
  });

  it('14 · deux instances lisent, chacune par son accord, à des moments différents : après la synchronisation, tout est celui d’une seule lecture', async () => {
    const { banque, a, b } = await decor(JOURS.slice(0, 3));
    const [seule] = [(await decor(JOURS)).a];
    await accorder(a, banque);
    await lireEtImporter(a, banque);
    banque.comptes[0]!.operations = [...JOURS].reverse();
    await accorder(b, banque);
    expect(new Set(banque.appels.filter((x) => x.chemin.startsWith('/accounts')).map((x) => x.chemin)).size).toBe(1);
    await lireEtImporter(b, banque);
    expect(new Set(banque.appels.filter((x) => x.chemin.startsWith('/accounts')).map((x) => x.chemin)).size).toBe(2);
    expect(synchroniser(a, b)).toEqual([]);
    await accorder(seule, banque);
    await lireEtImporter(seule, banque);
    const lu = (s: LedgerStore) => {
      const l = s.load();
      const ops = alive(l.operations).map((o) => JSON.stringify([o.id, o.date, o.label, o.amount, o.state, o.plannedFlowId, o.transferOperationId])).sort();
      return { ops, soldes: l.accounts.map((x) => accountBalance(x, l, JOUR_DE_L_EXEMPLE)), plan: computePlan(l, JOUR_DE_L_EXEMPLE), paires: sameOperationPairs(l).length };
    };
    const { paires } = lu(seule);
    for (const s of [a, b]) expect(lu(s)).toEqual({ ...lu(seule), paires });
    expect(sameOperationPairs(a.load()).filter((p) => [p.firstId, p.secondId].some((id) => a.load().operations.find((o) => o.id === id)!.label.includes('INVENTE')))).toEqual([]);
  });

  const CSV: Array<[string, string, string]> = [[J(2), 'CB LIBRAIRIE INVENTEE', '-41.20'], [J(1), 'VIR REMBOURSEMENT INVENTE', '15.00']];
  it.each([true, false])('15 · entre une lecture et un fichier, à l’aperçu : proposé une fois, dans un sens comme dans l’autre (banque d’abord : %s)', async (banqueDAbord) => {
    const { banque, a } = await decor(JOURS.slice(2));
    await accorder(a, banque);
    const avant = solde(a.load());
    const probable = banqueDAbord ? (await lireEtImporter(a, banque), (await importerCsv(a, CSV)).probable) : (await importerCsv(a, CSV), (await lireEtImporter(a, banque)).counts.probable);
    expect(probable).toBe(2);
    expect(solde(a.load())).toBe(avant - 4120 + 1500);
  });

  it('15 · après la synchronisation, chaque mouvement se propose une fois ; acceptées, les soldes d’un seul relevé', async () => {
    const { banque, a, b } = await decor(JOURS.slice(2));
    await accorder(a, banque);
    const avant = solde(a.load());
    await lireEtImporter(a, banque);
    await importerCsv(b, CSV);
    synchroniser(a, b);
    const paires = () => sameOperationPairs(b.load()).filter((p) => b.load().operations.find((o) => o.id === p.firstId)!.label.includes('INVENTE'));
    expect(paires()).toHaveLength(2);
    for (let p = paires()[0]; p; p = paires()[0]) {
      const r = acceptSamePair(b.load(), p.firstId, p.secondId);
      if (!r.ok) throw new Error(r.message);
      writeEcriture(b, r.patch);
    }
    synchroniser(a, b);
    for (const s of [a, b]) expect(solde(s.load())).toBe(avant - 4120 + 1500);
  });
});
