// @vitest-environment jsdom
/**
 * Harnais d'audit de #598 : les points 8 et 9 à l'écran Import, sans navigateur. Composé par
 * l'auditeur du test du codeur, complété. Niveau 1 (principes 1.3 et 4). Relevés inventés (D84).
 */
import { describe, expect, it } from 'vitest';
import { allerA, attendre, cliquer, ouvrirLApplication, projet, rendu, saisir, t } from './ecran';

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

describe('[niveau 1] relevé aux dates ambiguës à l’écran (#598)', () => {
  it('le message se lit, suit le format choisi, et ne paraît pas quand le relevé tranche', async () => {
    await ouvrirLApplication();
    await allerA('Import');
    await choisirFichier('debut.csv', 'Date;Libellé;Montant\n03/02/2026;ACHAT INVENTE;-1,00\n');
    expect(t(message())).toContain('« 03/02/2026 » est lu 3 février 2026, et non 2 mars 2026');
    // Avant « Vérifier les doublons », qui reste ouvert dès que le compte est choisi : l'import n'est pas bloqué.
    const bouton = [...document.querySelectorAll<HTMLButtonElement>('main button')].find((b) => t(b) === 'Vérifier les doublons')!;
    expect(message()!.compareDocumentPosition(bouton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bouton.disabled).toBe(false);
    const format = [...document.querySelectorAll<HTMLSelectElement>('main select')].find((s) => [...s.options].some((o) => o.value === 'MDY'))!;
    await saisir(format, 'MDY');
    format.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    expect(t(message())).toContain('est lu 2 mars 2026, et non 3 février 2026');
    expect(await cliquer('Annuler')).toBe(true);
    await choisirFichier('tranche.csv', 'Date;Libellé;Montant\n03/02/2026;ACHAT INVENTE;-1,00\n13/02/2026;AUTRE;-1,00\n');
    expect(message()).toBeNull();
    expect(await cliquer('Annuler')).toBe(true);

    // Un profil enregistré : le relevé ambigu s'importe, le même choisi de nouveau ne dit plus rien.
    const ambigu = 'Date;Libellé;Montant\n03/02/2026;ACHAT INVENTE;-1,00\n';
    await choisirFichier('debut.csv', ambigu);
    const cible = [...document.querySelectorAll<HTMLSelectElement>('main select')].find((s) => t(s.closest('label')).startsWith('Compte cible'))!;
    await saisir(cible, [...cible.options].map((o) => o.value).find((v) => projet().accounts.some((a) => a.id === v))!);
    cible.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    expect(await cliquer('Vérifier les doublons')).toBe(true);
    expect(await cliquer('Importer 1')).toBe(true);
    expect(projet().importProfiles).toHaveLength(1);
    await allerA('Bilan');
    await allerA('Import');
    await choisirFichier('debut.csv', ambigu);
    expect(t(document.querySelector('main'))).toContain('profil existant');
    expect(message()).toBeNull();
  });
});
