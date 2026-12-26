// @vitest-environment jsdom
/**
 * Harnais d'audit de #598 à l'écran Import, sans navigateur : les points 8 et 9 (niveau 1, principes
 * 1.3 et 4), et un classeur lu par la valeur de ses cellules, points 1 et 4 (niveau 0). Composé par
 * l'auditeur du test du codeur, complété. Relevés inventés (D84).
 */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { allerA, attendre, cliquer, ouvrirLApplication, projet, rendu, saisir, t } from './ecran';

// La bibliothèque des classeurs est une dépendance du cœur, pas de l'interface.
const XLSX = createRequire(resolve(process.cwd(), '../../packages/core/package.json'))('@e965/xlsx');

const message = () => document.querySelector('main [data-dates-ambigues]');

async function choisirFichier(nom: string, contenu: string | Uint8Array) {
  const champ = document.querySelector('main input[type=file]') as HTMLInputElement;
  const octets = typeof contenu === 'string' ? new TextEncoder().encode(contenu) : contenu;
  const fichier = new File([], nom);
  Object.defineProperty(fichier, 'arrayBuffer', { value: async () => octets.slice().buffer });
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

describe('[niveau 0] classeur Excel à l’écran (#598)', () => {
  it('l’aperçu donne le jour et le montant des cellules, même après une correction du profil', async () => {
    const ws = XLSX.utils.aoa_to_sheet([['Date', 'Libellé', 'Montant']]);
    // 46083 : le 2 mars 2026, au format de date par défaut ; le montant s'affiche sans décimale.
    XLSX.utils.sheet_add_aoa(ws, [[{ t: 'n', v: 46083, z: 'm/d/yy' }, 'ACHAT INVENTE', { t: 'n', v: -1234.56, z: '0' }]], { origin: 'A2' });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'R');
    await ouvrirLApplication();
    await allerA('Import');
    await choisirFichier('debut.xlsx', new Uint8Array(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer));
    const lu = () => t(document.querySelector('main form .card'));
    expect(lu()).toContain('mars');
    expect(lu()).toContain('1 234,56');
    const format = [...document.querySelectorAll<HTMLSelectElement>('main select')].find((s) => [...s.options].some((o) => o.value === 'MDY'))!;
    await saisir(format, 'MDY');
    format.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    expect(lu()).toContain('mars');
    expect(lu()).toContain('1 234,56');
    expect(message()).toBeNull();
  });
});
