/** Un foyer inventé (D84) pour les tests du rapport (#628) : un budget et cinq mois d'opérations. */
import { emptyLedger, flowVersionKey, type Ledger, type Operation, type SubOperation } from '../src/index.js';

/** La date de lecture ; les périodes sont les mois civils. */
export const JOUR = '2031-05-15';
/** La version du loyer qu'ouvre sa correction d'avril (D51). */
export const LOYER_REVISE = flowVersionKey('f-loyer', '2031-04-01');
export const MOIS = ['01', '02', '03', '04', '05'];

const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
export const operation = (id: string, date: string, amount: number, plus: Partial<Operation> = {}): Operation => ({
  id,
  accountId: 'acc-principal',
  origin: 'imported',
  date,
  label: plus.label ?? id.toUpperCase(),
  normalizedLabel: plus.label ?? id.toUpperCase(),
  amount,
  state: 'locked',
  ...plus,
});
export const part = (operationId: string, n: number, plus: Partial<SubOperation>): SubOperation => ({ id: `${operationId}/${n}`, operationId, share: { kind: 'variable' }, ...plus });

/** Les comptes seuls : un principal, deux livrets, un compte tiers. */
export function comptes(): Ledger {
  const l = emptyLedger({ principalCushion: 0, periodStartDay: 1 });
  l.accounts.push(
    { id: 'acc-principal', name: 'Compte des essais', kind: 'principal', openingBalance: 100000, openingDate: '2030-12-31' },
    { id: 'livret', name: 'Livret des essais', kind: 'epargne', openingBalance: 0, openingDate: '2030-12-31' },
    { id: 'reserve', name: 'Livret de réserve', kind: 'epargne', openingBalance: 0, openingDate: '2030-12-31' },
    { id: 'proche', name: 'Compte d’un proche', kind: 'courant', tracksSettlement: true, openingBalance: 0, openingDate: '2030-12-31', settlementThreshold: 1000, settlementDirection: 'both' },
  );
  return l;
}

