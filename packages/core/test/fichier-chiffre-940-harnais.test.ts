// Harnais d'audit de #940 : niveaux 0 et 1, cité en entier par le registre (I7, C8 et I12, docs/gardes.md).
// Tests du codeur retenus et complétés par l'auditeur ; hors registre, aux niveaux 2 et 3 : `fichier-chiffre-940-cas-harnais.test.ts`, à côté.
// Le nom de chaque test commence par le point du « Fait quand » qu'il tranche. Données, clés et codes inventés (D84).
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as commandes from '../bin/commandes.js';
import * as formes from '../src/formes.js';
import * as coeur from '../src/index.js';
import { datasetFileKeys, FORMAT_VERSION, LedgerStore, openSealedFile, readFileKind, sealFile, type FileKey } from '../src/index.js';
import * as schema from '../src/schema.js';
import {
  aadDe, AUTRE_JEU, autreCode, b64, change, chiffre as chiffrer, CLAIR, CODE, code, dechiffre, derive, enClair, EXEMPLAIRE, jeu, JEU, KID, lire, octets, passkey, PASSKEY, raison, SECRETS, TOUTES,
} from './fichier-chiffre-940-essai.js';
import { recevoirLePaquet } from './formats-publies/paquet.js';
import { fichierDe, jsonDe, relireLesFichiersChiffres, surLeDisque, type ClesDeReference, type Code, type Lecteur } from './formats-publies/verifier.js';
import { CLE, relierLeFichier } from './jeu-d-essai.js';
import { fichierV04 } from './version-precedente/projet.js';

const { COMMANDES, executer } = commandes;
const DATE = ['--date', '2026-03-20'];
let sqlJs: SqlJsStatic;
let dossier: string;
let cle: string;
let avant: Record<string, string>;
const p = (nom: string) => join(dossier, nom);
const contenu = async () => Object.fromEntries(await Promise.all((await readdir(dossier)).sort().map(async (n) => [n, (await readFile(p(n))).toString('base64')])));

async function lancer(...args: string[]) {
  const [sortie, erreur]: [string[], string[]] = [[], []];
  const code = await executer(args, { cwd: dossier, sortie: (t) => void sortie.push(t), erreur: (t) => void erreur.push(t) });
  return { code, sortie: sortie.join('\n'), erreur: erreur.join('\n') };
}
const json = async (...args: string[]) => {
  const r = await lancer(...args);
  expect([r.code, r.erreur]).toEqual([0, '']);
  return JSON.parse(r.sortie) as Record<string, unknown>;
};
const chiffrerDans = async (nom: string, clair: Uint8Array | string, cles?: FileKey[]) => writeFile(p(nom), await sealFile(typeof clair === 'string' ? new TextEncoder().encode(clair) : clair, cles ?? [code, { jeu: cle }]));

/** Un jeu inventé ; `travail.sqlite`, relié au même jeu et encore vierge ; et ce que l'application en aurait enregistré, chiffré. */
beforeAll(async () => {
  sqlJs = await initSqlJs();
  dossier = await mkdtemp(join(tmpdir(), 'chiffre-940-'));
  await writeFile(p('jeu.sqlite'), fichierDe(sqlJs, FORMAT_VERSION));
  const vierge = await LedgerStore.create({ sqlJs });
  await writeFile(p('travail.sqlite'), vierge.export());
  await relierLeFichier([p('jeu.sqlite'), p('travail.sqlite')], [], (await LedgerStore.create({ sqlJs, bytes: new Uint8Array(await readFile(p('jeu.sqlite'))) })).datasetId);
  cle = CLE;
  await writeFile(p('autre.sqlite'), await readFile(p('jeu.sqlite')));
  await json('inviter', 'autre.sqlite', '--sortie', 'autre.txt');
  await rm(p('autre.txt'));
  await writeFile(p('seul.sqlite'), await readFile(p('jeu.sqlite')));
  await writeFile(p('budget.json'), JSON.stringify((await json('budget', 'jeu.sqlite', ...DATE))['budget']));
  await chiffrerDans('jeu.tirelire', await readFile(p('jeu.sqlite')));
  await chiffrerDans('budget.tirelire', await readFile(p('budget.json')));
  avant = await contenu();
}, 60_000);
beforeEach(async () => {
  for (const n of await readdir(dossier)) await rm(p(n));
  for (const [n, o] of Object.entries(avant)) await writeFile(p(n), Buffer.from(o, 'base64'));
});
afterAll(() => rm(dossier, { recursive: true, force: true }));

