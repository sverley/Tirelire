/**
 * Harnais d'audit de #624 — une charge à montant variable se déclare par son total de l'année, et sa
 * réserve absorbe les factures fortes : le cœur et la ligne de commande. Composé des tests du codeur,
 * complétés (« ajouté par l'auditeur »). Données inventées (D84) : celles du constat de l'issue.
 *
 * Niveaux (D83), par le besoin couvert :
 * - 1 · une promesse tombe : la ligne de commande fait et lit la même chose (I12, point 6) ;
 * - 2 · un cas est faux : la déclaration, la proposition de D96 et l'année face au total (points 1 à 5, 7).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  TirelireSection,
  computePlan,
  emptyLedger,
  euros,
  needPanelFields,
  newNeedPanel,
  readAlerts,
  readAnnualTotal,
  reviewProvisionsAt,
  reviewVariableCharges,
  reviseNeed,
  saveNeedPanel,
  variableChargeTotal,
  type Ledger,
  type Need,
  type PeriodicEntry,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const deuxMois = (anchorDate: string) => ({ interval: 2, unit: 'month' as const, anchorDate });
const MOIS = ['02', '04', '06', '08', '10', '12'];
const FACTURES = [310, 260, 190, 170, 210, 300];

/** L'électricité du constat : 1 440 € par an, le 5 tous les deux mois, `ouverture` euros en réserve, factures payées le 5 et rapprochées. */
function constat(ouverture: number, { variable = true, eau = false, factures = true } = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-12-31' });
  l.tirelires.push({ id: 'elec', name: 'Électricité', placement: [], openingBalances: ouverture ? [{ accountId: 'acc-principal', amount: euros(ouverture) }] : [], openingDate: '2027-01-01' });
  l.needs.push({ id: 'n-elec', tirelireId: 'elec', kind: 'dueDate', amount: euros(240), periodicity: deuxMois('2027-02-05'), priority: 10 });
  l.plannedFlows.push({ id: 'f-elec', name: 'Électricité', kind: 'dueDate', amount: -euros(240), accountId: 'acc-principal', action: { tirelireId: 'elec' }, periodicity: deuxMois('2027-02-05'), dateWindowDays: 7, ...(variable ? { variable: true } : {}) });
  if (eau) l.needs.push({ id: 'n-eau', tirelireId: 'elec', name: 'Eau', kind: 'dueDate', amount: euros(120), periodicity: { interval: 12, unit: 'month', anchorDate: '2027-09-10' }, priority: 11 });
  if (factures) FACTURES.forEach((m, i) => payer(l, `2027-${MOIS[i]}-05`, m));
  return l;
}
function payer(l: Ledger, date: string, montant: number, occurrence = date): void {
  const id = `o-${occurrence}`;
  l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: 'ELEC', normalizedLabel: 'ELEC', amount: -euros(montant), state: 'locked', plannedFlowId: 'f-elec', plannedDate: occurrence });
  l.subOperations.push({ id: `${id}-s`, operationId: id, share: { kind: 'variable' }, tirelireId: 'elec' });
}
/** Ce que l'on sait à cette date : les opérations d'après n'y sont pas encore. */
const connuLe = (l: Ledger, jour: string): Ledger => {
  const operations = l.operations.filter((o) => o.date <= jour);
  return { ...l, operations, subOperations: l.subOperations.filter((x) => operations.some((o) => o.id === x.operationId)) };
};
const LECTURES = Array.from({ length: 12 }, (_, i) => ['04', '20'].map((j) => `2027-${String(i + 1).padStart(2, '0')}-${j}`)).flat();
const alertes = <C extends 'provisionAtTarget' | 'dueDateShortfall'>(l: Ledger, code: C, jours = LECTURES) => jours.flatMap((today) => readAlerts(connuLe(l, today), { today }, [code]));

/** La section sur un projet, qui écrit dans le grand livre donné. */
function section(l: Ledger) {
  let n = 0;
  return new TirelireSection({
    ledger: l,
    upsert: (key, row) => void (l[key] as unknown[]).push(row),
    remove: () => {},
    newId: () => `id-${++n}`,
    asOf: '2027-01-10',
    periodStart: () => '2027-01-01',
    mainAccountId: () => 'acc-principal',
  } as ConstructorParameters<typeof TirelireSection>[0]);
}
function projetVide(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: 0, openingDate: '2026-12-31' });
  return l;
}
const saisie = (o: Partial<PeriodicEntry> = {}): PeriodicEntry => ({ name: 'Électricité', amount: undefined, amountBy: 'year', annualTotal: euros(1440), months: 2, dueDate: '2027-02-05', withFlow: true, ...o });

