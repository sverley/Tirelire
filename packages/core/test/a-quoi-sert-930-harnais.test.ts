// Harnais d'audit de #930 : l'argent d'une tirelire sur un autre compte que prévu, à quoi sert-il ? Foyer inventé (D84).
// Points 1 à 14 du « Fait quand » ; le 15 reste aux tests de #748, le 16 à la relecture.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS, LedgerStore, accountBalance, adjustmentAnswerId, answerAdjustment, removeOperations, writeEcriture, emptyLedger, euros, indexLedger, lastPeriods,
  proposalKey, readBudgetComparison, readDurationTotals, readRealProposals, readToAdjust, reviewReplenishments, budgetPeriodContaining,
  tirelireComponents, unallocated, writeAdjustmentReply, type Ledger, type Need, type Operation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const JOUR = '2026-07-10';
const CLE = 'placementAdjustment:Vac';

/** Vacances devrait être sur le livret : 1 400 € dorment sur le compte courant. Travaux est ouverte, les autres non. */
function foyer(): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(10), transferThreshold: euros(20) });
  l.accounts.push({ id: 'acc-principal', name: 'Courant', kind: 'principal', openingBalance: euros(20000), openingDate: '2025-01-01' });
  l.accounts.push({ id: 'l', name: 'Livret', kind: 'epargne', openingBalance: euros(5000), openingDate: '2025-01-01' });
  l.categories.push({ id: 'salaire', name: 'Salaire', nature: 'income' });
  const tirelire = (id: string, openingDate: string, placement: boolean, solde: number) =>
    l.tirelires.push({ id, name: id, placement: placement ? [{ accountId: 'l', share: { kind: 'variable' } }] : [], openingBalances: solde ? [{ accountId: 'acc-principal', amount: euros(solde) }] : [], openingDate });
  tirelire('Vac', '2026-01-01', true, 1400);
  tirelire('Travaux', '2026-01-01', false, 0);
  tirelire('Plus tard', '2027-01-01', false, 0);
  tirelire('Finie', '2025-01-01', false, 0);
  l.needs.push({ id: 'n', tirelireId: 'Vac', kind: 'goal', monthlyAmount: 0, priority: 20 } as Need);
  l.needs.push({ id: 'f', tirelireId: 'Finie', kind: 'goal', monthlyAmount: 0, priority: 20, activeTo: '2025-12-31' } as Need);
  releve(l, '2026-07-08');
  return l;
}
let n = 0;
function releve(l: Ledger, date: string): void {
  const id = `op-${++n}`;
  l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: 'Paie', normalizedLabel: 'PAIE', amount: euros(10), state: 'locked' } as Operation);
  l.subOperations.push({ id: `s-${id}`, operationId: id, share: { kind: 'variable' }, categoryId: 'salaire' });
}
const NEUVE = (await LedgerStore.create({ sqlJs: SQL })).export();
async function depot(l: Ledger): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: NEUVE });
  for (const [k, v] of Object.entries(l.settings)) s.setSetting(k as never, v as never);
  for (const k of LEDGER_KEYS) for (const row of l[k] as Array<{ id: string }>) s.upsert(k, row as never);
  return s;
}
const lire = (l: Ledger, today = JOUR) => readRealProposals(l, today, ['placementAdjustment'])[0];
const soldes = (l: Ledger) => {
  const idx = indexLedger(l);
  return {
    comptes: l.accounts.map((a) => accountBalance(a, l, JOUR)),
    tirelires: ['Vac', 'Travaux'].map((id) => Object.fromEntries([...tirelireComponents(idx.tireliresById.get(id)!, idx, JOUR)].filter(([, v]) => v !== 0))),
    libre: unallocated(l.accounts[0]!, l, idx, JOUR),
  };
};
/** Ce que le Bilan lit des dépenses, des moyennes et de ce qui reste à classer. */
const bilan = (l: Ledger) => ({
  depense: readBudgetComparison(l, lastPeriods(l, JOUR, 6), 6, JOUR).lines.map((x) => [x.review.periods, x.average]),
  totaux: readDurationTotals(l, lastPeriods(l, JOUR, 6), JOUR).total,
});

