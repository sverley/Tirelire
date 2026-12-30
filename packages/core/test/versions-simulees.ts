/**
 * Des versions successives de Tirelire, pour les tests de la tolérance entre versions (D100, C8, #43). L'ancienne est
 * celle du code tel qu'il est ; l'intermédiaire et la récente en sont des copies, chargées à part, qui connaissent en
 * plus une partie, ou la totalité, de ce que D100 réserve. Aucune ne monte `format_min`, sauf `min` donné.
 *
 * Chaque version a ses propres modules : ses erreurs se comparent par leur nom et leur raison, jamais par `instanceof`.
 */
import { vi } from 'vitest';
import type { Champ, Description } from '../src/formes.js';
import { FORMAT_VERSION, type ColumnDef, type TableDef } from '../src/schema.js';

export type Coeur = typeof import('../src/index.js');

export interface Version {
  coeur: Coeur;
  /** Une instance de cette version, dans le jeu d'essai : `relie` de `jeu-d-essai.ts`. */
  relie: (typeof import('./jeu-d-essai.js'))['relie'];
  exportRequest: (typeof import('../src/sync.js'))['exportRequest'];
  copiedVentilation: (typeof import('../src/copies.js'))['copiedVentilation'];
  executer: (typeof import('../bin/commandes.js'))['executer'];
}

type Ajout = 'tout' | 'une partie' | 'rien';

export async function version(ajout: Ajout, { numero = FORMAT_VERSION + { rien: 0, 'une partie': 1, tout: 2 }[ajout], min = FORMAT_VERSION }: { numero?: number; min?: number } = {}): Promise<Version> {
  vi.resetModules();
  vi.doMock('../src/schema.js', async (original) => ({ ...(await original<typeof import('../src/schema.js')>()), FORMAT_VERSION: numero, FORMAT_MIN: min }));
  try {
    const schema = await import('../src/schema.js');
    const formes = await import('../src/formes.js');
    if (ajout !== 'rien') ajouter(schema, formes, ajout === 'tout');
    const coeur = await import('../src/index.js');
    const { relie } = await import('./jeu-d-essai.js');
    const { executer } = await import('../bin/commandes.js');
    const { exportRequest } = await import('../src/sync.js');
    const { copiedVentilation } = await import('../src/copies.js');
    return { coeur, relie, executer, exportRequest, copiedVentilation };
  } finally {
    vi.doUnmock('../src/schema.js');
    vi.resetModules();
  }
}

/** Ce que D100 réserve : la récente le connaît tout, l'intermédiaire n'en connaît que les personnes et ce qui les désigne. */
function ajouter(schema: typeof import('../src/schema.js'), formes: typeof import('../src/formes.js'), tout: boolean): void {
  const T = schema.TABLES as Record<string, TableDef>;
  const id: ColumnDef = { prop: 'id', col: 'id', type: 'text', required: true };
  const suppression: ColumnDef = { prop: 'deletedAt', col: 'deleted_at', type: 'text', form: 'instant' };
  const personne: ColumnDef = { prop: 'personId', col: 'person_id', type: 'text', ref: 'persons' };
  const valeur = (test: (v: unknown) => boolean, attendu: string, ref?: string): Description => ({ genre: 'valeur', test, attendu, ...(ref ? { ref } : {}) });
  const cles = schema.LEDGER_KEYS as unknown as string[];
  const colonne = (cle: string, ...c: ColumnDef[]) => T[cle]!.columns.splice(-1, 0, ...c);

  T['persons'] = { name: 'persons', columns: [id, { prop: 'name', col: 'name', type: 'text', required: true }, suppression] };
  cles.push('persons');
  colonne('accounts', personne);
  colonne('subOperations', personne);
  if (!tout) return;

  colonne('accounts', { prop: 'offBank', col: 'off_bank', type: 'boolean' }, { prop: 'linkedDatasetId', col: 'linked_dataset_id', type: 'text' }, { prop: 'linkedPersonId', col: 'linked_person_id', type: 'text' });
  colonne('tirelires', personne);
  const texte = (v: unknown) => typeof v === 'string' && v !== '';
  const poids: Description = {
    genre: 'liste',
    de: { genre: 'objet', champs: { personId: { desc: valeur(texte, 'une personne', 'persons'), requis: true }, weight: { desc: valeur((v) => typeof v === 'number', 'un poids'), requis: true } } },
  };
  T['splits'] = {
    name: 'splits',
    columns: [id, { prop: 'parts', col: 'parts', type: 'json', required: true, shape: poids }, { prop: 'tirelireId', col: 'tirelire_id', type: 'text', ref: 'tirelires' }, { prop: 'activeFrom', col: 'active_from', type: 'text', form: 'date' }, suppression],
  };
  cles.push('splits');
  const action = (formes.ACTION as { champs: Record<string, Champ> }).champs;
  const deLaPersonne: Champ = { desc: valeur(texte, 'une personne', 'persons') };
  action['personId'] = deLaPersonne;
  ((action['allocation']!.desc as { de: { champs: Record<string, Champ> } }).de.champs as Record<string, Champ>)['personId'] = deLaPersonne;
  (formes.REGLAGES as Record<string, Description>)['datasetName'] = valeur(texte, 'un nom');
}
