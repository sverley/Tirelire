// @vitest-environment jsdom
/**
 * Harnais d'audit de #539 — l'écran Opérations (points 6 et 9), tests du codeur retenus au niveau 2 (D83 :
 * une proposition cachée est un cas faux de D12 amendée). L'écran montre, sur la ligne de chaque opération, chacune de ses
 * propositions, la plus probable d'abord, avec son geste de confirmation. L'application montée sans
 * navigateur (`ecran.ts`), l'issue disant « Navigateur : aucun ».
 *
 * Données inventées (D84) : le flux « Électricité » de l'exemple, sans motif, et le cas du constat de
 * #539 (un virement à un proche le 15, le prélèvement du fournisseur le 16), rejoué en septembre, au
 * jour des tests.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, exampleLedger, normalizeLabel, type Ledger, type Operation, type PlannedFlow } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const CC = 'acc-principal';
const VIREMENT = 'VIR SEPA MARIE DUPONT';
const PRELEVEMENT = 'PRLV SEPA FOURNISSEUR ELECTRICITE';

function op(id: string, date: string, label: string, amount: number): Operation {
  return { id, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' };
}

function projetDeDepart(flows: PlannedFlow[], operations: Operation[]): Ledger {
  const l = emptyLedger();
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(2000), openingDate: '2026-08-01' });
  l.plannedFlows.push(exampleLedger().plannedFlows.find((f) => f.id === 'flow-electricite')!, ...flows);
  l.operations.push(...operations);
  return l;
}

const constat = () => projetDeDepart([], [op('vir', '2026-09-15', VIREMENT, -11082), op('prlv', '2026-09-16', PRELEVEMENT, -12782)]);

const ligneDe = (libelle: string) => tous('main .card > .row').find((r) => t(r.querySelector(':scope > button.label strong')) === libelle);
const propositions = (libelle: string) => tous('button.label > span.sub', ligneDe(libelle)!).map(t).filter((x) => x.startsWith('Proposition : reprendre'));
/** Les gestes de confirmation de l'opération ouverte. */
const gestes = (libelle: string) => tous<HTMLButtonElement>('form.edit .actions button.primary', ligneDe(libelle)!).filter((b) => t(b).startsWith('Reprendre'));
const de = (id: string) => projet().operations.find((o) => o.id === id)!;

async function ouvrir(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
}

describe('#539 · les propositions d’un doute sur l’écran Opérations', () => {
  it('[niveau 2] point 2 — le virement et le prélèvement se proposent chacun pour l’occurrence du 15, chacun avec son geste de confirmation, et rien n’est rapproché', async () => {
    await ouvrir(constat());
    expect(propositions(VIREMENT)).toEqual([expect.stringMatching(/^Proposition : reprendre l’opération prévue « Électricité » du 15 sept\. 2026 \(72 %, date à 0 j/)]);
    expect(propositions(PRELEVEMENT)).toEqual([expect.stringMatching(/^Proposition : reprendre l’opération prévue « Électricité » du 15 sept\. 2026 \(70 %, date à 1 j/)]);
    for (const libelle of [VIREMENT, PRELEVEMENT]) {
      await presser(ligneDe(libelle)!.querySelector<HTMLButtonElement>(':scope > button.label')!);
      expect(gestes(libelle).map(t)).toEqual(['Reprendre l’opération prévue « Électricité » du 15 sept. 2026']);
    }
    expect([de('vir').plannedFlowId, de('prlv').plannedFlowId]).toEqual([undefined, undefined]);
  });

  it('[niveau 2] point 2 — le prélèvement confirmé, il est rapproché de l’occurrence, et le virement n’a plus de proposition', async () => {
    await ouvrir(constat());
    await presser(ligneDe(PRELEVEMENT)!.querySelector<HTMLButtonElement>(':scope > button.label')!);
    await presser(gestes(PRELEVEMENT)[0]!);
    expect([de('prlv').plannedFlowId, de('prlv').plannedDate]).toEqual(['flow-electricite', '2026-09-15']);
    expect(de('vir').plannedFlowId).toBeUndefined();
    expect(propositions(VIREMENT)).toEqual([]);
  });

  it('[niveau 2] point 6 — une opération que deux flux sans motif retiennent montre ses deux propositions, la mieux notée d’abord, chacune confirmable', async () => {
    const second: PlannedFlow = {
      id: 'flux-135', name: 'Second', kind: 'fixedCharge', amount: euros(-135), accountId: CC,
      periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-15' }, dateWindowDays: 4, amountTolerance: { pct: 30 }, variable: true,
    };
    await ouvrir(projetDeDepart([second], [op('o140', '2026-09-15', 'PRLV SEPA QUELQUE CHOSE', euros(-140))]));
    expect(propositions('PRLV SEPA QUELQUE CHOSE')).toEqual([
      expect.stringMatching(/^Proposition : reprendre l’opération prévue « Second » du 15 sept\. 2026 \(79 %/),
      expect.stringMatching(/^Proposition : reprendre l’opération prévue « Électricité » du 15 sept\. 2026 \(78 %/),
    ]);
    await presser(ligneDe('PRLV SEPA QUELQUE CHOSE')!.querySelector<HTMLButtonElement>(':scope > button.label')!);
    expect(gestes('PRLV SEPA QUELQUE CHOSE').map(t)).toEqual([
      'Reprendre l’opération prévue « Second » du 15 sept. 2026',
      'Reprendre l’opération prévue « Électricité » du 15 sept. 2026',
    ]);
  });
});
