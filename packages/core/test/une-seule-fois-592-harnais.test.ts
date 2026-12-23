/**
 * Harnais d'audit de #592 — déclarer une dépense qui n'arrive qu'une fois : le cœur et la ligne de
 * commande. Composé des tests du codeur, complétés (« ajouté par l'auditeur »). Données inventées
 * (D84) : l'exemple de référence de l'issue.
 *
 * Niveaux (D83), par le besoin couvert :
 * - 1 · une promesse tombe : la ligne de commande déclare, corrige et refuse comme l'écran (I12, point 9) ;
 * - 2 · un cas est faux : la répartition, le paiement, la clôture et la correction (points 1 à 8, 11).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  IncomeChargesSection,
  LEDGER_KEYS,
  LedgerStore,
  TirelireSection,
  acceptAdjustment,
  budgetPeriodContaining,
  computePlan,
  dateProposals,
  dueDatePaidBy,
  dueDateShortfalls,
  emptyLedger,
  euros,
  exampleLedger,
  flowAdvancedFields,
  flowPanelFields,
  indexLedger,
  isOnce,
  missingFlows,
  needPanelFields,
  newNeedPanel,
  occurrenceProposals,
  readAlerts,
  readTirelireProposals,
  revisable,
  resumeOccurrence,
  saveAdvancedFlowPanel,
  saveFlowPanel,
  saveNeedPanel,
  tirelireTimeline,
  tirelireValidityState,
  validityState,
  withPlannedOperations,
  type Ledger,
  type Need,
  type PeriodicEntry,
  type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_20 = '2027-01-20';

function banc(startDay = 1, asOf = LE_20) {
  const l = emptyLedger({ periodStartDay: startDay });
  l.accounts.push({ id: 'c', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-12-01' });
  let n = 0;
  const cible = {
    ledger: l,
    asOf,
    newId: () => `id${++n}`,
    periodStart: () => budgetPeriodContaining(cible.asOf, startDay).start,
    mainAccountId: () => 'c',
    upsert(key: (typeof LEDGER_KEYS)[number], row: { id: string }) {
      const t = l[key] as unknown as Array<{ id: string }>;
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove(key: (typeof LEDGER_KEYS)[number], id: string) {
      const t = l[key] as unknown as Array<{ id: string }>;
      t.splice(t.findIndex((x) => x.id === id), 1);
    },
  };
  const s = new TirelireSection(cible as never);
  return { l, cible, s };
}
const MARIAGE: PeriodicEntry = { name: 'Mariage', amount: euros(3000), once: true, dueDate: '2027-08-15', withFlow: true };
function mariage(e: Partial<PeriodicEntry> = {}, startDay = 1, asOf = LE_20) {
  const b = banc(startDay, asOf);
  expect(b.s.addPeriodic({ ...MARIAGE, ...e })).toEqual({ ok: true, shortcut: false });
  return { ...b, besoin: () => b.l.needs[0]!, flux: () => b.l.plannedFlows[0]!, t: () => b.l.tirelires[0]! };
}
/** Les dotations par période, du `de` inclus à la période de `a`. */
const dotations = (l: Ledger, a: string, i = 0) => tirelireTimeline(l.tirelires[i]!, indexLedger(l), a).map((p) => [p.period.start.slice(0, 7), p.dotation] as const);
const payer = (l: Ledger, date: string, amount = -euros(3000), reprise?: PlannedFlow) =>
  l.operations.push({ id: `op-${date}`, accountId: 'c', origin: 'imported', date, label: 'TRAITEUR', normalizedLabel: 'TRAITEUR', amount, state: 'classified', ...(reprise ? { plannedFlowId: reprise.id, plannedDate: reprise.periodicity.anchorDate, state: 'reconciled' } : {}) } as Ledger['operations'][number]);

