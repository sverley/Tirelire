// Harnais d'audit de #940, hors registre : niveaux 2 et 3 ; ceux de niveau 0 et 1 sont dans `fichier-chiffre-940-harnais.test.ts`.
// Tests du codeur retenus et complétés par l'auditeur. Le nom de chaque test commence par le point du « Fait quand » qu'il tranche.
// Données, clés et codes inventés (D84).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs, { type SqlJsStatic } from 'sql.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as commandes from '../bin/commandes.js';
import * as formes from '../src/formes.js';
import * as coeur from '../src/index.js';
import { exampleLedger, LedgerStore, openSealedFile, readFileKind, sealFile, type FileKey, type SealedFileRefused } from '../src/index.js';
import * as schema from '../src/schema.js';
import { AUTRE_JEU, autreCode, change, CLAIR, code, gate, jeu, octets, passkey, raison, TOUTES } from './fichier-chiffre-940-essai.js';
import { PUBLIES, type Publies } from './formats-publies/publies.js';
import { recevoirLePaquet } from './formats-publies/paquet.js';
import { FICHIERS, fichierDe, surLeDisque, verifierLesReferences, type Code, type Lecteur } from './formats-publies/verifier.js';

const ICI: Code = { coeur, schema, formes, executer: commandes.executer, recevoirLePaquet };
const avec = (changes: Record<string, Uint8Array | undefined>): Lecteur => (nom) => (nom in changes ? changes[nom] : surLeDisque(nom));
let sqlJs: SqlJsStatic;
let dossier: string;
beforeAll(async () => {
  sqlJs = await initSqlJs();
  dossier = mkdtempSync(join(tmpdir(), 'chiffre-940-cas-'));
});
afterAll(() => rmSync(dossier, { recursive: true, force: true }));
async function lancer(...args: string[]) {
  const [sortie, erreur]: [string[], string[]] = [[], []];
  const code = await commandes.executer(args, { cwd: dossier, sortie: (t) => void sortie.push(t), erreur: (t) => void erreur.push(t) });
  return { code, sortie: sortie.join('\n'), erreur: erreur.join('\n') };
}
/** Un fichier de travail inventé, dont l'instance tient cette clé de jeu. */
async function travailRelie(cle: string) {
  writeFileSync(join(dossier, 'travail.sqlite'), fichierDe(sqlJs, coeur.FORMAT_VERSION));
  expect((await lancer('inviter', 'travail.sqlite', '--sortie', 'invitation.txt')).code).toBe(0);
  const etat = join(dossier, 'travail.sqlite.instance.json');
  const lu = JSON.parse(readFileSync(etat, 'utf8')) as { instance: { local: Record<string, string> } };
  lu.instance.local['dataset_key'] = cle;
  writeFileSync(etat, JSON.stringify(lu));
}

