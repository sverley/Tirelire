// @vitest-environment jsdom
/**
 * Harnais d'audit de #512, point 7 (niveau 3 : sans la ligne ni son geste, la proposition se confirme encore sur
 * l'écran Opérations ; le cœur de l'état « à confirmer » est dans `packages/core/test/hors-tolerance-512-harnais.test.ts`) : sur l'écran Plan, l'occurrence d'un ordre permanent pour laquelle une opération se
 * propose dit « à confirmer », nomme l'opération (sa date, son montant) et porte le geste « Confirmer », qui la
 * rapproche ; elle n'est pas dans le bloc « Attendus, non reçus ». Sur l'écran Flux, le résumé des dernières
 * occurrences de l'ordre dit « à confirmer ». L'application montée sous jsdom (`ecran.ts`). Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { alive, computePlan, emptyLedger, euros, normalizeLabel, standingTransferFlow, type Ledger, type Operation } from '@tirelire/core';
import { JOUR, allerA, allerAuBilan, app, attendre, cliquerExactement, ecran, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const PRINCIPAL = 'acc-principal';

/**
 * Un budget avec suivi des opérations et un ordre permanent de 100 € vers le « Livret A », dont l'occurrence du
 * 3 septembre (fenêtre close le 8) n'est exécutée par la banque qu'à 30 € : l'opération se propose hors tolérance.
 */
function grandLivre(): Ledger {
  const l = emptyLedger({ periodStartDay: 28, principalCushion: euros(300) });
  l.accounts.push(
    { id: PRINCIPAL, name: 'Compte courant', kind: 'principal', openingBalance: euros(3000), openingDate: '2026-08-27' },
    { id: 'liv-a', name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2026-08-27' },
  );
  l.tirelires.push({ id: 'tir-a', name: 'Projet A', placement: [{ accountId: 'liv-a', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-08-28' });
  l.needs.push({ id: 'bes-a', tirelireId: 'tir-a', kind: 'goal', amount: euros(5000), monthlyAmount: euros(100), priority: 30 } as never);
  const plan = computePlan(l, JOUR);
  const v = plan.transfers.find((x) => x.accountId === 'liv-a');
  const flux = v && standingTransferFlow(plan, v, PRINCIPAL, 'flux-vir-a', euros(100));
  if (!flux) throw new Error('le budget du test ne demande rien vers le Livret A');
  l.plannedFlows.push({ ...flux, activeFrom: '2026-09-03', periodicity: { ...flux.periodicity, anchorDate: '2026-09-03' } });
  const ligne: Operation = { id: 'op-vir-a', accountId: PRINCIPAL, origin: 'imported', date: '2026-09-03', label: 'VIR PERMANENT TIRELIRE LIVRET A', normalizedLabel: normalizeLabel('VIR PERMANENT TIRELIRE LIVRET A'), amount: -euros(30), state: 'untreated' };
  l.operations.push(ligne);
  return l;
}

async function ouvrirSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  expect(app.asOf).toBe(JOUR);
}

/** Les lignes de l'écran qui nomment l'ordre, et le bloc « Attendus, non reçus », s'il y en a un. */
function lignesDuPlan() {
  const main = document.querySelector('main')!;
  const lignes = tous('.row', main).filter((r) => /Virement Livret A du/.test(t(r.querySelector('.label'))));
  const bloc = tous('h2', main).find((h) => /Attendus, non reçus/.test(t(h)));
  return { lignes, attendus: bloc ? t(bloc.parentElement) : '' };
}

describe('#512 · point 7. l’occurrence à confirmer, sur les écrans Plan et Flux', () => {
  it('[niveau 3] Plan : la ligne de l’occurrence dit « à confirmer », nomme l’opération, porte « Confirmer », et n’est pas dans les attendus non reçus', async () => {
    await ouvrirSur(grandLivre());
    // L'état des occurrences et les attendus non reçus sont dans « Où j’en suis » du Bilan (#473, point 2).
    await allerAuBilan('Où j’en suis');
    const { lignes, attendus } = lignesDuPlan();
    expect(lignes).toHaveLength(1);
    const texte = t(lignes[0]);
    expect(texte).toMatch(/Virement Livret A du 3 sept/);
    expect(texte).toMatch(/à confirmer : l’opération du 3 sept\. 2026 de [-−]30,00.€ se propose \(.*libellé reconnu, montant différent de 100,00.€\)/);
    expect(texte).not.toMatch(/non reçu/);
    expect(attendus).not.toMatch(/Livret A/);
    const bouton = tous<HTMLButtonElement>('button', lignes[0]).find((b) => t(b) === 'Confirmer');
    expect(bouton).toBeDefined();
    await presser(bouton!);
    await attendre(() => alive(projet().operations).some((o) => o.id === 'op-vir-a' && o.plannedFlowId === 'flux-vir-a'), 'le rapprochement');
    await rendu();
    expect(t(lignesDuPlan().lignes[0])).toMatch(/rapproché d’une opération du relevé/);
  });

  it('[niveau 3] Flux : le résumé des dernières occurrences de l’ordre dit « à confirmer »', async () => {
    await ouvrirSur(grandLivre());
    expect(await ecran('Flux prévus')).toBe(true);
    const ligne = tous('main .row').find((r) => /Virement Livret A/.test(t(r.querySelector('strong'))));
    expect(ligne, 'la ligne de l’ordre sur l’écran Flux').toBeDefined();
    expect(t(ligne)).toMatch(/3 sept\. 2026 : à confirmer/);
    expect(await cliquerExactement('Voir dans le Plan')).toBe(true);
  });
});
