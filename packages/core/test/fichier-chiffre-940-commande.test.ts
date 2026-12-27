/** Tests du codeur de #940, par la ligne de commande : reprendre un fichier chiffré, et tout ce qu'elle refuse (points 9 à 18). Tout est inventé (D84). */
import { readFileSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { COMMANDES, executer } from '../bin/commandes.js';
import { fileKeyFromSecret, keyId, newRescueCode, sealFile, LedgerStore, type FileKey } from '../src/index.js';
import { fichierDe } from './formats-publies/verifier.js';
import { fichierV04 } from './version-precedente/projet.js';

const DATE = ['--date', '2026-03-20'];
const CODE = newRescueCode();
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
const chiffrer = async (nom: string, clair: Uint8Array | string, cles?: FileKey[]) => writeFile(p(nom), await sealFile(typeof clair === 'string' ? new TextEncoder().encode(clair) : clair, cles ?? [{ code: fileKeyFromSecret({ code: CODE }) }, { jeu: cle }]));

/** Un jeu inventé ; `travail.sqlite`, relié au même jeu et encore vierge ; et ce que l'application en aurait enregistré, chiffré. */
beforeAll(async () => {
  sqlJs = await initSqlJs();
  dossier = await mkdtemp(join(tmpdir(), 'chiffre-940-'));
  await writeFile(p('jeu.sqlite'), fichierDe(sqlJs, 17));
  await json('inviter', 'jeu.sqlite', '--sortie', 'invitation.txt');
  cle = (JSON.parse(await readFile(p('jeu.sqlite.instance.json'), 'utf8')) as { instance: { local: Record<string, string> } }).instance.local['dataset_key']!;
  const { proposal } = await json('rejoindre', 'travail.sqlite', '--invitation', 'invitation.txt');
  await json('rejoindre', 'travail.sqlite', '--invitation', 'invitation.txt', '--valider', proposal as string);
  await writeFile(p('autre.sqlite'), await readFile(p('jeu.sqlite')));
  await json('inviter', 'autre.sqlite', '--sortie', 'autre.txt');
  await rm(p('autre.txt'));
  await writeFile(p('seul.sqlite'), await readFile(p('jeu.sqlite')));
  await writeFile(p('budget.json'), JSON.stringify((await json('budget', 'jeu.sqlite', ...DATE))['budget']));
  await chiffrer('jeu.tirelire', await readFile(p('jeu.sqlite')));
  await chiffrer('budget.tirelire', await readFile(p('budget.json')));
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

describe('[niveau 4] #940 · la ligne de commande reprend un fichier chiffré', () => {
  it('9 et 11. un jeu, comme en clair ; le fichier chiffré ne change pas, et rien ne se pose à côté', async () => {
    const enClair = await reprendre('remplacer-donnees', '--par-fichier', 'jeu.sqlite');
    const chiffre = await reprendre('remplacer-donnees', '--par-fichier', 'jeu.tirelire');
    for (const etape of ['propose', 'ecrit', 'soldes'] as const) expect(compare(chiffre[etape])).toEqual(compare(enClair[etape]));
    expect(chiffre.ecrit['dataset']).toBe('same');
    expect(chiffre.ecrit['sealedSource']).toEqual({ message: expect.stringMatching(/jeu\.tirelire était chiffré.*ne change pas.*travail\.sqlite, lui, est en clair/) });
    expect('sealedSource' in enClair.ecrit).toBe(false);
    const apres = await contenu();
    expect(apres['jeu.tirelire']).toBe(avant['jeu.tirelire']);
    expect(Object.keys(apres)).toEqual(Object.keys(avant));
    // Le fichier de travail reste relié : il en reprend un autre.
    await json('remplacer-donnees', 'travail.sqlite', '--par-fichier', 'jeu.tirelire');
  });

  it('9. un jeu au format 11, comme en clair', async () => {
    const octets = await fichierV04();
    await writeFile(p('format11.sqlite'), octets);
    await chiffrer('format11.tirelire', octets);
    const enClair = await reprendre('remplacer-donnees', '--par-fichier', 'format11.sqlite');
    const chiffre = await reprendre('remplacer-donnees', '--par-fichier', 'format11.tirelire');
    expect(chiffre.ecrit['converted']).toMatchObject({ from: 11 });
    for (const etape of ['propose', 'ecrit', 'soldes'] as const) expect(compare(chiffre[etape])).toEqual(compare(enClair[etape]));
  });

  it('10 et 11. un budget, et sa lecture, comme en clair', async () => {
    const enClair = await reprendre('appliquer-budget', '--budget', 'budget.json', ...DATE);
    const chiffre = await reprendre('appliquer-budget', '--budget', 'budget.tirelire', ...DATE);
    for (const etape of ['propose', 'ecrit', 'soldes'] as const) expect(compare(chiffre[etape])).toEqual(compare(enClair[etape]));
    expect((enClair.ecrit['changes'] as unknown[]).length).toBeGreaterThan(10);
    const avecLecture = await reprendre('appliquer-budget', '--budget', 'budget.tirelire', '--lecture', 'budget.tirelire', ...DATE);
    expect(avecLecture.ecrit['changes']).toEqual([]);
    expect((await contenu())['budget.tirelire']).toBe(avant['budget.tirelire']);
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
    await chiffrer('sans-jeu.tirelire', await readFile(p('jeu.sqlite')), [{ code: fileKeyFromSecret({ code: CODE }) }]);
    await refuse(/ne porte la clé d’aucun jeu de données : il ne s’ouvre que dans l’application/, ['remplacer-donnees', 'travail.sqlite', '--par-fichier', 'sans-jeu.tirelire']);
  });

  it('12. abîmé ou plus récent : chacun le sien, relié ou non', async () => {
    const s = JSON.parse(await readFile(p('jeu.tirelire'), 'utf8')) as Record<string, unknown>;
    await writeFile(p('recent.tirelire'), JSON.stringify({ ...s, v: 2 }));
    await writeFile(p('abime.tirelire'), (await readFile(p('jeu.tirelire'))).subarray(0, 900));
    await writeFile(p('change.tirelire'), JSON.stringify({ ...s, blob: `A${(s['blob'] as string).slice(1)}`.replace(/^AA/, 'AB') }));
    for (const travail of ['travail.sqlite', 'seul.sqlite']) {
      await refuse(/plus récente.*mettez à jour/, ['remplacer-donnees', travail, '--par-fichier', 'recent.tirelire']);
      await refuse(/abîmé/, ['remplacer-donnees', travail, '--par-fichier', 'abime.tirelire']);
    }
    await refuse(/abîmé/, ['remplacer-donnees', 'travail.sqlite', '--par-fichier', 'change.tirelire']);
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

  it('16. sauvegarder : une copie en clair, identique à l’octet près', async () => {
    const { copy } = await json('sauvegarder', 'travail.sqlite');
    expect(copy).toMatch(/\.sqlite$/);
    expect((await readFile(copy as string)).toString('base64')).toBe(avant['travail.sqlite']);
  });

  it('17. ce que portait un fichier chiffré ne paraît pas dans le refus qu’il reçoit', async () => {
    const abime = fichierDe(sqlJs, 17, (db) => void db.run("UPDATE accounts SET opening_date = 'secret-invente', name = 'Compte très secret' WHERE rowid = 1"));
    await writeFile(p('clair.sqlite'), abime);
    await chiffrer('refuse.tirelire', abime);
    await refuse(/secret-invente/, ['remplacer-donnees', 'travail.sqlite', '--par-fichier', 'clair.sqlite']);
    expect(await refuse(/refuse\.tirelire s’est ouvert, mais ce qu’il porte est refusé.*1 problème\)/, ['remplacer-donnees', 'travail.sqlite', '--par-fichier', 'refuse.tirelire'])).not.toMatch(/secret/);
    await chiffrer('vieux.tirelire', fichierDe(sqlJs, 17, (db) => void db.run("UPDATE meta SET value = '5' WHERE key LIKE 'format_%'")));
    await refuse(/vieux\.tirelire s’est ouvert.*version antérieure/, ['remplacer-donnees', 'travail.sqlite', '--par-fichier', 'vieux.tirelire']);
    const budget = JSON.parse(await readFile(p('budget.json'), 'utf8')) as Record<string, unknown>;
    await chiffrer('b.tirelire', JSON.stringify({ ...budget, secret_invente: 1 }));
    await chiffrer('v.tirelire', JSON.stringify({ ...budget, version: 987 }));
    await chiffrer('rien.tirelire', 'secret-inventé');
    expect(await refuse(/--budget : b\.tirelire s’est ouvert/, ['appliquer-budget', 'travail.sqlite', '--budget', 'b.tirelire'])).not.toMatch(/secret/);
    expect(await refuse(/--lecture : b\.tirelire s’est ouvert/, ['appliquer-budget', 'travail.sqlite', '--budget', 'budget.json', '--lecture', 'b.tirelire'])).not.toMatch(/secret/);
    expect(await refuse(/pas de la version 11/, ['appliquer-budget', 'travail.sqlite', '--budget', 'v.tirelire'])).not.toMatch(/987/);
    for (const args of [['appliquer-budget', 'travail.sqlite', '--budget'], ['remplacer-donnees', 'travail.sqlite', '--par-fichier']]) expect(await refuse(/s’est ouvert/, [...args, 'rien.tirelire'])).not.toMatch(/secret/);
  });

  it('18. l’aide et la consigne disent d’où vient un fichier chiffré, comment il s’ouvre, et que le code ne se demande jamais', async () => {
    const { sortie } = await lancer('aide');
    expect(sortie).toMatch(/Un fichier \.tirelire est un fichier chiffré.*l’application a enregistré.*relié au même jeu de données.*jamais par un code de secours.*en clair/);
    const consigne = readFileSync(join(import.meta.dirname, '../consigne-ligne-de-commande.txt'), 'utf8').replace(/\s+/g, ' ');
    expect(consigne).toMatch(/`\.tirelire` vient de l'application.*relié au même jeu de données.*Ne demande jamais le code de secours.*ne le recopie nulle part.*est en clair/);
    const store = await LedgerStore.create({ sqlJs });
    store.setLocal('dataset_key', cle);
    expect(sortie).not.toContain(keyId(store));
    store.close();
  });
});
