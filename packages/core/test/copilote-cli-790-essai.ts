/**
 * Ce dont se servent les deux harnais de #790 : une ligne de commande dans un dossier à elle, et un service d'essai sur la
 * machine. Une clé et des données inventées (D84). Aucune sortie, d'erreur comprise, n'y passe sans qu'on y cherche la
 * clé (point 13).
 */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { COMMANDES, cheminInstance, executer, type Commande } from '../bin/commandes.js';
import { exampleLedger, LedgerStore } from '../src/index.js';
import { ServiceDEssai } from './service-d-essai.js';

export const sqlJs = await initSqlJs();
export const CLE = 'sk-inventee/790+"abc"';
export const RACINE = resolve(import.meta.dirname, '../../..');

export let service: ServiceDEssai;
/** Un service neuf pour chaque test du fichier qui l'appelle. */
export function serviceNeuf() {
  beforeEach(async () => void (service = await new ServiceDEssai().demarrer()));
  afterEach(async () => {
    vi.useRealTimers();
    await service.arreter();
  });
}

/** Une ligne de commande dans un dossier à elle, avec un export de l'application. */
export async function terminal(table: readonly Commande[] = COMMANDES) {
  const cwd = mkdtempSync(join(tmpdir(), 'copilote-790-'));
  const fichier = join(cwd, 'budget.sqlite');
  const app = await LedgerStore.create({ sqlJs });
  for (const a of exampleLedger().accounts) app.upsert('accounts', a);
  writeFileSync(fichier, app.export());
  app.close();
  const jouer = async (nom: string, ...args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([nom, 'budget.sqlite', ...args], { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) }, table);
    for (const forme of [CLE, JSON.stringify(CLE).slice(1, -1), 'sk-inventee']) expect(sortie + erreur, nom).not.toContain(forme);
    return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
  };
  const cle = (texte = CLE) => (writeFileSync(join(cwd, 'cle.txt'), texte), ['--fichier-cle', 'cle.txt']);
  const instance = () => JSON.parse(readFileSync(cheminInstance(fichier), 'utf8')).instance as { siteId: string; local: Record<string, string> };
  return {
    cwd, fichier, jouer, cle, instance,
    copilote: async () => (await jouer('copilote')).json()['copilot'] as Record<string, any> | null,
    reglage: () => JSON.parse(instance().local['copilote'] ?? 'null') as Record<string, string> | null,
    proposer: async () => (await jouer('essayer-copilote')).json(),
    essayer: async () => jouer('essayer-copilote', '--valider', (await jouer('essayer-copilote')).json()['proposal'] as string),
    contenu: () => Object.fromEntries(readdirSync(cwd).sort().map((f) => [f, readFileSync(join(cwd, f)).toString('base64')])),
  };
}
export type Terminal = Awaited<ReturnType<typeof terminal>>;
/** Renseigné avec le service d'essai, un modèle et la clé. */
export async function renseigne(table?: readonly Commande[]) {
  const t = await terminal(table);
  const r = await t.jouer('renseigner-copilote', '--adresse', service.adresse, '--modele', 'm1', ...t.cle());
  expect(r.code, r.erreur).toBe(0);
  return t;
}