describe('[niveau 2] #624 · 1. déclarer par le total de l’année', () => {
  it('dit 240 € par facture et 120 € par mois ; écrit l’échéance et son flux variable ; le budget compte 120 € chaque mois', () => {
    expect(readAnnualTotal(euros(1440), 2)).toEqual({ amount: euros(240), perMonth: euros(120), annualTotal: euros(1440) });
    const l = projetVide();
    expect(section(l).addPeriodic(saisie())).toMatchObject({ ok: true, shortcut: false });
    expect(l.needs).toEqual([expect.objectContaining({ kind: 'dueDate', amount: euros(240), periodicity: deuxMois('2027-02-05') })]);
    expect(l.plannedFlows).toEqual([expect.objectContaining({ kind: 'dueDate', amount: -euros(240), variable: true, periodicity: deuxMois('2027-02-05') })]);
    expect(l.plannedFlows[0]).not.toHaveProperty('amountTolerance');
    for (const m of ['01', '02', '03', '11']) expect(computePlan(l, `2027-${m}-10`, '2027-01-10').lines[0]!.requested).toBe(euros(120));
  });
  it('sans prélèvement attendu, aucun flux', () => {
    const l = projetVide();
    section(l).addPeriodic(saisie({ withFlow: false }));
    expect([l.needs.length, l.plannedFlows.length]).toEqual([1, 0]);
  });
  it.each([undefined, 0, -100])('un total %s est refusé en le nommant, et rien ne s’écrit', (annualTotal) => {
    const l = projetVide();
    const r = section(l).addPeriodic(saisie({ annualTotal, amount: euros(240) }));
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining('total de l’année') });
    expect(l.tirelires).toEqual([]);
  });
  it('saisi par son montant, comme aujourd’hui : un flux qui n’est pas variable', () => {
    const l = projetVide();
    section(l).addPeriodic({ name: 'Électricité', amount: euros(240), months: 2, dueDate: '2027-02-05', withFlow: true });
    // Ajouté par l'auditeur : les lignes écrites, en entier, sont celles d'aujourd'hui.
    expect(l.needs).toEqual([{ id: expect.any(String), tirelireId: l.tirelires[0]!.id, kind: 'dueDate', amount: euros(240), periodicity: deuxMois('2027-02-05'), priority: 10 }]);
    expect(l.plannedFlows).toEqual([{ id: expect.any(String), name: 'Électricité', kind: 'dueDate', amount: -euros(240), accountId: 'acc-principal', action: { tirelireId: l.tirelires[0]!.id }, periodicity: deuxMois('2027-02-05'), dateWindowDays: expect.any(Number) }]);
  });
});

describe('[niveau 2] #624 · 2. relire et corriger le total', () => {
  it('le panneau écrit le montant par facture ; un total qui ne se divise pas dit celui qui en résulte', () => {
    const panneau = { ...newNeedPanel('2027-01-10'), kind: 'dueDate' as const, interval: 2, anchorDate: '2027-02-05', amountBy: 'year' as const };
    expect(saveNeedPanel({ id: 'n', tirelireId: 't' }, { ...panneau, annualTotal: euros(1000) })).toMatchObject({ ok: true, row: { amount: 16667 } });
    expect(readAnnualTotal(euros(1000), 2)).toMatchObject({ amount: 16667, annualTotal: 100002 });
    for (const annualTotal of [undefined, 0, -1]) expect(saveNeedPanel({ id: 'n', tirelireId: 't' }, { ...panneau, annualTotal })).toMatchObject({ ok: false, message: expect.stringContaining('total de l’année') });
  });
  it('le total se lit d’une échéance dont le flux est variable, et d’elle seule', () => {
    const l = constat(0, { eau: true });
    const [elec, eau] = l.needs as [Need, Need];
    expect(variableChargeTotal(l, elec, '2027-01-10')).toBe(euros(1440));
    expect(variableChargeTotal(l, eau, '2027-01-10')).toBeUndefined();
    expect(variableChargeTotal(constat(0, { variable: false }), elec, '2027-01-10')).toBeUndefined();
  });
  it('une échéance d’un an, au rythme en années, s’ouvre et se corrige sur douze mois', () => {
    const n: Need = { id: 'n', tirelireId: 't', kind: 'dueDate', amount: euros(900), periodicity: { interval: 1, unit: 'year', anchorDate: '2027-05-01' }, priority: 10 };
    const p = needPanelFields(n, '2027-01-10');
    expect(p).toMatchObject({ interval: 12, annualTotal: euros(900) });
    expect(saveNeedPanel(n, { ...p, amountBy: 'year', annualTotal: euros(960) })).toMatchObject({ row: { amount: euros(960), periodicity: { interval: 12, unit: 'month' } } });
  });
});