/** Refusé, code 1 sauf dit, sans rien écrire nulle part, ni rien redire de la clé. */
async function refuse(attendu: RegExp, args: string[], code = 1) {
  const r = await lancer(...args);
  expect([args.join(' '), r.code, r.sortie]).toEqual([args.join(' '), code, '']);
  expect(r.erreur, args.join(' ')).toMatch(attendu);
  expect(r.erreur).not.toContain(cle);
  const apres = await contenu();
  for (const n of Object.keys(avant)) expect(apres[n], n).toBe(avant[n]);
  return r.erreur;
}
/** Ce qu'une proposition ou une écriture rend, sans ce qui nomme le fichier donné, l'instant ni l'instance. */
const compare = ({ proposal: _p, instance: _i, sealedSource: _s, ...r }: Record<string, unknown>) => JSON.parse(JSON.stringify(r).replaceAll('.tirelire', '.clair').replaceAll(/jeu\.sqlite|format11\.sqlite|budget\.json/g, (n) => `${n.split('.')[0]}.clair`).replaceAll(/"hlc":"[^"]*"|"\d{13}:[^"]*"/g, '"hlc":""')) as unknown;

async function reprendre(commande: string, option: string, source: string, ...plus: string[]) {
  await writeFile(p('travail.sqlite'), Buffer.from(avant['travail.sqlite']!, 'base64'));
  await writeFile(p('travail.sqlite.instance.json'), Buffer.from(avant['travail.sqlite.instance.json']!, 'base64'));
  const args = [commande, 'travail.sqlite', option, source, ...plus];
  const propose = await json(...args);
  expect((await contenu())['travail.sqlite']).toBe(avant['travail.sqlite']);
  const ecrit = await json(...args, '--valider', propose['proposal'] as string);
  const soldes = await json('soldes', 'travail.sqlite', ...DATE);
  return { propose, ecrit, soldes };
}


// ── Les corps qu'un témoin rouge casse ────────────────────────────────────────────────────────

/** Un fichier fermé avec ces clés ne porte que ses champs, une serrure par clé donnée, et rien d'autre ne s'y lit. */
function neLaisseRienLire(texte: string, cles: FileKey[]): void {
  const s = lire(texte);
  expect(Object.keys(s).sort()).toEqual(['blob', 'format', 'iv', 'serrures', 'v']);
  expect([s.format, s.v]).toEqual(['tirelire-fichier', 1]);
  expect(s.serrures.map((x) => x['par'])).toEqual(cles.map((k) => Object.keys(k)[0]));
  for (const x of s.serrures) {
    expect(Object.keys(x).sort()).toEqual(x['par'] === 'jeu' ? ['cle', 'iv', 'kid', 'par'] : ['cle', 'iv', 'par']);
    if (x['par'] === 'jeu') expect(x['kid']).toBe(KID);
  }
  for (const secret of [CLAIR, 'budget', CODE, CODE.replaceAll('-', ''), JEU, b64(PASSKEY), b64((code as { code: Uint8Array }).code), b64((passkey as { passkey: Uint8Array }).passkey)]) expect(texte).not.toContain(secret);
}

/** Un jeu repris du fichier chiffré, comme du même en clair, à la proposition, à l'écriture et à la lecture. */
async function reprisCommeEnClair(clair: string, scelle: string): Promise<Record<string, unknown>> {
  const enClair = await reprendre('remplacer-donnees', '--par-fichier', clair);
  const chiffre = await reprendre('remplacer-donnees', '--par-fichier', scelle);
  for (const etape of ['propose', 'ecrit', 'soldes'] as const) expect(compare(chiffre[etape])).toEqual(compare(enClair[etape]));
  expect(chiffre.ecrit['sealedSource']).toEqual({ message: expect.stringMatching(/\.tirelire était chiffré.*ne change pas.*travail\.sqlite, lui, est en clair/) });
  expect('sealedSource' in enClair.ecrit).toBe(false);
  return chiffre.ecrit;
}

