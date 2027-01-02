// #1098 : ce que le format 20 ajoute, dit en mots dans un conflit de synchronisation (D111). Valeurs inventées (D84).
import { describe, expect, it } from 'vitest';
import { valeurEnMots } from '../src/lib/enMots';

const dire = (table: string, colonne: string, valeur: unknown) => valeurEnMots(table, colonne, JSON.stringify(valeur), (_, id) => (id === 'rose' ? 'Livret rose' : undefined));

describe('#1098 · un conflit de synchronisation', () => {
  it('[niveau 4] 7, 9 : les étiquettes, les trois colonnes et un compte ignoré se disent en mots', () => {
    expect(dire('operations', 'suggested_tags', ['Travaux', 'Maison'])).toBe('Travaux, Maison');
    expect(dire('import_profiles', 'columns', { tags: 'Labels', checkNumber: '', accountBank: 'Nom de la connexion' })).toBe(
      'étiquettes : « Labels », numéro de chèque : aucune, banque du compte : « Nom de la connexion »',
    );
    expect(dire('import_profiles', 'account_map', { 'Livret rose': 'rose', 'Livret gris': '' })).toBe('« Livret rose » : « Livret rose », « Livret gris » : ignoré');
  });
});
