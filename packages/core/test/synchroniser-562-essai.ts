/**
 * Ce que partagent les deux harnais d'audit de #562 au cœur : une application et une ligne de commande, deux relais
 * d'essai sur la machine (`relais-d-essai.ts`), des données inventées (D84). Aucune sortie, d'erreur comprise, n'y
 * passe sans qu'on y cherche chaque clé et chaque salon connus (point 14).
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { COMMANDES, cheminInstance, executer, type Commande } from '../bin/commandes.js';
import { createInvitation, LedgerStore, relayRoom, relaySync, setDeviceName, setRelayAddress, type RelayResult } from '../src/index.js';
import { datasetKey as datasetKeyDe, roomOfKey } from '../src/enveloppe.js';
import { RelaisDEssai } from './relais-d-essai.js';

export const sqlJs = await initSqlJs();
export const JOUR = 24 * 60 * 60 * 1000;

export let relais: RelaisDEssai;
export let relais2: RelaisDEssai;
/**
 * Deux relais neufs à chaque test du fichier qui l'appelle. Un appel, et non des crochets posés à la lecture de ce
 * module : sans isolement entre les fichiers (`--no-isolate`), il ne se lit qu'une fois, pour le premier (#864).
 */
export function relaisNeufs() {
  beforeEach(async () => {
    relais = await new RelaisDEssai().demarrer();
    relais2 = await new RelaisDEssai().demarrer();
  });
  afterEach(async () => {
    vi.useRealTimers();
    await relais.arreter();
    await relais2.arreter();
  });
}

export const ecrire = (s: LedgerStore, id: string, name = id) => s.upsert('categories', { id, name, nature: 'expense' });
export const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
export const contenu = (dossier: string) => Object.fromEntries(readdirSync(dossier).sort().map((f) => [f, readFileSync(join(dossier, f)).toString('base64')]));

/** Tout ce qui se rend, d'un test à l'autre : rien n'y porte un secret (point 14). */
const secrets = new Set<string>();
export const retenir = (s: LedgerStore) => {
  secrets.add(datasetKeyDe(s)!);
  secrets.add(relayRoom(s));
};

/** Une ligne de commande dans un dossier à elle. `table` : ses commandes ; un témoin rouge en donne une cassée. */
export function terminal(table: readonly Commande[] = COMMANDES) {
  const cwd = mkdtempSync(join(tmpdir(), 'synchroniser-562-'));
  const fichier = join(cwd, 'budget.sqlite');
  /** La clé que la ligne de commande tient, tirée par elle comprise, et son salon. */
  const retenirCelleDuFichier = () => {
    const cle = existsSync(cheminInstance(fichier)) ? (JSON.parse(readFileSync(cheminInstance(fichier), 'utf8')) as { instance: { local: Record<string, string> } }).instance.local['dataset_key'] : undefined;
    if (cle) secrets.add(cle).add(roomOfKey(cle));
  };
  const jouer = async (...args: string[]) => {
    retenirCelleDuFichier();
    let sortie = '';
    let erreur = '';
    const code = await executer(args, { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) }, table);
    retenirCelleDuFichier();
    for (const s of [...secrets, 'rejoindre=']) expect(sortie + erreur, args[0]).not.toContain(s);
    return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
  };
  /** Propose, puis valide. */
  const valider = async (...args: string[]) => {
    const p = await jouer(...args);
    expect(p.code, p.erreur).toBe(0);
    return jouer(...args, '--valider', p.json()['proposal'] as string);
  };
  const ouvrir = async () => {
    const brut = existsSync(cheminInstance(fichier)) ? (JSON.parse(readFileSync(cheminInstance(fichier), 'utf8')) as { instance: any }).instance : undefined;
    return LedgerStore.create({ sqlJs, bytes: new Uint8Array(readFileSync(fichier)), ...(brut ? { instance: brut } : {}) });
  };
  const rejoindre = async (invitation: string, ...plus: string[]) => {
    writeFileSync(join(cwd, 'i.txt'), invitation);
    return valider('rejoindre', 'budget.sqlite', '--invitation', 'i.txt', ...plus);
  };
  /** Écrit une ligne par la ligne de commande : un réglage. */
  const regler = async (coussin: number) => expect((await valider('regler', 'budget.sqlite', '--coussin', String(coussin))).code).toBe(0);
  return { cwd, fichier, jouer, valider, ouvrir, rejoindre, regler, instance: () => JSON.parse(readFileSync(cheminInstance(fichier), 'utf8')).instance as { siteId: string; local: Record<string, string> } };
}

/** Une instance de l'application, qui a un relais et y a tout déposé. */
export async function application(siteId = 'aaaaaaaaaaaa', adresse = relais.adresse) {
  const app = await LedgerStore.create({ sqlJs, siteId });
  setDeviceName(app, 'Téléphone');
  ecrire(app, 'un');
  createInvitation(app);
  setRelayAddress(app, adresse);
  retenir(app);
  await relaySync(app, { url: adresse }, 'Téléphone');
  return app;
}
export const sync = (s: LedgerStore, r = relais): Promise<RelayResult> => relaySync(s, { url: r.adresse }, 'Téléphone');

/** Une application et une ligne de commande reliées par le relais, au calme. */
export async function paire(table?: readonly Commande[]) {
  const app = await application();
  const t = terminal(table);
  expect((await t.rejoindre(createInvitation(app))).code).toBe(0);
  const r = await t.valider('synchroniser', 'budget.sqlite');
  expect(r.code, r.erreur).toBe(0);
  await sync(app);
  await t.valider('synchroniser', 'budget.sqlite');
  await sync(app);
  const s = await t.ouvrir();
  expect(lignes(s)).toEqual(lignes(app));
  s.close();
  relais.requetes = [];
  return { app, t };
}
export const memes = async (t: ReturnType<typeof terminal>, app: LedgerStore) => {
  const s = await t.ouvrir();
  expect(lignes(s)).toEqual(lignes(app));
  s.close();
};
