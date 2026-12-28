// @vitest-environment jsdom
/**
 * Tests du codeur de #906, second tour : l'écran verrouillé et le défilement, et ce qui ferme un fichier quand la protection est abîmée.
 * Chaque titre dit le point du « Fait quand » qu'il vérifie. Données inventées (D84).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contenu } from './baseEnMemoire';
import { app } from './ecran';
import { avecPasskey, ouvrirAvec, parCode, parPasskey, remisApres, serruresDe } from './fichiersChiffresDEssai';
import { appuyer, chaqueTestSurUnAppareilNeuf } from './protectionDEssai';
import { ecouler, profilTenu, refaire, refaireParLeCodeSeul, reglages, remettreLHeure } from './verrouillerDEssai';

describe('[niveau 4] #906 · second tour', () => {
  chaqueTestSurUnAppareilNeuf();
  afterEach(() => {
    remettreLHeure();
    vi.restoreAllMocks();
    Object.assign(window, { scrollX: 0, scrollY: 0 });
  });

  it('8, 14 · l’écran verrouillé se montre par son début ; ouverte, la page est où elle était, même si l’on a défilé entre-temps', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(((o: ScrollToOptions | number, y?: number) => {
      const [left, top] = typeof o === 'number' ? [o, y] : [o.left, o.top];
      Object.assign(window, { scrollX: left, scrollY: top });
    }) as typeof window.scrollTo);
    await avecPasskey();
    await reglages();
    for (const position of [900, 0]) {
      window.scrollTo(0, position);
      await ecouler();
      expect([app.verrouillee, window.scrollY]).toEqual([true, 0]);
      window.scrollTo(0, 57);
      await appuyer('Ouvrir avec ma passkey');
      expect([app.verrouillee, window.scrollY]).toEqual([false, position]);
    }
  });

  it('23, 25 · refaite par un code seul, puis avec une passkey, puis abîmée : un fichier a les serrures d’aujourd’hui, et aucune d’avant', async () => {
    const premier = await avecPasskey();
    const deuxieme = await refaireParLeCodeSeul();
    const dernier = await refaire();
    const cle = `profil/${(await profilTenu()).id}/cle`;
    contenu().set(cle, { ...(contenu().get(cle) as object), somme: 'abimee' });
    const ferme = await remisApres(() => app.saveBackup());
    expect(serruresDe(ferme)).toEqual(['code', 'passkey']);
    for (const c of [parCode(dernier), parPasskey(1)]) await ouvrirAvec(ferme, c);
    for (const c of [parCode(premier), parCode(deuxieme), parPasskey(0)]) await expect(ouvrirAvec(ferme, c)).rejects.toThrow();
  });
});
