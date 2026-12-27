/** Tests du codeur de #940 : les références chiffrées des formats publiés (points 19 et 20). Tout est inventé (D84). */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';
import * as commandes from '../bin/commandes.js';
import * as formes from '../src/formes.js';
import * as coeur from '../src/index.js';
import * as schema from '../src/schema.js';
import { PUBLIES } from './formats-publies/publies.js';
import { FICHIERS, fichierDe, jsonDe, relireLesFichiersChiffres, surLeDisque, verifierLesReferences, type ClesDeReference, type Code, type Lecteur } from './formats-publies/verifier.js';

const ICI: Code = { coeur, schema, formes, executer: commandes.executer };
let sqlJs: SqlJsStatic;
beforeAll(async () => void (sqlJs = await initSqlJs()));
const avec = (changes: Record<string, Uint8Array | undefined>): Lecteur => (nom) => (nom in changes ? changes[nom] : surLeDisque(nom));
const octets = (t: string) => new TextEncoder().encode(t);

describe('[niveau 4] #940 · les références chiffrées', () => {
  it('19. le jeu et le budget s’ouvrent par chacune des trois serrures, avec les lignes et les chiffres des références en clair', async () => {
    expect(await relireLesFichiersChiffres(ICI, sqlJs)).toEqual([]);
  }, 60_000);

  it('19. une serrure qui n’ouvre plus se nomme, et un jeu ou un budget qui ne sont plus ceux des références aussi', async () => {
    const cles = jsonDe<ClesDeReference>(surLeDisque, 'enveloppe-1/cles.json');
    const mauvaises = octets(JSON.stringify({ ...cles, passkey: Buffer.alloc(32).toString('base64url') }));
    expect(await relireLesFichiersChiffres(ICI, sqlJs, { lecteur: avec({ 'enveloppe-1/cles.json': mauvaises }) })).toEqual(['jeu', 'budget'].map((f) => expect.stringContaining(`(enveloppe-1/${f}.tirelire) ne s’ouvre pas par la serrure « passkey »`)));
    const trois = [{ code: coeur.fileKeyFromSecret({ code: cles.code }) }, { passkey: coeur.fileKeyFromSecret({ passkey: new Uint8Array(Buffer.from(cles.passkey, 'base64url')) }) }, { jeu: cles.jeu }];
    const autre = {
      jeu: await coeur.sealFile(fichierDe(sqlJs, 17, (db) => void db.run("UPDATE operations SET amount = amount + 1 WHERE label = 'REMBOURSEMENT MUTUELLE'")), trois),
      budget: await coeur.sealFile(octets(JSON.stringify({ ...jsonDe<object>(surLeDisque, 'budget-11/budget.json'), needs: [] })), trois),
    };
    const dit = await relireLesFichiersChiffres(ICI, sqlJs, { lecteur: avec({ 'enveloppe-1/jeu.tirelire': octets(autre.jeu), 'enveloppe-1/budget.tirelire': octets(autre.budget) }) });
    for (const quoi of ['jeu.tirelire) · lignes · operations.', 'jeu.tirelire) · soldes · ', 'budget.tirelire) · budget · needs']) expect(dit.join('\n')).toContain(quoi);
  }, 60_000);

  it('19. la v0.5 et les précédentes n’ont publié aucune enveloppe ; publiée, sa référence ne change plus', async () => {
    expect(PUBLIES.versions.filter((v) => ['v0.0', 'v0.1', 'v0.2', 'v0.3', 'v0.4', 'v0.5'].includes(v.nom)).map((v) => v.enveloppe)).toEqual(Array.from({ length: 6 }, () => undefined));
    const verifier = (lecteur = surLeDisque, publies = PUBLIES) => verifierLesReferences(ICI, sqlJs, { publies, lecteur });
    expect(await verifier()).toEqual([]);
    // Rien ne l'a encore publiée : elle peut se réécrire, pas manquer.
    const reecrite = octets(`${new TextDecoder().decode(surLeDisque('enveloppe-1/jeu.tirelire'))} `);
    expect(await verifier(avec({ 'enveloppe-1/jeu.tirelire': reecrite }))).toEqual([]);
    expect(await verifier(avec({ 'enveloppe-1/jeu.tirelire': undefined }))).toEqual([expect.stringMatching(/enveloppe-1\/jeu\.tirelire manque : SEALED_FILE_VERSION/)]);
    const publies = { ...PUBLIES, versions: [...PUBLIES.versions, { nom: 'v0.6', fichier: 17, budget: 11, enveloppe: 1 }] };
    expect(await verifier(surLeDisque, publies)).toEqual(FICHIERS.enveloppe.map((f) => expect.stringContaining(`enveloppe-1/${f} n’a pas d’empreinte : la v0.6`)));
    const { createHash } = await import('node:crypto');
    const empreintes = { ...PUBLIES.empreintes, ...Object.fromEntries(FICHIERS.enveloppe.map((f) => [`enveloppe-1/${f}`, createHash('sha256').update(surLeDisque(`enveloppe-1/${f}`)!).digest('hex')])) };
    expect(await verifier(surLeDisque, { ...publies, empreintes })).toEqual([]);
    expect(await verifier(avec({ 'enveloppe-1/jeu.tirelire': reecrite }), { ...publies, empreintes })).toEqual([expect.stringContaining('enveloppe-1/jeu.tirelire a changé')]);
  }, 60_000);

  it('20. un fichier .tirelire ne se versionne pas, sauf les références inventées', () => {
    const ignore = (chemin: string) => spawnSync('git', ['check-ignore', '--no-index', '-q', chemin], { cwd: resolve(import.meta.dirname, '../../..') }).status === 0;
    expect(['budget.tirelire', 'packages/core/test/mon-jeu.tirelire', 'apps/web/x.tirelire'].map(ignore)).toEqual([true, true, true]);
    expect(ignore('packages/core/test/formats-publies/enveloppe-1/jeu.tirelire')).toBe(false);
  });
});
