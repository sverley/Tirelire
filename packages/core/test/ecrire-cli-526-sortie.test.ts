/**
 * Tests du codeur, #526, second tour : faire un paquet ne s'écrit jamais sur le fichier, ni sur ce
 * qui décrit l'instance à côté (point 8, « Elle n'écrit rien dans le fichier SQLite »), désigné
 * autrement ; le cas direct est au harnais.
 */
import { mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LedgerStore, exampleLedger } from '../src/index.js';
import { cheminInstance, executer } from '../bin/commandes.js';
import { relie, relierLeFichier } from './jeu-d-essai.js';

const SQL = await initSqlJs();

async function jouer(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}

async function dossierAvecExport() {
  const app = await relie({ sqlJs: SQL });
  for (const a of exampleLedger().accounts) app.upsert('accounts', a);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-526-sortie-'));
  const fichier = join(dossier, 'budget.sqlite');
  writeFileSync(fichier, app.export());
  app.close();
  await relierLeFichier(fichier);
  return { dossier, fichier };
}

const contenu = (dossier: string) => Object.fromEntries(readdirSync(dossier).sort().map((f) => [f, readFileSync(join(dossier, f)).toString('base64')]));

describe('[niveau 4] #526 · 8. Le paquet ne s’écrit jamais sur le fichier', () => {
  it('[niveau 4] désigné autrement — chemin relatif, dossier par un lien —, il est refusé de même ; un autre chemin du dossier est accepté', async () => {
    const { dossier, fichier } = await dossierAvecExport();
    const lien = mkdtempSync(join(tmpdir(), 'tirelire-526-lien-'));
    symlinkSync(dossier, join(lien, 'd'));
    const avant = contenu(dossier);
    for (const cible of ['budget.sqlite', `./${basename(cheminInstance(fichier))}`, join(lien, 'd', 'budget.sqlite')]) {
      expect((await jouer(['faire-paquet', fichier, '--sortie', cible], dossier)).code).toBe(2);
      expect(contenu(dossier)).toEqual(avant);
    }
    const r = await jouer(['faire-paquet', fichier, '--sortie', 'paquet.json'], dossier);
    expect(r.code, r.erreur).toBe(0);
    expect(r.json()['bundle']).toBe(join(dossier, 'paquet.json'));
  });
});
