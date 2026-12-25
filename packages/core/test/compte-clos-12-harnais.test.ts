/**
 * Harnais d'audit de #12 — un compte clos au plan, au suivi et en ligne de commande (D56). À l'écran :
 * `apps/web/test/compte-clos-12-ecran-harnais.test.ts`. Les tests du codeur, déplacés ici, plus celui qui ferme tour
 * à tour les comptes de l'exemple. Foyer inventé (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS, LedgerStore, MAIN_ACCOUNT_ID, accountBalance, alive, closedAccountRemainders, closedAccountUsers, closingTransfer, computePlan, emptyLedger, euros, exampleLedger, indexLedger,
  planCardGestures, principalNetOut, principalNetOutLeftAside, readAlerts, readReport, REPORT_PATTERNS, readPlanScreenWarnings, readToAdjust, periodsAround, saveEntry, tirelireBalance, tirelireComponents, unknownBalanceProposals, formatCents,
  type Ledger, type Operation, type PlacementPart,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const PRINCIPAL = MAIN_ACCOUNT_ID;
const LU = '2026-10-12';
const mois = { interval: 1, unit: 'month' as const, anchorDate: '2026-01-05' };

/** Le foyer de l'issue, « Livret » clos le 30 septembre. */
function foyer(o: { clos?: string | undefined; placement?: PlacementPart[]; solde?: number; seuil?: number } = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1, transferThreshold: o.seuil ?? 0 });
  const clos = 'clos' in o ? o.clos : '2026-09-30';
  l.accounts.push(
    { id: PRINCIPAL, name: 'Compte principal', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: o.solde ?? euros(620), openingDate: '2026-01-01', ...(clos ? { activeTo: clos } : {}) },
  );
  l.tirelires.push({ id: 'vac', name: 'Vacances', placement: o.placement ?? [{ accountId: 'livret', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'livret', amount: euros(500) }], openingDate: '2026-01-01' });
  l.needs.push({ id: 'n-vac', tirelireId: 'vac', kind: 'goal', monthlyAmount: euros(100), priority: 10 });
  l.plannedFlows.push(
    { id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: PRINCIPAL, periodicity: mois, dateWindowDays: 5 },
    { id: 'assurance', name: 'Assurance', kind: 'fixedCharge', amount: -euros(40), accountId: 'livret', periodicity: mois, dateWindowDays: 5 },
    { id: 'ordre', name: 'Virement Livret', kind: 'transfer', amount: -euros(140), accountId: PRINCIPAL, counterpartAccountId: 'livret', periodicity: mois, dateWindowDays: 5 },
  );
  return l;
}
const avecAutre = (l: Ledger): Ledger => (l.accounts.push({ id: 'autre', name: 'Autre', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' }), l);
const MOITIE: PlacementPart[] = [{ accountId: 'livret', share: { kind: 'fixed', amount: euros(300) } }, { accountId: 'autre', share: { kind: 'variable' } }];
const codes = (l: Ledger, date = LU, today = LU) => computePlan(l, date, today).warnings.map((w) => w.code);
const ecrire = (l: Ledger, f: NonNullable<ReturnType<typeof closingTransfer>>): Ledger => ({ ...l, operations: [...l.operations, ...f.ecriture.operations], subOperations: [...l.subOperations, ...f.ecriture.subOperations] });
const texte = (s: string) => s.replace(/\s/g, ' ');
const touche = (l: Ledger, date = LU, today = LU) => {
  const plan = computePlan(l, date, today);
  return { net: principalNetOut(plan), ecarts: plan.gaps.filter((g) => [g.fromAccountId, g.toAccountId].includes('livret')), carte: plan.transfers.find((t) => t.accountId === 'livret') };
};

describe('#12 · le budget', () => {
  it('[niveau 2] points 1 à 4 et 12 : plus rien vers le livret clos, l’ordre plus demandé, les deux lignes nommées, totaux inchangés', () => {
    const l = foyer();
    const plan = computePlan(l, LU, LU);
    const ouvert = computePlan(foyer({ clos: undefined }), LU, LU);
    expect(ouvert.transfers.find((t) => t.accountId === 'livret')).toMatchObject({ permanent: euros(140), net: euros(1040) });
    expect(touche(l)).toMatchObject({ net: 0, ecarts: [], carte: { permanent: 0, net: 0, accountClosedOn: '2026-09-30', orders: [], bankOrder: { amount: euros(140), signaled: true } } });
    expect(plan.transfers.find((t) => t.accountId === 'livret')).not.toHaveProperty('proposal');
    expect(planCardGestures(l, touche(l).carte!)).toEqual(['keep', 'remove']);
    expect(plan.totals).toEqual(ouvert.totals);
    expect(plan.totals).toMatchObject({ fixedCharges: euros(40), margin: euros(2860) });
    expect(plan.lines.map((x) => [x.requested, x.accountId])).toEqual([[euros(100), PRINCIPAL]]);
    expect(plan.warnings.map((w) => w.code)).toEqual(['bankOrderDrift', 'closedAccountPlacement', 'closedAccountFlow', 'closedAccountBalance']);
    const lus = readPlanScreenWarnings(l, LU).map((a) => texte(a.message));
    expect(lus).toHaveLength(3);
    expect(lus[0]).toContain('vers « Livret », un compte clos le 30 septembre 2026, n\'est plus demandé par le budget : à supprimer chez votre banque, puis ici');
    expect(lus[1]).toContain('« Vacances » est encore placée sur « Livret », compte clos le 30 septembre 2026');
    expect(lus[2]).toContain('« Assurance » se paie encore sur « Livret », compte clos le 30 septembre 2026');
  });

  it('[niveau 2] point 12 : « 300 € sur Livret, le reste sur Autre » — 100 € vers Autre, rien ne part de Livret', () => {
    const l = avecAutre(foyer({ placement: MOITIE }));
    const plan = computePlan(l, LU, LU);
    expect(plan.transfers.find((t) => t.accountId === 'autre')).toMatchObject({ permanent: euros(100), net: euros(1000) });
    expect(touche(l).ecarts).toEqual([]);
    expect(touche(avecAutre(foyer({ placement: MOITIE, clos: undefined }))).ecarts).not.toEqual([]);
    expect(texte(plan.warnings.find((w) => w.code === 'closedAccountPlacement')!.message)).toContain('le budget suit le reste de son placement');
  });

  it('[niveau 2] point 1 : un pourcentage sur un autre compte ne change pas', () => {
    const l = avecAutre(foyer({ placement: [{ accountId: 'livret', share: { kind: 'variable' } }, { accountId: 'autre', share: { kind: 'percent', pct: 30 } }] }));
    expect(computePlan(l, LU, LU).transfers.find((t) => t.accountId === 'autre')).toMatchObject({ permanent: euros(30) });
    expect(computePlan(l, '2026-11-01', LU).transfers.find((t) => t.accountId === 'autre')).toMatchObject({ permanent: euros(30), net: euros(30) });
  });

  it('[niveau 2] points 4 et 12 : ouvert le jour de la clôture ; clos le 31 octobre, novembre le dit dès le 12 octobre', () => {
    expect(computePlan(foyer(), '2026-09-30', '2026-09-30')).toEqual(computePlan(foyer({ clos: undefined }), '2026-09-30', '2026-09-30'));
    const l = foyer({ clos: '2026-10-31' });
    expect(computePlan(l, LU, LU)).toEqual(computePlan(foyer({ clos: undefined }), LU, LU));
    expect(codes(l, '2026-11-01')).toEqual(['bankOrderDrift', 'closedAccountPlacement', 'closedAccountFlow']);
    expect(touche(l, '2026-11-01')).toMatchObject({ net: 0, ecarts: [] });
  });

  it('[niveau 2] points 4 et 5 : ni flux fini, ni tirelire close ; un flux à venir, si ; l’écran Comptes nomme les mêmes', () => {
    const l = foyer({ solde: 0 });
    l.tirelires[0]!.openingBalances = [];
    l.tirelires[0]!.openingDate = '2026-01-01';
    l.needs[0]!.activeTo = '2026-01-01';
    l.needs[0]!.monthlyAmount = 0;
    l.plannedFlows.find((f) => f.id === 'assurance')!.activeTo = '2026-09-30';
    l.plannedFlows.push({ id: 'futur', name: 'Futur', kind: 'fixedCharge', amount: -100, accountId: 'livret', periodicity: mois, dateWindowDays: 5, activeFrom: '2027-01-01' });
    expect(computePlan(l, LU, LU).warnings.flatMap((w) => (w.flowId ?? w.code))).toEqual(['bankOrderDrift', 'futur']);
    expect(closedAccountUsers(l, l.accounts[1]!, LU).names).toEqual(['Virement Livret', 'Futur']);
  });

  it('[niveau 2] point 4 : un ordre à venir, et un ordre quand aucune tirelire ne fait comparer les ordres, se nomment', () => {
    const l = foyer();
    l.plannedFlows.find((f) => f.id === 'ordre')!.activeFrom = '2026-12-01';
    expect(computePlan(l, LU, LU).warnings.filter((w) => w.code === 'closedAccountFlow').map((w) => w.flowId)).toEqual(['assurance', 'ordre']);
    const sans = foyer();
    sans.tirelires = [];
    sans.needs = [];
    expect(computePlan(sans, LU, LU).warnings.filter((w) => w.code === 'closedAccountFlow').map((w) => w.flowId)).toEqual(['assurance', 'ordre']);
  });

  it('[niveau 2] « Clos » : la clôture du compte principal, un compte à venir ne changent rien au plan', () => {
    const l = foyer({ clos: undefined });
    const avant = computePlan(l, LU, LU);
    l.accounts[0]!.activeTo = '2026-01-31';
    expect(computePlan(l, LU, LU)).toEqual(avant);
    l.accounts[1]!.activeFrom = '2027-01-01';
    expect(computePlan(l, LU, LU)).toEqual(avant);
  });
});

describe('#12 · le suivi', () => {
  it('[niveau 0] points 8, 9 et 12 : 620 € dont 500 € ; le geste vide le compte ; supprimé, le point revient', () => {
    const l = foyer();
    const [r, ...autres] = closedAccountRemainders(l, LU);
    expect(autres).toEqual([]);
    expect(r).toMatchObject({ kind: 'balance', balance: euros(620), parts: [{ tirelireId: 'vac', amount: euros(500) }], transfer: { fromAccountId: 'livret', toAccountId: PRINCIPAL, amount: euros(620), date: '2026-09-30', parts: [{ tirelireId: 'vac', amount: euros(500) }] } });
    expect(texte(r!.message)).toContain(texte(`porte encore ${formatCents(euros(620))}, dont ${formatCents(euros(500))} de « Vacances »`));
    expect(texte(r!.message)).toContain(texte(`${formatCents(euros(620))} au 30 septembre 2026, dont ${formatCents(euros(500))} de « Vacances »`));
    const a = readToAdjust(l, LU);
    expect(a.warnings.map((w) => w.code)).toEqual(['closedAccountBalance']);
    expect(a.transfers.accounts).toEqual([]);
    const f = closingTransfer(l, 'livret', LU)!;
    const apres = ecrire(l, f);
    expect(accountBalance(l.accounts[0]!, apres, LU)).toBe(euros(5620));
    expect(accountBalance(l.accounts[1]!, apres, LU)).toBe(0);
    const idx = indexLedger(apres);
    expect(tirelireComponents(l.tirelires[0]!, idx, LU).get('livret')).toBeUndefined();
    expect(tirelireBalance(l.tirelires[0]!, idx, LU)).toBe(tirelireBalance(l.tirelires[0]!, indexLedger(l), LU));
    expect(readToAdjust(apres, LU).count).toBe(a.count - 1);
    expect(touche(apres)).toMatchObject({ net: 0, ecarts: [] });
    apres.operations.at(-1)!.deletedAt = 'x';
    expect(closedAccountRemainders(apres, LU)).toEqual([r]);
  });

  it('[niveau 2] point 8 : le seuil, le solde inconnu, sans budget, une seule période', () => {
    expect(closedAccountRemainders(foyer({ seuil: euros(700) }), LU)).toEqual([]);
    // La part d'une tirelire suffit, dans un sens ou dans l'autre.
    expect(closedAccountRemainders(foyer({ seuil: euros(400), solde: euros(10) }), LU)).toHaveLength(1);
    expect(closedAccountRemainders(foyer({ seuil: euros(600), solde: -euros(700) }), LU)).toHaveLength(1);
    const inconnu = foyer();
    delete inconnu.accounts[1]!.openingBalance;
    delete inconnu.accounts[1]!.openingDate;
    expect(closedAccountRemainders(inconnu, LU)).toEqual([]);
    const plan = computePlan(inconnu, LU, LU);
    expect(unknownBalanceProposals(inconnu, plan)).toEqual([]);
    expect(principalNetOutLeftAside(inconnu, plan)).toEqual([]);
    const sans = foyer();
    sans.tirelires = [];
    sans.plannedFlows = [];
    expect(closedAccountRemainders(sans, LU)).toEqual([]);
    expect(readAlerts(foyer(), { today: LU, count: 4 }, ['closedAccountBalance'])).toHaveLength(1);
  });

  it('[niveau 0] point 9 : un solde négatif va dans l’autre sens, importé ou non, et se corrige sans changer de sens', () => {
    for (const importe of [false, true]) {
      const l = foyer({ solde: -euros(80) });
      if (importe) l.operations.push({ id: 'i', accountId: 'livret', date: '2026-09-02', amount: -euros(5), label: 'Frais', normalizedLabel: 'FRAIS', origin: 'imported', state: 'untreated' });
      const du = euros(importe ? 85 : 80);
      const f = closingTransfer(l, 'livret', LU)!;
      expect(closedAccountRemainders(l, LU)[0]!.transfer).toMatchObject({ fromAccountId: PRINCIPAL, toAccountId: 'livret', amount: du });
      const apres = ecrire(l, f);
      expect(closedAccountRemainders(apres, LU)).toEqual([]);
      expect(tirelireBalance(l.tirelires[0]!, indexLedger(apres), LU)).toBe(tirelireBalance(l.tirelires[0]!, indexLedger(l), LU));
      const op = f.operation;
      const r = saveEntry(apres, { accountId: op.accountId, date: op.date, label: 'Autre libellé', nature: 'transfer', amount: du, transferAccountId: op.transferAccountId! }, op.id);
      expect(r).toMatchObject({ ok: true, operation: { amount: op.amount } });
    }
  });

  it('[niveau 0] point 9 : ouverte après la clôture, ou libérée en fin de période, la date est la première qui vide le compte', () => {
    const l = foyer();
    l.tirelires[0]!.openingDate = '2026-10-03';
    expect(closedAccountRemainders(l, LU)[0]!.transfer!.date).toBe('2026-10-03');
    // Une tirelire sans report se vide au 30 septembre : daté de ce jour, le virement déplacerait ce qu'elle libère.
    const libere = foyer();
    libere.tirelires.push({ id: 'courses', name: 'Courses', placement: [], openingBalances: [], openingDate: '2026-09-01', rollover: [{ mode: 'none' }] });
    libere.needs.push({ id: 'n-c', tirelireId: 'courses', kind: 'recurring', amount: euros(200), periodicity: mois, priority: 5 }, { id: 'n-o', tirelireId: 'courses', kind: 'goal', amount: euros(50), monthlyAmount: 0, priority: 6 });
    libere.operations.push({ id: 'v', accountId: PRINCIPAL, transferAccountId: 'livret', date: '2026-09-10', amount: -euros(120), label: 'Vers livret', normalizedLabel: 'VERS LIVRET', origin: 'manual', state: 'locked' });
    libere.subOperations.push({ id: 'v1', operationId: 'v', tirelireId: 'courses', share: { kind: 'variable' } });
    const r = closedAccountRemainders(libere, LU)[0]!;
    expect(r.parts.find((p) => p.tirelireId === 'courses')!.amount).not.toBe(euros(120));
    expect(r.transfer!.date).toBe('2026-10-01');
    expect(closedAccountRemainders(ecrire(libere, closingTransfer(libere, 'livret', LU)!), LU)).toEqual([]);
  });

  it('[niveau 2] point 10 : solde nul, parts restées — le virement n’est pas ventilé, rien n’est à écrire', () => {
    const l = foyer();
    l.operations.push({ id: 'v', accountId: 'livret', transferAccountId: PRINCIPAL, date: '2026-09-30', amount: -euros(620), label: 'Fermeture', normalizedLabel: 'FERMETURE', origin: 'manual', state: 'locked' });
    const [r] = closedAccountRemainders(l, LU);
    expect(r).toMatchObject({ kind: 'unallocatedTransfer', balance: 0 });
    expect(r).not.toHaveProperty('transfer');
    expect(closingTransfer(l, 'livret', LU)).toBeUndefined();
  });

  it('[niveau 2] points 6 et 11 : un compte tiers clos ne se règle plus ; le point dit le solde, au-delà de son seuil', () => {
    const l = foyer();
    l.accounts.push({ id: 'tiers', name: 'Compte de Zoé', kind: 'courant', tracksSettlement: true, settlementThreshold: euros(10), activeTo: '2026-09-30' });
    const op = (amount: number): Operation => ({ id: 't', accountId: 'tiers', date: '2026-09-05', amount, label: 'Achat', normalizedLabel: 'ACHAT', origin: 'manual', state: 'locked' });
    l.operations = [op(-euros(80))];
    expect(computePlan(l, LU, LU).transfers.map((t) => t.accountId)).toEqual(['livret']);
    const r = closedAccountRemainders(l, LU).find((x) => x.accountId === 'tiers')!;
    expect(r).toMatchObject({ kind: 'settlement', balance: euros(80), parts: [] });
    expect(r).not.toHaveProperty('transfer');
    l.operations = [op(-euros(10))];
    expect(closedAccountRemainders(l, LU).map((x) => x.accountId)).toEqual(['livret']);
  });

  it('[niveau 2] point 6 : une échéance à venir payée du compte principal ne fait revenir ni partir l’argent du compte clos', () => {
    const l = avecAutre(foyer({ placement: MOITIE }));
    l.needs.push({ id: 'n-e', tirelireId: 'vac', kind: 'dueDate', amount: euros(1450), periodicity: { interval: 12, unit: 'month', anchorDate: '2026-10-20' }, priority: 1 });
    l.plannedFlows.push({ id: 'echeance', name: 'Séjour', kind: 'fixedCharge', amount: -euros(1450), accountId: PRINCIPAL, periodicity: { interval: 12, unit: 'month', anchorDate: '2026-10-20' }, dateWindowDays: 5, action: { tirelireId: 'vac' } });
    const ordre = l.plannedFlows.find((f) => f.id === 'ordre')!;
    ordre.periodicity = { ...mois, anchorDate: '2026-01-15' };
    ordre.action = { allocation: [{ tirelireId: 'vac', share: { kind: 'variable' } }] };
    const ouvert = structuredClone(l);
    delete ouvert.accounts[1]!.activeTo;
    expect(computePlan(ouvert, LU, LU).gaps.some((g) => g.before)).toBe(true);
    expect(touche(l)).toMatchObject({ ecarts: [], carte: { net: 0, orders: [] } });
  });

  it('[niveau 2] point 7 : aucune proposition de placement ne naît d’un compte clos, ni n’y place', () => {
    const l = avecAutre(foyer({ placement: MOITIE }));
    l.operations.push({ id: 'i', accountId: PRINCIPAL, date: LU, amount: -100, label: 'Achat', normalizedLabel: 'ACHAT', origin: 'imported', state: 'untreated' });
    const lues = readAlerts(l, { today: LU }, ['placementAdjustment']);
    expect(lues.map((x) => [x.fromAccountId, x.toAccountId, x.proposedPlacement.map((p) => p.accountId)])).toEqual([[PRINCIPAL, 'autre', [PRINCIPAL]]]);
    const ouvert = structuredClone(l);
    delete ouvert.accounts[1]!.activeTo;
    expect(JSON.stringify(readAlerts(ouvert, { today: LU }, ['placementAdjustment']).map((x) => x.proposedPlacement))).toContain('livret');
  });

  it('[niveau 2] point 6 : le rapport ne demande aucun virement avec le compte clos', () => {
    for (const p of REPORT_PATTERNS) {
      let lu;
      try { lu = readReport(avecAutre(foyer({ placement: MOITIE })), p, LU); } catch { continue; }
      for (const b of lu.blocks) if (b.block === 'oneOffTransfers' && b.status === 'read') expect(JSON.stringify(b.values)).not.toContain('livret');
    }
  });

  it('[niveau 2] points 6, 7 et 9 : chaque compte de l’exemple, clos à son tour — aucun virement avec lui, et le geste le vide sans rien changer d’autre', () => {
    for (const { id } of alive(exampleLedger().accounts).filter((a) => a.kind !== 'principal' && !a.activeTo))
      for (const lu of ['2026-09-06', '2026-10-15']) {
        const l = exampleLedger();
        const a = l.accounts.find((x) => x.id === id)!;
        a.activeTo = '2026-08-31';
        const sansVirement = (x: Ledger) => {
          const r = readToAdjust(x, lu);
          expect(r.transfers.accounts.map((t) => t.accountId)).not.toContain(id);
          expect([...r.transfers.back, ...r.transfers.otherGaps, ...r.proposals.filter((p) => p.code === 'placementAdjustment')].flatMap((g) => ('fromAccountId' in g ? [g.fromAccountId, g.toAccountId] : []))).not.toContain(id);
          for (const p of periodsAround(x, lu, 0, 3)) {
            const plan = computePlan(x, p.start <= lu ? lu : p.start, lu);
            expect(plan.gaps.flatMap((g) => [g.fromAccountId, g.toAccountId])).not.toContain(id);
            for (const t of plan.transfers.filter((y) => y.accountId === id)) expect(t).toMatchObject({ net: 0, permanent: 0, orders: [], settlement: 0, surplus: 0, accountClosedOn: '2026-08-31' });
          }
        };
        sansVirement(l);
        const f = closingTransfer(l, id, lu);
        if (a.tracksSettlement || accountBalance(a, l, lu) === 0) { expect(f).toBeUndefined(); continue; }
        const apres = ecrire(l, f!);
        sansVirement(apres);
        expect(accountBalance(a, apres, lu)).toBe(0);
        const [avant, idx] = [indexLedger(l), indexLedger(apres)];
        for (const e of idx.tireliresById.values()) {
          expect(tirelireComponents(e, idx, lu).get(id) ?? 0).toBe(0);
          expect(tirelireBalance(e, idx, lu)).toBe(tirelireBalance(e, avant, lu));
        }
      }
  });

  it('[niveau 2] point 13 : le « Livret jeune » de l’exemple, clos et vide, ne change rien', () => {
    const l = exampleLedger();
    const sans = exampleLedger();
    delete sans.accounts.find((a) => a.activeTo)!.activeTo;
    for (const date of ['2026-09-06', '2026-10-15']) {
      expect(readAlerts(l, { today: date, count: 4 })).toEqual(readAlerts(sans, { today: date, count: 4 }));
      expect(readToAdjust(l, date)).toEqual(readToAdjust(sans, date));
    }
  });
});

describe('#12 · la ligne de commande', () => {
  it('[niveau 0] point 14 · I12 : les mêmes avertissements, le même point, le même geste, sur validation', async () => {
    const SQL = await initSqlJs();
    const l = foyer();
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const [k, v] of Object.entries(l.settings)) if (k !== 'siteId') store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of l[key]) store.upsert(key, row as never);
    const d = mkdtempSync(join(tmpdir(), 'tirelire-12-'));
    const fichier = join(d, 'budget.sqlite');
    writeFileSync(fichier, store.export());
    store.close();
    const jouer = async (...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(args, { cwd: d, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
      return { code, erreur, json: code === 0 ? (JSON.parse(sortie) as Record<string, any>) : {} };
    };
    const messages = (xs: Array<{ message: string }>) => xs.map((x) => x.message);
    expect(messages((await jouer('plan', 'budget.sqlite', '--date', LU)).json.warningsShown)).toEqual(messages(readPlanScreenWarnings(l, LU)));
    expect(messages((await jouer('a-ajuster', 'budget.sqlite', '--date', LU)).json.warnings)).toEqual(messages(readToAdjust(l, LU).warnings));
    const livret = (await jouer('comptes', 'budget.sqlite', '--date', LU, '--etats', 'closed')).json.accounts.find((a: { accountId: string }) => a.accountId === 'livret');
    expect(livret.stillUsedBy.map((x: Record<string, string>) => x.tirelireId ?? x.flowId)).toEqual(['vac', 'assurance', 'ordre']);
    const geste = ['enregistrer-fermeture', 'budget.sqlite', '--date', LU, '--compte', 'Livret'];
    const avant = readFileSync(fichier);
    const propose = await jouer(...geste);
    expect(propose.erreur).toBe('');
    expect(readFileSync(fichier).equals(avant)).toBe(true);
    expect((await jouer(...geste, '--valider', propose.json.proposal)).json.written).toBe(true);
    const relu = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) });
    const f = closingTransfer(l, 'livret', LU)!;
    const sansId = ({ id: _i, ...o }: Record<string, unknown>) => o;
    expect(alive(relu.load().operations).map((o) => sansId(o as never))).toEqual([sansId(f.operation as never)]);
    expect(accountBalance(l.accounts[1]!, relu.load(), LU)).toBe(0);
    relu.close();
    expect((await jouer(...geste)).code).toBe(1);
  });
});