describe('[niveau 2] #592 · déclarer et répartir (points 1, 2, 8)', () => {
  it('« Mariage » : 375,00 de janvier à août, plus rien ensuite, aucun manque, un flux d’une seule occurrence', () => {
    const { l, besoin, flux, s } = mariage();
    expect(s.lectureUnique({ amount: euros(3000), date: '2027-08-15' })).toEqual({ from: '2027-01-01', periods: 8, perPeriod: euros(375) });
    expect(besoin()).toMatchObject({ kind: 'dueDate', activeFrom: '2027-01-01', activeTo: '2027-08-15', periodicity: { interval: 8, unit: 'month', anchorDate: '2027-08-15' } });
    expect(Object.keys(besoin()).sort()).toEqual(['activeFrom', 'activeTo', 'amount', 'id', 'kind', 'periodicity', 'priority', 'tirelireId']);
    expect(flux()).toMatchObject({ amount: -euros(3000), activeTo: '2027-08-15', dateWindowDays: 7 });
    const d = dotations(l, '2028-09-01');
    expect(d.slice(0, 8).map((x) => x[1])).toEqual(Array(8).fill(euros(375)));
    expect(d.slice(8).every((x) => x[1] === 0)).toBe(true);
    for (const jour of [LE_20, '2027-06-10', '2027-08-16', '2027-09-02']) expect(dueDateShortfalls(l, jour)).toEqual([]);
    const prevues = withPlannedOperations(l, LE_20, '2030-01-01').ledger.operations.filter((o) => o.id.startsWith('prevue') || o.plannedFlowId || o.date > LE_20);
    expect(prevues.map((o) => o.date)).toEqual(['2027-08-15']);
    expect(computePlan(l, '2027-08-01', LE_20).lines).toHaveLength(1);
    expect(computePlan(l, '2027-09-01', LE_20).lines).toHaveLength(0);
  });

  it('le reste d’arrondi va à la période de la date ; la période en cours porte tout ; les périodes sont celles du projet', () => {
    expect(dotations(mariage({ amount: euros(1000), dueDate: '2027-03-10' }).l, '2027-04-01').map((x) => x[1])).toEqual([33333, 33333, 33334, 0]);
    expect(dotations(mariage({ dueDate: '2027-01-25' }).l, '2027-02-01').map((x) => x[1])).toEqual([euros(3000), 0]);
    // Au 28 : du 28 décembre au 27 janvier, puis deux périodes ; le 1er mars est dans la troisième.
    const { l, besoin } = mariage({ amount: euros(900), dueDate: '2027-03-01' }, 28);
    expect(besoin()).toMatchObject({ activeFrom: '2026-12-28', periodicity: { interval: 3 } });
    expect(dotations(l, '2027-04-01').map((x) => x[1])).toEqual([euros(300), euros(300), euros(300), 0]);
  });

  it('refuse une date passée, un montant absent, un rythme ou un total de l’année ; ne recopie jamais la ligne d’aide', () => {
    const { s, l } = banc();
    for (const [e, dit] of [[{ dueDate: '2027-01-19' }, 'passée'], [{ amount: undefined }, 'montant'], [{ dueDate: '' }, 'date'], [{ months: 12 }, 'rythme'], [{ amountBy: 'year', annualTotal: 100 }, 'total']] as const)
      expect(s.addPeriodic({ ...MARIAGE, ...e } as PeriodicEntry)).toMatchObject({ ok: false, message: expect.stringContaining(dit) });
    expect(l.tirelires).toEqual([]);
    const a = s.aideEcheance!;
    const vue = { name: a.name, amount: a.amount, withFlow: a.withFlow, accountId: 'c' };
    expect(s.addPeriodic({ ...vue, once: true, dueDate: '2027-12-01' })).toMatchObject({ ok: true, shortcut: false });
    expect(isOnce(l.needs[0]!)).toBe(true);
  });

  it('le panneau « Ajouter un besoin » la déclare sur une tirelire qui existe, et refuse des dates de validité', () => {
    const { l, cible } = mariage();
    l.tirelires.push({ id: 'x', name: 'Maison', placement: [], openingBalances: [], openingDate: '2027-01-10' });
    const ici = { ledger: l, asOf: cible.asOf };
    const form = { ...newNeedPanel(LE_20), kind: 'dueDate' as const, once: true, amount: euros(700), anchorDate: '2027-08-15' };
    const r = saveNeedPanel({ id: 'n', tirelireId: 'x' }, form, ici);
    // La tirelire s'est ouverte en cours de période : sa première dotation est en février (D29).
    expect(r).toMatchObject({ ok: true, row: { activeFrom: '2027-02-01', activeTo: '2027-08-15', periodicity: { interval: 7 } } });
    l.needs.push((r as { row: Need }).row);
    expect(dotations(l, '2027-09-01', 1).reduce((s, x) => s + x[1], 0)).toBe(euros(700));
    expect(saveNeedPanel({ id: 'm', tirelireId: 'x' }, { ...form, activeTo: '2027-08-15' }, ici)).toMatchObject({ ok: false });
    expect(saveNeedPanel({ id: 'm', tirelireId: 'x' }, { ...form, amount: undefined }, ici)).toMatchObject({ ok: false });
  });
});

