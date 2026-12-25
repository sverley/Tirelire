// @vitest-environment jsdom
/** Test du codeur, tour 3 de #817 (point 17) : un compte clos après le virement, à l'écran Opérations. Données inventées (D84). */
import { expect, it } from 'vitest';
import { allerA, app, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';
import { livreCumule } from './virement-cumule-817';

fixerLeJour('2026-11-10');

for (const inconnu of [false, true])
  it(`[niveau 4] 17. un compte clos ne dit ni avance, ni « en plus », dans la liste comme dans le détail (solde ${inconnu ? 'inconnu' : 'connu'})`, async () => {
    const l = livreCumule();
    await ouvrirLApplication();
    await app.replaceWith({
      ...l,
      accounts: l.accounts.map(({ openingBalance, openingDate, ...a }) => (a.id !== 'livret' ? { ...a, openingBalance, openingDate } : { ...a, activeTo: '2026-10-31', ...(inconnu ? {} : { openingBalance, openingDate }) })),
    } as typeof l);
    await rendu();
    await allerA('Opérations');
    const ligne = (id: string) => document.querySelector(`main [data-operation="${id}"]`)!;
    expect(t(ligne('oct').querySelector('.proposition-repartition'))).toMatch(/Vacances 100,00 €, Épargne 400,00 €/);
    for (const id of ['oct', 'ponctuel']) {
      await presser(tous<HTMLButtonElement>('button', ligne(id)).find((b) => t(b) === 'Voir et corriger')!);
      expect(t(ligne(id))).not.toMatch(/avance|en plus|manque|comblent|rien à virer/);
    }
  });