const ICI: Code = { coeur, schema, formes, executer, recevoirLePaquet };
const avec = (changes: Record<string, Uint8Array | undefined>): Lecteur => (nom) => (nom in changes ? changes[nom] : surLeDisque(nom));

describe('[niveau 0] #940 · I7 · ce qu’un fichier fermé laisse lire, et ce que la ligne de commande ne redit pas', () => {
  it('1, 2 et 8. le texte ne porte que ses champs, une serrure par clé donnée, et rien d’autre ne s’y lit', async () => {
    for (const cles of [[code], [jeu], [code, jeu], [code, passkey, jeu], [code, autreCode()]]) neLaisseRienLire(await sealFile(octets(CLAIR), cles), cles);
  });

  it.fails('témoin rouge · un fichier fermé qui dit ce qu’il porte', async () => {
    neLaisseRienLire(JSON.stringify({ ...lire(await sealFile(octets(CLAIR), [code])), contenu: 'budget' }), [code]);
  });

  it('2. sans clé, ou avec ce qui n’en est pas une, rien n’est rendu', async () => {
    for (const cles of [[], [{ code: new Uint8Array(31) }], [code, { jeu: 'trop-court' }]] as FileKey[][]) await expect(sealFile(octets(CLAIR), cles)).rejects.toThrow(/Rien n’a été enregistré/);
  });

  it('3. deux fermetures des mêmes octets : aucun iv ni aucune clé ne se répète', async () => {
    const vus = [];
    for (let i = 0; i < 2; i++) {
      const s = lire(await sealFile(octets(CLAIR), Object.values(TOUTES)));
      vus.push(s.iv, s.blob, ...s.serrures.flatMap((x) => [x['iv'], x['cle']]));
      vus.push(b64(dechiffre((code as { code: Uint8Array }).code, aadDe('code'), s.serrures[0]!['iv'], s.serrures[0]!['cle'])));
    }
    expect(new Set(vus).size).toBe(vus.length);
  });

  it('15. un code de secours se refuse, code 2, sous toutes ses écritures, sans être redit', async () => {
    const nu = CODE.replaceAll('-', '');
    const groupes = CODE.split('-');
    const ecritures = [[CODE], [nu], [CODE.toLowerCase()], [groupes.join(' ')], groupes, groupes.map((g) => g.toLowerCase()), [groupes.join(' – ')], groupes.flatMap((g, i) => (i ? ['–', g] : [g])), [`--${CODE}`], [` ${nu}\u00a0`]];
    for (const e of ecritures)
      for (const args of [['soldes', 'jeu.sqlite', ...e], ['remplacer-donnees', 'travail.sqlite', '--par-fichier', 'jeu.tirelire', ...e], ['remplacer-donnees', 'travail.sqlite', '--par-fichier', 'jeu.tirelire', '--code', ...e], ['verifier-fichier', 'jeu.tirelire', `--code=${e.join(' ')}`], ['soldes', ...e], [...e], ['aide', ...e], ['soldes', 'jeu.sqlite', `code:${e.join(' ')}`]]) {
        const dit = await refuse(/code de secours ne sert pas ici : il reste dans l’application/, args, 2);
        for (const g of [CODE, nu, ...groupes]) expect(dit.toUpperCase()).not.toContain(g);
      }
    for (const option of [['--code'], ['--code', 'abc'], ['--code-de-secours', 'abc'], ['--CODE=abc']]) expect(await refuse(/reste dans l’application/, ['soldes', 'jeu.sqlite', ...option], 2)).not.toContain('abc');
    // Un code mal recopié, donné en trop, ne se redit pas non plus.
    expect(await refuse(/de trop/, ['soldes', 'jeu.sqlite', CODE.slice(1)], 2)).not.toContain(CODE.slice(1));
  });

  it('17. ce que portait un fichier chiffré ne paraît pas dans le refus qu’il reçoit', async () => {
    const abime = fichierDe(sqlJs, FORMAT_VERSION, (db) => void db.run("UPDATE accounts SET opening_date = 'secret-invente', name = 'Compte très secret' WHERE rowid = 1"));
    await writeFile(p('clair.sqlite'), abime);
    await chiffrerDans('refuse.tirelire', abime);
    await refuse(/secret-invente/, ['remplacer-donnees', 'travail.sqlite', '--par-fichier', 'clair.sqlite']);
    expect(await refuse(/refuse\.tirelire s’est ouvert, mais ce qu’il porte est refusé.*1 problème\)/, ['remplacer-donnees', 'travail.sqlite', '--par-fichier', 'refuse.tirelire'])).not.toMatch(/secret/);
    await chiffrerDans('vieux.tirelire', fichierDe(sqlJs, FORMAT_VERSION, (db) => void db.run("UPDATE meta SET value = '5' WHERE key LIKE 'format_%'")));
    await refuse(/vieux\.tirelire s’est ouvert.*version antérieure/, ['remplacer-donnees', 'travail.sqlite', '--par-fichier', 'vieux.tirelire']);
    const budget = JSON.parse(await readFile(p('budget.json'), 'utf8')) as Record<string, unknown>;
    await chiffrerDans('b.tirelire', JSON.stringify({ ...budget, secret_invente: 1 }));
    await chiffrerDans('v.tirelire', JSON.stringify({ ...budget, version: 987 }));
    await chiffrerDans('rien.tirelire', 'secret-inventé');
    expect(await refuse(/--budget : b\.tirelire s’est ouvert/, ['appliquer-budget', 'travail.sqlite', '--budget', 'b.tirelire'])).not.toMatch(/secret/);
    expect(await refuse(/--lecture : b\.tirelire s’est ouvert/, ['appliquer-budget', 'travail.sqlite', '--budget', 'budget.json', '--lecture', 'b.tirelire'])).not.toMatch(/secret/);
    expect(await refuse(/les versions 11 et 12/, ['appliquer-budget', 'travail.sqlite', '--budget', 'v.tirelire'])).not.toMatch(/987/);
    for (const args of [['appliquer-budget', 'travail.sqlite', '--budget'], ['remplacer-donnees', 'travail.sqlite', '--par-fichier']]) expect(await refuse(/s’est ouvert/, [...args, 'rien.tirelire'])).not.toMatch(/secret/);
  });
});

