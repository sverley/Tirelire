// Harnais d'audit de #742, hors registre : la ligne de commande (point 8). Test du codeur retenu ; dans un groupe depuis #925.
/** `changer-cle`, sur un fichier d'essai (D84). */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { cheminInstance, executer } from '../bin/commandes.js';
import { LedgerStore, relayRoom } from '../src/index.js';
import { CLE, relierLeFichier } from './jeu-d-essai.js';

const sqlJs = await initSqlJs();
async function dossier() {
  const cwd = mkdtempSync(join(tmpdir(), 'changer-cle-'));
  const s = await LedgerStore.create({ sqlJs, siteId: 'a' });
  s.setSetting('periodStartDay', 5);
  const fichier = join(cwd, 'budget.sqlite');
  writeFileSync(fichier, s.export());
  const jouer = async (...args: string[]) => {
    let texte = '';
    const code = await executer(args, { cwd, sortie: (t) => (texte += t), erreur: (t) => (texte += t) });
    return { code, texte, json: () => JSON.parse(texte) as Record<string, any> };
  };
  return { cwd, fichier, jouer, instance: () => readFileSync(cheminInstance(fichier), 'utf8') };
}
const cle = (instance: string) => (JSON.parse(instance) as { instance: { local: Record<string, string> } }).instance.local['dataset_key']!;

describe('[niveau 1] I12 · #742 · 8. changer-cle', () => {
  it('[niveau 0] sans groupe, refuse ; propose sans rien écrire ; validée, écrit l’instance, jamais le fichier, et ne montre aucune clé', async () => {
    const { cwd, fichier, jouer, instance } = await dossier();
    expect(await jouer('changer-cle', fichier)).toMatchObject({ code: 1, texte: expect.stringMatching(/pas encore de groupe.*Aucune clé n’est à changer, et rien n’a été écrit/) });
    await relierLeFichier(fichier);
    const [octets, avant, noms] = [readFileSync(fichier), instance(), readdirSync(cwd)];
    const p = await jouer('changer-cle', fichier);
    expect(p.code, p.texte).toBe(0);
    expect(p.json()).toMatchObject({ written: false, changes: [], cuts: [], text: expect.stringMatching(/sans radier personne.*aucune invitation, aucune approbation/) });
    expect(instance()).toBe(avant);
    const e = await jouer('changer-cle', fichier, '--valider', p.json()['proposal']);
    expect(e.code, e.texte).toBe(0);
    const nouvelle = cle(instance());
    expect(nouvelle).not.toBe(CLE);
    expect(readFileSync(fichier).equals(octets)).toBe(true);
    // Aucune clé montrée, et aucune invitation écrite.
    for (const c of [CLE, nouvelle, 'rejoindre=']) expect(p.texte + e.texte).not.toContain(c);
    expect(readdirSync(cwd)).toEqual(noms);
    expect((await jouer('changer-cle', fichier, '--valider', p.json()['proposal'])).code).toBe(1);
  });

  it('avec une adresse de relais, dit que la prochaine synchronisation prévient les autres (#562), et ce qui reste à couper ; ni salon ni option d’avant', async () => {
    const { fichier, jouer, instance } = await dossier();
    await relierLeFichier(fichier);
    const i = JSON.parse(instance()) as { instance: { local: Record<string, string> } };
    i.instance.local['relay_address'] = 'https://relais.exemple.invalid';
    i.instance.local['relay_room'] = `https://relais.exemple.invalid/r/${relayRoom({ getLocal: (c: string) => i.instance.local[c] } as unknown as LedgerStore)}`;
    writeFileSync(cheminInstance(fichier), JSON.stringify(i));
    const p = await jouer('changer-cle', fichier);
    expect(p.json()).toMatchObject({ cuts: [{ relay: 'https://relais.exemple.invalid', removed: [] }], next: expect.stringMatching(/Rien n’est encore parti : la prochaine synchronisation prévient les autres/) });
    expect((await jouer('changer-cle', fichier, '--sortie', 'x.txt')).code).toBe(2);
  });
});
