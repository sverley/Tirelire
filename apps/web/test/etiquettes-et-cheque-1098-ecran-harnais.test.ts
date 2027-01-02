// @vitest-environment jsdom
// Harnais d'audit de #1098, composé parmi les tests du codeur : les étiquettes et le numéro de chèque sur la ligne d'une opération, les colonnes du profil et la banque
// à renseigner, à l’écran, et ce qu’en dit un conflit de synchronisation. Valeurs inventées (D84).
import { describe, expect, it } from 'vitest';
import { alive } from '@tirelire/core';
import { valeurEnMots } from '../src/lib/enMots';
import { allerA, app, attendre, cliquer, ouvrirLApplication, projet, rendu, saisir, t, tous } from './ecran';

const main = () => t(document.querySelector('main'));
async function choisir(contenu: string) {
  const champ = document.querySelector('main input[type="file"]') as HTMLInputElement;
  const octets = new TextEncoder().encode(contenu);
  Object.defineProperty(champ, 'files', { configurable: true, value: [{ name: 'r.csv', arrayBuffer: async () => octets.slice().buffer }] });
  champ.dispatchEvent(new Event('change', { bubbles: true }));
  await attendre(() => document.querySelector('main form') !== null, 'la lecture');
  await rendu();
}
const RELEVE = 'Date;Libellé;Montant;Labels;N° de chèque;Nom du compte;Nom de la connexion\n21/12/2026;CHEQUE INVENTE;-60,00;Travaux|Maison;0000012;Livret rose;Banque Alpha\n22/12/2026;ACHAT INVENTE;-1,00;;;Livret rose;Banque Alpha\n';
const colonne = (nom: string) => tous('[data-decrire] label').find((l) => t(l).startsWith(nom))!.querySelector('select') as HTMLSelectElement;

describe('#1098 · à l’écran', () => {
  it('[niveau 2] 1, 2, 3, 6 : les colonnes se montrent et se retirent, l’aperçu dit la banque, et la ligne montre étiquettes et chèque', async () => {
    await ouvrirLApplication();
    app.store.upsert('accounts', { id: 'rose', name: 'Livret rose', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' });
    app.reload();
    await allerA('Import');
    await choisir(RELEVE);
    expect(['Étiquettes', 'Numéro de chèque', 'Banque du compte'].map((n) => colonne(n).value)).toEqual(['Labels', 'N° de chèque', 'Nom de la connexion']);
    expect(document.querySelector('[data-colonnes-non-lues]')).toBeNull();
    await saisir(colonne('Étiquettes'), '');
    expect(t(document.querySelector('[data-colonnes-non-lues]'))).toBe('Colonnes non importées : Labels');
    expect(colonne('Étiquettes').value).toBe('');
    await saisir(colonne('Étiquettes'), 'Labels');
    await cliquer('Vérifier les doublons');
    expect(t(document.querySelector('[data-banque-a-renseigner]'))).toContain('Banque de Livret rose, à renseigner');
    expect(alive(projet().accounts).find((a) => a.id === 'rose')!.bank).toBeUndefined();
    await cliquer('Importer 2 opérations');
    await attendre(() => main().includes('Import terminé'), '« Import terminé »');
    expect(alive(projet().accounts).find((a) => a.id === 'rose')!.bank).toBe('Banque Alpha');
    await allerA('Opérations');
    const ligne = (nom: string) => tous('[data-operation]').find((l) => t(l).includes(nom))!;
    expect(t(ligne('CHEQUE INVENTE').querySelector('[data-etiquettes]'))).toBe('étiquettes : Travaux, Maison, non validées');
    expect(t(ligne('CHEQUE INVENTE').querySelector('[data-cheque]'))).toBe('chèque n° 0000012');
    expect(ligne('ACHAT INVENTE').querySelector('[data-etiquettes], [data-cheque]')).toBeNull();
    app.store.upsert('operations', { ...alive(projet().operations).find((o) => o.label === 'CHEQUE INVENTE')!, state: 'locked' });
    app.reload();
    await rendu();
    await saisir(tous('main select').find((s) => [...(s as HTMLSelectElement).options].some((o) => o.value === 'untreated')) as HTMLSelectElement, 'all');
    expect(t(ligne('CHEQUE INVENTE').querySelector('[data-etiquettes]'))).toBe('étiquettes : Travaux, Maison');
  });

  it('[niveau 3] 7, 9 : un conflit de synchronisation dit en mots les étiquettes, les trois colonnes et un compte ignoré', () => {
    const dire = (table: string, col: string, v: unknown) => valeurEnMots(table, col, JSON.stringify(v), (_, id) => (id === 'rose' ? 'Livret rose' : undefined));
    expect(dire('operations', 'suggested_tags', ['Travaux', 'Maison'])).toBe('Travaux, Maison');
    expect(dire('import_profiles', 'columns', { tags: 'Labels', checkNumber: '', accountBank: 'Nom de la connexion' })).toBe(
      'étiquettes : « Labels », numéro de chèque : aucune, banque du compte : « Nom de la connexion »',
    );
    expect(dire('import_profiles', 'account_map', { 'Livret rose': 'rose', 'Livret gris': '' })).toBe('« Livret rose » : « Livret rose », « Livret gris » : ignoré');
  });
});