describe('[niveau 2] #624 · 3 et 4. la réserve absorbe, et n’est pas une avance', () => {
  it('avec 90 €, aucun manque de l’année ; avec 0 €, 70 € au 5 avril ; avec 70 €, 20 € au 5 juin', () => {
    expect(alertes(constat(90), 'dueDateShortfall')).toEqual([]);
    expect(alertes(constat(0), 'dueDateShortfall', ['2027-02-20'])[0]).toMatchObject({ amount: euros(70), dueDate: '2027-04-05' });
    expect(alertes(constat(70), 'dueDateShortfall', ['2027-04-20'])[0]).toMatchObject({ amount: euros(20), dueDate: '2027-06-05' });
  });
  it('avec 240 €, aucune suspension proposée ; sans flux variable, celles d’aujourd’hui', () => {
    expect(alertes(constat(240), 'provisionAtTarget')).toEqual([]);
    expect(alertes(constat(240, { variable: false }), 'provisionAtTarget').length).toBeGreaterThan(0);
  });
  it('ajouté par l’auditeur : le manque, le déficit et les autres alertes ne changent pas', () => {
    // Sans flux variable, une facture payée à un autre montant se propose aussi (#574).
    const autres = (variable: boolean, ouverture: number) =>
      LECTURES.map((today) => readAlerts(connuLe(constat(ouverture, { variable, eau: true }), today), { today }).filter((x) => x.code !== 'provisionAtTarget' && x.code !== 'dueDateAdjustment'));
    for (const o of [0, 240]) expect(autres(true, o)).toEqual(autres(false, o));
    expect(autres(true, 0).flat().length).toBeGreaterThan(0);
  });
  it('de même pour « Eau », dans la même tirelire, même avec 600 €', () => {
    for (const o of [240, 600]) expect(alertes(constat(o, { eau: true }), 'provisionAtTarget')).toEqual([]);
    expect(alertes(constat(600, { eau: true, variable: false }), 'provisionAtTarget').some((a) => a.needId === 'n-eau')).toBe(true);
  });
});

