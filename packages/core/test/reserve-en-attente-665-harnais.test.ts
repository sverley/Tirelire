/**
 * Harnais d'audit de #665 — le cœur et la ligne de commande : une réserve qui verse au budget avance l'argent
 * qu'elle attend, et le suivi le dit une fois, au lieu d'alarmes (D48, D96). Chaque `describe` reprend le
 * « Fait quand » sous son numéro. Exemples inventés (D84).
 * L'écran : `apps/web/test/reserve-en-attente-665-ecran-harnais.test.ts`.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  acceptAdjustment,
  computeForecast,
  computePlan,
  emptyLedger,
  exampleLedger,
  euros,
  formatCents,
  readAlerts,
  readSituation,
  readToAdjust,
  type Alert,
  type Ledger,
  type Need,
  type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const AN = (anchorDate: string) => ({ interval: 12, unit: 'month' as const, anchorDate });
const MOIS = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });

interface Decor { versement?: Partial<Need>; solde?: number; compte?: number; primes?: Array<Partial<PlannedFlow>> }

function foyer({ versement = {}, solde = 0, compte = 5000, primes = [{}] }: Decor = {}): Ledger {
  const l = emptyLedger({ principalCushion: 0, periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(compte), openingDate: '2026-01-01' });
  l.plannedFlows.push({ id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: 'acc-principal', periodicity: MOIS('2026-01-01'), dateWindowDays: 3 });
  primes.forEach((p, i) =>
    l.plannedFlows.push({
      id: `prime-${i}`, name: 'Prime', kind: 'income', amount: euros(2400), accountId: 'acc-principal', periodicity: AN('2026-06-15'), dateWindowDays: 5,
      action: { allocation: [{ tirelireId: 'prime', share: { kind: 'variable' } }] }, ...p,
    } as PlannedFlow),
  );
  l.tirelires.push({ id: 'prime', name: 'Prime', placement: [], openingDate: '2026-01-01', openingBalances: solde ? [{ accountId: 'acc-principal', amount: euros(solde) }] : [] });
  l.needs.push({ id: 'versement', tirelireId: 'prime', kind: 'payout', amount: euros(2400), periodicity: AN('2026-06-15'), priority: 0, ...versement });
  return l;
}

const DU_SUIVI = ['awaitingReserve', 'payoutAdjustment', 'deficitCatchUp', 'payoutShort', 'forecastShortfall'] as const;
const codes = (l: Ledger, today: string, count = 4) => readAlerts(l, { today, count }, DU_SUIVI).map((a) => a.code);
const point = (l: Ledger, today: string) => {
  const a = readToAdjust(l, today);
  expect(a.awaitingReserves).toHaveLength(1);
  expect(a.count).toBe(1);
  return a.awaitingReserves[0]!;
};
const rien = (l: Ledger, today: string) => expect(readToAdjust(l, today).count).toBe(0);
const proposition = (l: Ledger, today: string) => readToAdjust(l, today).proposals.find((p): p is Extract<Alert, { code: 'payoutAdjustment' }> => p.code === 'payoutAdjustment');

/** L'opération importée « relevé », pour qu'un compte soit suivi jusqu'à sa date. */
function importee(l: Ledger, date: string): Ledger {
  l.operations.push({ id: `imp-${date}`, accountId: 'acc-principal', origin: 'imported', date, label: 'RELEVE', normalizedLabel: 'releve', amount: euros(-1), state: 'reconciled' });
  return l;
}

describe('[niveau 2] #665 · 1 et 2. un seul point, et ce qui est déjà de côté', () => {
  it('le 5 janvier 2026 : un point, l’avance, l’arrivée, et « Déjà de côté »', () => {
    const p = point(foyer(), '2026-01-05');
    expect(p).toMatchObject({ tirelireId: 'prime', tirelireName: 'Prime', part: euros(200), advance: euros(1200), advanceDate: '2026-06-01', arrival: { date: '2026-06-15', amount: euros(2400) }, canSetAside: true });
    expect(p.message).toContain(
      `La réserve de « Prime » avance sa part de ${formatCents(euros(200))} par période, jusqu’à ${formatCents(euros(1200))} au plus, en attendant ${formatCents(euros(2400))} le 15 juin 2026. Votre budget ne change pas.`,
    );
    expect(p.message).toContain('« Déjà de côté »');
    expect(p.message).not.toMatch(/ne porte plus|ne tiendra pas/);
  });
  it('1 200 déjà de côté : rien ne s’annonce ; une réserve qui a reçu ne propose plus de l’indiquer', () => {
    rien(foyer({ solde: 1200 }), '2026-01-05');
    expect(point(foyer({ solde: 100 }), '2026-01-05').canSetAside).toBe(false);
    const l = foyer();
    l.operations.push({ id: 'recu', accountId: 'acc-principal', origin: 'manual', date: '2026-01-02', label: 'Reçu', normalizedLabel: 'recu', amount: euros(50), state: 'locked' });
    l.subOperations.push({ id: 'recu-1', operationId: 'recu', tirelireId: 'prime', share: { kind: 'variable' } });
    const p = point(l, '2026-01-05');
    expect(p.canSetAside).toBe(false);
    expect(p.message).not.toContain('Déjà de côté');
  });
});

