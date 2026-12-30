/** L'écran Automatismes de l'exemple et l'export de #1014, pour ses harnais sans navigateur. */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'vitest';
import { alive, automationsFileName, todayISO } from '@tirelire/core';
import { executer } from '../../../packages/core/bin/commandes';
import { app, attendre, cliquer, ecran, projet } from './ecran';

export const EXPORTER = 'Exporter les automatismes';
export const etat = () => JSON.stringify(projet());
export const dit = () => `Automatismes enregistrés sur cet appareil : ${automationsFileName(todayISO())}. Il n’est pas chiffré.`;
export async function lesAutomatismes(): Promise<void> {
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
  await ecran('Automatismes');
}
/** Le budget que cette commande rend du même fichier, écrit comme l'écran l'enregistre. */
export async function parLaCommande(commande = 'exporter-automatismes'): Promise<string> {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-1014-'));
  writeFileSync(join(dossier, 'jeu.sqlite'), app.store.export());
  let sortie = '';
  expect(await executer([commande, 'jeu.sqlite'], { cwd: dossier, sortie: (x) => (sortie += x), erreur: () => undefined })).toBe(0);
  return JSON.stringify(JSON.parse(sortie).budget, null, 2) + '\n';
}
