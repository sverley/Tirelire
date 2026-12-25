/** Test du codeur, tour 3 de #43 : les mots du refus d'une ventilation plus récente, selon le lieu (D105). */
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('[niveau 4] #43 · 11. le refus dit quoi mettre à jour, selon le lieu', () => {
  afterEach(() => {
    vi.doUnmock('#lieu');
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it.each([
    ['l’application et le clone', false, 'mettez à jour Tirelire sur cet appareil', 'Mettez à jour Tirelire sur cet appareil'],
    ['l’archive', true, 'prenez une archive plus récente de la ligne de commande', 'Prenez une archive plus récente de la ligne de commande'],
  ])('dans %s', async (_nom, archive, dit, enTete) => {
    vi.resetModules();
    if (archive) {
      vi.stubGlobal('__TIRELIRE_VERSION__', '0');
      vi.doMock('#lieu', () => import('../src/lieu-archive.js'));
    }
    const p = await import('../src/protection.js');
    expect(p.MESSAGE_PROTEGEE).toBe(`Cette ventilation vient d’une version plus récente de Tirelire : ${dit} pour la modifier.`);
    expect(p.direLaissees(1)).toBe(`1 opération laissée telle quelle : sa ventilation vient d’une version plus récente de Tirelire. ${enTete} pour la modifier.`);
    expect(p.direLaissees(2)).toBe(`2 opérations laissées telles quelles : leur ventilation vient d’une version plus récente de Tirelire. ${enTete} pour les modifier.`);
  });
});
