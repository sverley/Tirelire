// @vitest-environment jsdom
/**
 * Harnais d'audit de #817 — répartir un virement entre les tirelires de son compte, à l'écran Opérations (#817, points 7, 9, 10, 15 et 17).
 * Données inventées (D84). La règle est au cœur : `packages/core/test/virement-cumule-817-harnais.test.ts`.
 */
import { describe, expect, it, onTestFinished } from 'vitest';
import { countedLines } from '@tirelire/core';
import { allerA, app, fixerLeJour, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';
import { livreCumule } from './virement-cumule-817';

const LECTURE = '2026-10-31';
fixerLeJour(LECTURE);

async function ouvrir(l = livreCumule()) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
}
const ligne = (id: string) => document.querySelector(`main [data-operation="${id}"]`)!;
const bouton = (id: string, texte: string) => tous<HTMLButtonElement>('button', ligne(id)).find((b) => t(b) === texte);
const parts = (id: string) => Object.fromEntries(countedLines(projet().operations.find((o) => o.id === id)!, projet().subOperations).filter((l) => l.tirelireId).map((l) => [l.tirelireId!, -l.amount]));
const etat = (id: string) => projet().operations.find((o) => o.id === id)!.state;

describe('[niveau 2] #817 · l’écran Opérations', () => {
  it('10. les virements en attente sont dans « Non traitées », leur ligne dit la proposition ; un geste la valide', async () => {
    await ouvrir();
    const dit = t(ligne('oct').querySelector('.proposition-repartition'));
    expect(dit).toMatch(/Vacances 100,00 €, Épargne 400,00 €/);
    expect(dit).toMatch(/rapprochée de « Virement Livret » prévu le .*1.* « Virement Livret » du .*n’aura pas lieu.*opération ponctuelle/);
    expect(t(ligne('ponctuel').querySelector('.proposition-repartition'))).toMatch(/Vacances 60,00 € d’avance, Épargne 240,00 € d’avance/);
    await presser(bouton('oct', 'Valider la répartition')!);
    expect(parts('oct')).toEqual({ vacances: 10000, epargne: 40000 });
    expect(etat('oct')).toBe('locked');
    expect(ligne('oct'), 'elle reste à l’écran').toBeTruthy();
    expect(bouton('oct', 'Valider la répartition')).toBeUndefined();
  });

  it('7 et 9. le détail dit d’où vient chaque part ; corriger relit le non affecté, et ce qui se refuse ne s’écrit pas', async () => {
    await ouvrir();
    const avant = JSON.stringify(projet().subOperations);
    await presser(bouton('ponctuel', 'Voir et corriger')!);
    expect(t(ligne('ponctuel').querySelector('.avance-repartition'))).toContain('n’en contiennent pas plus');
    await presser(bouton('oct', 'Voir et corriger')!);
    const [vacances, epargne] = tous<HTMLInputElement>('.part-repartie input', ligne('oct'));
    expect(tous('.part-repartie', ligne('oct')).map(t).join(' ')).toMatch(/Vacances.*100,00 € comblent.*Épargne.*400,00 € comblent/);
    for (const [saisie, dit] of [['450', 'plus que'], ['-5', 'négative'], ['abc', 'ne se lit pas']] as const) {
      await saisir(epargne!, saisie);
      expect(t(ligne('oct').querySelector('.repartition .err'))).toContain(dit);
      expect(tous<HTMLButtonElement>('.repartition button', ligne('oct')).find((b) => t(b) === 'Valider la répartition')!.disabled).toBe(true);
    }
    expect(JSON.stringify(projet().subOperations)).toBe(avant);
    await saisir(epargne!, '300');
    await saisir(vacances!, '50');
    expect(t(ligne('oct').querySelector('.non-affecte-repartition'))).toBe('Hors tirelires : 150,00 €.');
    // Écarter la seconde occurrence : septembre n'est pas touché.
    await presser(tous<HTMLInputElement>('.occurrence-couverte input', ligne('oct'))[1]!);
    await presser(tous<HTMLButtonElement>('.repartition button', ligne('oct')).find((b) => t(b) === 'Valider la répartition')!);
    expect(parts('oct')).toEqual({ vacances: 5000, epargne: 30000 });
    expect(projet().operations.filter((o) => o.origin === 'manual')).toEqual([]);
  });

  it('7. ce qui manque encore, et ce qui revient aux charges du compte, sur la ligne et dans le détail', async () => {
    const l = livreCumule();
    await ouvrir({
      ...l,
      operations: l.operations.filter((o) => o.id !== 'ponctuel').map((o) => (o.id === 'oct' ? { ...o, amount: -40000 } : o)),
      plannedFlows: [...l.plannedFlows, { id: 'assurance', name: 'Assurance', kind: 'fixedCharge', amount: -3000, accountId: 'livret', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-25' }, dateWindowDays: 5 }],
    });
    const texte = () => t(ligne('oct'));
    expect(texte()).toMatch(/Vacances 100,00 €, Épargne 270,00 €, hors tirelires 30,00 € pour les charges de ce compte · il manque encore 130,00 € à Épargne/);
    await presser(bouton('oct', 'Voir et corriger')!);
    expect(tous('.part-repartie', ligne('oct')).map(t)[1]).toMatch(/270,00 € comblent.*il manque encore 130,00 €/);
    expect(t(ligne('oct').querySelector('.non-affecte-repartition'))).toBe('Hors tirelires : 30,00 €, dont 30,00 € pour les charges de ce compte.');
    expect(ligne('oct').querySelector('.avance-repartition')).toBeNull();
  });

  it('9. « Laisser non affecté » verrouille l’opération sans rien affecter', async () => {
    await ouvrir();
    await presser(bouton('oct', 'Laisser hors tirelires')!);
    expect([etat('oct'), parts('oct')]).toEqual(['locked', {}]);
    expect(ligne('oct').querySelector('.proposition-repartition')).toBeNull();
  });

  it('15. la ligne et le détail disent « en plus », « au moins » et le solde inconnu, jamais « avance » pour le surplus', async () => {
    const l = livreCumule();
    await ouvrir({
      ...l,
      accounts: l.accounts.map(({ openingBalance, openingDate, ...a }) => (a.id === 'livret' ? a : { ...a, openingBalance, openingDate })),
      operations: l.operations.map((o) => (o.id === 'oct' ? { ...o, amount: -40000 } : o)),
    } as typeof l);
    const oct = t(ligne('oct').querySelector('.proposition-repartition'));
    expect(oct).toMatch(/il manque encore au moins 100,00 € à Épargne/);
    expect(oct).toContain('Le solde initial de « Livret » n’est pas connu');
    for (const [id, dit] of [['oct', /au moins 100,00 €/], ['ponctuel', /en plus/]] as const) {
      await presser(tous<HTMLButtonElement>('button', ligne(id)).find((b) => t(b) === 'Voir et corriger')!);
      expect(tous('.part-repartie', ligne(id)).map((x) => t(x)).join(' ')).toMatch(dit);
      expect(t(ligne(id).querySelector('.solde-inconnu-repartition'))).toContain('n’est pas connu');
      expect(ligne(id).querySelector('.avance-repartition')).toBeNull();
    }
    expect(t(ligne('ponctuel').querySelector('.proposition-repartition'))).toMatch(/en plus/);
    expect(t(ligne('ponctuel').querySelector('.proposition-repartition'))).not.toContain('d’avance');
  });

  it.each([['connu', false], ['inconnu', true]])('17. un compte clos après le virement ne dit ni avance, ni « en plus », ni manque, sur la ligne et dans le détail (solde %s)', async (_solde, inconnu) => {
    fixerLeJour('2026-11-10');
    onTestFinished(() => fixerLeJour(LECTURE));
    const l = livreCumule();
    await ouvrir({
      ...l,
      accounts: l.accounts.map(({ openingBalance, openingDate, ...a }) => (a.id !== 'livret' ? { ...a, openingBalance, openingDate } : { ...a, activeTo: '2026-10-31', ...(inconnu ? {} : { openingBalance, openingDate }) })),
    } as typeof l);
    expect(t(ligne('oct').querySelector('.proposition-repartition'))).toMatch(/Vacances 100,00 €, Épargne 400,00 €/);
    expect(t(ligne('ponctuel').querySelector('.proposition-repartition'))).toMatch(/Vacances 60,00 €, Épargne 240,00 €/);
    for (const id of ['oct', 'ponctuel']) {
      await presser(bouton(id, 'Voir et corriger')!);
      expect(t(ligne(id))).not.toMatch(/avance|en plus|manque|comblent|rien à virer/);
    }
  });
});
