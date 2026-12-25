// @vitest-environment jsdom
/** #817, point 15 — ce que l'écran Opérations dit d'un virement vers un compte au solde de départ inconnu. Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { allerA, app, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { livreCumule } from './virement-cumule-817';

fixerLeJour('2026-10-31');

const ligne = (id: string) => document.querySelector(`main [data-operation="${id}"]`)!;

describe('[niveau 4] #817 · 15. solde inconnu, à l’écran', () => {
  it('la ligne et le détail disent « en plus », « au moins » et le solde inconnu, jamais « avance » pour le surplus', async () => {
    const l = livreCumule();
    await ouvrirLApplication();
    await app.replaceWith({
      ...l,
      accounts: l.accounts.map(({ openingBalance, openingDate, ...a }) => (a.id === 'livret' ? a : { ...a, openingBalance, openingDate })),
      operations: l.operations.map((o) => (o.id === 'oct' ? { ...o, amount: -40000 } : o)),
    } as typeof l);
    await rendu();
    await allerA('Opérations');
    const oct = t(ligne('oct').querySelector('.proposition-repartition'));
    expect(oct).toMatch(/il manque encore au moins 100,00 € à Épargne/);
    expect(oct).toContain('Le solde de départ de « Livret » n’est pas connu');
    for (const [id, dit] of [['oct', /au moins 100,00 €/], ['ponctuel', /en plus/]] as const) {
      await presser(tous<HTMLButtonElement>('button', ligne(id)).find((b) => t(b) === 'Voir et corriger')!);
      expect(tous('.part-repartie', ligne(id)).map((x) => t(x)).join(' ')).toMatch(dit);
      expect(t(ligne(id).querySelector('.solde-inconnu-repartition'))).toContain('n’est pas connu');
      expect(ligne(id).querySelector('.avance-repartition')).toBeNull();
    }
    expect(t(ligne('ponctuel').querySelector('.proposition-repartition'))).toMatch(/en plus/);
    expect(t(ligne('ponctuel').querySelector('.proposition-repartition'))).not.toContain('d’avance');
  });
});