describe('[niveau 2] #592 · propositions, paiement et clôture (points 3 à 5)', () => {
  it('déjà de quoi payer : la suspension ne porte que sur les périodes qui la dotent encore', () => {
    const { l, s, t } = mariage();
    s.editOpeningBalance(t(), euros(4000));
    const [x] = dateProposals(l, '2027-03-05').provisionAtTarget;
    expect(x).toMatchObject({ periods: 5, from: '2027-04-01' });
    expect(x!.resumesOn).toBeUndefined();
    expect(readAlerts(l, { today: '2027-03-05' }, ['provisionAtTarget'])[0]!.message).toContain('n’arrive qu’une fois');
    expect(dateProposals(l, '2027-08-05').provisionAtTarget).toEqual([]);
  });

  it('suspension acceptée : plus de dotation avant la date, et toujours rien après (ajouté par l’auditeur)', () => {
    const { l, s, t, besoin } = mariage();
    s.editOpeningBalance(t(), euros(4000));
    const { patch, answer } = acceptAdjustment(l, '2027-03-05', { kind: 'provisionAtTarget', needId: besoin().id });
    l.operations.push(...patch.operations);
    l.subOperations.push(...patch.subOperations);
    l.adjustmentAnswers.push(answer);
    const demande = (m: string) => computePlan(l, `2027-${m}-01`, '2027-03-05').lines.map((x) => x.requested);
    expect(['03', '04', '08', '09', '12'].map(demande)).toEqual([[euros(375)], [0], [0], [], []]);
  });

  it('aucune tirelire ne se propose pour un flux unique que rien ne provisionne', () => {
    const { l } = mariage();
    l.needs.length = 0;
    expect(readTirelireProposals(l, LE_20).proposals.filter((p) => p.kind === 'dueDate')).toEqual([]);
    l.plannedFlows[0] = { ...l.plannedFlows[0]!, activeTo: undefined } as unknown as PlannedFlow;
    delete (l.plannedFlows[0] as { activeTo?: string }).activeTo;
    expect(readTirelireProposals(l, LE_20).proposals.filter((p) => p.kind === 'dueDate')).toHaveLength(1);
  });

  it.each(['2027-08-10', '2027-08-15', '2027-08-18', '2027-08-22'])('un débit du %s se propose pour son occurrence', (jour) => {
    const { l, flux } = mariage();
    payer(l, jour);
    expect([...occurrenceProposals(l).values()].flat()).toMatchObject([{ operationId: `op-${jour}`, flowId: flux().id, expectedDate: '2027-08-15', retained: true }]);
  });

  it('hors de la fenêtre, rien ; et une occurrence déjà prise n’en fait pas proposer une suivante', () => {
    const { l } = mariage();
    payer(l, '2027-08-23');
    expect(occurrenceProposals(l).size).toBe(0);
    const court = mariage({ dueDate: '2027-01-25' });
    court.l.plannedFlows[0] = { ...court.flux(), dateWindowDays: 30 };
    payer(court.l, '2027-01-25', -euros(3000), court.flux());
    payer(court.l, '2027-02-10');
    expect(occurrenceProposals(court.l).size).toBe(0);
  });

  it('un flux borné qui se répète reconnaît, lui aussi, sa dernière occurrence dans toute sa fenêtre, et rien d’autre (#676)', () => {
    const { l } = mariage();
    l.plannedFlows[0] = { ...l.plannedFlows[0]!, periodicity: { interval: 1, unit: 'month', anchorDate: '2027-07-15' } };
    payer(l, '2027-08-18');
    expect([...occurrenceProposals(l).values()].flat()).toMatchObject([{ operationId: 'op-2027-08-18', expectedDate: '2027-08-15' }]);
    l.operations.length = 0;
    payer(l, '2027-09-15');
    expect(occurrenceProposals(l).size).toBe(0);
  });

  it('non payée passé sa fenêtre, elle se dit attendue, non reçue', () => {
    const { l } = mariage();
    payer(l, '2027-08-25', -euros(12));
    expect(missingFlows(l, '2027-06-01', '2027-08-26')).toMatchObject([{ name: 'Mariage', expectedDate: '2027-08-15' }]);
  });

  it('décoché puis recoché, le prélèvement est le même ; dans une tirelire partagée, il n’emporte pas celui d’une autre échéance', () => {
    const { l, s, besoin, flux, t } = mariage();
    const { id: _a, ...avant } = flux();
    s.editPrelevement(t(), besoin(), false);
    expect(l.plannedFlows).toEqual([]);
    s.editPrelevement(t(), besoin(), true);
    const { id: _b, ...apres } = flux();
    expect(apres).toEqual(avant);
    const periodicity = { interval: 12, unit: 'month' as const, anchorDate: '2027-10-01' };
    l.needs.push({ id: 'n-an', tirelireId: t().id, kind: 'dueDate', name: 'Photos', amount: euros(120), periodicity, priority: 10 });
    l.plannedFlows.push({ id: 'f-an', name: 'Photos', kind: 'dueDate', amount: -euros(120), accountId: 'c', action: { tirelireId: t().id }, periodicity, dateWindowDays: 7 });
    expect(dueDatePaidBy(l, besoin(), LE_20)).toMatchObject({ name: 'Mariage' });
    expect(dueDatePaidBy(l, l.needs[1]!, LE_20)).toMatchObject({ name: 'Photos' });
    s.editPrelevement(t(), besoin(), false);
    expect(l.plannedFlows.map((f) => f.id)).toEqual(['f-an']);
    expect(dueDatePaidBy(l, besoin(), LE_20)).toBeNull();
  });

  it('payée, elle est close dès le lendemain, et sa tirelire aussi à zéro ; avec un solde, la tirelire reste', () => {
    const { l, t, flux, besoin } = mariage();
    expect(['2027-08-15', '2027-08-16'].map((j) => validityState(besoin(), j))).toEqual(['active', 'closed']);
    expect(tirelireValidityState(t(), indexLedger(l), '2027-08-15')).toBe('active');
    expect(tirelireValidityState(t(), indexLedger(l), '2027-08-16')).toBe('active');
    payer(l, '2027-08-15', -euros(3000), flux());
    l.subOperations.push({ id: 's', operationId: 'op-2027-08-15', share: { kind: 'variable' }, tirelireId: t().id });
    expect(tirelireValidityState(t(), indexLedger(l), '2027-08-16')).toBe('closed');
  });
});

