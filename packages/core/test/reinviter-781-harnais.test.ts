// Harnais d'audit de #781, hors registre : la ligne de commande dit la même phrase que l'écran, dans les mêmes cas, avant
// de prendre une autre clé (points 4 et 7 ; I12). L'écran : `apps/web/test/reinviter-781-ecran-harnais.test.ts`.
/** Tests du codeur retenus, complétés. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { changeDatasetKey, createInvitation, KEY_REPLACEMENT_WARNING, LedgerStore, readInvitation, joinWithInvitation } from '@tirelire/core';
import { executer } from '../bin/commandes.js';

let dossier: string;
beforeAll(() => void (dossier = mkdtempSync(join(tmpdir(), 'tirelire-781-'))));
afterAll(() => rmSync(dossier, { recursive: true, force: true }));

async function rejoindre(fichier: string, invitation: string, proposal?: string) {
  writeFileSync(join(dossier, 'invitation.txt'), invitation);
  let sortie = '';
  const args = ['rejoindre', join(dossier, fichier), '--invitation', 'invitation.txt', ...(proposal ? ['--valider', proposal] : [])];
  const code = await executer(args, { cwd: dossier, sortie: (t: string) => (sortie += t), erreur: () => {} } as never);
  expect(code).toBe(0);
  return JSON.parse(sortie) as { text: string; proposal?: string };
}
/** Propose, puis valide : les deux textes. */
async function jusquAuBout(fichier: string, invitation: string) {
  const propose = await rejoindre(fichier, invitation);
  return [propose.text, (await rejoindre(fichier, invitation, propose.proposal)).text];
}

describe('[niveau 2] #781 · rejoindre par la ligne de commande', () => {
  it('la phrase se lit à la proposition et à la validation d’une autre clé, et là seulement', async () => {
    const a = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'codeur-781' });
    a.upsert('categories', { id: 'un', name: 'Un', nature: 'expense' });
    const premiere = createInvitation(a);
    const redit = expect.stringContaining(KEY_REPLACEMENT_WARNING);
    // Le fichier n'existe pas encore : il rejoint, sans rien à remplacer.
    for (const text of await jusquAuBout('b.sqlite', premiere)) expect(text).not.toEqual(redit);
    changeDatasetKey(a);
    const seconde = createInvitation(a);
    expect(await jusquAuBout('b.sqlite', seconde)).toEqual([redit, redit]);
    expect((await rejoindre('b.sqlite', seconde)).text).not.toEqual(redit);
    // Le fichier tient ce jeu sans en avoir la clé : rien à remplacer.
    writeFileSync(join(dossier, 'c.sqlite'), a.export());
    for (const text of await jusquAuBout('c.sqlite', seconde)) expect(text).not.toEqual(redit);
    a.close();
  });

  it('rien ne s’ajoute quand la clé qu’avait l’instance est sue remplacée', async () => {
    const sqlJs = await initSqlJs();
    const a = await LedgerStore.create({ sqlJs, siteId: 'a' });
    const b = await LedgerStore.create({ sqlJs, siteId: 'b' });
    joinWithInvitation(b, readInvitation(createInvitation(a)));
    const { noteKeyReplaced, datasetKey } = await import('../src/enveloppe.js');
    noteKeyReplaced(b, datasetKey(b)!);
    changeDatasetKey(a);
    const { replacesKey } = await import('@tirelire/core');
    expect(replacesKey(b, readInvitation(createInvitation(a)))).toBe(false);
    a.close();
    b.close();
  });
});
