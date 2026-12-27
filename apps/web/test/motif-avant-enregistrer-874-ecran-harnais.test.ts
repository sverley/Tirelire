// @vitest-environment jsdom
/**
 * Harnais d'audit de #874, côté écran (avec `packages/core/test/motif-avant-enregistrer-874-harnais.test.ts`) :
 * les deux panneaux de l'ordre, montés sans navigateur. Les numéros sont ceux du « Fait quand ».
 * Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, type Ledger, type Operation } from '@tirelire/core';
import { shortDate } from '../src/lib/format';
import { allerA, app, cliquer, cliquerExactement, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

const CC = 'acc-principal';
const LIVRET = 'livret';
const L1 = 'VIR PERM POUR: MME LEA MARTIN MOTIF: EPARGNE';
const L2 = 'VIR EMIS POUR: MME LEA MARTIN MOTIF: EPARGNE ETE';

function op(id: string, montant: number, date: string, label: string, o: Partial<Operation> = {}): Operation {
  return { id, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: euros(montant), state: 'untreated', ...o };
}

/** Le virement de 100 € vers « Réserve », et `autres` ; avec budget, le bloc « En faire votre ordre permanent », sinon le panneau générique. */
function foyer(budget: boolean, ...autres: Operation[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2026-01-01' },
    { id: LIVRET, name: 'Réserve', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
  );
  if (budget) {
    l.tirelires.push({ id: 'vac', name: 'Vacances', placement: [{ accountId: LIVRET, share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01' });
    l.needs.push({ id: 'n', tirelireId: 'vac', kind: 'goal', amount: euros(9000), monthlyAmount: euros(100), priority: 10 });
  }
  l.operations.push(op('a', -100, '2026-09-02', L1, { transferAccountId: LIVRET, state: 'locked' }), ...autres);
  return l;
}

/** Le bloc ouvert d'avance (avec budget), ou le panneau générique qu'ouvre le bouton de l'opération (sans budget). */
const PANNEAU = { true: 'bloc avec budget', false: 'panneau sans budget' };
const zone = () => document.querySelector<HTMLElement>('.ordre-depuis-operation, .panneau-flux')!;
const aussi = () => tous('.aussi-reconnues .row.aussi').map(t);
const titre = () => t(document.querySelector('.aussi-reconnues h4'));
const champ = (debut: string) => tous('label.f', zone()).find((x) => t(x).startsWith(debut))!.querySelector('input')!;
const corriger = (motif: string) => saisir(champ('Motif de libellé'), motif);
const ecrit = () => {
  const p = projet();
  return JSON.stringify({ f: p.plannedFlows, o: p.operations, s: p.subOperations, a: p.automations });
};

/** Ouvre le panneau de l'ordre du virement de 100 €, prêt à corriger. */
async function ouvrir(budget: boolean, l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
  // Sans budget, un virement verrouillé ne se lit que sous « Toutes ».
  const filtre = tous<HTMLSelectElement>('main select').find((x) => [...x.options].some((o) => o.value === 'untreated'))!;
  await saisir(filtre, 'all');
  const ligne = tous<HTMLButtonElement>('button.label').find((b) => t(b).includes(shortDate('2026-09-02')))!;
  await presser(ligne);
  if (!budget) await presser(document.querySelector<HTMLButtonElement>('button.en-faire-un-flux')!);
  expect(zone(), 'pas de panneau').toBeTruthy();
}

const boutonDEnregistrement = () => tous<HTMLButtonElement>('button.primary', zone()).find((b) => t(b).startsWith('Enregistrer'))!;
const ordre = () => projet().plannedFlows.find((f) => f.kind === 'transfer' && !f.deletedAt);

for (const budget of [true, false]) {
  describe(`[niveau 2] #874 · écran, ${PANNEAU[`${budget}`]}`, () => {
    it('1, 3, 4, 5 — les 400 € se montrent ; le motif corrigé, la liste suit ; refusé, elle reste ; enregistré tel que saisi', async () => {
      await ouvrir(budget, foyer(budget, op('b', -400, '2026-08-30', L2)));
      expect(titre()).toBe('Le motif reconnaît aussi 1 autre opération déjà importée');
      expect(aussi()).toHaveLength(1);
      expect(aussi()[0]).toContain(L2);
      expect(aussi()[0]).toContain(shortDate('2026-08-30'));
      expect(aussi()[0]).toContain('400,00');
      expect(aussi()[0]).toContain('deviendrait un virement vers « Réserve »');

      const avant = ecrit();
      await cliquer('Modifier avant d’enregistrer');
      await corriger('EPARGNE$');
      expect(document.querySelector('.aussi-reconnues')).toBeNull();
      await corriger('EPARGNE');
      expect(aussi()).toHaveLength(1);
      for (const [motif, dit] of [['EPARGNE(', 'invalide'], ['', 'Indiquez le motif de libellé']] as const) {
        await corriger(motif);
        expect(t(zone().querySelector('.err'))).toContain(dit);
        expect(aussi(), 'la liste reste celle du dernier motif valable').toHaveLength(1);
        // Le bouton refuse ou est fermé : dans les deux cas, rien ne s'écrit.
        const b = budget ? tous<HTMLButtonElement>('.panneau-ventilation button', zone()).find((x) => t(x) === 'Enregistrer')! : boutonDEnregistrement();
        await presser(b);
        expect(ecrit()).toBe(avant);
      }
      await corriger('EPARGNE$');
      await presser(budget ? tous<HTMLButtonElement>('.panneau-ventilation button', document).find((x) => t(x) === 'Enregistrer')! : boutonDEnregistrement());
      expect(ordre()?.labelPattern).toBe('EPARGNE$');
      expect(projet().operations.find((o) => o.id === 'b')!.transferAccountId).toBeUndefined();
    });

    it('[niveau 1] (I10) 9 — ouvrir, lire, corriger le motif puis annuler n’écrit rien, et le motif proposé revient', async () => {
      await ouvrir(budget, foyer(budget, op('b', -400, '2026-08-30', L2)));
      const avant = ecrit();
      await cliquer('Modifier avant d’enregistrer');
      const propose = champ('Motif de libellé').value;
      await corriger('EPARGNE$');
      expect(ecrit()).toBe(avant);
      await cliquerExactement('Annuler');
      expect(ecrit()).toBe(avant);
      if (budget) {
        expect(aussi(), 'annulé, le bloc relit le motif proposé').toHaveLength(1);
        await cliquer('Modifier avant d’enregistrer');
        expect(champ('Motif de libellé').value).toBe(propose);
      }
    });

    it('6 — un motif qui lâche son virement le dit, sans empêcher d’enregistrer', async () => {
      await ouvrir(budget, foyer(budget));
      await cliquer('Modifier avant d’enregistrer');
      await corriger('AUTRE CHOSE');
      expect(t(zone())).toContain('Le motif ne reconnaît plus un des virements dont on fait l’ordre');
      await presser(budget ? tous<HTMLButtonElement>('.panneau-ventilation button', zone()).find((x) => t(x) === 'Enregistrer')! : boutonDEnregistrement());
      expect(ordre()?.labelPattern).toBe('AUTRE CHOSE');
    });

    it('7 — rien à montrer : ni nombre, ni liste, ni titre', async () => {
      await ouvrir(budget, foyer(budget));
      expect(document.querySelector('.aussi-reconnues')).toBeNull();
      expect(t(zone())).not.toContain('reconnaît aussi');
      expect(t(zone())).not.toContain('ne reconnaît plus');
    });

    it('7 — une longue liste se déplie par tranches ; enregistrer reste un seul geste, et le motif proposé s’enregistre', async () => {
      const autres = Array.from({ length: 14 }, (_, i) => op(`x${i}`, -(400 + i), `2026-07-${String(i + 1).padStart(2, '0')}`, L2));
      await ouvrir(budget, foyer(budget, ...autres));
      expect(titre()).toContain('14 autres opérations déjà importées');
      expect(aussi()).toHaveLength(12);
      await cliquer('Afficher 2 de plus');
      expect(aussi()).toHaveLength(14);
      await presser(boutonDEnregistrement());
      expect(ordre()?.labelPattern).toBe('EPARGNE');
    });
  });
}

describe('[niveau 2] #874 · 5 — les autres corrections, quand elles changent les occurrences passées', () => {
  it('le montant corrigé fait passer une opération de la liste aux « Occurrences passées », et une autre à l’inverse', async () => {
    await ouvrir(false, foyer(false, op('quatre', -400, '2026-07-02', L2), op('cent', -100, '2026-08-02', L1)));
    expect(aussi()).toHaveLength(1);
    expect(aussi()[0]).toContain('400,00');
    await cliquer('Modifier avant d’enregistrer');
    await saisir(champ('Montant ('), '400');
    expect(aussi()).toHaveLength(1);
    expect(aussi()[0]).toContain('100,00');
  });
});