describe('[niveau 2] #592 · payée hors de sa date (points 3 à 5, ajouté par l’auditeur)', () => {
  it.each(['2027-08-10', '2027-08-18'])('repris le %s : aucun manque, aucune opération prévue de plus, et close une fois payée', (jour) => {
    const { l, t, flux } = mariage();
    payer(l, jour);
    const p = resumeOccurrence(l, `op-${jour}`, flux().id, '2027-08-15');
    expect(p.operations).toMatchObject([{ plannedFlowId: flux().id, plannedDate: '2027-08-15' }]);
    l.operations.splice(0, 1, ...p.operations);
    l.subOperations.push(...p.subOperations);
    for (const lu of ['2027-08-11', '2027-08-16', '2027-08-19', '2027-09-02']) {
      expect(dueDateShortfalls(l, lu), lu).toEqual([]);
      expect(withPlannedOperations(l, lu, '2028-12-31').ledger.operations, lu).toHaveLength(1);
      expect(missingFlows(l, '2027-06-01', lu), lu).toEqual([]);
    }
    expect(tirelireValidityState(t(), indexLedger(l), '2027-08-19')).toBe('closed');
  });
});

describe('[niveau 2] #592 · la corriger (points 6 et 7)', () => {
  it('repoussée au 15 octobre : 300,00 de janvier à octobre, le flux suit, aucun manque', () => {
    const { l, s, besoin, flux } = mariage();
    expect(s.editNeedDueDate(besoin(), '2027-10-15')).toBe('');
    expect(besoin()).toMatchObject({ activeFrom: '2027-01-01', activeTo: '2027-10-15', periodicity: { interval: 10, anchorDate: '2027-10-15' } });
    expect(dotations(l, '2027-11-01').map((x) => x[1])).toEqual([...Array(10).fill(euros(300)), 0]);
    expect(flux()).toMatchObject({ amount: -euros(3000), activeTo: '2027-10-15', periodicity: { anchorDate: '2027-10-15' } });
    expect(dueDateShortfalls(l, '2027-05-01')).toEqual([]);
    expect(s.editNeedAmount(besoin(), euros(4000))).toBe('');
    expect(flux().amount).toBe(-euros(4000));
    expect(s.editNeedDueDate(besoin(), '2026-12-31')).toContain('avant le début de sa validité');
    expect(revisable(besoin(), LE_20)).toBe(false);
  });

  it('le panneau corrige pareil, garde une dépense inchangée telle quelle, et refuse de changer de forme', () => {
    const { l, besoin, cible } = mariage();
    const ici = { ledger: l, asOf: cible.asOf };
    const form = needPanelFields(besoin(), LE_20);
    expect(form.once).toBe(true);
    expect(saveNeedPanel(besoin(), { ...form, priority: 5 }, ici)).toEqual({ ok: true, row: { ...besoin(), priority: 5 }, flows: [] });
    expect(saveNeedPanel(besoin(), { ...form, anchorDate: '2027-10-15' }, ici)).toMatchObject({ ok: true, row: { activeTo: '2027-10-15', periodicity: { interval: 10 } }, flows: [{ activeTo: '2027-10-15' }] });
    for (const x of [{ once: false }, { interval: 12 }, { activeTo: '' as const }, { anchorDate: '2026-11-01' }]) expect(saveNeedPanel(besoin(), { ...form, ...x }, ici).ok).toBe(false);
  });

  it('un prélèvement déjà repris ne suit pas', () => {
    const { l, s, besoin, flux } = mariage();
    payer(l, '2027-08-14', -euros(3000), flux());
    s.editNeedDueDate(besoin(), '2027-10-15');
    expect(flux().activeTo).toBe('2027-08-15');
  });

  it('un besoin borné à la main se lit unique, garde sa répartition, et se refait depuis la première période dotée quand on le corrige', () => {
    const { l, s } = banc();
    l.tirelires.push({ id: 't', name: 'Permis', placement: [], openingBalances: [], openingDate: '2027-02-10' });
    l.needs.push({ id: 'n', tirelireId: 't', kind: 'dueDate', amount: euros(1200), periodicity: { interval: 12, unit: 'month', anchorDate: '2027-08-15' }, activeTo: '2027-08-15', priority: 10 });
    expect(isOnce(l.needs[0]!)).toBe(true);
    s.editNeedOwnName(l.needs[0]!, 'Permis B');
    expect(l.needs[0]!.periodicity!.interval).toBe(12);
    s.editNeedAmount(l.needs[0]!, euros(1800));
    expect(l.needs[0]).toMatchObject({ periodicity: { interval: 6 } });
    expect(l.needs[0]!.activeFrom).toBeUndefined();
    expect(dotations(l, '2027-09-01').map((x) => x[1])).toEqual([...Array(6).fill(euros(300)), 0]);
    expect(s.editNeedDueDate(l.needs[0]!, '2027-02-20')).toContain('1 mars 2027');
  });

  it('le panneau du flux : la date déplace l’occurrence ; un rythme changé le fait se répéter ; la ligne d’une charge unique la garde', () => {
    const { l, cible, flux, besoin, s } = mariage();
    const enregistrer = (x: object) => {
      const r = saveFlowPanel(l, LE_20, flux(), { ...flowPanelFields(flux()), ...x });
      if (!r.ok) throw new Error(r.message);
      return r.row;
    };
    expect(enregistrer({ name: 'Traiteur' })).toMatchObject({ name: 'Traiteur', activeTo: '2027-08-15' });
    const repete = enregistrer({ interval: 12 });
    expect(repete.activeTo).toBeUndefined();
    l.plannedFlows[0] = enregistrer({ anchorDate: '2027-09-02' });
    expect(flux()).toMatchObject({ activeTo: '2027-09-02', periodicity: { anchorDate: '2027-09-02' } });
    // Déplacé, il reste celui du besoin : la carte ne le dit pas absent, et une correction le ramène.
    expect(s.prelevementsDuBesoin(besoin())).toHaveLength(1);
    const f = new IncomeChargesSection(cible as never);
    l.plannedFlows.push({ id: 'ch', name: 'Notaire', kind: 'fixedCharge', amount: -100, accountId: 'c', periodicity: { interval: 12, unit: 'month', anchorDate: '2027-05-03' }, activeTo: '2027-05-03', dateWindowDays: 5 });
    f.changerDate(l.plannedFlows[1]!, '2027-06-03');
    expect(l.plannedFlows[1]!.activeTo).toBe('2027-06-03');
    // Ajouté par l'auditeur : le panneau de ses champs avancés, enregistré tel quel, le laisse unique.
    const charge = l.plannedFlows[1]!;
    expect(saveAdvancedFlowPanel(charge, 'fixedCharge', flowAdvancedFields(charge))).toEqual({ ok: true, row: charge });
  });

  it('point 11 — l’exemple n’a aucune dépense unique', () => {
    const e = exampleLedger();
    expect([...e.needs, ...e.plannedFlows].filter(isOnce)).toEqual([]);
  });
});

