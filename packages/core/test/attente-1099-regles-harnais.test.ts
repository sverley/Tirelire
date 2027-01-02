// Harnais d'audit de #1099, hors registre : les règles d'une opération en attente, ce que l'appareil en garde, et ce qu'en lisent la ligne
// de commande et le copilote. Tests du codeur retenus et complétés par l'auditeur ; au registre : `attente-1099-harnais.test.ts`.
// Les numéros sont ceux du « Fait quand ». Tout y est inventé (D84), sur l'exemple (D108).
import { describe, expect, it } from 'vitest';
import {
  accountBalance, addDays, alive, bankRow, bankStatement, bilanPeriods, computePlan, exampleLedger, exportBundleFor, forecastFromReading, JOUR_DE_L_EXEMPLE,
  linkBankAccount, missingFlows, normalizeLabel, readBankAccounts, readCurrentSpending, removeBank, withPendingReadings, type Ledger, type Operation, type PendingOperation,
} from '../src/index.js';
import { accorder, banque, banqueNeuve, BANQUE, decor, envoi, finie, J, lire, P, plan, pret, terminal } from './banque-1000-essai.js';
import { op } from './banque-simulee-1000.js';
import { jouer, page, reussi } from './copilote-615.js';
import { JOUR, saison } from './solde-au-livre-1050-donnees.js';

const LU = JOUR_DE_L_EXEMPLE;
const attend = (date: string, label: string, amount: number): PendingOperation => ({ date, label, amount });
const avec = (operations: PendingOperation[], l = exampleLedger(), accountId = P, readOn = LU): Ledger => ({ ...l, pending: [{ accountId, readOn, operations }] });
const prevu = (l: Ledger, n = 0, today = LU, id = P) => forecastFromReading(l, bilanPeriods(l, today)[n]!, today).accounts.find((a) => a.id === id)!;
const enAttente = (l: Ledger, n = 0, today = LU, id = P) => prevu(l, n, today, id).movements.filter((m) => m.origin === 'attente').map((m) => m.label);
const ligne = (id: string, date: string, label: string, amount: number, plus: Partial<Operation> = {}): Operation => ({ id, accountId: P, date, label, normalizedLabel: normalizeLabel(label), amount, origin: 'imported', state: 'untreated', ...plus });
const plus = (l: Ledger, ...ops: Operation[]): Ledger => ({ ...l, operations: [...l.operations, ...ops] });

describe('[niveau 2] #1099 · ce qui est en attente, lu de la banque', () => {
  const T = op('2026-03-05', '-12.30', 'CARTE INVENTEE');
  const lue = (plus: object) => bankRow({ ...T, ...plus } as never, 1, 'h', '2026-03-09');

  it('1. PDNG, OTHR, HOLD, SCHD en attente, par la règle du relevé ; sans date lisible, le jour de la lecture ; BOOK inchangé', () => {
    for (const status of ['PDNG', 'OTHR', 'HOLD', 'SCHD']) expect(lue({ status }), status).toEqual({ pending: expect.objectContaining({ date: '2026-03-05', label: 'CARTE INVENTEE', amount: -1230 }) });
    expect(lue({ status: 'OTHR', transaction_date: null })).toMatchObject({ pending: { date: '2026-03-05' } });
    for (const d of [null, '2026-02-31']) expect(lue({ status: 'OTHR', transaction_date: d, booking_date: null })).toMatchObject({ pending: { date: '2026-03-09' } });
    expect(lue({})).toEqual({ row: { line: 1, date: '2026-03-05', label: 'CARTE INVENTEE', amount: -1230, accountKey: 'h' } });
  });

  it('1. le reste est laissé de côté, avec sa raison : annulée, refusée, statut absent ou inconnu, montant, sens ou devise illisible', () => {
    for (const p of [{ status: 'CNCL' }, { status: 'RJCT' }, { status: undefined }, { status: 'AUTRE' }, { status: 'PDNG', credit_debit_indicator: undefined }, { status: 'PDNG', transaction_amount: { amount: 'x', currency: 'EUR' } }, { status: 'PDNG', transaction_amount: { amount: '1.00', currency: 'USD' } }])
      expect(lue(p), JSON.stringify(p)).toEqual({ leftAside: expect.stringMatching(/\S/) });
    const s = bankStatement([{ bank: BANQUE, key: 'h', name: 'C', currency: 'EUR', transactions: [T, { ...T, status: 'OTHR' }, { ...T, status: 'CNCL' }] as never }], '2026-03-09');
    expect([s.lecture.rows.length, s.lecture.errors.length, s.pending.length, s.leftAside.length]).toEqual([1, 0, 1, 1]);
  });
});

