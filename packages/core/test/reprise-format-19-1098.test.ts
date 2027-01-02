// Tests du codeur de #1098, point 9 : la reprise du format 19, qu'aucune version n'a publié. Projet inventé (D84).
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { openFormerDeposits } from '../src/avant-groupe.js';
import { openSigned, sealFormer } from '../src/enveloppe.js';
import * as formes from '../src/formes.js';
import * as coeur from '../src/index.js';
import { LedgerStore } from '../src/index.js';
import * as schema from '../src/schema.js';
import { lecteur, recevoirLePaquet } from './formats-publies/paquet.js';
import { PUBLIES } from './formats-publies/publies.js';
import { fichierDe, lignesDe, relire, surLeDisque } from './formats-publies/verifier.js';

const SQL = await initSqlJs();
const reference = fichierDe(SQL, 19);
const texte = (nom: string) => new TextDecoder().decode(surLeDisque(`fichier-19/${nom}`));
/** Les lignes d'un fichier, sans les colonnes que le format 20 ajoute, vides partout. */
const lignes = (octets: Uint8Array, sans?: boolean) =>
  Object.fromEntries(Object.entries(lignesDe(SQL, octets, sans)).map(([t, ls]) => [t, Object.fromEntries(Object.entries(ls).map(([id, l]) => {
    const { suggested_tags: tags = null, check_number: cheque = null, ...r } = l as Record<string, unknown>;
    expect([tags, cheque], id).toEqual([null, null]);
    return [id, r];
  }))]));

describe('#1098 · 9. la reprise du format 19', () => {
  it('[niveau 4] le fichier : les lignes, les chiffres et l’identité du jeu de la référence', async () => {
    const publies = { ...PUBLIES, versions: [...PUBLIES.versions, { nom: 'main', fichier: 19 }] };
    expect(await relire({ coeur, schema, formes, executer, recevoirLePaquet }, SQL, { publies })).toEqual([]);
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: reference, verifier: true });
    expect([s.convertedFrom?.format, s.takeover, s.formatMin]).toEqual([19, undefined, schema.FORMAT_VERSION]);
    expect(lignes(s.export())).toEqual(lignes(reference));
    expect(s.load().automations.some((a) => a.action.userLabel !== undefined)).toBe(true);
    expect((await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true })).convertedFrom).toBeUndefined();
  }, 60_000);

  it.each([
    ['une colonne d’étiquettes', `UPDATE import_profiles SET columns = json_set(columns, '$.tags', 'Labels') WHERE id = 'p-linxo'`, /tags/],
    ['un compte ignoré', `UPDATE import_profiles SET account_map = '{"X":""}' WHERE id = 'p-linxo'`, /account_map/],
    ['une opération étiquetée', `ALTER TABLE operations ADD COLUMN suggested_tags TEXT; UPDATE operations SET suggested_tags = '["A"]'`, /suggested_tags/],
  ])('[niveau 4] un fichier au format 19 qui porte %s ne respecte pas son format : refusé en le nommant', async (_dit, sql, nomme) => {
    const db = new SQL.Database(reference);
    db.run(sql);
    const octets = db.export();
    db.close();
    await expect(LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true })).rejects.toThrow(nomme);
  });

  it('[niveau 4] le paquet : lu entier à la reprise d’un jeu d’avant le groupe ; dans un groupe, l’appareil resté au 19 est nommé, et rien ne s’écrit (D100)', async () => {
    const cle = texte('cle.txt').trim();
    const jeu = String((lignesDe(SQL, reference)['meta']!['dataset_id'] as Record<string, unknown>)['value']);
    const { message } = await openSigned(cle, JSON.parse(texte('paquet.json')));
    const { appareils: _, ...etat } = JSON.parse(message) as Record<string, unknown>;
    const vierge = lecteur(await LedgerStore.create({ sqlJs: SQL }), jeu, cle);
    const recu = (await openFormerDeposits(vierge, [{ id: 1, envelope: await sealFormer(cle, etat) }]))({ room: 'https://relais.exemple.invalid/r/essai', latest: 1, generation: 'essai' });
    expect(recu).toMatchObject({ skipped: 0, tooRecent: false });
    expect(lignes(vierge.export(), true)).toEqual(lignes(reference, true));
    const membre = await LedgerStore.create({ sqlJs: SQL });
    await expect(recevoirLePaquet(membre, jeu, cle, texte('paquet.json'))).rejects.toMatchObject({ reason: 'ancien', message: expect.stringMatching(/mettez à jour/) });
    expect(membre.isBlank()).toBe(true);
  }, 60_000);

  it('[niveau 4] la ligne de commande le nomme, et le convertit dans un autre fichier', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'reprise-19-'));
    writeFileSync(join(cwd, 'avant.sqlite'), reference);
    const jouer = async (...args: string[]) => {
      let dit = '';
      const code = await executer(args, { cwd, sortie: (t) => void (dit += t), erreur: (t) => void (dit += t) });
      return { code, dit };
    };
    expect(await jouer('verifier-fichier', 'avant.sqlite')).toMatchObject({ code: 0, dit: expect.stringContaining('Il est au format 19, celui de Tirelire v0.7 en développement') });
    const { proposal, converted } = JSON.parse((await jouer('remplacer-donnees', 'neuf.sqlite', '--par-fichier', 'avant.sqlite')).dit) as { proposal: string; converted: object };
    expect(converted).toMatchObject({ from: 19 });
    expect((await jouer('remplacer-donnees', 'neuf.sqlite', '--par-fichier', 'avant.sqlite', '--valider', proposal)).code).toBe(0);
    expect(lignes(new Uint8Array(readFileSync(join(cwd, 'neuf.sqlite'))))).toEqual(lignes(reference));
  });
});
