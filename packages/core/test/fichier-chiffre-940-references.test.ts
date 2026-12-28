/** Tests du codeur de #940 : les références chiffrées des formats publiés (point 19) : ce que leur vérification sait dire. Tout est inventé (D84). */
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';
import * as commandes from '../bin/commandes.js';
import * as formes from '../src/formes.js';
import * as coeur from '../src/index.js';
import * as schema from '../src/schema.js';
import { recevoirLePaquet } from './formats-publies/paquet.js';
import { fichierDe, jsonDe, relireLesFichiersChiffres, surLeDisque, type ClesDeReference, type Code, type Lecteur } from './formats-publies/verifier.js';

const ICI: Code = { coeur, schema, formes, executer: commandes.executer, recevoirLePaquet };
let sqlJs: SqlJsStatic;
beforeAll(async () => void (sqlJs = await initSqlJs()));
const avec = (changes: Record<string, Uint8Array | undefined>): Lecteur => (nom) => (nom in changes ? changes[nom] : surLeDisque(nom));
const octets = (t: string) => new TextEncoder().encode(t);

describe('[niveau 4] #940 · les références chiffrées', () => {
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
});