describe('[niveau 2] #665 · 3. quand il paraît', () => {
  const recue = () => {
    const l = foyer();
    l.operations.push({ id: 'prime-recue', accountId: 'acc-principal', origin: 'manual', date: '2026-06-15', label: 'Prime', normalizedLabel: 'prime', amount: euros(2400), state: 'locked', plannedFlowId: 'prime-0', plannedDate: '2026-06-15' });
    l.subOperations.push({ id: 'prime-recue-1', operationId: 'prime-recue', tirelireId: 'prime', share: { kind: 'variable' } });
    return l;
  };
  it('prévue ou reçue : le même en février, aucun en juillet, un en octobre et en janvier jusqu’au 15 juin 2027', () => {
    expect(point(foyer(), '2026-02-10')).toEqual(point(foyer(), '2026-01-05'));
    for (const l of [foyer(), recue()]) {
      rien(l, '2026-07-02');
      for (const jour of ['2026-10-05', '2027-01-05']) expect(point(l, jour)).toMatchObject({ advance: euros(1200), arrival: { date: '2027-06-15', amount: euros(2400) } });
    }
  });
});

describe('[niveau 2] #665 · 4, 10 et 11. rien d’autre sur elle ; le compte ; la ligne de commande', () => {
  it('ni proposition, ni manque, ni avertissement, au suivi, aux alertes, au plan que l’assistant montre', () => {
    const l = foyer();
    expect(codes(l, '2026-01-05')).toEqual(['awaitingReserve']);
    expect(codes(l, '2026-01-05', 1)).toEqual(['awaitingReserve']);
    // En déficit, et sur une lecture longue : la liste des alertes ne dit rien d'autre d'elle.
    for (const [jour, n] of [['2026-02-10', 4], ['2026-05-20', 1], ['2026-02-10', 24]] as const) expect(codes(l, jour, n), jour).toEqual(['awaitingReserve']);
    expect(computePlan(l, '2026-01-05').warnings).toEqual([]);
    expect(computePlan(l, '2026-03-05').warnings).toEqual([]);
    expect(() => acceptAdjustment(l, '2026-01-05', { kind: 'payoutAdjustment', needId: 'versement' })).toThrow();
    // Son manque reste lisible dans « Où j'en suis » (point 12).
    expect(readSituation(l, computePlan(l, '2026-01-05').period, '2026-01-05').forecast.tirelires[0]!.shortfall?.amount).toBe(euros(-200));
  });
  it('les échéances en manque de la même tirelire se signalent encore', () => {
    const l = foyer();
    l.needs.push({ id: 'taxe', tirelireId: 'prime', kind: 'dueDate', amount: euros(600), periodicity: AN('2026-03-15'), priority: 10 });
    const a = readToAdjust(l, '2026-01-05');
    expect(a.dueDates.map((d) => d.needId)).toEqual(['taxe']);
  });
  it('compte à 500, loyer de 3 200 : deux points, la réserve et le manque de 100 du compte le 5 mars', () => {
    const l = foyer({ compte: 500 });
    l.plannedFlows.push({ id: 'loyer', name: 'Loyer', kind: 'fixedCharge', amount: euros(-3200), accountId: 'acc-principal', periodicity: MOIS('2026-01-05'), dateWindowDays: 3 });
    expect(computePlan(l, '2026-01-05').totals.margin).toBe(0);
    const a = readToAdjust(l, '2026-01-05');
    expect(a.count).toBe(2);
    expect(a.awaitingReserves).toHaveLength(1);
    expect(a.shortfalls).toEqual([expect.objectContaining({ kind: 'account', id: 'acc-principal', amount: euros(-100), date: '2026-03-05' })]);
  });
  it('a-ajuster et alertes rendent le même point, et le nombre de l’écran ; l’aide le dit', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'reserve-'));
    try {
      const l = foyer();
      const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'fabrique' });
      for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
      for (const key of LEDGER_KEYS) for (const row of l[key]) store.upsert(key, row as never);
      const fichier = join(dossier, 'f.sqlite');
      writeFileSync(fichier, store.export());
      store.close();
      const lire = async (...args: string[]) => {
        let sortie = '';
        expect(await executer(args, { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => { throw new Error(t); } })).toBe(0);
        return sortie;
      };
      const attendu = JSON.parse(JSON.stringify(point(l, '2026-01-05')));
      const a = JSON.parse(await lire('a-ajuster', fichier, '--date', '2026-01-05'));
      expect([a.count, a.awaitingReserves]).toEqual([1, [attendu]]);
      expect(JSON.parse(await lire('alertes', fichier, '--date', '2026-01-05', '--genres', 'awaitingReserve')).alerts).toEqual([attendu]);
      expect(await lire('aide', 'tout')).toContain('awaitingReserves');
    } finally {
      rmSync(dossier, { recursive: true });
    }
  });
});

