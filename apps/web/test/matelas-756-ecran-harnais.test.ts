// @vitest-environment jsdom
/** Harnais d'audit de #756, composé des tests du codeur (niveau 1 pour le matelas qui ne se perd pas, I10 ; 2 pour la lecture). Point 7 : les écrans d'aujourd'hui ouvrent un fichier qui porte un matelas, le nomment, et ne le perdent pas. Sans navigateur ; foyer inventé (D84). */
import { beforeAll, describe, expect, it } from 'vitest';
import { computePlan } from '@tirelire/core';
import { allerA, allerAuBilan, app, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rouvrirAuxComptes, rouvrirLApplication, saisir, t, tous, validerTelQuel } from './ecran';

const M = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });
const MATELAS = { id: 'mat', tirelireId: 'ch', kind: 'buffer' as const, amount: 18000, periodicity: M(12, '2026-01-01'), priority: 15 };
const carte = () => tous('.card.tirelire').find((c) => c.querySelector<HTMLInputElement>('input.nom')!.value === 'Charges')!;
const matelas = () => projet().needs.filter((n) => n.kind === 'buffer' && !n.deletedAt);
const attache = () => projet().plannedFlows.find((f) => f.id === 'ass')!.bufferTirelireId;

describe('[niveau 1] #756 · 7 — les écrans d’aujourd’hui et le matelas', () => {
  beforeAll(async () => {
    fixerLeJour('2026-04-10');
    await ouvrirLApplication();
    const P = app.store.load().accounts.find((a) => a.kind === 'principal')!.id;
    app.upsert('accounts', { id: 'liv', name: 'Livret', kind: 'epargne', openingBalance: 100000, openingDate: '2026-01-01' });
    app.upsert('tirelires', { id: 'ch', name: 'Charges', placement: [{ accountId: 'liv', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'liv', amount: 33000 }], openingDate: '2026-01-01' });
    app.upsert('needs', { id: 'eau', tirelireId: 'ch', kind: 'dueDate', name: 'Eau', amount: 60000, periodicity: M(12, '2026-09-10'), priority: 10 });
    app.upsert('needs', MATELAS);
    app.upsert('plannedFlows', { id: 'rev', name: 'Salaire', kind: 'income', amount: 300000, accountId: P, periodicity: M(1, '2026-01-01'), dateWindowDays: 5 });
    app.upsert('plannedFlows', { id: 'ass', name: 'Assurance', kind: 'fixedCharge', amount: -4000, accountId: P, periodicity: M(1, '2026-01-08'), dateWindowDays: 5, bufferTirelireId: 'ch' });
    await rouvrirLApplication();
  });

  it('[niveau 2] chaque écran s’ouvre ; la carte et le Plan nomment la ligne « Matelas », et le Plan montre l’ordre du cœur', async () => {
    for (const onglet of ['Opérations', 'Import', 'Bilan', 'Plan']) {
      await allerA(onglet);
      expect(t(document.querySelector('main')).length, onglet).toBeGreaterThan(20);
    }
    await allerA('Plan');
    expect(t(document.querySelector('main'))).toContain('Matelas');
    const ordre = computePlan(projet(), '2026-04-10').transfers.find((x) => x.accountId === 'liv')!.permanent;
    expect(ordre).toBe(6500);
    expect(t(document.querySelector('main'))).toMatch(/65,00/);
    await allerAuBilan('À ajuster');
    expect(t(document.querySelector('main'))).toContain('Le matelas « Matelas » dans « Charges » est plein');
    for (const nom of ['Flux prévus', 'Comptes', 'Catégories']) expect(await ecran(nom), nom).toBe(true);
    await ecran('Tirelires');
    expect(t(carte())).toContain('Matelas');
    expect(t(carte())).toContain('Pour l’année');
  });

  it('corriger un autre besoin, la tirelire ou la charge ne perd ni le matelas ni le rattachement', async () => {
    await ecran('Tirelires');
    const facture = carte().querySelector<HTMLInputElement>('.ligne-echeance input.mt')!;
    await saisir(facture, '720');
    const passe = tous<HTMLButtonElement>('button', carte()).find((b) => /aussi le passé/i.test(t(b)));
    if (passe) await presser(passe);
    expect(projet().needs.find((n) => n.id === 'eau')!.amount).toBe(72000);
    await saisir(carte().querySelector<HTMLInputElement>('input.nom')!, 'Charges fixes');
    expect(projet().tirelires.find((x) => x.id === 'ch')!.name).toBe('Charges fixes');
    expect(matelas()).toEqual([MATELAS]);
    await ecran('Flux prévus');
    const nom = tous<HTMLInputElement>('main input').find((i) => i.value === 'Assurance')!;
    await saisir(nom, 'Assurance auto');
    expect(projet().plannedFlows.find((f) => f.id === 'ass')!.name).toBe('Assurance auto');
    expect(attache()).toBe('ch');
  });

  it('l’assistant, ouvert puis validé tel quel, garde le matelas et le rattachement', async () => {
    await rouvrirAuxComptes();
    expect(await etape('Budgets')).toBe(true);
    await validerTelQuel();
    expect(matelas()).toEqual([MATELAS]);
    expect(attache()).toBe('ch');
  });
});
