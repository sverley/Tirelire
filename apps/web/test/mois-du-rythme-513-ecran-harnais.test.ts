// @vitest-environment jsdom
/**
 * Harnais d'audit de #513, point 7, côté écran — composé des tests du codeur, complété par le
 * récapitulatif de l'assistant : les écrans nomment les mois qu'un rythme saute, et montrent la
 * prochaine occurrence qu'il porte. Sans navigateur, l'application montée sous jsdom (`ecran.ts`).
 */
import { describe, expect, it } from 'vitest';
import { addMonths, emptyLedger, euros, normalizeLabel, type Ledger, type Periodicity, type PlannedFlow } from '@tirelire/core';
import { periodicityLabel } from '../src/lib/format';
import { consigneDe } from '../src/lib/consigneOrdre';
import { allerAuBilan, app, ecran, jusquAuResume, ouvrirLApplication, presser, rendu, rouvrirAuxComptes, t, tous } from './ecran';

const CC = 'acc-principal';
const MOIS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const RYTHME: Periodicity = { interval: 1, unit: 'month', anchorDate: '2024-10-05', months: MOIS };
const flux = (x: Partial<PlannedFlow> = {}): PlannedFlow => ({ id: 'f', name: 'Scolarité', kind: 'fixedCharge', amount: euros(-440), accountId: CC, periodicity: RYTHME, dateWindowDays: 5, labelPattern: 'SCOLARITE', ...x });

function projet(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(9000), openingDate: '2020-01-01' });
  return l;
}

describe('[niveau 2] #513 · 7. les écrans nomment les mois sautés', () => {
  it('le rythme en mots, et la consigne d’un ordre ; sans liste, les mots d’avant', () => {
    expect(periodicityLabel(RYTHME)).toMatch(/^tous les mois sauf août et septembre \(dès le /);
    expect(periodicityLabel({ interval: 1, unit: 'month', anchorDate: '2024-10-05' })).toMatch(/^chaque mois \(dès le /);
    expect(consigneDe(flux({ kind: 'transfer', counterpartAccountId: 'x' })).quand).toBe('le 5 de chaque mois sauf août et septembre');
  });
  it('l’écran Flux prévus : la ligne d’une charge dit les mois sautés', async () => {
    const l = projet();
    l.plannedFlows.push(flux());
    await ouvrirLApplication();
    await app.replaceWith(l);
    await rendu();
    expect(await ecran('Flux prévus')).toBe(true);
    const ligne = tous<HTMLElement>('.ligne-flux').find((x) => (x.querySelector<HTMLInputElement>('.nom')?.value ?? '') === 'Scolarité')!;
    expect(t(ligne)).toMatch(/Tous les mois sauf août et septembre · prochaine : 5 /);
  });
  it('le Bilan et le panneau du flux proposé : la série dit les mois sautés', async () => {
    const l = projet();
    for (let d = '2023-06-05', i = 0; d <= '2026-07-05'; d = addMonths(d, 1), i++)
      if (MOIS.includes(Number(d.slice(5, 7)))) l.operations.push({ id: `op${i}`, accountId: CC, origin: 'imported', date: d, label: 'PRLV SEPA ECOLE SCOLARITE', normalizedLabel: normalizeLabel('PRLV SEPA ECOLE SCOLARITE'), amount: euros(-440), state: 'untreated' });
    await ouvrirLApplication();
    await app.replaceWith(l);
    await rendu();
    await allerAuBilan('À ajuster');
    await presser(document.querySelector<HTMLButtonElement>('.series-reperees .ouvrir-series')!);
    const serie = tous<HTMLElement>('.series-reperees .serie')[0]!;
    expect(t(serie)).toContain('tous les mois sauf août et septembre');
    await presser(tous<HTMLButtonElement>('button', serie).find((b) => t(b).startsWith('Garder'))!);
    expect(t(document.querySelector('.panneau-flux .rythme'))).toContain('tous les mois sauf août et septembre, à 5 jour(s) près');
  });
  it('le récapitulatif de l’assistant : l’ordre permanent dit les mois sautés (ajouté par l’auditeur)', async () => {
    const l = projet();
    l.accounts.push({ id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' });
    l.plannedFlows.push(flux({ id: 'ordre', name: 'Virement Livret', kind: 'transfer', counterpartAccountId: 'livret' }));
    await ouvrirLApplication();
    await app.replaceWith(l);
    await rendu();
    await rouvrirAuxComptes();
    expect(await jusquAuResume()).toBe(true);
    expect(tous('.card.ordre').map((x) => t(x)).join()).toContain('Le 5 de chaque mois sauf août et septembre, de Compte principal vers Livret');
  });
});
