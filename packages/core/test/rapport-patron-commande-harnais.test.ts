/**
 * Harnais d'audit de #628 (2/2) — le rapport par la ligne de commande (point 16) : chaque bloc y a les valeurs des lectures `plan`,
 * `situation`, `a-ajuster`, `bilan` et `alertes`, sur l'exemple et sur un fichier inventé (D84) qui porte un
 * budget et des relevés ; un patron livré ou d'un fichier, le catalogue, et les refus.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, REPORT_BLOCKS, REPORT_PATTERNS, SCOPED_REPORT_PATTERNS, exampleLedger, type Ledger } from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { JOUR, foyer, operation } from './rapport-628-foyer.js';

type Doc = Record<string, any>;
const dossier = mkdtempSync(join(tmpdir(), 'rapport-628-'));

async function jouer(...args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
  return { code, erreur, json: () => JSON.parse(sortie) as Doc };
}
async function ecrire(nom: string, l: Ledger): Promise<void> {
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'essai' });
  for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) store.upsert(key, row);
  writeFileSync(join(dossier, nom), store.export());
  store.close();
}
/** Le foyer inventé, avec de quoi remplir les blocs qui demandent une réponse. */
function complet(): Ledger {
  const l = foyer();
  l.settings = { ...l.settings, principalCushion: 9_000_000 };
  l.operations.push(
    operation('a-debit', '2031-05-06', -4200, { state: 'untreated', label: 'VIREMENT' }),
    operation('a-credit', '2031-05-07', 4200, { accountId: 'reserve', state: 'untreated', label: 'VIREMENT' }),
    operation('avance', '2031-05-02', -4000, { accountId: 'proche' }),
  );
  return l;
}
const champs = (o: Doc, ...cles: string[]) => Object.fromEntries(cles.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

beforeAll(async () => {
  await ecrire('foyer.sqlite', complet());
  await ecrire('exemple.sqlite', exampleLedger());
});

describe.each([
  { nom: 'l’exemple', source: ['--exemple'], jour: '2026-10-15', blocs: 11 },
  { nom: 'un fichier inventé, budget et relevés', source: ['foyer.sqlite'], jour: JOUR, blocs: 13 },
])('[niveau 2] #628 · $nom : chaque bloc a les valeurs des lectures', ({ source, jour, blocs }) => {
  const lectures: Record<string, Doc> = {};
  const bloc = (id: string) => (lectures['rapport']!['blocks'] as Doc[]).find((b) => b['block'] === id)!;
  beforeAll(async () => {
    for (const [cle, ...args] of [['rapport'], ['plan'], ['situation'], ['a-ajuster'], ['alertes'], ['bilan', '--periodes', '6']] as string[][]) lectures[cle!] = (await jouer(cle!, ...source, '--date', jour, ...args)).json();
  });

  it('le patron général par défaut, et les blocs attendus', () => {
    expect(lectures['rapport']).toMatchObject({ readingDate: jour, pattern: { id: 'general' }, leftAside: [] });
    expect(lectures['rapport']!['blocks']).toHaveLength(blocs);
  });
  it('« À la banque » : la lecture plan, et les virements d’a-ajuster', () => {
    const { plan, cards, enterBalance } = lectures['plan']!;
    expect(bloc('incomeSplit').values).toEqual({ period: plan.period, ...champs(plan.totals, 'incomes', 'fixedCharges', 'requested', 'funded', 'margin', 'cushion'), underCushion: plan.totals.margin < plan.totals.cushion });
    const montrees = cards.filter((c: Doc) => c.requested > 0 || c.bankOrder);
    expect(bloc('standingTransfers').values.accounts.length).toBeGreaterThan(0);
    expect(bloc('standingTransfers').values.accounts.map((a: Doc) => [a.accountId, a.requested, a.breakdown.map((b: Doc) => [b.tirelireId, b.cruise]), a.order.recorded.map((o: Doc) => o.flowId), a.order.recordedAmount])).toEqual(
      montrees.map((c: Doc) => [c.accountId, c.requested, c.breakdown.map((b: Doc) => [b.tirelireId, b.cruise]), c.recordedOrders.map((o: Doc) => o.flowId), c.bankOrder?.amount]),
    );
    for (const [i, a] of bloc('standingTransfers').values.accounts.entries()) if (a.order.state === 'toCreate') expect(a.order.proposed.amount).toBe(montrees[i].proposal.amount);

    const t = lectures['a-ajuster']!['transfers'];
    const virements: Doc[] = bloc('oneOffTransfers').values.transfers;
    const vers = (kinds: string[], accountId: string) => virements.filter((v) => kinds.includes(v['kind']) && [v['fromAccountId'], v['toAccountId']].includes(accountId)).reduce((s, v) => s + (v['toAccountId'] === accountId ? v['amount'] : -v['amount']), 0);
    for (const a of t.accounts) {
      expect(vers(['settlement'], a.accountId), a.accountName).toBe(a.settlement);
      expect(vers(['toReturn', 'uncovered', 'negativeBalance'], a.accountId), a.accountName).toBe(a.surplusReading ? -a.surplus : 0);
    }
    // Les compléments exceptionnels, moins ce qui est à ramener, font l'écart exceptionnel du compte ; ce qui reste à virer de l'ordre n'y entre pas.
    const principal = 'acc-principal';
    for (const a of t.accounts) {
      const ramene = t.back.filter((g: Doc) => g.fromAccountId === a.accountId && g.toAccountId === principal).reduce((s: number, g: Doc) => s + g.amount, 0);
      expect(vers(['exceptional'], a.accountId) - ramene, a.accountName).toBe(a.exceptional);
    }
    const ecarts = (l: Doc[]) => l.map((g) => champs(g, 'fromAccountId', 'toAccountId', 'amount', 'status', 'tirelireId', 'before', 'late'));
    expect(ecarts(virements.filter((v) => v['kind'] === 'back'))).toEqual(ecarts(t.back));
    expect(ecarts(virements.filter((v) => v['kind'] === 'betweenAccounts'))).toEqual(ecarts(t.otherGaps));
    expect(bloc('oneOffTransfers').missing.map((m: Doc) => m.accountId)).toEqual(enterBalance.map((x: Doc) => x.accountId ?? x));

    // Le retenu et le manque de chaque échéance sont ceux de la lecture situation, à la date de lecture (#1043).
    expect(bloc('upcomingDueDates').values.dueDates.length).toBeGreaterThan(0);
    expect(bloc('upcomingDueDates').values.dueDates).toEqual(lectures['situation']!['dueDates']);
    expect(bloc('upcomingDueDates').figure).toEqual(lectures['situation']!['figures'].dueDates);
  });
  it('« Ce que disent les comptes » : le Bilan sur la durée, « Où j’en suis » et les alertes', () => {
    const { summary, rows, toClassify } = lectures['bilan']!;
    const duree = bloc('durationTotals');
    if (duree.status === 'read') {
      expect(duree.values).toMatchObject(summary);
      const c = bloc('categorySpending').values;
      const attendues = rows.filter((r: Doc) => r.categoryId && r.nature === 'expense' && r.periods.some((p: Doc) => p.count > 0));
      expect(c.categories.map((x: Doc) => champs(x, 'categoryId', 'periods', 'total', 'average'))).toEqual(attendues.map((r: Doc) => ({ categoryId: r.categoryId, periods: r.periods, total: r.totalSpent, average: r.average })));
      expect(c.unclassified).toEqual(summary.total.unclassifiedExpense);
    }
    const aClasser = bloc('budgetComparison').missing.find((m: Doc) => m.reason === 'toClassify');
    expect(aClasser ? champs(aClasser, 'count', 'total') : null).toEqual(toClassify);
    const lignes = rows.filter((r: Doc) => r.tirelireId && !r.categoryId && r.target !== undefined);
    expect(bloc('budgetComparison').values.tirelires.map((t: Doc) => champs(t, 'tirelireId', 'average', 'target', 'gap', 'verdict', 'suggestion'))).toEqual(
      lignes.map((r: Doc) => champs({ ...r, gap: r.gap ?? undefined, verdict: r.verdict }, 'tirelireId', 'average', 'target', 'gap', 'verdict', 'suggestion')),
    );
    const alertes = (code: string) => lectures['alertes']!['alerts'].filter((a: Doc) => a.code === code);
    const aConfirmer = bloc('transfersToConfirm')?.values ?? { pairs: [], accounts: [] };
    expect(aConfirmer).toEqual({ pairs: alertes('transferPairProposal'), accounts: alertes('transferAccountProposal'), ...(aConfirmer.groups ? { groups: expect.any(Array) } : {}) });
    expect((bloc('missingFlows')?.values.flows ?? []).map((f: Doc) => champs(f, 'flowId', 'expectedDate', 'amount'))).toEqual(lectures['situation']!['missing'].map((m: Doc) => champs(m, 'flowId', 'expectedDate', 'amount')));
  });
  it('« À ajuster » : la même lecture', () => {
    const v = bloc('adjustments').values;
    const a = lectures['a-ajuster']!;
    expect(v.dueDates.map((d: Doc) => champs(d, 'needId', 'dueDate', 'amount', 'cruise'))).toEqual(a['dueDates'].map((d: Doc) => champs(d, 'needId', 'dueDate', 'amount', 'cruise')));
    expect(v.shortfalls.map(({ id, name: _n, ...s }: Doc) => ({ ...s, [`${s['kind']}Id`]: id }))).toEqual(a['shortfalls'].map(({ accountName: _a, tirelireName: _t, ...s }: Doc) => s));
    expect(v.awaitingReserves).toEqual(a['awaitingReserves']);
    expect(v.proposals.map((p: Doc) => p.message)).toEqual(a['proposals'].map((p: Doc) => p.message));
    expect(v.warnings).toEqual(a['warnings']);
  });
});

describe('[niveau 2] #628 · le patron et le catalogue par la ligne de commande (point 16)', () => {
  const patron = (nom: string, contenu: unknown) => writeFileSync(join(dossier, nom), typeof contenu === 'string' ? contenu : JSON.stringify(contenu));
  it('un patron d’un fichier, avec un périmètre', async () => {
    patron('mien.json', { id: 'mien', name: 'Le mien', description: 'Un patron inventé.', blocks: [{ block: 'tirelireTransfers', options: { periods: 2 } }, { block: 'demain' }], scope: { tirelires: ['voyage'] } });
    const avant = readFileSync(join(dossier, 'foyer.sqlite'));
    const r = await jouer('rapport', 'foyer.sqlite', '--date', JOUR, '--patron-fichier', 'mien.json');
    expect(r.code).toBe(0);
    expect(r.json()).toMatchObject({ pattern: { id: 'mien' }, blocks: [{ block: 'tirelireTransfers', options: { periods: 2 }, values: { from: '2031-04-01', tirelires: [{ tirelireId: 'voyage', setAside: 24000, takenBack: 15000 }] } }], leftAside: [{ kind: 'block', block: 'demain' }] });
    expect(readFileSync(join(dossier, 'foyer.sqlite')).equals(avant)).toBe(true);
  });
  it('le catalogue des blocs et la liste des patrons livrés, avec leur phrase', async () => {
    const c = (await jouer('catalogue-rapport')).json();
    expect(c['blocks']).toEqual(JSON.parse(JSON.stringify(REPORT_BLOCKS)));
    expect(c['patterns']).toEqual(REPORT_PATTERNS.map((p) => ({ ...p, requiresScope: SCOPED_REPORT_PATTERNS.has(p.id) })));
    expect(c['patterns'][0].description).toBe(REPORT_PATTERNS[0]!.description);
    for (const b of c['blocks']) expect(c['parts']).toHaveProperty(b.part);
    expect((await jouer('catalogue-rapport', '--exemple')).code).toBe(2);
  });
  it('un patron inconnu ou refusé : la commande est mal appelée', async () => {
    patron('zero.json', { id: 'z', name: 'Z', description: 'Z.', blocks: [{ block: 'durationTotals', options: { periods: 0 } }] });
    patron('casse.json', '{');
    const refus: Array<[string[], RegExp]> = [
      [['--patron', 'inconnu'], /« inconnu »/],
      [['--patron-fichier', 'zero.json'], /« periods » .* 0 n’en est pas un/],
      [['--patron-fichier', 'casse.json'], /n’est pas un fichier JSON/],
      [['--patron-fichier', 'absent.json'], /Lecture impossible/],
      [['--patron', 'general', '--patron-fichier', 'zero.json'], /pas les deux/],
    ];
    for (const [args, motif] of refus) {
      const r = await jouer('rapport', '--exemple', ...args);
      expect(r.code, args.join(' ')).toBe(2);
      expect(r.erreur).toMatch(motif);
    }
  });
});
