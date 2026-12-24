/**
 * Harnais d'audit de #550 — choisir à la main les mois d'un flux mensuel : au cœur et par la ligne de
 * commande. Composé des tests du codeur, complétés (« ajouté par l'auditeur »). Chaque titre dit le point
 * du « Fait quand » qu'il tranche ; « Scolarité » est inventée.
 *
 * Niveaux (D83), par le besoin couvert :
 * - 0 · l'irréparable : la liste qu'un panneau rend sans qu'on y touche reste (point 3) ; aucune opération
 *   n'est rattachée à l'occurrence d'un autre mois, ni réécrite (point 5, D24) — sinon ce que l'utilisateur
 *   a validé reste faux dans son fichier, le code corrigé.
 * - 1 · une promesse tombe : la ligne de commande écrit et refuse comme l'écran (I12, point 8).
 * - 2 · un cas est faux : ce qui s'enregistre, la recopie, les mots (points 3, 4 et 6).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  ALL_MONTHS,
  IncomeChargesSection,
  LedgerStore,
  emptyLedger,
  euros,
  exceptMonths,
  flowAdvancedFields,
  flowFromOperations,
  flowPanelDefaults,
  flowPanelFields,
  flowPanelOccurrences,
  nextOccurrence,
  normalizeLabel,
  occurrencesBetween,
  readFlowPanel,
  recordFlowPanel,
  recordFlowFromOperations,
  saveAdvancedFlowPanel,
  saveFlowPanel,
  type FlowPanelFields,
  type Ledger,
  type Operation,
  type Periodicity,
  type PlannedFlow,
  type ProposedFlow,
} from '../src/index.js';

const SQL = await initSqlJs();
const CC = 'acc-principal';
const LU = '2026-12-22';
const MOIS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const SANS_LISTE: Periodicity = { interval: 1, unit: 'month', anchorDate: '2026-12-05' };
const SCOLARITE: PlannedFlow = { id: 'scolarite', name: 'Scolarité', kind: 'fixedCharge', amount: euros(-440), accountId: CC, periodicity: { ...SANS_LISTE, months: MOIS }, dateWindowDays: 5 };
const LIBELLE = 'PRLV SEPA ECOLE SCOLARITE';
const op = (date: string, x: Partial<Operation> = {}): Operation => ({ id: `op-${date}`, accountId: CC, origin: 'imported', date, label: LIBELLE, normalizedLabel: normalizeLabel(LIBELLE), amount: euros(-440), state: 'untreated', ...x });
const projet = (operations: Operation[] = [], plannedFlows: PlannedFlow[] = []): Ledger => ({
  ...emptyLedger({ periodStartDay: 1 }),
  accounts: [
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(9000), openingDate: '2020-01-01' },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' },
  ],
  tirelires: [{ id: 'ecole', name: 'École', rollover: [{ mode: 'unlimited' }], openingBalances: [], openingDate: '2026-01-01', placement: [{ accountId: CC, share: { kind: 'variable' } }] }] as unknown as Ledger['tirelires'],
  operations,
  plannedFlows,
});
const section = (l: Ledger) => {
  const ecrits: PlannedFlow[] = [];
  const s = new IncomeChargesSection({ ledger: l, asOf: LU, upsert: (_k: string, r: unknown) => void ecrits.push(r as PlannedFlow), remove: () => {}, newId: () => `n${ecrits.length}`, mainAccountId: () => CC } as never);
  return { s, ecrits };
};
const en2027 = (p: Periodicity) => occurrencesBetween(p, '2027-01-01', '2027-12-31');

describe('[niveau 2] #550 · 3. ce qui s’enregistre', () => {
  const saisie = { name: 'Scolarité', amount: euros(440), interval: 1, unit: 'month' as const, day: 5, accountId: CC };
  it('ajoutée, août et septembre décochés : dix occurrences en 2027, la prochaine le 5 janvier', () => {
    const { s, ecrits } = section(projet());
    expect(s.ajouter('fixedCharge', saisie, { ...s.valeursAvancees('fixedCharge'), months: [...MOIS].reverse() }).ok).toBe(true);
    const p = ecrits[0]!.periodicity;
    expect(p).toEqual({ ...SANS_LISTE, months: MOIS });
    expect(nextOccurrence(p, LU)).toBe('2027-01-05');
    expect(en2027(p)).toHaveLength(10);
    expect(en2027(p).filter((d) => /-0[89]-/.test(d))).toEqual([]);
  });
  it('sans toucher au champ : sans liste ; aucun mois : refusé ; un autre rythme : sans liste, quoi qui soit coché', () => {
    const { s, ecrits } = section(projet());
    const v = s.valeursAvancees('fixedCharge');
    s.ajouter('fixedCharge', saisie, v);
    expect(ecrits[0]!.periodicity).toEqual(SANS_LISTE);
    expect(s.ajouter('fixedCharge', saisie, { ...v, months: [] })).toMatchObject({ ok: false, message: 'Cochez au moins un mois.' });
    expect(ecrits).toHaveLength(1);
    expect(s.ajouter('fixedCharge', { ...saisie, interval: 2, date: SANS_LISTE.anchorDate }, { ...v, months: [] }).ok).toBe(true);
    expect(ecrits[1]!.periodicity).toEqual({ ...SANS_LISTE, interval: 2 });
  });
  it('le panneau « Modifier » : juillet en moins, neuf ; tous, douze sans liste', () => {
    const v = flowAdvancedFields(SCOLARITE);
    const p = (months: number[]) => {
      const r = saveAdvancedFlowPanel(SCOLARITE, 'fixedCharge', { ...v, months });
      return r.ok ? r.row.periodicity : r.message;
    };
    expect(en2027(p(MOIS.filter((m) => m !== 7)) as Periodicity)).toHaveLength(9);
    expect(p([...ALL_MONTHS])).toEqual(SANS_LISTE);
    expect(en2027(p([...ALL_MONTHS]) as Periodicity)).toHaveLength(12);
    expect(p([])).toBe('Cochez au moins un mois.');
  });
  it('[niveau 0] ouvrir un panneau et enregistrer sans toucher au champ garde la liste, pour les quatre genres (ajouté par l’auditeur)', () => {
    const l = projet();
    const r = saveAdvancedFlowPanel(SCOLARITE, 'fixedCharge', { ...flowAdvancedFields(SCOLARITE), labelPattern: 'ECOLE' });
    expect(r.ok && r.row.periodicity).toEqual(SCOLARITE.periodicity);
    for (const x of [{}, { kind: 'income' as const, amount: euros(440) }, { kind: 'transfer' as const, counterpartAccountId: 'livret' }, { kind: 'dueDate' as const, action: { tirelireId: 'ecole' } }]) {
      const f: PlannedFlow = { ...SCOLARITE, ...x };
      const e = saveFlowPanel(l, LU, f, { ...flowPanelFields(f), name: 'École' });
      expect(e.ok && e.row.periodicity).toEqual(SCOLARITE.periodicity);
    }
  });
  it('un virement et une échéance prennent, changent et perdent leur liste de même', () => {
    const l = projet();
    for (const x of [{ kind: 'transfer' as const, counterpartAccountId: 'livret' }, { kind: 'dueDate' as const, action: { tirelireId: 'ecole' } }]) {
      const f: PlannedFlow = { ...SCOLARITE, ...x, periodicity: SANS_LISTE };
      const p = (de: PlannedFlow, y: Partial<ReturnType<typeof flowPanelFields>>) => {
        const r = saveFlowPanel(l, LU, de, { ...flowPanelFields(de), ...y });
        if (!r.ok) throw new Error(r.message);
        return r.row;
      };
      expect(p(f, {}).periodicity).toEqual(SANS_LISTE);
      const pris = p(f, { months: MOIS });
      expect(pris.periodicity).toEqual({ ...SANS_LISTE, months: MOIS });
      expect(p(pris, { name: 'École' }).periodicity.months).toEqual(MOIS);
      expect(p(pris, { months: [1, 4] }).periodicity.months).toEqual([1, 4]);
      expect(p(pris, { months: [...ALL_MONTHS] }).periodicity).toEqual(SANS_LISTE);
      expect(p(pris, { interval: 3, months: MOIS }).periodicity).toEqual({ ...SANS_LISTE, interval: 3 });
      expect(saveFlowPanel(l, LU, pris, { ...flowPanelFields(pris), months: [] })).toEqual({ ok: false, message: 'Cochez au moins un mois.' });
    }
  });
});

describe('[niveau 2] #550 · 4. des mois choisis ne sont pas une recopie', () => {
  it('tout le reste recopie la ligne d’aide : le raccourci sans mois décoché, le flux saisi avec sa liste sinon', () => {
    const { s, ecrits } = section(projet());
    const a = s.aide('fixedCharge')!;
    expect([a.interval, a.unit]).toEqual([1, 'month']);
    const v = s.valeursAvancees('fixedCharge');
    expect(s.ajouter('fixedCharge', { name: a.name, amount: a.amount }, v)).toMatchObject({ ok: true, shortcut: true });
    ecrits.length = 0;
    expect(s.ajouter('fixedCharge', { name: a.name, amount: a.amount }, { ...v, months: MOIS })).toMatchObject({ ok: true, shortcut: false });
    expect(ecrits).toHaveLength(1);
    expect(ecrits[0]).toMatchObject({ name: a.name, periodicity: { months: MOIS } });
  });
});

const QUATRE = ['2026-06-05', '2026-07-05', '2026-08-05', '2026-09-05'];
const noms = { tirelires: [], categories: [], retirees: [] };
/** Le flux que le panneau propose pour ces opérations, les corrections `x` saisies. */
function propose(l: Ledger, ids: string[], x: (f: FlowPanelFields) => Partial<FlowPanelFields>): ProposedFlow {
  const lu = (fields: FlowPanelFields) => readFlowPanel(l, ids, LU, noms, { fields });
  const depart: FlowPanelFields = { name: 'x', variable: false, tolerance: 'kept', labelPattern: 'SCOLARITE', windowDays: 5, amount: euros(440), rhythm: { interval: 1, unit: 'month' } };
  const base = lu(depart);
  if (!base.ok) throw new Error(base.message);
  const d = flowPanelDefaults(base.flow);
  const r = lu({ ...d, ...x(d) });
  if (!r.ok) throw new Error(r.message);
  return r.flow;
}

