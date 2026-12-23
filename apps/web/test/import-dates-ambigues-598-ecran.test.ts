// @vitest-environment jsdom
/** Les points 8 et 9 de #598 à l'écran Import, sans navigateur. Relevés inventés (D84). */
import { describe, expect, it } from 'vitest';
import { allerA, attendre, cliquer, ouvrirLApplication, rendu, saisir, t } from './ecran';

const message = () => document.querySelector('main [data-dates-ambigues]');

async function choisirFichier(nom: string, contenu: string) {
  const champ = document.querySelector('main input[type=file]') as HTMLInputElement;
  const fichier = new File([contenu], nom);
  Object.defineProperty(fichier, 'arrayBuffer', { value: async () => new TextEncoder().encode(contenu).buffer });
  Object.defineProperty(champ, 'files', { configurable: true, value: [fichier] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => document.querySelector('main form') !== null, 'le profil');
  await rendu();
}

describe('[niveau 4] relevé aux dates ambiguës à l’écran (#598)', () => {
  it('le message se lit, suit le format choisi, et ne paraît pas quand le relevé tranche', async () => {
    await ouvrirLApplication();
    await allerA('Import');
    await choisirFichier('debut.csv', 'Date;Libellé;Montant\n03/02/2026;ACHAT INVENTE;-1,00\n');
    expect(t(message())).toContain('« 03/02/2026 » est lu 3 février 2026, et non 2 mars 2026');
    const format = [...document.querySelectorAll<HTMLSelectElement>('main select')].find((s) => [...s.options].some((o) => o.value === 'MDY'))!;
    await saisir(format, 'MDY');
    format.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    expect(t(message())).toContain('est lu 2 mars 2026, et non 3 février 2026');
    expect(await cliquer('Annuler')).toBe(true);
    await choisirFichier('tranche.csv', 'Date;Libellé;Montant\n03/02/2026;ACHAT INVENTE;-1,00\n13/02/2026;AUTRE;-1,00\n');
    expect(message()).toBeNull();
  });
});
