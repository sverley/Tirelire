// @vitest-environment jsdom
/** Test du codeur de #757 : à l'écran, une charge décochée encore rattachée à la tirelire n'est pas couverte par son nouveau matelas. Foyer inventé (D84). */
import { expect, it } from 'vitest';
import { app, ecran, fixerLeJour, ouvrirLApplication, presser, rendu, rouvrirLApplication, t, tous } from './ecran';

const M = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });

it('[niveau 4] #757 · 5 : une charge décochée se détache, et la carte dit couvert ce qui a été retenu', async () => {
  fixerLeJour('2026-06-10');
  await ouvrirLApplication();
  const P = app.store.load().accounts.find((a) => a.kind === 'principal')!.id;
  app.upsert('tirelires', { id: 'ch', name: 'Charges', placement: [], openingBalances: [], openingDate: '2026-01-01' });
  app.upsert('needs', { id: 'eau', tirelireId: 'ch', kind: 'dueDate', name: 'Eau', amount: 60000, periodicity: M(12, '2026-09-10'), priority: 10 });
  app.upsert('needs', { id: 'vieux', tirelireId: 'ch', kind: 'buffer', amount: 12000, periodicity: M(12, '2026-01-01'), priority: 15, activeTo: '2026-04-30' });
  for (const [id, name] of [['ass', 'Assurance'], ['ene', 'Énergie']] as const)
    app.upsert('plannedFlows', { id, name, kind: 'fixedCharge', amount: -4000, accountId: P, periodicity: M(1, '2026-01-08'), dateWindowDays: 5, bufferTirelireId: 'ch' });
  await rouvrirLApplication();
  await ecran('Tirelires');
  const bloc = () => document.querySelector<HTMLElement>('[data-charges-sans-matelas]')!;
  const bouton = (nom: string) => tous<HTMLButtonElement>('button', bloc()).find((b) => t(b) === nom)!;
  await presser(bouton('Prévoir un matelas'));
  bloc().querySelector<HTMLInputElement>('[data-charge="ene"] input')!.click();
  await rendu();
  await presser(bouton('Enregistrer'));
  const l = app.store.load();
  const n = l.needs.find((x) => x.kind === 'buffer' && x.id !== 'vieux')!;
  const carte = t(document.querySelector(`[data-matelas="${n.id}"]`));
  expect(carte).toContain('Couvre : Eau (échéance), Assurance (charge fixe)');
  expect(carte).not.toContain('Énergie');
  expect(l.plannedFlows.map((f) => [f.id, f.bufferTirelireId]).sort()).toEqual([['ass', 'ch'], ['ene', undefined]]);
});