describe('[niveau 0] #550 · 5. les opérations', () => {
  const l = projet(QUATRE.map((d) => op(d)));
  const ids = l.operations.map((o) => o.id);
  it('quatre désignées, août et septembre décochés : refusé en les nommant ; décochées, juin et juillet repris à leur date', () => {
    const flow = propose(l, ids, () => ({ months: MOIS }));
    const p = flowPanelOccurrences(l, flow, ids);
    expect(p.occurrences.map((o) => [o.operation.date, o.expectedDate, o.uncheckedMonth])).toEqual([
      ['2026-09-05', undefined, 9],
      ['2026-08-05', undefined, 8],
      ['2026-07-05', '2026-07-05', undefined],
      ['2026-06-05', '2026-06-05', undefined],
    ]);
    const r = recordFlowPanel(l, flow, ids);
    expect(r).toMatchObject({ ok: false, message: p.refusal });
    for (const mot of [LIBELLE, '5 août 2026', '(août)', '(septembre)']) expect(p.refusal).toContain(mot);
    expect(recordFlowFromOperations(l, { ...flow, id: 'neuf' }, ids)).toBeUndefined();
    const deux = ids.slice(0, 2);
    expect(flowPanelOccurrences(l, flow, ids, deux)).toMatchObject({ refusal: '', start: '2026-06-05', uncheckedBefore: 0 });
    const ok = recordFlowPanel(l, flow, deux);
    if (!ok.ok) throw new Error(ok.message);
    expect(ok.flow.periodicity).toEqual({ interval: 1, unit: 'month', anchorDate: '2026-06-05', months: MOIS });
    expect(ok.ecriture.operations!.map((o) => [o.date, o.plannedDate])).toEqual([['2026-06-05', '2026-06-05'], ['2026-07-05', '2026-07-05']]);
  });
  it('recocher août et septembre l’autorise', () => {
    const flow = propose(l, ids, () => ({ months: [...ALL_MONTHS] }));
    const r = recordFlowPanel(l, flow, ids);
    expect(r.ok && r.flow.periodicity.months).toBe(undefined);
    expect(r.ok && r.ecriture.operations).toHaveLength(4);
  });
  it('un prélèvement du 5 août seul, désigné, ne reprend pas l’occurrence du 5 mai ; aucun mois coché est refusé', () => {
    const seul = projet([op('2026-08-05')]);
    const flow = propose(seul, ['op-2026-08-05'], () => ({ months: [5, 11] }));
    expect(flowPanelOccurrences(seul, flow, ['op-2026-08-05']).occurrences).toMatchObject([{ uncheckedMonth: 8 }]);
    expect(recordFlowPanel(seul, flow, ['op-2026-08-05'])).toMatchObject({ ok: false });
    expect(() => propose(seul, ['op-2026-08-05'], () => ({ months: [] }))).toThrow('Cochez au moins un mois.');
  });
  it('une opération non désignée d’un mois décoché n’est plus dans la liste, même dans une fenêtre large', () => {
    const flow = propose(l, ids.slice(0, 1), () => ({ months: MOIS, windowDays: 40 }));
    expect(flowPanelOccurrences(l, flow, ids.slice(0, 1)).occurrences.map((o) => o.operation.date)).toEqual(['2026-07-05', '2026-06-05']);
  });
  it('une série que le cœur repère avec sa liste s’enregistre telle quelle, avec toutes ses opérations (ajouté par l’auditeur)', () => {
    const dates = ['2024', '2025', '2026'].flatMap((a) => ['01-05', '02-05', '03-06', '04-04', '05-05', '06-05', '07-06', '10-05', '11-05', '12-04'].map((j) => `${a}-${j}`));
    const d = projet(dates.map((x) => op(x)));
    const tous = d.operations.map((o) => o.id);
    const base = flowFromOperations(d, tous, LU, 'apercu')!;
    expect(base.flow.periodicity).toMatchObject({ months: MOIS });
    const r = recordFlowPanel(d, base.flow, tous);
    expect(r.ok && r.ecriture.operations).toHaveLength(dates.length);
  });
  it('le mois est celui de l’occurrence, non de l’opération : un 31 juillet d’un rythme du 1er est d’août', () => {
    const d = projet([op('2026-06-01'), op('2026-07-01'), op('2026-07-31')]);
    const tous = d.operations.map((o) => o.id);
    const flow = propose(d, tous, () => ({ months: MOIS }));
    expect(flowPanelOccurrences(d, flow, tous).occurrences.map((o) => o.uncheckedMonth)).toEqual([8, undefined, undefined]);
  });
});