describe('[niveau 1] #940 · C8 · ce qui a été fermé se rouvre, et une enveloppe plus récente se refuse', () => {
  it('[niveau 0] 4. une seule clé rend les octets exacts, la bonne se trouve parmi d’autres', async () => {
    const store = await LedgerStore.create({});
    expect(datasetFileKeys(store)).toEqual([]);
    store.setLocal('dataset_key', JEU);
    expect(datasetFileKeys(store)).toEqual([jeu]);
    const base = store.export();
    store.close();
    const gros = randomBytes(300_000);
    for (const [clair, kind] of [[base, 'dataset'], [octets(CLAIR), 'budget'], [octets(`  ${CLAIR}\n`), 'budget'], [new Uint8Array(gros), 'other'], [new Uint8Array(), 'other']] as const) {
      const texte = await sealFile(clair, Object.values(TOUTES));
      expect(readFileKind(texte)).toEqual({ kind: 'sealed', openers: ['code', 'passkey', 'jeu'] });
      for (const cles of [[code], [passkey], [jeu], [autreCode(), { jeu: AUTRE_JEU }, code], [{ jeu: AUTRE_JEU }, jeu]]) {
        const ouvert = await openSealedFile(octets(texte), cles);
        expect(ouvert.kind).toBe(kind);
        expect(Buffer.from(ouvert.bytes).equals(clair)).toBe(true);
      }
    }
    // Un fichier fermé pour plusieurs jeux, ou plusieurs clés d'un même jeu.
    const deux = await sealFile(octets(CLAIR), [{ jeu: AUTRE_JEU }, jeu]);
    expect(await raison(deux, [jeu])).toBe('ouvert');
  });

  it('21. l’exemplaire figé s’ouvre par chaque serrure, par le cœur et par un programme écrit d’après le document seul', async () => {
    const s = lire(EXEMPLAIRE);
    expect(readFileSync(new URL('../../../docs/format-fichier-chiffre.md', import.meta.url), 'utf8')).toContain(EXEMPLAIRE);
    for (const [par, cle] of Object.entries(TOUTES)) {
      expect(enClair((await openSealedFile(EXEMPLAIRE, [cle])).bytes)).toBe(CLAIR);
      const serrure = s.serrures.find((x) => x['par'] === par)!;
      const cleDuFichier = dechiffre(derive(SECRETS[par as 'code'], `tirelire/fichier/${par}/v1`, 32), aadDe(par, serrure['kid'] as string), serrure['iv'], serrure['cle']);
      expect(inflateRawSync(dechiffre(cleDuFichier, 'tirelire-fichier\n1', s.iv, s.blob)).toString()).toBe(CLAIR);
    }
  });

  it('21. ce que ce programme ferme, le cœur l’ouvre', async () => {
    const cle = randomBytes(32);
    const serrures = (['code', 'passkey', 'jeu'] as const).map((par) => {
      const kid = par === 'jeu' ? b64(derive(SECRETS.jeu, 'tirelire/empreinte/v1', 16)) : undefined;
      const { iv, blob } = chiffrer(derive(SECRETS[par], `tirelire/fichier/${par}/v1`, 32), aadDe(par, kid), cle);
      return { par, iv, cle: blob, ...(kid ? { kid } : {}) };
    });
    const texte = JSON.stringify({ format: 'tirelire-fichier', v: 1, serrures, ...chiffrer(cle, 'tirelire-fichier\n1', deflateRawSync(octets(CLAIR))) }, null, 2);
    for (const k of Object.values(TOUTES)) expect(enClair((await openSealedFile(octets(texte), [k])).bytes)).toBe(CLAIR);
  });

  it('7. un champ ou une sorte de serrure inconnus s’ignorent ; une serrure ne passe pas pour une autre', async () => {
    const plus = await change((s) => ({ note: 'inventée', ...s, serrures: [{ par: 'invente', autre: 1 }, ...s.serrures.map((x) => ({ ...x, plus: true }))] }));
    for (const k of Object.values(TOUTES)) expect(await raison(plus, [k])).toBe('ouvert');
    expect(readFileKind(plus)).toEqual({ kind: 'sealed', openers: ['code', 'passkey', 'jeu'] });
    const inconnue = await change((s) => void (s.serrures = [{ par: 'invente' }]));
    expect(await raison(inconnue, [code])).toBe('aucune-cle');
    const { code: brute } = code as { code: Uint8Array };
    expect(await raison(await change((s) => void (s.serrures[0]!['par'] = 'passkey'), [code]), [{ passkey: brute }])).toBe('mauvais-secret');
    expect(await raison(await change((s) => void Object.assign(s.serrures[0]!, { par: 'code' }), [jeu]), [code])).toBe('mauvais-secret');
    // Une serrure d'un autre fichier, fermée avec le même code, ouvre une autre clé.
    const autre = lire(await sealFile(octets('autre'), [code]));
    expect(await raison(await change((s) => void (s.serrures = autre.serrures)), [code])).toBe('abime');
  });

  it('6. une enveloppe plus récente se refuse, quelle que soit la clé, en demandant la mise à jour', async () => {
    const recente = await change((s) => ({ ...s, v: 2, serrures: 'une autre forme', blob: undefined }));
    expect(readFileKind(recente)).toEqual({ kind: 'sealed', openers: [], refused: 'recent' });
    for (const cles of [[], ...Object.values(TOUTES).map((k) => [k])]) {
      expect(await raison(recente, cles)).toBe('recent');
      await expect(openSealedFile(recente, cles)).rejects.toThrow(/version plus récente.*mettez à jour.*Rien n’a changé/);
    }
    // Le même fichier, sa version seule rabaissée : elle est authentifiée, il ne s'ouvre pas à demi.
    expect(await raison(await change((s) => void (s.v = 0)), [code])).toBe('abime');
  });

  it('19. le jeu et le budget s’ouvrent par chacune des trois serrures, avec les lignes et les chiffres des références en clair', async () => {
    expect(await relireLesFichiersChiffres(ICI, sqlJs)).toEqual([]);
  }, 60_000);

  it.fails('témoin rouge · une référence chiffrée qu’une serrure n’ouvre plus', async () => {
    const cles = jsonDe<ClesDeReference>(surLeDisque, 'enveloppe-1/cles.json');
    const mauvaises = octets(JSON.stringify({ ...cles, passkey: Buffer.alloc(32).toString('base64url') }));
    expect(await relireLesFichiersChiffres(ICI, sqlJs, { lecteur: avec({ 'enveloppe-1/cles.json': mauvaises }) })).toEqual([]);
  }, 60_000);
});