describe('[niveau 2] #624 · 5. l’année face au total', () => {
  it('le 20 juin : 3 factures, 40 € de plus ; le 20 décembre : 6 factures, aucun écart ; les lignes par échéance restent', () => {
    const l = constat(90);
    expect(reviewVariableCharges(l, '2027-06-20')).toEqual([
      { needId: 'n-elec', tirelireId: 'elec', name: 'Électricité', from: '2026-06-21', to: '2027-06-20', bills: 3, paid: euros(760), planned: euros(720), variance: euros(40), annualTotal: euros(1440) },
    ]);
    expect(reviewVariableCharges(l, '2027-12-20')).toMatchObject([{ bills: 6, paid: euros(1440), planned: euros(1440), variance: 0 }]);
    expect(reviewProvisionsAt(l, '2027-06-20')).toHaveLength(3);
  });
  it('l’échéance d’il y a douze mois est exclue, celle du jour comprise', () => {
    const l = constat(90);
    payer(l, '2028-02-05', 250);
    expect(reviewVariableCharges(l, '2028-02-05')).toMatchObject([{ bills: 6, paid: euros(1440 - 310 + 250) }]);
    expect(reviewVariableCharges(l, '2028-02-04')).toMatchObject([{ bills: 6, paid: euros(1440) }]);
  });
  it('une échéance sans facture ne compte pas ; sans facture payée, ou sans flux variable, pas de ligne', () => {
    const l = constat(90);
    l.operations = l.operations.filter((o) => o.date !== '2027-04-05');
    expect(reviewVariableCharges(l, '2027-06-20')).toMatchObject([{ bills: 2, paid: euros(500), planned: euros(480) }]);
    expect(reviewVariableCharges(constat(90, { factures: false }), '2027-06-20')).toEqual([]);
    expect(reviewVariableCharges(constat(90, { variable: false }), '2027-06-20')).toEqual([]);
  });
  it('un total révisé garde une seule ligne, chaque facture face au montant en vigueur à son échéance', () => {
    const l = constat(90);
    const { closed, opened } = reviseNeed(l, l.needs[0]!, '2027-06-20', 'n-elec-2');
    l.needs = [closed, { ...opened, amount: euros(260) }];
    // Le 20 juillet : le nouveau total est en vigueur, sans facture encore.
    expect(reviewVariableCharges(l, '2027-07-20')).toMatchObject([{ needId: 'n-elec-2', bills: 3, planned: euros(720), annualTotal: euros(1560) }]);
    expect(reviewVariableCharges(l, '2027-12-20')).toMatchObject([{ bills: 6, planned: euros(3 * 240 + 3 * 260), annualTotal: euros(1560) }]);
    // Le flux révisé le même jour : la charge reste une seule ligne.
    const f = l.plannedFlows[0]!;
    l.plannedFlows = [{ ...f, activeTo: '2027-06-30' }, { ...f, id: 'f2', amount: -euros(260), activeFrom: '2027-07-01' }];
    l.operations = l.operations.map((o) => (o.date > '2027-07' ? { ...o, plannedFlowId: 'f2' } : o));
    expect(reviewVariableCharges(l, '2027-12-20')).toMatchObject([{ bills: 6 }]);
    // Le contrat clos ensuite : la ligne reste, sans total déclaré.
    l.needs = l.needs.map((n) => (n.id === 'n-elec-2' ? { ...n, activeTo: '2027-12-31' } : n));
    expect(reviewVariableCharges(l, '2028-01-20')).toMatchObject([{ bills: 6, annualTotal: null }]);
  });
  it('ajouté par l’auditeur : une facture en retard compte pour son échéance ; à venir au jour de lecture, elle ne compte pas', () => {
    const l = constat(90, { factures: false });
    payer(l, '2027-02-26', 310, '2027-02-05');
    expect(reviewVariableCharges(l, '2027-03-20')).toMatchObject([{ bills: 1, paid: euros(310), planned: euros(240) }]);
    expect(reviewVariableCharges(l, '2027-02-20')).toEqual([]);
  });
  it('ajouté par l’auditeur : deux charges variables d’une même tirelire, aux mêmes dates, gardent chacune leurs factures', () => {
    const l = constat(90);
    l.needs.push({ ...l.needs[0]!, id: 'n-gaz', name: 'Gaz', amount: euros(100), priority: 11 });
    l.plannedFlows.push({ ...l.plannedFlows[0]!, id: 'f-gaz', name: 'Gaz', amount: -euros(100) });
    l.operations.push({ ...l.operations[0]!, id: 'o-gaz', amount: -euros(90), plannedFlowId: 'f-gaz' });
    l.subOperations.push({ id: 'o-gaz-s', operationId: 'o-gaz', share: { kind: 'variable' }, tirelireId: 'elec' });
    const lu = reviewVariableCharges(l, '2027-06-20');
    expect(lu).toHaveLength(2);
    expect(lu).toEqual(expect.arrayContaining([
      expect.objectContaining({ needId: 'n-elec', bills: 3, paid: euros(760), planned: euros(720), annualTotal: euros(1440) }),
      expect.objectContaining({ needId: 'n-gaz', bills: 1, paid: euros(90), planned: euros(100), annualTotal: euros(600) }),
    ]));
  });
  it('ajouté par l’auditeur : l’électricité close et son flux resté ouvert, « Eau » n’hérite ni du flux ni des factures', () => {
    const l = constat(90, { eau: true });
    l.needs[0] = { ...l.needs[0]!, activeTo: '2027-06-30' };
    expect(variableChargeTotal(l, l.needs[1]!, '2027-07-20')).toBeUndefined();
    expect(reviewVariableCharges(l, '2027-07-20')).toMatchObject([{ needId: 'n-elec', bills: 3, paid: euros(760), planned: euros(720), annualTotal: null }]);
  });
  it('« Eau », sans flux, n’est pas une charge variable, même à une date voisine de la facture', () => {
    const l = constat(90, { eau: true });
    l.needs[1] = { ...l.needs[1]!, periodicity: { interval: 12, unit: 'month', anchorDate: '2027-06-10' } };
    expect(reviewVariableCharges(l, '2027-06-20')).toMatchObject([{ needId: 'n-elec', bills: 3 }]);
  });
});