describe('[niveau 2] #550 · 6. les mots', () => {
  it('six mois ou plus : ceux qu’il saute ; cinq ou moins : ceux qu’il porte', () => {
    expect(exceptMonths({ months: MOIS })).toBe(' sauf août et septembre');
    expect(exceptMonths({ months: [1, 4, 10] })).toBe(', seulement en janvier, avril et octobre');
    expect(exceptMonths({ months: [8] })).toBe(', seulement en août');
    expect(exceptMonths({ months: [1, 2, 3, 4, 5, 6] })).toBe(' sauf juillet, août, septembre, octobre, novembre et décembre');
    expect(exceptMonths({ months: [1, 2, 3, 4, 5] })).toBe(', seulement en janvier, février, mars, avril et mai');
    expect(exceptMonths({})).toBe('');
  });
});

describe('[niveau 1] #550 · 8. la ligne de commande', () => {
  async function dossierDe(l: Ledger): Promise<string> {
    const s = await LedgerStore.create({ sqlJs: SQL });
    for (const o of l.accounts) s.upsert('accounts', o);
    for (const o of l.operations) s.upsert('operations', o);
    for (const f of l.plannedFlows) s.upsert('plannedFlows', f);
    s.upsert('tirelires', { id: 'ecole', name: 'École', rollover: [{ mode: 'unlimited' }], openingBalances: [], openingDate: '2026-01-01', placement: [{ accountId: CC, share: { kind: 'variable' } }] } as never);
    const d = mkdtempSync(join(tmpdir(), 'tirelire-550-'));
    writeFileSync(join(d, 'budget.sqlite'), s.export());
    s.close();
    return d;
  }
  async function brut(cwd: string, commande: string, ...args: string[]) {
    let sortie = '';
    let erreur = '';
    const code = await executer([commande, 'budget.sqlite', '--date', LU, ...args], { cwd, sortie: (t) => void (sortie += t), erreur: (t) => void (erreur += t) });
    return { code, erreur, doc: sortie ? JSON.parse(sortie) : undefined };
  }
  async function ecrit(cwd: string, commande: string, ...args: string[]) {
    const p = await brut(cwd, commande, ...args);
    expect(p.erreur).toBe('');
    const r = await brut(cwd, commande, ...args, '--valider', p.doc.proposal);
    expect(r.erreur).toBe('');
    return r.doc;
  }
  async function refuse(cwd: string, message: RegExp, commande: string, ...args: string[]) {
    const avant = readFileSync(join(cwd, 'budget.sqlite'));
    const r = await brut(cwd, commande, ...args);
    expect(r.erreur).toMatch(message);
    expect(r.code).not.toBe(0);
    expect(readFileSync(join(cwd, 'budget.sqlite')).equals(avant)).toBe(true);
  }
  const rythme = async (cwd: string, nom: string) => {
    const { doc } = await brut(cwd, 'flux-prevus');
    return doc.groups.flatMap((g: { flows: Array<{ name: string; flowName?: string; periodicity: unknown }> }) => g.flows).find((f: { name?: string; flowName?: string }) => f.name === nom || f.flowName === nom)!.periodicity;
  };

  it('ajouter-flux et panneau-flux, pour les quatre genres : prendre, changer, garder, perdre la liste', async () => {
    const d = await dossierDe(projet());
    const genres: Array<[string, string[]]> = [
      ['income', ['--jour', '5']],
      ['fixedCharge', ['--jour', '5']],
      ['dueDate', ['--le', '2026-12-05', '--tirelire', 'ecole']],
      ['transfer', ['--le', '2026-12-05', '--contrepartie', 'livret']],
    ];
    for (const [genre, args] of genres) {
      const nom = `Flux ${genre}`;
      await ecrit(d, 'ajouter-flux', '--genre', genre, '--nom', nom, '--montant', '44000', '--tous-les', '1', '--unite', 'month', '--compte', CC, '--fin', 'aucune', ...args, '--mois', '12,11, 10,1,2,3,4,5,6,7');
      expect(await rythme(d, nom)).toEqual({ ...SANS_LISTE, months: MOIS, exceptMonths: 'sauf août et septembre' });
      await ecrit(d, 'panneau-flux', '--flux', nom, '--fenetre', '9');
      expect(await rythme(d, nom)).toMatchObject({ months: MOIS });
      await ecrit(d, 'panneau-flux', '--flux', nom, '--mois', '10,1,4');
      expect(await rythme(d, nom)).toMatchObject({ months: [1, 4, 10], exceptMonths: 'seulement en janvier, avril et octobre' });
      await ecrit(d, 'panneau-flux', '--flux', nom, '--mois', 'tous');
      expect(await rythme(d, nom)).toEqual(SANS_LISTE);
    }
  });
  it('les refus : vide, doublon, hors de 1 à 12, un autre rythme — celui de la commande, sinon celui du flux', async () => {
    const d = await dossierDe(projet([], [SCOLARITE, { ...SCOLARITE, id: 'eau', name: 'Eau', periodicity: { ...SANS_LISTE, interval: 3 } }, { ...SCOLARITE, id: 'vir', name: 'Vers le livret', kind: 'transfer', counterpartAccountId: 'livret' }]));
    await refuse(d, /Cochez au moins un mois\./, 'panneau-flux', '--flux', 'scolarite', '--mois', '');
    await refuse(d, /deux fois le mois 3/, 'panneau-flux', '--flux', 'scolarite', '--mois', '3,4,3');
    for (const faux of ['0', '1,13', '1,,2', 'mars', '1.5']) await refuse(d, /de 1 à 12/, 'panneau-flux', '--flux', 'scolarite', '--mois', faux);
    await refuse(d, /tous les 1 mois/, 'panneau-flux', '--flux', 'eau', '--mois', '1,2');
    await refuse(d, /tous les 1 mois/, 'panneau-flux', '--flux', 'eau', '--mois', 'tous');
    await refuse(d, /tous les 1 mois/, 'panneau-flux', '--flux', 'vir', '--tous-les', '2', '--mois', '1,2');
    await refuse(d, /tous les 1 mois/, 'ajouter-flux', '--genre', 'fixedCharge', '--nom', 'X', '--montant', '100', '--unite', 'week', '--mois', '1');
    await refuse(d, /--mois/, 'corriger-flux', '--flux', 'scolarite', '--mois', '1');
  });
  it('faire-flux : le refus de l’écran, puis le flux et ses deux reprises', async () => {
    const l = projet(QUATRE.map((x) => op(x)));
    const d = await dossierDe(l);
    const ids = l.operations.map((o) => o.id);
    const args = ['--operations', ids.join(','), '--mois', '1,2,3,4,5,6,7,10,11,12'];
    await refuse(d, /SCOLARITE » du 5 août 2026 \(août\)/, 'faire-flux', ...args);
    await refuse(d, /tous les 1 mois/, 'faire-flux', ...args, '--rythme', '2:month');
    const r = await ecrit(d, 'faire-flux', ...args, '--reprendre', ids.slice(0, 2).join(','));
    expect(r.flow.periodicity).toMatchObject({ anchorDate: '2026-06-05', months: MOIS });
    expect(r.checkedIds.sort()).toEqual(ids.slice(0, 2));
    expect(r.occurrences.map((o: { uncheckedMonth?: number }) => o.uncheckedMonth)).toEqual([9, 8, undefined, undefined]);
  });
  it('[niveau 0] point 5 : décocher le mois d’une occurrence déjà reprise n’écrit que le flux (D24) (ajouté par l’auditeur)', async () => {
    const reprise = op('2026-08-05', { state: 'reconciled', plannedFlowId: 'scolarite', plannedDate: '2026-08-05' });
    const d = await dossierDe(projet([reprise], [{ ...SCOLARITE, periodicity: { ...SANS_LISTE, anchorDate: '2026-06-05' } }]));
    const args = ['--flux', 'scolarite', '--mois', MOIS.join(','), '--vaut', 'aussi-le-passe'];
    const p = await brut(d, 'panneau-flux', ...args);
    expect(p.doc.changes.map((c: { table: string; id: string }) => [c.table, c.id])).toEqual([['planned_flows', 'scolarite']]);
    await ecrit(d, 'panneau-flux', ...args);
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: readFileSync(join(d, 'budget.sqlite')) });
    expect(s.load().operations.find((o) => o.id === reprise.id)).toMatchObject({ state: 'reconciled', plannedFlowId: 'scolarite', plannedDate: '2026-08-05' });
    s.close();
  });
});
