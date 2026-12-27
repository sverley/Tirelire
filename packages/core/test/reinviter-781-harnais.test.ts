// Harnais d'audit de #781, hors registre : ce que la ligne de commande dit avant de rejoindre
// (points 4 et 7 ; I12) — plus aucune clé ne s'y remplace depuis #925. L'écran : `apps/web/test/reinviter-781-ecran-harnais.test.ts`.
/** Tests du codeur retenus, complétés. */
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { changeDatasetKey, createInvitation, inviteToGroup, KEY_REPLACEMENT_WARNING, LedgerStore, readInvitation, joinWithInvitation } from '@tirelire/core';
import { executer } from '../bin/commandes.js';

let dossier: string;
beforeAll(() => void (dossier = mkdtempSync(join(tmpdir(), 'tirelire-781-'))));
afterAll(() => rmSync(dossier, { recursive: true, force: true }));

describe('[niveau 2] #781 · rejoindre par la ligne de commande', () => {
  it('une invitation qui portait la clé se refuse, sans rien écrire ; celle d’aujourd’hui n’a pas de clé à remplacer, et ne le dit pas (#925)', async () => {
    const a = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'codeur-781' });
    a.upsert('categories', { id: 'un', name: 'Un', nature: 'expense' });
    const jouer = async (fichier: string, invitation: string) => {
      writeFileSync(join(dossier, 'invitation.txt'), invitation);
      let sortie = '';
      const code = await executer(['rejoindre', join(dossier, fichier), '--invitation', 'invitation.txt'], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (sortie += t) });
      return { code, sortie };
    };
    writeFileSync(join(dossier, 'c.sqlite'), a.export());
    for (const fichier of ['b.sqlite', 'c.sqlite']) {
      const refus = await jouer(fichier, createInvitation(a));
      expect(refus).toMatchObject({ code: 1, sortie: expect.stringMatching(/mettez à jour Tirelire sur l’appareil qui invite/) });
      expect(refus.sortie).not.toContain(KEY_REPLACEMENT_WARNING);
    }
    const invitation = inviteToGroup(a, { kind: 'appareil' });
    for (const fichier of ['b.sqlite', 'c.sqlite']) {
      const p = await jouer(fichier, invitation);
      expect(p.code, p.sortie).toBe(0);
      expect(p.sortie).not.toContain(KEY_REPLACEMENT_WARNING);
    }
    expect(readdirSync(dossier).sort()).toEqual(['c.sqlite', 'invitation.txt']);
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
