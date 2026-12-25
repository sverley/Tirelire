// Harnais d'audit de #742, hors registre : la ligne de commande (point 8). Test du codeur retenu.
/** `changer-cle`, sur un fichier d'essai (D84). */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { cheminInstance, executer } from '../bin/commandes.js';
import { LedgerStore, readInvitation } from '../src/index.js';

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
const cle = (chemin: string) => readInvitation(readFileSync(chemin, 'utf8')).key;

describe('[niveau 1] I12 · #742 · 8. changer-cle', () => {
  it('[niveau 0] sans clé, refuse ; propose sans rien écrire ; validée, écrit l’invitation et l’instance, jamais le fichier, et ne montre aucune clé', async () => {
    const { cwd, fichier, jouer, instance } = await dossier();
    expect(await jouer('changer-cle', fichier)).toMatchObject({ code: 1, texte: expect.stringMatching(/pas de clé/) });
    const invitation = `${fichier}.invitation.txt`;
    await jouer('inviter', fichier);
    const ancienne = cle(invitation);
    const [octets, avant] = [readFileSync(fichier), instance()];
    const sortie = join(cwd, 'nouvelle.txt');
    const p = await jouer('changer-cle', fichier, '--sortie', sortie);
    expect(p.code, p.texte).toBe(0);
    expect(p.json()).toMatchObject({ written: false, changes: [], invitation: sortie, text: expect.stringMatching(/ne se synchroniseront plus/) });
    expect(p.json()).not.toHaveProperty('notice');
    expect([existsSync(sortie), instance()]).toEqual([false, avant]);
    const e = await jouer('changer-cle', fichier, '--sortie', sortie, '--valider', p.json()['proposal']);
    expect(e.code, e.texte).toBe(0);
    const nouvelle = cle(sortie);
    expect(nouvelle).not.toBe(ancienne);
    expect(JSON.parse(instance()).instance.local.dataset_key).toBe(nouvelle);
    expect(readFileSync(fichier).equals(octets)).toBe(true);
    for (const c of [ancienne, nouvelle]) expect(p.texte + e.texte).not.toContain(c);
    // Ni l'invitation, qui porte la clé sous un autre codage.
    for (const t of [p.texte, e.texte]) expect(t).not.toContain('rejoindre=');
    expect((await jouer('changer-cle', fichier, '--sortie', sortie, '--valider', p.json()['proposal'])).code).toBe(1);
    await jouer('inviter', fichier);
    expect(cle(invitation)).toBe(nouvelle);
  });

  it('avec une adresse de relais, dit que synchroniser prévient les autres, à réinviter (#562) ; hors du dépôt et du fichier ; une invitation qui ne s’écrit pas se dit', async () => {
    const { cwd, fichier, jouer, instance } = await dossier();
    await jouer('inviter', fichier);
    const i = JSON.parse(instance());
    i.instance.local.relay_address = 'https://relais.exemple.invalid';
    writeFileSync(cheminInstance(fichier), JSON.stringify(i));
    const p = await jouer('changer-cle', fichier);
    expect(p.json()).toMatchObject({ relay: 'https://relais.exemple.invalid', notice: expect.stringMatching(/C’est la commande synchroniser, à lancer ensuite, qui prévient les autres appareils.*Réinvitez/) });
    for (const mauvais of [fichier, cheminInstance(fichier), join(import.meta.dirname, 'x.txt')]) expect((await jouer('changer-cle', fichier, '--sortie', mauvais)).code).toBe(2);
    const absent = join(cwd, 'un-dossier');
    mkdirSync(absent);
    const q = await jouer('changer-cle', fichier, '--sortie', absent);
    const e = await jouer('changer-cle', fichier, '--sortie', absent, '--valider', q.json()['proposal']);
    expect(e).toMatchObject({ code: 2, texte: expect.stringMatching(/La clé est changée, mais.*inviter/s) });
  });
});