describe('#930', () => {
  it('[niveau 2] 1, 2 : la question et ses trois gestes, sans « refuser » ni « refus »', () => {
    const a = lire(foyer())!;
    expect(a.message).toMatch(/1\s400,00\s€ sont sur « Courant » et devraient être sur « Livret »/);
    expect(a.message).toMatch(/À quoi servent ces 1\s400,00\s€ \?/);
    expect(a.message).not.toMatch(/refus/i);
    expect(a.options.map((o) => o.label)).toEqual(['À Vac, je vais les virer', 'À Vac, ils restent sur Courant', 'À autre chose']);
    expect(a.options[2]!.destinations).toEqual([{ tirelireId: 'Travaux', label: 'Travaux' }, { tirelireId: null, label: 'Hors tirelires' }]);
  });

  it('[niveau 1] 3, 4, 5 : « je vais les virer » n’écrit que la ligne ; elle se repose à la deuxième période qui suit', async () => {
    const l = foyer();
    const s = await depot(l);
    const [avant, fichier] = [readToAdjust(s.load(), JOUR), s.load()];
    const r = answerAdjustment(s.load(), JOUR, CLE, 'transfer');
    expect(r.message).toMatch(/se reposera à partir du 1(er)? sept/);
    writeAdjustmentReply(s, r);
    const apres = s.load();
    expect(apres.adjustmentAnswers).toEqual([{ id: adjustmentAnswerId('placementAdjustment', 'Vac'), kind: 'placementAdjustment', tirelireId: 'Vac', response: 'refused', magnitude: euros(1400), date: JOUR }]);
    expect({ ...apres, adjustmentAnswers: [] }).toEqual(fichier);
    expect(lire(apres)).toBeUndefined();
    const lu = readToAdjust(apres, JOUR);
    expect(lu.count).toBe(avant.count - 1);
    expect(lu.transfers).toEqual(avant.transfers);
    for (const d of ['2026-07-31', '2026-08-31']) {
      releve(apres, d);
      expect(lire(apres, d), d).toBeUndefined();
    }
    releve(apres, '2026-09-01');
    expect(lire(apres, '2026-09-01')).toBeDefined();
  });

  // La ligne qu'un refus d'avant #930 a laissée dans le fichier : même identifiant, même valeur.
  const garde = (date: string, response: 'refused' | 'accepted' = 'refused') =>
    ({ id: adjustmentAnswerId('placementAdjustment', 'Vac'), kind: 'placementAdjustment' as const, tirelireId: 'Vac', response, magnitude: euros(1), date });
  const avec = async (a: ReturnType<typeof garde>, today: string) => {
    const s = await depot(foyer());
    s.upsert('adjustmentAnswers', a);
    const l = s.load();
    releve(l, today);
    return lire(l, today);
  };

  it('[niveau 2] 5, 14 : un refus gardé se lit comme « je vais les virer » de sa date, quel que soit le montant ; « accepted » est sans effet', async () => {
    expect(await avec(garde('2026-06-01'), JOUR)).toBeUndefined();
    expect(await avec(garde('2026-05-31'), JOUR)).toBeDefined();
    expect(await avec(garde('2026-08-01'), '2026-09-30')).toBeUndefined();
    expect(await avec(garde('2026-07-31'), '2026-09-01')).toBeDefined();
    expect(await avec(garde(JOUR, 'accepted'), JOUR)).toBeDefined();
  });

  it('[niveau 2] 6 : « ils restent » n’écrit que le placement proposé et retire la réponse gardée', async () => {
    const s = await depot(foyer());
    s.upsert('adjustmentAnswers', garde('2026-05-31'));
    const avant = s.load(), propose = lire(avant)!.proposedPlacement;
    writeAdjustmentReply(s, answerAdjustment(avant, JOUR, CLE, 'accept'));
    const apres = s.load();
    expect(apres.tirelires.find((t) => t.id === 'Vac')!.placement).toEqual(propose);
    expect(apres.adjustmentAnswers.filter((a) => !a.deletedAt)).toEqual([]);
    expect(apres.operations).toEqual(avant.operations);
    expect(apres.needs).toEqual(avant.needs);
  });

  it('[niveau 1] 7 : une destination inconnue, close, pas encore ouverte, la même ou absente : rien ne s’écrit', () => {
    for (const [vers, dit] of [['x', /aucune tirelire/], ['Finie', /close/], ['Plus tard', /pas encore ouverte/], ['Vac', /déjà/], [undefined, /Choisissez/]] as const)
    {
      const l = foyer(), avant = structuredClone(l);
      expect(() => answerAdjustment(l, JOUR, CLE, 'elsewhere', undefined, vers)).toThrow(dit);
      expect(l).toEqual(avant);
    }
  });

  it.each(['Travaux', null])('[niveau 1] 8 à 12 : à autre chose (%s) : les soldes changent de côté, le Bilan non, et la saisie se retire', async (vers) => {
    const s = await depot(foyer());
    const [avant, lu] = [soldes(s.load()), bilan(s.load())];
    writeAdjustmentReply(s, answerAdjustment(s.load(), JOUR, CLE, 'elsewhere', undefined, vers));
    const l = s.load();
    const op = l.operations.find((o) => o.origin === 'manual')!;
    expect(op).toMatchObject({ accountId: 'acc-principal', amount: 0, date: JOUR, state: 'locked' });
    expect(op.label).toBe(vers ? 'De « Vac » à « Travaux »' : 'De « Vac » vers l’argent hors tirelires');
    expect(l.subOperations.filter((x) => x.operationId === op.id).map((x) => [x.tirelireId ?? null, x.share, x.replenishment])).toEqual(
      expect.arrayContaining([['Vac', { kind: 'fixed', amount: -euros(1400) }, 'internal'], [vers, { kind: 'fixed', amount: euros(1400) }, 'internal']]),
    );
    expect(l.adjustmentAnswers).toEqual([{ id: adjustmentAnswerId('placementAdjustment', 'Vac'), kind: 'placementAdjustment', tirelireId: 'Vac', response: 'refused', magnitude: euros(1400), date: JOUR }]);
    expect(soldes(l)).toEqual({ comptes: avant.comptes, tirelires: [{}, vers ? { 'acc-principal': euros(1400) } : {}], libre: avant.libre + (vers ? 0 : euros(1400)) });
    expect(bilan(l)).toEqual(lu);
    expect(reviewReplenishments(l, [budgetPeriodContaining(JOUR, 1)]).map((x) => [x.tirelireId, x.fromInside])).toEqual(vers ? [['Travaux', euros(1400)]] : []);
    expect(lire(l)).toBeUndefined();
    writeEcriture(s, removeOperations(s.load(), [op.id], false).ecriture!);
    expect(soldes(s.load())).toEqual(avant);
  });

  it('[niveau 2] 11 : un placement en pourcentage laisse un reste, que la réponse fait taire', async () => {
    const f = foyer();
    f.tirelires[0]!.placement = [{ accountId: 'l', share: { kind: 'percent', pct: 80 } }, { accountId: 'acc-principal', share: { kind: 'variable' } }];
    const s = await depot(f);
    writeAdjustmentReply(s, answerAdjustment(s.load(), JOUR, CLE, 'elsewhere', undefined, 'Travaux'));
    expect(lire(s.load())).toBeUndefined();
  });

  it('[niveau 1] 6, 12, 13 : la ligne de commande offre les trois réponses et écrit le même fichier que l’écran', async () => {
    const cas: Array<[string[], Parameters<typeof answerAdjustment>[3], string | null | undefined]> = [
      [['virer'], 'transfer', undefined],
      [['accepter'], 'accept', undefined],
      [['autre-chose', '--tirelire', 'Travaux'], 'elsewhere', 'Travaux'],
      [['autre-chose', '--tirelire', 'non-affecte'], 'elsewhere', null],
    ];
    const net = (l: Ledger) => JSON.parse(JSON.stringify(l, (k, v) => (['id', 'operationId', 'updatedAt', 'siteId'].includes(k) ? undefined : v)));
    for (const [args, geste, vers] of cas) {
      const dossier = mkdtempSync(join(tmpdir(), 'tirelire-930-'));
      const fichier = join(dossier, 'b.sqlite');
      writeFileSync(fichier, (await depot(foyer())).export());
      const lancer = async (...a: string[]) => {
        let sortie = '', erreur = '';
        expect(await executer(a, { cwd: dossier, sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) }), erreur).toBe(0);
        return JSON.parse(sortie) as Record<string, any>;
      };
      const ecran = await depot(foyer());
      const o = (await lancer("a-ajuster", fichier, "--date", JOUR)).proposals[0].options;
      expect(o).toMatchObject(lire(ecran.load())!.options);
      const a = ['repondre-proposition', fichier, '--date', JOUR, '--proposition', CLE, '--reponse', ...args];
      await lancer(...a, '--valider', (await lancer(...a)).proposal);
      writeAdjustmentReply(ecran, answerAdjustment(ecran.load(), JOUR, CLE, geste, undefined, vers));
      const ecrit = (await LedgerStore.create({ sqlJs: SQL, bytes: readFileSync(fichier) })).load();
      expect(net(ecrit)).toEqual(net(ecran.load()));
      const saisie = ecrit.operations.find((x) => x.origin === 'manual');
      if (saisie) {
        const b = ['supprimer', fichier, '--date', JOUR, '--operations', saisie.id];
        await lancer(...b, '--valider', (await lancer(...b)).proposal);
        const retiree = (await LedgerStore.create({ sqlJs: SQL, bytes: readFileSync(fichier) })).load();
        expect(soldes(retiree)).toEqual(soldes(foyer()));
      }
    }
  });
});
