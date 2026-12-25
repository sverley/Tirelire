// @vitest-environment jsdom
/** Harnais d'audit de #845, à l'écran : une répartition qui attend, l'avance, et le chemin vers Opérations. La règle est au cœur : `packages/core/test/suivi-avance-845-harnais.test.ts`. Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { acceptTransferSplits, applyPatchToLedger, type Ledger } from '@tirelire/core';
import { allerA, app, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { livreCumule } from './virement-cumule-817';

fixerLeJour('2026-10-22');

async function ouvrir(l: Ledger) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Bilan');
  await presser(document.querySelector('main [data-groupe="ajuster"]')!);
}
const carte = () => document.querySelector('main [data-virements-compte="livret"]')!;

describe('[niveau 2] #845 · « Virements à faire ce mois-ci »', () => {
  it('2. la carte dit chaque répartition qui attend, et mène à l’opération', async () => {
    await ouvrir(livreCumule());
    const attend = tous('[data-repartition-attend]', carte()).map(t);
    expect(attend).toHaveLength(2);
    expect(attend[0]).toMatch(/La répartition de ce virement attend « VIR LIVRET EXEMPLE » du 3 .*500,00 €/);
    expect(attend[1]).toMatch(/du 20 .*300,00 €/);
    expect(t(document.querySelector('main')!)).not.toMatch(/à rapatrier|à virer :|à ramener de/);
    expect(t(document.querySelector('main .row.total')!)).toMatch(/Total net.* 0,00 €/);
    await presser(tous<HTMLButtonElement>('button', carte())[0]!);
    await rendu();
    expect(app.view).toBe('operations');
    expect(document.activeElement?.getAttribute('data-operation')).toBe('oct');
  });

  it('7. une avance se dit « viré en avance », sans point', async () => {
    const l = livreCumule();
    const r = acceptTransferSplits(l, ['oct', 'ponctuel'], '2026-10-22');
    if (!r.ok) throw new Error(r.message);
    await ouvrir(applyPatchToLedger(l, r.patch));
    expect(tous('[data-avance]', carte()).map(t)).toEqual([expect.stringMatching(/Épargne ?viré en avance, à surveiller.*240,00 €/), expect.stringMatching(/Vacances ?viré en avance, à surveiller.*60,00 €/)]);
    expect(document.querySelector('main [data-a-ramener]')).toBeNull();
    expect(document.querySelector('main [data-rien-a-ajuster]')).toBeTruthy();
  });

  it('14. le rapport a leurs mots', async () => {
    await ouvrir(livreCumule());
    app.go('report');
    await rendu();
    const lignes = (k: string) => tous(`main [data-virement="${k}"]`).map(t);
    expect(lignes('waitingSplit')[0]).toMatch(/Compte courant → Livret .*la répartition de ce virement attend · « VIR LIVRET EXEMPLE » du 3 .*500,00 €/);
    expect(lignes('advance')[0]).toMatch(/Viré en avance, à surveiller.*Épargne.*240,00 €/);
    expect([...lignes('waitingSplit'), ...lignes('advance')].join()).not.toContain('petit écart');
  });
});