describe('[niveau 2] #1099 · ce qu’elle fait au solde prévu', () => {
  const sans = prevu(exampleLedger());

  it('5. elle compte à sa date, passée ou à venir, dans le solde prévu et le manque ; elle va au non affecté (I2)', () => {
    const l = avec([attend(J(1), 'BOULANGERIE INVENTEE', -1_111), attend(addDays(LU, 3), 'CINEMA INVENTE', -900_000)]);
    const p = prevu(l);
    expect(p.end).toBe(sans.end - 901_111);
    expect(p.start).toBe(sans.start);
    expect(p.unallocated).toBe(sans.unallocated! - 901_111);
    expect(p.hosted).toEqual(sans.hosted);
    expect(p.shortfall).toEqual({ date: '2026-09-15', amount: sans.end - 901_111 });
    expect(p.movements).toContainEqual({ date: J(1), label: 'BOULANGERIE INVENTEE', amount: -1_111, origin: 'attente' });
    expect(enAttente(l, 1)).toHaveLength(2);
    expect(enAttente(avec([attend('2026-01-02', 'D’AVANT L’OUVERTURE', -500)]))).toEqual([]);
    expect(enAttente(avec([attend(addDays(LU, 40), 'PERIODE SUIVANTE', -500)]))).toEqual([]);
  });

  it('6. ni solde réel, ni tirelire, ni plan, ni alerte d’attendu, ni suivi ne changent ; rien ne paraît dans les opérations', () => {
    const l0 = exampleLedger();
    for (const id of [P, 'acc-marie']) {
      const l = avec([attend(J(1), 'BOULANGERIE INVENTEE', -1_111)], l0, id);
      const [a, b] = [forecastFromReading(l0, bilanPeriods(l0, LU)[1]!, LU), forecastFromReading(l, bilanPeriods(l, LU)[1]!, LU)];
      expect(b.tirelires).toEqual(a.tirelires);
      const su = (f: typeof a) => f.accounts.map(({ id: i, start, tracked, knownUntil, awaited, unknownBalance }) => ({ i, start, tracked, knownUntil, awaited, unknownBalance }));
      expect(su(b)).toEqual(su(a));
      const compte = l.accounts.find((x) => x.id === id)!;
      expect(accountBalance(compte, l, LU)).toBe(accountBalance(compte, l0, LU));
      for (const { start } of bilanPeriods(l0, LU)) {
        const [x, y] = [computePlan(l0, start, LU), computePlan(l, start, LU)];
        expect([y.transfers, y.lines]).toEqual([x.transfers, x.lines]);
      }
      const attendus = (x: Ledger) => missingFlows(x, J(200), LU);
      expect(attendus(l)).toEqual(attendus(l0));
      expect(readCurrentSpending(l, LU)).toEqual(readCurrentSpending(l0, LU));
      expect(l.operations).toBe(l0.operations);
    }
  });

  it('7. une opération importée qui lui ressemble l’écarte, une seule fois ; un autre compte, un autre montant, non', () => {
    const deux = [attend(J(1), 'CARTE INVENTEE', -700), attend(J(1), 'CARTE INVENTEE', -700)];
    const dixSept = ligne('x1', J(2), 'CARTE INVENTEE', -700);
    expect(enAttente(avec(deux))).toHaveLength(2);
    expect(enAttente(avec(deux, plus(exampleLedger(), dixSept)))).toHaveLength(1);
    expect(enAttente(avec(deux, plus(exampleLedger(), dixSept, { ...dixSept, id: 'x2' })))).toEqual([]);
    expect(enAttente(avec(deux, plus(exampleLedger(), { ...dixSept, amount: -701 }, { ...dixSept, id: 'x2', accountId: 'acc-livret' }, { ...dixSept, id: 'x3', date: J(9) })))).toHaveLength(2);
  });

  it('7. une saisie du même montant, à trois jours près, l’écarte ; datée d’après la fin du solde prévu, non', () => {
    const saisie = (date: string) => ligne('s1', date, 'Ce que j’ai noté', -700, { origin: 'manual' });
    const une = (date: string, s: string) => avec([attend(date, 'CARTE INVENTEE', -700)], plus(exampleLedger(), saisie(s)));
    expect(enAttente(une(J(1), J(4)))).toEqual([]);
    expect(enAttente(une(J(1), J(5)))).toHaveLength(1);
    const fin = bilanPeriods(exampleLedger(), LU)[0]!.end;
    const l = une(fin, addDays(fin, 2));
    expect([enAttente(l), enAttente(l, 1)]).toEqual([['CARTE INVENTEE'], []]);
  });

  it('7. l’occurrence prévue qu’elle réaliserait l’écarte et compte pour son propre montant ; une seconde compte ; déjà servie, elle n’est pas disputée', () => {
    const caf = attend(LU, 'VIR CAF', 10_000);
    expect(prevu(avec([caf])).movements).toEqual(sans.movements);
    expect(enAttente(avec([caf, { ...caf }]))).toEqual(['VIR CAF']);
    const credit = attend(LU, 'ECHEANCE PRET IMMOBILIER BIS', -95_001);
    expect(enAttente(avec([credit]))).toHaveLength(1);
  });

  it('7. l’occurrence d’après la fin du solde prévu n’écarte rien : jamais deux fois, jamais zéro ; un virement prévu l’écarte de ses deux comptes', () => {
    const fin = bilanPeriods(exampleLedger(), LU)[0]!.end;
    const salaire = avec([attend(fin, 'VIR SALAIRE SEPTEMBRE', 340_000)]);
    expect([enAttente(salaire), enAttente(salaire, 1)]).toEqual([['VIR SALAIRE SEPTEMBRE'], []]);
    const debut = addDays(fin, 1);
    expect(enAttente(avec([attend(debut, 'VIR PERM TIRELIRE LIVRET A', -60_000)]), 1)).toEqual([]);
    const l = exampleLedger();
    const arrivee = avec([attend(debut, 'VIREMENT RECU', 60_000)], l, 'acc-livret');
    expect(enAttente(arrivee, 1, LU, 'acc-livret')).toEqual([]);
  });

  it('7. une saison se lit d’un bloc (#626) : ses versements en attente lui reviennent tous, et elle compte pour ce qui en reste attendu', () => {
    const l = saison();
    const deux = [attend(JOUR, 'LOCATION MAI', 60_000), attend(JOUR, 'LOCATION MAI BIS', 30_000)];
    const lu = (x: Ledger) => prevu(x, 0, JOUR);
    const avecElles = avec(deux, l, P, JOUR);
    expect(lu(l).movements.length).toBeGreaterThan(0);
    expect(lu(avecElles)).toEqual(lu(l));
    expect(enAttente(avec([attend(JOUR, 'AUTRE RECETTE', 30_000)], l, P, JOUR), 0, JOUR)).toEqual(['AUTRE RECETTE']);
  });

  it('7. datée d’après la fin du solde prévu, elle n’y compte pas, et n’y prend la place d’aucune autre', () => {
    const fin = bilanPeriods(exampleLedger(), LU)[0]!.end;
    const l = avec([attend(addDays(fin, 1), 'CARTE INVENTEE', -700), attend(fin, 'CARTE INVENTEE', -700)], plus(exampleLedger(), ligne('s1', fin, 'Noté', -700, { origin: 'manual' })));
    expect([enAttente(l), enAttente(l, 1)]).toEqual([[], ['CARTE INVENTEE']]);
  });

  it('8. elle vaut du jour de la lecture au septième qui suit', () => {
    const l = avec([attend(J(1), 'BOULANGERIE INVENTEE', -1_111)]);
    expect([-1, 0, 7, 8].map((n) => enAttente(l, 0, addDays(LU, n)).length)).toEqual([0, 1, 1, 0]);
  });
});