describe('[niveau 1] #592 · la ligne de commande (point 9)', () => {
  async function fichier() {
    const { l } = banc();
    const store = await LedgerStore.create({ sqlJs: SQL });
    // La base naît avec son compte principal (D40).
    for (const k of LEDGER_KEYS) if (k !== 'accounts') for (const r of l[k] as Array<{ id: string }>) store.upsert(k, r as never);
    store.setSetting('periodStartDay', 1);
    const f = join(mkdtempSync(join(tmpdir(), 'tirelire-592-')), 'projet.sqlite');
    writeFileSync(f, store.export());
    store.close();
    return f;
  }
  /** `--valider` en dernier : la commande jouée à blanc, puis validée avec la proposition qu'elle rend. */
  const jouer = async (...a: string[]): Promise<{ code: number; erreur: string; json: () => any }> => {
    if (a.at(-1) === '--valider') return ((p) => (p.code === 0 ? jouer(...a, p.json().proposal) : p))(await jouer(...a.slice(0, -1)));
    let sortie = '';
    let erreur = '';
    const code = await executer(a, { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    return { code, erreur, json: () => JSON.parse(sortie) };
  };
  const lire = async (f: string) => {
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(f)) });
    const l = s.load();
    s.close();
    return l;
  };

  it('déclare, corrige, garde et refuse comme l’écran', async () => {
    const f = await fichier();
    const base = [f, '--date', LE_20];
    const ajout = ['ajouter-tirelire', ...base, '--genre', 'echeance', '--nom', 'Mariage', '--montant', '300000', '--echeance', '2027-08-15', '--une-seule-fois'];
    expect((await jouer(...ajout, '--tous-les-mois', '12')).code).not.toBe(0);
    expect((await jouer(...ajout.map((a) => (a === '2027-08-15' ? '2027-01-19' : a)))).code).not.toBe(0);
    const r = await jouer(...ajout, '--valider');
    expect(r.erreur).toBe('');
    expect(r.json()).toMatchObject({ once: { periods: 8, perPeriod: 37500 } });
    const id = (await lire(f)).needs[0]!.id;
    expect((await jouer('reviser-besoin', ...base, '--besoin', id, '--montant', '1')).code).toBe(1);
    expect((await jouer('panneau-besoin', ...base, '--besoin', id, '--tous-les', '12')).code).toBe(1);
    expect((await jouer('corriger-besoin', ...base, '--besoin', id, '--echeance', '2026-12-01')).code).toBe(1);
    expect((await jouer('corriger-besoin', ...base, '--besoin', id, '--echeance', '2027-10-15', '--valider')).json()).toMatchObject({ once: { periods: 10, perPeriod: 30000 }, shortfalls: [] });
    let l = await lire(f);
    expect(l.plannedFlows[0]).toMatchObject({ activeTo: '2027-10-15' });
    // Ajouté par l'auditeur : par le panneau du besoin, le prélèvement suit aussi.
    expect((await jouer('panneau-besoin', ...base, '--besoin', id, '--ancrage', '2027-09-15', '--valider')).json()).toMatchObject({ once: { periods: 9 } });
    l = await lire(f);
    expect(l.plannedFlows[0]).toMatchObject({ activeTo: '2027-09-15', periodicity: { anchorDate: '2027-09-15' } });
    expect((await jouer('panneau-flux', ...base, '--flux', l.plannedFlows[0]!.id, '--le', '2027-10-20', '--valider')).code).toBe(0);
    l = await lire(f);
    expect(l.plannedFlows[0]).toMatchObject({ activeTo: '2027-10-20', periodicity: { anchorDate: '2027-10-20' } });
    const flux = (await jouer('flux-prevus', ...base)).json().groups.flatMap((g: { flows: object[] }) => g.flows)[0];
    expect(flux.once).toEqual({ label: 'une seule fois, le 20 oct. 2027' });
    expect(flux.nextOccurrence).toBeUndefined();
    const besoin = ['ajouter-besoin', ...base, '--tirelire', 'Mariage', '--panneau', '--genre', 'dueDate', '--nom', 'Robe', '--montant', '80000', '--ancrage', '2027-08-01', '--une-seule-fois'];
    expect((await jouer(...besoin, '--fin', '2027-08-01')).code).not.toBe(0);
    expect((await jouer(...besoin, '--valider')).json()).toMatchObject({ once: { periods: 8, perPeriod: 10000 } });
  });
});