/** Le budget seul : trois tirelires, un salaire, un loyer révisé en avril, un ordre permanent vers le livret. */
export function budget(l = comptes()): Ledger {
  const surLivret = [{ accountId: 'livret', share: { kind: 'variable' as const } }];
  l.tirelires.push(
    { id: 'voyage', name: 'Voyage', placement: surLivret, openingBalances: [], openingDate: '2031-01-01' },
    { id: 'voiture', name: 'Voiture', placement: surLivret, openingBalances: [], openingDate: '2031-01-01' },
    { id: 'courses', name: 'Courses', placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2031-01-01', rollover: [{ mode: 'none' }] },
  );
  l.needs.push(
    { id: 'b-voyage', tirelireId: 'voyage', kind: 'goal', amount: 300000, monthlyAmount: 12000, priority: 30 },
    { id: 'b-voiture', tirelireId: 'voiture', kind: 'dueDate', name: 'Assurance', amount: 120000, periodicity: { interval: 12, unit: 'month', anchorDate: '2031-12-10' }, priority: 10 },
    { id: 'b-courses', tirelireId: 'courses', kind: 'recurring', amount: 30000, periodicity: mensuel('2031-01-01'), priority: 20 },
  );
  l.categories.push(
    { id: 'paie', name: 'Paie', nature: 'income' },
    { id: 'maison', name: 'Maison', nature: 'expense' },
    { id: 'loyer', name: 'Loyer', nature: 'expense', parentId: 'maison' },
    { id: 'marche', name: 'Marché', nature: 'expense', tirelireId: 'courses' },
  );
  const flux = { kind: 'fixedCharge' as const, accountId: 'acc-principal', dateWindowDays: 3, action: { categoryId: 'loyer' } };
  l.plannedFlows.push(
    { id: 'f-paie', name: 'Paie', kind: 'income', amount: 250000, accountId: 'acc-principal', periodicity: mensuel('2031-01-02'), dateWindowDays: 3, action: { categoryId: 'paie' } },
    { ...flux, id: 'f-loyer', name: 'Loyer', amount: -70000, periodicity: mensuel('2031-01-05'), activeTo: '2031-03-31' },
    { ...flux, id: LOYER_REVISE, name: 'Loyer', amount: -72000, periodicity: mensuel('2031-04-05'), activeFrom: '2031-04-01' },
    {
      id: 'f-ordre', name: 'Ordre livret', kind: 'transfer', amount: -20000, accountId: 'acc-principal', counterpartAccountId: 'livret', periodicity: mensuel('2031-01-03'), dateWindowDays: 3,
      action: { allocation: [{ tirelireId: 'voyage', share: { kind: 'fixed', amount: -12000 } }, { tirelireId: 'voiture', share: { kind: 'variable' } }] },
    },
  );
  return l;
}

/** Le budget et ses relevés : cinq mois, une reprise, des virements sans tirelire, une dépense ventilée, une dépense à classer. */
export function foyer(): Ledger {
  const l = budget();
  const poser = (o: Operation, ...parts: Array<Partial<SubOperation>>) => {
    l.operations.push(o);
    parts.forEach((p, i) => l.subOperations.push(part(o.id, i, p)));
  };
  for (const [i, m] of MOIS.entries()) {
    const flux = (plannedFlowId: string, jour: string) => ({ plannedFlowId, plannedDate: `2031-${m}-${jour}` });
    if (m !== '05') poser(operation(`paie-${m}`, `2031-${m}-02`, 250000, flux('f-paie', '02')), { categoryId: 'paie' });
    const loyer = i < 3 ? { f: 'f-loyer', m: -70000 } : { f: LOYER_REVISE, m: -72000 };
    poser(operation(`loyer-${m}`, `2031-${m}-05`, loyer.m, flux(loyer.f, '05')), { categoryId: 'loyer' });
    // L'ordre permanent : le côté débiteur sans tirelire en mars, que le côté créditeur nomme alors.
    poser(
      operation(`ordre-${m}`, `2031-${m}-03`, -20000, { ...flux('f-ordre', '03'), transferAccountId: 'livret', transferOperationId: `recu-${m}` }),
      ...(m === '03' ? [] : [{ tirelireId: 'voyage', share: { kind: 'fixed' as const, amount: -12000 } }, { tirelireId: 'voiture' }]),
    );
    poser(operation(`recu-${m}`, `2031-${m}-04`, 20000, { accountId: 'livret', transferAccountId: 'acc-principal', transferOperationId: `ordre-${m}` }), ...(m === '03' ? [{ tirelireId: 'voyage' }] : []));
    // Un virement que seule l'habitude constate, sans tirelire.
    poser(operation(`epargne-${m}`, `2031-${m}-10`, -5000, { label: 'VIR LIVRET RESERVE', transferAccountId: 'reserve' }));
    // Une dépense ventilée : 60 € au marché, 40 € pour la maison, dont la catégorie contient celle du loyer.
    poser(operation(`magasin-${m}`, `2031-${m}-12`, -10000), { categoryId: 'marche', tirelireId: 'courses', share: { kind: 'fixed', amount: -6000 } }, { categoryId: 'maison' });
  }
  poser(operation('reprise', '2031-04-20', 15000, { accountId: 'acc-principal', transferAccountId: 'livret' }), { tirelireId: 'voyage' });
  poser(operation('isole', '2031-02-17', -3300, { transferAccountId: 'livret' }));
  poser(operation('inconnue', '2031-04-22', -1700, { state: 'untreated' }));
  return l;
}

/** Le budget dont le seul ordre demandé est en place : une tirelire, un ordre du même montant. */
export function enPlace(): Ledger {
  const l = budget();
  l.needs = l.needs.filter((n) => n.id === 'b-voyage');
  l.plannedFlows = l.plannedFlows.filter((f) => f.id === 'f-ordre').map((f) => ({ ...f, amount: -12000, periodicity: { ...f.periodicity, anchorDate: '2031-05-20' }, action: { allocation: [{ tirelireId: 'voyage', share: { kind: 'variable' as const } }] } }));
  return l;
}
