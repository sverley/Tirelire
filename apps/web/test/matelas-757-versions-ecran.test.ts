// @vitest-environment jsdom
/** Tests du codeur de #757 : à l'écran Tirelires, un matelas à venir ou clos ne dit pas qu'il ne couvre rien. Foyer inventé (D84). */
import { describe, expect, it } from 'vitest';
import { app, ecran, fixerLeJour, ouvrirLApplication, presser, rendu, rouvrirLApplication, t, tous } from './ecran';

const M = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });
const ligne = (id: string) => t(document.querySelector(`[data-matelas="${id}"]`));

async function foyer(jour: string) {
  fixerLeJour(jour);
  await ouvrirLApplication();
  app.upsert('tirelires', { id: 'ch', name: 'Charges', placement: [], openingBalances: [], openingDate: '2026-01-01' });
  app.upsert('needs', { id: 'eau', tirelireId: 'ch', kind: 'dueDate', name: 'Eau', amount: 60000, periodicity: M(12, '2026-09-10'), priority: 10 });
  app.upsert('needs', { id: 'm1', tirelireId: 'ch', kind: 'buffer', amount: 12000, periodicity: M(12, '2026-01-01'), priority: 15, activeTo: '2026-04-30' });
  app.upsert('needs', { id: 'm2', tirelireId: 'ch', kind: 'buffer', amount: 24000, periodicity: M(12, '2026-01-01'), priority: 15, activeFrom: '2026-05-01' });
  await rouvrirLApplication();
  await ecran('Tirelires');
}

describe('[niveau 4] #757 · 1 — les versions d’un matelas sur la carte', () => {
  it('en vigueur : « Couvre » ; à venir : « Couvrira »', async () => {
    await foyer('2026-04-10');
    expect(ligne('m1')).toContain('Couvre : Eau (échéance)');
    expect(ligne('m2')).toContain('Couvrira : Eau (échéance)');
    expect(ligne('m2')).toContain('20,00 € à mettre de côté par période');
  });

  it('close, montrée à la demande : « Couvrait », jamais « encore »', async () => {
    await foyer('2026-06-10');
    const clos = tous<HTMLElement>('main button, main label').find((x) => /^clos/i.test(t(x)));
    if (!ligne('m1') && clos) await presser(clos);
    await rendu();
    expect(ligne('m1')).toContain('Couvrait : Eau (échéance)');
    expect(ligne('m1')).not.toContain('encore');
  });
});
