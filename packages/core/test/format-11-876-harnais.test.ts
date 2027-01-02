/**
 * Harnais d'audit de #876 (points 2 à 4), hors registre : les textes du cœur et de la ligne de commande, au mot près.
 * Les écrans sont dans `apps/web/test`, du même nom ; la reprise elle-même, dans les harnais de #818. Données inventées (D84).
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aide, executer } from '../bin/commandes.js';
import { FORMAT_VERSION, LedgerStore, takeoverTexts } from '../src/index.js';
import { fichierV04, sqlJs } from './version-precedente/projet.js';

const ONZE = 'au format 11, celui de Tirelire v0.4';
const V04 = fichierV04();
const auFormat = (n: number) => fichierV04((db) => void db.run(`UPDATE meta SET value = '${n}' WHERE key = 'format_version'`));
const refus = (bytes: Uint8Array, verifier: boolean) => LedgerStore.create({ sqlJs, bytes, verifier }).then(() => '', (e: Error) => e.message);

let dossier: string;
beforeEach(async () => {
  dossier = await mkdtemp(join(tmpdir(), 'format-876-'));
  await writeFile(join(dossier, 'v04.sqlite'), V04);
});
afterEach(() => rm(dossier, { recursive: true, force: true }));
async function lancer(...args: string[]) {
  const sortie: string[] = [];
  const erreur: string[] = [];
  await executer(args, { cwd: dossier, sortie: (t) => void sortie.push(t), erreur: (t) => void erreur.push(t) });
  return { texte: sortie.join('\n'), erreur: erreur.join('\n') };
}

describe('[niveau 3] #876 · les textes nomment le format par son numéro', () => {
  it('les refus : à reprendre, trop ancien, plus récent', async () => {
    expect(await refus(V04, false)).toBe(`Ces données sont ${ONZE} : elles se reprennent, sans rien perdre, avant de s’ouvrir. Rien n’a changé.`);
    expect(await refus(auFormat(10), true)).toBe(
      `Ce fichier, écrit par une version antérieure de Tirelire, est d’un format qui n’est plus lu : cette version ouvre le format ${FORMAT_VERSION}, le 19, celui de Tirelire v0.7 en développement, le 18, celui de Tirelire v0.7 en développement, le 17, celui de Tirelire v0.5 et v0.6, et le 11, celui de Tirelire v0.4.`,
    );
    const db = new sqlJs.Database((await LedgerStore.create({ sqlJs })).export());
    db.run(`UPDATE meta SET value = '${FORMAT_VERSION + 1}' WHERE key IN ('format_version', 'format_min')`);
    expect(await refus(db.export(), true)).toBe(`Ce fichier est d’un format plus récent que le ${FORMAT_VERSION}, celui de cette version de Tirelire : mettez l’application à jour.`);
  });

  it('la ligne de commande : vérification, lecture, écriture refusée, conversion', async () => {
    expect((await lancer('verifier-fichier', 'v04.sqlite')).texte).toContain(`v04.sqlite : s’ouvre. Il est ${ONZE} : l’ouverture le reprend, sans le modifier.`);
    expect((await lancer('soldes', 'v04.sqlite')).erreur).toContain(`v04.sqlite est ${ONZE} : il se lit repris au format ${FORMAT_VERSION}, et rien n’y est écrit.`);
    expect((await lancer('regler', 'v04.sqlite', '--jour', '12')).erreur).toContain(`v04.sqlite est ${ONZE} : cette version le lit, mais n’écrit ni dedans, ni à côté. Convertissez-le`);
    const { converted } = JSON.parse((await lancer('remplacer-donnees', 'neuf.sqlite', '--par-fichier', 'v04.sqlite')).texte);
    expect(converted.from).toBe(11);
    expect(converted.message).toContain(`v04.sqlite est ${ONZE} : ses données sont converties au format ${FORMAT_VERSION}, et lui ne change pas.`);
  });

  it('ce qui se dit après la reprise, d’un fichier et du navigateur', () => {
    const rien = { pairs: 0, others: false };
    expect(takeoverTexts({ ...rien, file: true })).toEqual([`Le fichier choisi est ${ONZE} : ses données sont reprises ici, sans rien perdre, et lui n’a pas changé.`]);
    expect(takeoverTexts({ ...rien, file: false })).toEqual([`Elles étaient ${ONZE} : elles sont reprises, sans rien perdre.`]);
  });

  it('l’aide', () => {
    const texte = aide();
    for (const dit of [`un fichier ${ONZE}, se convertit ainsi`, `un fichier ${ONZE}, se lit`, '<fichier au format 11>', 'le numéro du format d’où il vient, 11 (« from »)', `s’il est ${ONZE}`]) expect(texte).toContain(dit);
    expect(texte).not.toMatch(/version précédente de Tirelire|fichier de la v0\.4/);
  });
});