describe('[niveau 1] #940 · I12 · la ligne de commande reprend un fichier chiffré comme en clair', () => {
  it('9. un jeu, comme en clair, et le fichier de travail reste relié', async () => {
    expect((await reprisCommeEnClair('jeu.sqlite', 'jeu.tirelire'))['dataset']).toBe('same');
    await json('remplacer-donnees', 'travail.sqlite', '--par-fichier', 'jeu.tirelire');
  });

  it.fails('témoin rouge · un fichier chiffré qui rend un autre jeu que le fichier en clair', async () => {
    await chiffrerDans('jeu.tirelire', fichierDe(sqlJs, FORMAT_VERSION, (db) => void db.run('UPDATE operations SET amount = amount + 1')));
    await reprisCommeEnClair('jeu.sqlite', 'jeu.tirelire');
  });

  it('[niveau 0] 11. repris, refusé, ou donné comme fichier de travail, le fichier chiffré ne change pas d’un octet, et rien ne se pose à côté', async () => {
    const intacts = async () => {
      const apres = await contenu();
      for (const n of ['jeu.tirelire', 'budget.tirelire']) expect(apres[n], n).toBe(avant[n]);
      expect(Object.keys(apres)).toEqual(Object.keys(avant));
    };
    await reprendre('remplacer-donnees', '--par-fichier', 'jeu.tirelire');
    await intacts();
    await reprendre('appliquer-budget', '--budget', 'budget.tirelire', ...DATE);
    await intacts();
    for (const args of [['remplacer-donnees', 'seul.sqlite', '--par-fichier', 'jeu.tirelire'], ['remplacer-donnees', 'jeu.tirelire', '--par-exemple'], ['remplacer-donnees', 'jeu.tirelire', '--par-fichier', 'jeu.tirelire'], ['regler', 'budget.tirelire', '--jour', '5'], ['inviter', 'jeu.tirelire']]) {
      expect((await lancer(...args)).code, args.join(' ')).toBe(1);
      await intacts();
    }
  });

  it('9. un jeu au format 11, comme en clair', async () => {
    const octets = await fichierV04();
    await writeFile(p('format11.sqlite'), octets);
    await chiffrerDans('format11.tirelire', octets);
    expect((await reprisCommeEnClair('format11.sqlite', 'format11.tirelire'))['converted']).toMatchObject({ from: 11 });
  });

  it('10. un budget, et sa lecture, comme en clair', async () => {
    const enClair = await reprendre('appliquer-budget', '--budget', 'budget.json', ...DATE);
    const chiffre = await reprendre('appliquer-budget', '--budget', 'budget.tirelire', ...DATE);
    for (const etape of ['propose', 'ecrit', 'soldes'] as const) expect(compare(chiffre[etape])).toEqual(compare(enClair[etape]));
    expect((enClair.ecrit['changes'] as unknown[]).length).toBeGreaterThan(10);
    const avecLecture = await reprendre('appliquer-budget', '--budget', 'budget.tirelire', '--lecture', 'budget.tirelire', ...DATE);
    expect(avecLecture.ecrit['changes']).toEqual([]);
  });

  it('12. un fichier de travail non relié, d’une autre clé ou absent : refus, code 1, avec les voies', async () => {
    const voies = /[Oo]uvrez-le dans l’application ; ou reliez d’abord un fichier de travail.*rejoindre.*puis reprenez-y ce fichier/;
    for (const [travail, pourquoi] of [['seul.sqlite', /n’est relié à aucun jeu/], ['autre.sqlite', /relié avec une autre clé/], ['absent.sqlite', /n’existe pas encore/]] as const)
      for (const args of [['remplacer-donnees', travail, '--par-fichier', 'jeu.tirelire'], ['appliquer-budget', travail, '--budget', 'budget.tirelire'], ['appliquer-budget', travail, '--budget', 'budget.json', '--lecture', 'budget.tirelire']]) {
        expect(await refuse(voies, args)).toMatch(pourquoi);
        expect(Object.keys(await contenu())).toEqual(Object.keys(avant));
      }
    // En clair, un fichier de travail absent se dit comme avant.
    await refuse(/Lecture impossible de absent\.sqlite/, ['appliquer-budget', 'absent.sqlite', '--budget', 'budget.json'], 2);
    await chiffrerDans('sans-jeu.tirelire', await readFile(p('jeu.sqlite')), [code]);
    await refuse(/ne porte la clé d’aucun jeu de données : il ne s’ouvre que dans l’application/, ['remplacer-donnees', 'travail.sqlite', '--par-fichier', 'sans-jeu.tirelire']);
  });

  it('13. un fichier chiffré donné comme fichier de travail, à chaque commande qui en prend un', async () => {
    const dit = /jeu\.tirelire est un fichier chiffré de Tirelire.*remplacer-donnees.*appliquer-budget.*rejoindre/;
    const vues = [];
    for (const c of COMMANDES.filter((x) => x.arguments.some((a) => a.forme === '<fichier.sqlite>'))) {
      const args = [c.nom, 'jeu.tirelire', ...(c.ecrit ? await c.ecrit.essai(dossier).catch(() => []) : [])];
      const r = await lancer(...args);
      expect(`${r.sortie}${r.erreur}`, c.nom).not.toMatch(/base de données :/);
      if (dit.test(`${r.sortie}${r.erreur}`)) {
        expect([c.nom, r.code]).toEqual([c.nom, 1]);
        vues.push(c.nom);
      } else expect([c.nom, r.code]).toEqual([c.nom, 2]); // un argument lui manque
      expect((await contenu())['jeu.tirelire']).toBe(avant['jeu.tirelire']);
    }
    expect(vues).toEqual(expect.arrayContaining(['verifier-fichier', 'soldes', 'plan', 'regler', 'sauvegarder', 'inviter', 'rejoindre', 'faire-paquet', 'recevoir-paquet', 'remplacer-donnees', 'appliquer-budget', 'reglages', 'budget', 'synchroniser']));
    expect(await readdir(dossier)).not.toContain('jeu.tirelire.instance.json');
  }, 120_000);

  it('14. un budget là où l’on attend un jeu, un jeu là où l’on attend un budget, en clair ou chiffré', async () => {
    for (const b of ['budget.json', 'budget.tirelire']) await refuse(/est un budget JSON, pas un jeu de données.*appliquer-budget/, ['remplacer-donnees', 'travail.sqlite', '--par-fichier', b]);
    await refuse(/est un budget JSON, pas un jeu de données/, ['soldes', 'budget.json']);
    for (const j of ['jeu.sqlite', 'jeu.tirelire']) for (const o of [['--budget', j], ['--budget', 'budget.json', '--lecture', j]]) await refuse(/est un jeu de données, pas un budget JSON.*remplacer-donnees/, ['appliquer-budget', 'travail.sqlite', ...o]);
  });
});