describe('[niveau 2] #1099 · ce que l’appareil en garde', () => {
  const PLEIN = () => [op(J(2), '-4.00', 'COMPTABILISEE'), op(J(1), '-3.00', 'A VENIR', { status: 'OTHR' })];
  const gardees = (s: { getLocal(k: string): string | undefined; load(): Ledger }) => (s.load().pending ?? []).flatMap((p) => p.operations.map((o) => o.label));

  it('2, 3. une lecture remplace la liste, même par aucune, sans import ; une lecture qui échoue la garde ; rien n’en sort', async () => {
    const { banque, a } = await decor(PLEIN());
    await accorder(a, banque);
    const avant = JSON.stringify({ ...a.load(), pending: undefined });
    await lire(a, banque);
    expect(gardees(a)).toEqual(['A VENIR']);
    expect(JSON.stringify({ ...a.load(), pending: undefined })).toBe(avant);
    const texte = Buffer.from(a.export()).toString('latin1') + JSON.stringify(exportBundleFor(a, undefined, 'X'));
    expect(texte).not.toContain('A VENIR');
    expect(a.getLocal('banque-journal')).not.toContain('A VENIR');
    const plans = plan(a);
    banque.interception = () => finie();
    await readBankAccounts(a, plans, envoi(banque));
    expect(gardees(a)).toEqual(['A VENIR']);
    delete banque.interception;
    const b = await decor(PLEIN());
    await accorder(b.a, b.banque);
    await lire(b.a, b.banque);
    b.banque.comptes[0]!.operations = [op(J(1), '-5.00', 'AUTRE ATTENTE', { status: 'PDNG' })];
    await lire(b.a, b.banque);
    expect(gardees(b.a)).toEqual(['AUTRE ATTENTE']);
    b.banque.comptes[0]!.operations = [];
    await lire(b.a, b.banque);
    expect([gardees(b.a), b.a.getLocal('banque-attente')]).toEqual([[], undefined]);
  });

  it('2. comptabilisée puis importée, elle ne compte plus deux fois avant la lecture suivante', async () => {
    const { banque, a } = await decor(PLEIN());
    await accorder(a, banque);
    await lire(a, banque);
    expect(enAttente(a.load())).toEqual(['A VENIR']);
    a.upsert('operations', ligne('csv', J(1), 'A VENIR', -300));
    expect(enAttente(a.load())).toEqual([]);
  });

  it('4. elle s’efface quand le lien change ou s’ôte, et quand la banque se retire', async () => {
    const neuf = async () => {
      const d = await decor(PLEIN());
      await accorder(d.a, d.banque);
      await lire(d.a, d.banque);
      expect(gardees(d.a)).toHaveLength(1);
      return d;
    };
    const autre = alive(exampleLedger().accounts).find((x) => x.id !== P)!.id;
    for (const vers of [autre, undefined]) {
      const { a } = await neuf();
      linkBankAccount(a, a.load(), BANQUE, 'h-courant', vers as never);
      expect(a.getLocal('banque-attente')).toBeUndefined();
    }
    for (const quoi of [BANQUE, 'all'] as const) {
      const { a, banque } = await neuf();
      await removeBank(a, quoi, envoi(banque));
      expect(a.getLocal('banque-attente')).toBeUndefined();
    }
  });

  it('3. un état illisible ne casse rien : il n’y a pas d’opération en attente', () => {
    const l = exampleLedger();
    for (const x of ['{', '{}', '[1, null]', '[{"bank":1}]']) expect(withPendingReadings({ getLocal: () => x }, l)).toBe(l);
  });
});