describe('[niveau 2] #665 · 5. d’autres revenus', () => {
  it('deux primes de 1 200 : 1 200 au plus, en attendant 1 200 le 15 juin', () => {
    const l = foyer({ primes: [{ amount: euros(1200) }, { amount: euros(1200), periodicity: AN('2026-11-15') }] });
    expect(point(l, '2026-01-05')).toMatchObject({ advance: euros(1200), arrival: { date: '2026-06-15', amount: euros(1200) } });
  });
  it('200 par mois au lieu de 2 400 par an : le même point', () => {
    expect(point(foyer({ versement: { amount: euros(200), periodicity: MOIS('2026-01-01') } }), '2026-01-05')).toEqual(point(foyer(), '2026-01-05'));
  });
  it('versement en vigueur au 1er juillet, prime du 15 juin 2027 : 2 400 au plus, lu le 20 juin 2026', () => {
    const l = foyer({ versement: { activeFrom: '2026-07-01' }, primes: [{ periodicity: AN('2027-06-15') }] });
    expect(point(l, '2026-06-20')).toMatchObject({ part: euros(200), advance: euros(2400), advanceDate: '2027-06-01', arrival: { date: '2027-06-15', amount: euros(2400) } });
  });
  it('un rythme de deux ans remplace les douze mois', () => {
    const deux = { interval: 24, unit: 'month' as const, anchorDate: '2027-06-15' };
    const l = foyer({ versement: { amount: euros(4800), periodicity: deux }, primes: [{ amount: euros(4800), periodicity: deux }] });
    expect(point(l, '2026-01-05')).toMatchObject({ advance: euros(3600), arrival: { date: '2027-06-15', amount: euros(4800) } });
    // Au rythme de l'année, dix-sept mois sous zéro ne sont plus une attente.
    const annuel = foyer({ primes: [{ amount: euros(4800), periodicity: deux }] });
    expect(readToAdjust(annuel, '2026-01-05').awaitingReserves).toEqual([]);
  });
});

