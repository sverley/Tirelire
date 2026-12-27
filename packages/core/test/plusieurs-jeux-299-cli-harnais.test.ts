/** Harnais d'audit de #299 au cœur, hors registre. Un fichier par jeu de données (#299, point 19) : `rejoindre` sur un nouveau chemin, et ce qu'un fichier est pour un autre. Données inventées (D84). */
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  approveEntry, beginGroup, datasetEffect, entryReplyText, entryRequestText, fileEffect, hasDatasetKey, LedgerStore, readEntryReply, readEntryRequest, relayAddress, relayRoom, setRelayAddress,
} from '../src/index';
import { nouvelleInvitation } from '../src/entree';
import { cheminInstance, executer } from '../bin/commandes';

let dossier: string;
beforeEach(async () => void (dossier = await mkdtemp(join(tmpdir(), 'tirelire-299-'))));
afterEach(() => rm(dossier, { recursive: true, force: true }));

async function lancer(...args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd: dossier, sortie: (t) => void (sortie += t), erreur: (t) => void (erreur += t) });
  return { code, erreur, rendu: code === 0 ? (JSON.parse(sortie) as Record<string, unknown>) : undefined };
}
async function inviter() {
  const a = await LedgerStore.create();
  a.upsert('categories', { id: 'x', name: 'X', nature: 'expense' });
  setRelayAddress(a, 'https://relais.exemple.invalid');
  beginGroup(a, { name: 'Téléphone' });
  await writeFile(join(dossier, 'invitation.txt'), nouvelleInvitation(a, { kind: 'appareil', relay: 'https://relais.exemple.invalid' }));
  return a;
}

describe('[niveau 2] #299 · un jeu, un fichier', () => {
  it('19 · rejoindre sur un chemin sans fichier : rien avant la validation, puis un jeu vierge, qui demande à entrer, et prend à l’accord l’identité, la clé et le relais', async () => {
    const a = await inviter();
    const args = ['rejoindre', 'vacances.sqlite', '--invitation', 'invitation.txt'];
    const p = await lancer(...args);
    expect([p.code, p.rendu?.['relay'], await readdir(dossier)]).toEqual([0, 'https://relais.exemple.invalid', ['invitation.txt']]);
    expect((await lancer(...args, '--valider', String(p.rendu!['proposal']))).code).toBe(0);
    const chemin = join(dossier, 'vacances.sqlite');
    const { instance } = JSON.parse(await readFile(cheminInstance(chemin), 'utf8')) as { instance: { siteId: string } };
    const b = await LedgerStore.create({ bytes: new Uint8Array(await readFile(chemin)), instance });
    expect([b.isBlank(), b.datasetId === a.datasetId, hasDatasetKey(b), relayAddress(b)]).toEqual([true, false, false, undefined]);
    approveEntry(a, (await readEntryRequest(a, await entryRequestText(b))).asking!);
    expect(await readEntryReply(b, (await entryReplyText(a))!.text)).toMatchObject({ accepted: true, effect: 'join' });
    expect([b.isBlank(), b.datasetId, relayRoom(b), relayAddress(b)]).toEqual([true, a.datasetId, relayRoom(a), 'https://relais.exemple.invalid']);
  });

  it('19 · le fichier d’un autre jeu refuse, code 1, et dit d’en donner un autre ; le clone et un dossier absent, code 2', async () => {
    await inviter();
    await lancer('remplacer-donnees', 'foyer.sqlite', '--par-exemple').then(async (p) => lancer('remplacer-donnees', 'foyer.sqlite', '--par-exemple', '--valider', String(p.rendu!['proposal'])));
    const avant = await readFile(join(dossier, 'foyer.sqlite'));
    const r = await lancer('rejoindre', 'foyer.sqlite', '--invitation', 'invitation.txt');
    expect([r.code, r.erreur]).toEqual([1, expect.stringMatching(/un autre jeu.*un chemin où il n’y a pas encore de fichier/)]);
    expect(await readFile(join(dossier, 'foyer.sqlite'))).toEqual(avant);
    expect((await lancer('rejoindre', resolve(__dirname, 'jamais.sqlite'), '--invitation', 'invitation.txt')).code).toBe(2);
    expect((await lancer('rejoindre', 'absent/x.sqlite', '--invitation', 'invitation.txt')).code).toBe(2);
  });

  it('13, 14, 16 · même jeu, autre jeu, vierge : la décision est au cœur', async () => {
    const [a, b, vierge] = [await inviter(), await LedgerStore.create(), await LedgerStore.create()];
    b.setSetting('periodStartDay', 5);
    const copie = await LedgerStore.create({ bytes: a.export(), verifier: true });
    expect([fileEffect(a, copie), fileEffect(b, copie), fileEffect(vierge, copie)]).toEqual(['same', 'other', 'blank']);
    const jeu = a.datasetId;
    expect([datasetEffect(a, jeu, []), datasetEffect(b, jeu), datasetEffect(b, jeu, []), datasetEffect(vierge, jeu, []), datasetEffect(vierge, jeu, [jeu])]).toEqual(['key', 'refused', 'beside', 'join', 'other']);
  });
});