describe('[niveau 2] #940 · les cas d’un fichier chiffré', () => {
  it('5. un contenu se dit sans rien ouvrir, et un fichier chiffré dit par quoi il s’ouvre', async () => {
    const store = await LedgerStore.create({ sqlJs });
    for (const [clair, kind] of [[store.export(), 'dataset'], [octets(CLAIR), 'budget'], [octets(`  ${CLAIR}\n`), 'budget'], [new Uint8Array(300), 'other'], [new Uint8Array(), 'other']] as const) {
      expect(readFileKind(clair)).toEqual({ kind });
      expect((await openSealedFile(await sealFile(clair, [jeu]), [jeu])).kind).toBe(kind);
    }
    store.close();
    for (const cles of [['code'], ['jeu'], ['code', 'jeu'], ['code', 'passkey', 'jeu']] as const) expect(readFileKind(octets(await sealFile(octets(CLAIR), cles.map((c) => TOUTES[c]))))).toEqual({ kind: 'sealed', openers: [...cles] });
    for (const autre of ['', 'date;libellé', '{}', '[]', '{"format":"tirelire-enveloppe","iv":"","blob":""}', exampleLedger().accounts[0]!.name]) expect(readFileKind(autre)).toEqual({ kind: 'other' });
  });

  it('6. chaque refus se distingue, et dit quoi faire', async () => {
    const texte = await sealFile(octets(CLAIR), Object.values(TOUTES));
    const dit = async (t: string, cles: FileKey[]) => {
      const e = await openSealedFile(t, cles).catch((x: unknown) => x as SealedFileRefused);
      return [(e as SealedFileRefused).reason, (e as SealedFileRefused).message];
    };
    expect(await dit(texte, [])).toEqual(['aucune-cle', expect.stringMatching(/code de secours de l’appareil.*passkey.*relié au même jeu/)]);
    expect(await raison(texte, [{ jeu: AUTRE_JEU }])).toBe('aucune-cle');
    expect(await raison(await sealFile(octets(CLAIR), [jeu]), [code, passkey])).toBe('aucune-cle');
    const mauvaise: FileKey = { passkey: new Uint8Array(32) };
    expect(await dit(texte, [autreCode()])).toEqual(['mauvais-secret', expect.stringMatching(/^Ce code n’ouvre pas.*recopié en entier.*peut-être abîmé/)]);
    expect(await dit(texte, [mauvaise])).toEqual(['mauvais-secret', expect.stringMatching(/^Cette passkey n’ouvre pas.*peut-être abîmé/)]);
    expect(await dit(texte, [mauvaise, autreCode()])).toEqual(['mauvais-secret', expect.stringMatching(/^Ni ce code, ni cette passkey/)]);
    expect(await dit(await change((s) => void (s.v = 2)), [code])).toEqual(['recent', expect.stringMatching(/version plus récente.*mettez à jour/)]);
    expect(await dit(await change((s) => void (s.blob = gate(s.blob))), [code])).toEqual(['abime', expect.stringMatching(/abîmé.*autre copie/)]);
    expect(await raison(CLAIR, [code])).toBe('etranger');
  });

  it('6. abîmé : tronqué où que ce soit, un champ manquant ou illisible, un contenu changé', async () => {
    const texte = await sealFile(octets(CLAIR), Object.values(TOUTES));
    for (let n = 0; n < texte.length; n++) expect([n, await raison(texte.slice(0, n), [code])]).toEqual([n, n < '{"format":"tirelire-f'.length ? 'etranger' : 'abime']);
    expect(readFileKind(texte.slice(0, 200))).toEqual({ kind: 'sealed', openers: [], refused: 'abime' });
    for (const champ of ['format', 'v', 'serrures', 'iv', 'blob']) for (const valeur of [undefined, null, 0, '?', [], {}]) expect([champ, valeur, await raison(await change((s) => ({ ...s, [champ]: valeur })), [code, jeu])]).toEqual([champ, valeur, 'abime']);
    for (const champ of ['iv', 'blob'] as const) for (const i of [0, 5, 11]) expect(await raison(await change((s) => void (s[champ] = gate(s[champ], i))), [jeu])).toBe('abime');
    // La serrure du jeu porte l'empreinte de sa clé : abîmée, elle ne passe pas pour une autre clé.
    expect(await raison(await change((s) => void (s.serrures[2]!['cle'] = gate(s.serrures[2]!['cle']))), [jeu])).toBe('abime');
    // Celle d'un code ne s'en distingue pas.
    expect(await raison(await change((s) => void (s.serrures[0]!['cle'] = gate(s.serrures[0]!['cle']))), [code])).toBe('mauvais-secret');
    expect(await raison(await change((s) => void (s.serrures[0]!['cle'] = 'court')), [code])).toBe('abime');
    // Une serrure abîmée n'empêche pas les autres d'ouvrir.
    for (const sans of [{}, null, { par: 'code' }, { par: 'jeu', iv: 1 }]) expect(await raison(await change((s) => void (s.serrures[0] = sans as never)), [jeu])).toBe('ouvert');
  });

  it('6 et 12. par la ligne de commande : abîmé ou plus récent, chacun le sien, relié ou non, sans rien écrire', async () => {
    await travailRelie((jeu as { jeu: string }).jeu);
    writeFileSync(join(dossier, 'seul.sqlite'), fichierDe(sqlJs, coeur.FORMAT_VERSION));
    const textes = {
      recent: await change((s) => void (s.v = 2)),
      tronque: (await change(() => undefined)).slice(0, 400),
      change: await change((s) => void (s.blob = gate(s.blob))),
    };
    for (const [n, t] of Object.entries(textes)) writeFileSync(join(dossier, `${n}.tirelire`), t);
    const vu = () => readdirSync(dossier).sort().map((n) => [n, readFileSync(join(dossier, n), 'base64')]);
    const avant = vu();
    for (const [travail, nom, dit] of [
      ['travail', 'recent', /plus récente.*mettez à jour/], ['seul', 'recent', /plus récente.*mettez à jour/], ['travail', 'tronque', /abîmé/], ['seul', 'tronque', /abîmé/], ['travail', 'change', /abîmé/],
    ] as const)
      for (const args of [['remplacer-donnees', `${travail}.sqlite`, '--par-fichier'], ['appliquer-budget', `${travail}.sqlite`, '--budget']]) {
        const r = await lancer(...args, `${nom}.tirelire`);
        expect([r.code, r.sortie, r.erreur]).toEqual([1, '', expect.stringMatching(dit)]);
      }
    expect(vu()).toEqual(avant);
  });

  it('16. sauvegarder : une copie en clair, .sqlite, identique à l’octet près', async () => {
    writeFileSync(join(dossier, 'copie.sqlite'), fichierDe(sqlJs, coeur.FORMAT_VERSION));
    const { copy } = JSON.parse((await lancer('sauvegarder', 'copie.sqlite')).sortie) as { copy: string };
    expect(copy).toMatch(/\.sqlite$/);
    expect(readFileSync(copy, 'base64')).toBe(readFileSync(join(dossier, 'copie.sqlite'), 'base64'));
    expect(commandes.COMMANDES.find((c) => c.nom === 'sauvegarder')!.rend).toMatch(/la sauvegarde, en clair/);
  });

  it('19. la v0.5 et les précédentes n’ont publié aucune enveloppe ; publiée, sa référence ne change plus', async () => {
    expect(PUBLIES.versions.filter((v) => ['v0.0', 'v0.1', 'v0.2', 'v0.3', 'v0.4', 'v0.5'].includes(v.nom)).map((v) => v.enveloppe)).toEqual(Array.from({ length: 6 }, () => undefined));
    const verifier = (lecteur = surLeDisque, publies = PUBLIES) => verifierLesReferences(ICI, sqlJs, { publies, lecteur });
    expect(await verifier()).toEqual([]);
    // Tant qu'aucune version ne l'a publiée : elle peut se réécrire, pas manquer.
    const sans: Publies = {
      ...PUBLIES,
      versions: PUBLIES.versions.filter((v) => v.enveloppe === undefined),
      empreintes: Object.fromEntries(Object.entries(PUBLIES.empreintes).filter(([nom]) => !nom.startsWith('enveloppe-'))),
    };
    const reecrite = octets(`${new TextDecoder().decode(surLeDisque('enveloppe-1/jeu.tirelire'))} `);
    expect(await verifier(avec({ 'enveloppe-1/jeu.tirelire': reecrite }), sans)).toEqual([]);
    expect(await verifier(avec({ 'enveloppe-1/jeu.tirelire': undefined }), sans)).toEqual([expect.stringMatching(/enveloppe-1\/jeu\.tirelire manque : SEALED_FILE_VERSION/)]);
    const publies = { ...sans, versions: [...sans.versions, { nom: 'v0.6', fichier: 17, budget: 11, enveloppe: 1 }] };
    expect(await verifier(surLeDisque, publies)).toEqual(FICHIERS.enveloppe.map((f) => expect.stringContaining(`enveloppe-1/${f} n’a pas d’empreinte : la v0.6`)));
    const empreintes = { ...sans.empreintes, ...Object.fromEntries(FICHIERS.enveloppe.map((f) => [`enveloppe-1/${f}`, createHash('sha256').update(surLeDisque(`enveloppe-1/${f}`)!).digest('hex')])) };
    expect(await verifier(surLeDisque, { ...publies, empreintes })).toEqual([]);
    expect(await verifier(avec({ 'enveloppe-1/jeu.tirelire': reecrite }), { ...publies, empreintes })).toEqual([expect.stringContaining('enveloppe-1/jeu.tirelire a changé')]);
  }, 60_000);

  it('20. un fichier .tirelire ne se versionne pas, sauf les références inventées', () => {
    const ignore = (chemin: string) => spawnSync('git', ['check-ignore', '--no-index', '-q', chemin], { cwd: resolve(import.meta.dirname, '../../..') }).status === 0;
    expect(['budget.tirelire', 'packages/core/test/mon-jeu.tirelire', 'apps/web/x.tirelire'].map(ignore)).toEqual([true, true, true]);
    expect(ignore('packages/core/test/formats-publies/enveloppe-1/jeu.tirelire')).toBe(false);
  }, 60_000);

  it('[niveau 3] 18. l’aide et la consigne disent d’où vient un fichier chiffré, comment il s’ouvre, et que le code ne se demande jamais', async () => {
    const { sortie } = await lancer('aide');
    expect(sortie).toMatch(/Un fichier \.tirelire est un fichier chiffré.*l’application a enregistré.*relié au même jeu de données.*jamais par un code de secours.*en clair/);
    const consigne = readFileSync(join(import.meta.dirname, '../consigne-ligne-de-commande.txt'), 'utf8').replace(/\s+/g, ' ');
    expect(consigne).toMatch(/`\.tirelire` vient de l'application.*relié au même jeu de données.*Ne demande jamais le code de secours.*ne le recopie nulle part.*est en clair/);
    for (const nom of ['remplacer-donnees', 'appliquer-budget']) expect(commandes.COMMANDES.find((c) => c.nom === nom)!.arguments.map((a) => a.dit).join(' ')).toMatch(/fichier chiffré.*\.tirelire.*relié au même jeu de données.*en clair/);
  });
});