describe('[niveau 2] #665 · 6, 7 et 8. une réserve qui ne tiendra pas', () => {
  const part = (l: Ledger, jour: string) => {
    const p = proposition(l, jour);
    return p && [p.declaredPart, p.proposedPart, p.proposedAmount, p.shortfallRemains];
  };
  it('3 600 pour une prime de 2 400 : de 300 à 200, en janvier comme en juillet, avec son rattrapage et son manque', () => {
    const l = foyer({ versement: { amount: euros(3600) } });
    for (const jour of ['2026-01-05', '2026-07-02']) expect(part(l, jour)).toEqual([euros(300), euros(200), euros(2400), false]);
    expect(codes(l, '2026-03-05')).toEqual(expect.arrayContaining(['payoutAdjustment', 'deficitCatchUp', 'payoutShort', 'forecastShortfall']));
    expect(codes(l, '2026-03-05')).not.toContain('awaitingReserve');
  });
  it('prime de juin 2026 sans suite : la réserve ne tiendra pas', () => {
    const l = foyer({ primes: [{ activeTo: '2026-12-31' }] });
    expect(codes(l, '2026-01-05')).toContain('payoutAdjustment');
    expect(codes(l, '2026-02-10')).toEqual(expect.arrayContaining(['payoutAdjustment', 'deficitCatchUp', 'payoutShort', 'forecastShortfall']));
    for (const jour of ['2026-01-05', '2026-02-10']) expect(codes(l, jour)).not.toContain('awaitingReserve');
  });
  it('prime attendue, non reçue, relevé jusqu’au 1er juillet : de 200 à 90,90', () => {
    const l = importee(foyer(), '2026-07-01');
    expect(part(l, '2026-07-02')).toEqual([euros(200), 9090, 9090 * 12, false]);
    expect(readToAdjust(l, '2026-07-02').awaitingReserves).toEqual([]);
  });
  it('1 000 sans revenu : de 200 à 160 ; rien du tout : zéro, et le manque demeure', () => {
    expect(part(foyer({ solde: 1000, primes: [] }), '2026-01-05')).toEqual([euros(200), euros(160), euros(1920), false]);
    expect(part(foyer({ primes: [] }), '2026-01-05')).toEqual([euros(200), 0, 0, true]);
  });
  it('3 000 pour 2 400 : en attente jusqu’en juillet, la proposition de 250 à 200 naît le 5 août 2026', () => {
    const l = foyer({ versement: { amount: euros(3000) } });
    expect(codes(l, '2026-01-05')).toEqual(['awaitingReserve']);
    expect(proposition(l, '2026-07-05')).toBeUndefined();
    expect(part(l, '2026-08-05')).toEqual([euros(250), euros(200), euros(2400), false]);
  });
  it('acceptée, elle suffit : un point, 1 300 au plus, et aucune nouvelle proposition, ni ce jour-là ni le 5 mars 2027', () => {
    const l = foyer({ versement: { amount: euros(3600) } });
    const w = acceptAdjustment(l, '2026-01-05', { kind: 'payoutAdjustment', needId: 'versement' });
    expect(w.needs.map((n) => [n.amount, n.activeFrom, n.activeTo])).toEqual([[euros(3600), undefined, '2026-01-31'], [euros(2400), '2026-02-01', undefined]]);
    const apres = { ...l, needs: [...l.needs.filter((n) => n.id !== 'versement'), ...w.needs], adjustmentAnswers: [w.answer] };
    expect(point(apres, '2026-01-05')).toMatchObject({ part: euros(200), advance: euros(1300), arrival: { date: '2026-06-15', amount: euros(2400) } });
    expect(readToAdjust(apres, '2027-03-05').proposals).toEqual([]);
    // Ce qu'accepter écrit et la réponse gardent leur forme : rien de plus que ce que #547 enregistre.
    expect(w.answer).toMatchObject({ kind: 'payoutAdjustment', needId: 'versement', response: 'accepted', date: '2026-01-05' });
  });
});

describe('[niveau 2] #665 · 9. « ne porte plus » dit vrai', () => {
  it('prime prévue, non saisie, versement de 3 600 : pas pour juillet 2026, où le solde prévu est positif', () => {
    const l = foyer({ versement: { amount: euros(3600) } });
    const mois = readAlerts(l, { today: '2026-07-02', count: 4 }, ['payoutShort']).map((a) => a.period.start);
    expect(mois).not.toContain('2026-07-01');
    for (const p of readAlerts(l, { today: '2026-07-02', from: '2026-01-01', count: 12 }, ['payoutShort']).map((a) => a.period)) {
      const f = computeForecast(l, p, '2026-07-02');
      if (p.start > '2026-07-02') expect(f.tirelires[0]!.shortfall).toBeDefined();
    }
  });
});

describe('[niveau 2] #665 · 12. rien d’autre ne bouge', () => {
  it('une réserve en attente laisse au budget sa part, sa marge et son solde prévu ; l’exemple n’a pas de réserve en attente', () => {
    const attend = computePlan(foyer(), '2026-02-10');
    const tient = computePlan(foyer({ solde: 1200 }), '2026-02-10');
    // Les 1 200,00 déjà de côté ne changent que le non affecté du compte principal.
    expect(attend.totals).toEqual({ ...tient.totals, principalUnallocated: tient.totals.principalUnallocated + euros(1200) });
    expect(attend.totals.margin).toBe(euros(3200));
    expect(readSituation(foyer(), attend.period, '2026-02-10').forecast.tirelires[0]!.end).toBe(euros(-400));
    for (const jour of ['2026-01-05', '2026-07-02', '2027-01-05']) expect(readToAdjust(exampleLedger(), jour).awaitingReserves).toEqual([]);
  });
});