describe('[niveau 2] #1099 · par la ligne de commande', () => {
  banqueNeuve();

  it('15. lire-banque distingue en attente et laissées de côté, et dit pourquoi elle part de sa date ; situation et plan comptent les mêmes ; importer ne les importe pas', async () => {
    const t = await pret();

    banque.comptes[0]!.operations = [op(J(2), '-41.20', 'CARTE INVENTEE'), op(J(1), '-3.00', 'A VENIR', { status: 'OTHR' }), op(J(1), '-9.00', 'ANNULEE', { status: 'CNCL' })];
    const lu = async () => (await t.jouer('situation', '--date', LU)).json()['forecast'].accounts.find((a: any) => a.id === P);
    const avant = await lu();
    const l = await t.valider('lire-banque', '--vers', 'lecture.json');
    expect(l.code, l.erreur).toBe(0);
    expect(l.json()['read'][0]).toMatchObject({ operations: 1, pending: [{ date: J(1), label: 'A VENIR', amount: -300 }], leftAside: [expect.stringMatching(/\S/)], fromText: expect.stringContaining('10 jours avant sa dernière opération importée') });
    const apres = await lu();
    expect(apres.end).toBe(avant.end - 300);
    expect(apres.movements).toContainEqual(expect.objectContaining({ label: 'A VENIR', origin: 'attente', amount: -300 }));
    const i = (await t.jouer('importer', '--releve', 'lecture.json')).json();
    expect(i).toMatchObject({ readable: 1, pending: [{ label: 'A VENIR' }], leftAside: [expect.any(String)], toImport: 1 });
    // Sans rien à importer, elle dit comme l'écran ce que la banque a donné d'autre.
    banque.comptes[0]!.operations = banque.comptes[0]!.operations.slice(1);
    expect((await t.valider('lire-banque', '--vers', 'rien.json')).code).toBe(0);
    const rien = await t.jouer('importer', '--releve', 'rien.json');
    expect([rien.code, rien.erreur]).toEqual([1, expect.stringContaining('1 opération est en attente et 1 opération est de côté')]);
    await t.valider('retirer-banque', '--tout');
    expect((await lu()).end).toBe(avant.end);
  });

  it('15. sans lecture de la banque, aucune lecture ne change (U1, U2)', async () => {
    const t = await terminal();
    const r = await t.jouer('situation', '--date', LU);
    expect(r.code, r.erreur).toBe(0);
    expect(r.sortie).not.toContain('"attente"');
  });

  it('15. le copilote lit, des données de la page, ce que l’écran montre', async () => {
    const s = await page();
    s.setLocal('banque-attente', JSON.stringify([{ bank: BANQUE, key: 'h', accountId: P, readOn: LU, operations: [attend(J(1), 'BOULANGERIE INVENTEE', -1_111)] }]));
    const compte = reussi(await jouer(s, 'situation')).rendu.forecast.accounts.find((a: any) => a.id === P);
    expect(compte).toMatchObject({ end: prevu(s.load()).end });
    expect(compte.movements).toContainEqual(expect.objectContaining({ date: J(1), label: 'BOULANGERIE INVENTEE', amount: -1_111, origin: 'attente' }));
    expect(JSON.stringify(reussi(await jouer(s, 'operations')).rendu)).not.toContain('BOULANGERIE INVENTEE');
  });
});