describe('[niveau 1] #624 · 6. la ligne de commande (I12)', () => {
  async function fichier(l: Ledger): Promise<string> {
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const k of LEDGER_KEYS) for (const row of l[k]) store.upsert(k, row as never);
    store.setSetting('periodStartDay', 1);
    const chemin = join(mkdtempSync(join(tmpdir(), 'charge-624-')), 'f.sqlite');
    writeFileSync(chemin, store.export());
    store.close();
    return chemin;
  }
  async function appeler(args: string[]) {
    let sortie = '';
    let erreur = '';
    const code = await executer(args, { cwd: tmpdir(), sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    return { code, erreur, d: code === 0 ? JSON.parse(sortie) : undefined };
  }
  const relire = async (f: string) => (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(f)) })).load();
  const AJOUT = ['--date', '2027-01-10', '--genre', 'echeance', '--nom', 'Électricité', '--tous-les-mois', '2', '--echeance', '2027-02-05', '--prelevement', 'oui'];

  it('ajoute, relit et corrige par le total ; mêmes refus', async () => {
    const f = await fichier(projetVide());
    const args = ['ajouter-tirelire', f, ...AJOUT, '--total-annee', '144000'];
    const p = await appeler(args);
    expect(p.d).toMatchObject({ annual: { amount: 24000, perMonth: 12000, annualTotal: 144000 } });
    expect((await appeler([...args, '--valider', p.d.proposal])).code).toBe(0);
    const l = await relire(f);
    expect(l.needs[0]).toMatchObject({ amount: 24000 });
    expect(l.plannedFlows[0]).toMatchObject({ amount: -24000, variable: true });
    const besoin = async () => (await appeler(['tirelires', f, '--date', '2027-01-10'])).d.shelves[0].tirelires[0].needs[0];
    expect(await besoin()).toMatchObject({ annualTotal: 144000 });
    const corrige = ['panneau-besoin', f, '--date', '2027-01-10', '--besoin', l.needs[0]!.id, '--total-annee', '100000'];
    const c = await appeler(corrige);
    expect(c.d).toMatchObject({ annual: { amount: 16667, annualTotal: 100002 } });
    expect((await appeler([...corrige, '--valider', c.d.proposal])).code).toBe(0);
    expect(await besoin()).toMatchObject({ amount: 16667, annualTotal: 100002 });
    expect((await relire(f)).plannedFlows[0]).toMatchObject({ amount: -24000 });

    // Ajouté par l'auditeur : la révision d'un total (D50) par la même option.
    const rev = await appeler(['reviser-besoin', f, '--date', '2027-01-10', '--besoin', l.needs[0]!.id, '--total-annee', '156000']);
    expect(rev.d).toMatchObject({ annual: { amount: 26000, perMonth: 13000, annualTotal: 156000 } });
    for (const total of ['0', '-100']) expect(await appeler(['panneau-besoin', f, '--date', '2027-01-10', '--besoin', l.needs[0]!.id, '--total-annee', total])).toMatchObject({ code: 1, erreur: expect.stringContaining('total de l’année') });
    expect(await appeler([...args, '--montant', '24000'])).toMatchObject({ code: 2, erreur: expect.stringContaining('pas les deux') });
    expect(await appeler([...corrige, '--montant', '24000'])).toMatchObject({ code: 2, erreur: expect.stringContaining('pas les deux') });
    for (const total of ['0', '-100']) expect(await appeler(['ajouter-tirelire', f, ...AJOUT, '--total-annee', total])).toMatchObject({ code: 1, erreur: expect.stringContaining('total de l’année') });
    const ajout = await appeler(['ajouter-besoin', f, '--date', '2027-01-10', '--tirelire', 'Électricité', '--panneau', '--genre', 'dueDate', '--nom', 'Gaz', '--tous-les', '1', '--ancrage', '2027-02-15', '--total-annee', '120000']);
    expect(ajout.d).toMatchObject({ annual: { amount: 10000, perMonth: 10000 } });
    expect((await appeler(['ajouter-besoin', f, '--date', '2027-01-10', '--tirelire', 'Électricité', '--nom', 'Gaz', '--montant', '100', '--total-annee', '120000'])).code).toBe(2);
  });

  it('le bilan rend l’année de la charge, comme le cœur', async () => {
    const l = constat(90);
    const f = await fichier(l);
    expect((await appeler(['bilan', f, '--date', '2027-06-20'])).d.variableCharges).toEqual([expect.objectContaining({ ...reviewVariableCharges(l, '2027-06-20')[0] })]);
    const propositions = async (variable: boolean) => {
      const r = await appeler(['a-ajuster', await fichier(connuLe(constat(240, { variable }), '2027-10-20')), '--date', '2027-10-20']);
      expect(r.erreur).toBe('');
      return r.d.proposals.filter((p: { code: string }) => p.code === 'provisionAtTarget');
    };
    expect(await propositions(true)).toEqual([]);
    expect(await propositions(false)).toHaveLength(1);
  });
});
