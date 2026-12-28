/**
 * Harnais d'audit de #599 : une date impossible est une ligne illisible, et un import s'écrit en
 * entier ou pas du tout.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. Niveau 0 pour les points 4 et 6 :
 * un import resté à moitié fait, ou refait autrement, laisse des données fausses que corriger le code
 * ne répare pas. Niveau 1 pour les points 1 à 3 et 5 (principes 1.3 et 4, D89). Le point 7 tient aussi
 * par les harnais existants de l'import, le point 8 se relit. Relevés inventés, composés ici (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import * as XLSX from '@e965/xlsx';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  dateOfx,
  ecrireImport,
  ecritureImport,
  exportBundle,
  lireReleve,
  messageEchecImport,
  parseDateCell,
  preparerReleve,
  profilDuReleve,
  relireReleve,
  type EcritureImport,
  type ImportProfile,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { CLE, relie, relier } from './jeu-d-essai.js';
import { exempleSansReleve } from './exemple-sans-releve.js';

// L'heure est fixe : deux essais du même geste s'écrivent au même instant.
vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 1) });
// Rendue à la fin : un fichier joué ensuite dans le même processus hériterait de l'heure arrêtée (#699).
afterAll(() => void vi.useRealTimers());

const SQL = await initSqlJs();
const octets = (texte: string) => new TextEncoder().encode(texte);

/** Une base neuve : chaque magasin en part, et tient ainsi le même jeu de données (D100). */
const NEUVE = (await LedgerStore.create({ sqlJs: SQL })).export();

/** L'exemple, dans un magasin à l'horloge fixe : deux essais du même geste écrivent les mêmes horloges. */
async function magasin(): Promise<LedgerStore> {
  const store = await LedgerStore.create({ sqlJs: SQL, bytes: NEUVE, siteId: 'fabrique', now: () => Date.UTC(2026, 11, 1) });
  const ex = exempleSansReleve();
  for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
  store.setLocal('identity_secret', CLE); // une identité fixe, comme l'horloge
  relier(store);
  store.notePeer('autre', store.getKnowledge(), 'Autre');
  store.setLocal('curseur', '12');
  return store;
}

/** Ce que « Importer n opérations » écrirait, chaque choix proposé étant gardé. */
async function composer(store: LedgerStore, texte: string, regler: (p: ImportProfile) => void = (p) => (p.accountId = 'acc-principal')): Promise<EcritureImport & { illisibles: unknown[] }> {
  const releve = await lireReleve(octets(texte), 'releve.csv');
  if (releve.format === 'ofx') throw new Error('un texte délimité est attendu');
  const l = store.load();
  const { profile } = profilDuReleve(l, releve.rows, 'releve.csv', 'profil-essai');
  regler(profile);
  const lu = relireReleve(l, releve.rows, profile);
  const r = preparerReleve(l, lu);
  if (!r.ok) throw new Error(r.message);
  return { ...ecritureImport(l, { prep: r.prep, decisions: r.decisions, profile: lu.profile, comptes: lu.profile.accountMap, remember: Object.fromEntries(Object.keys(lu.profile.accountMap).map((k) => [k, true])) }), illisibles: lu.parsed.errors };
}

/** Tout ce qu'un import refusé doit laisser : chaque ligne du fichier avec son horloge, l'instance, le paquet. */
const tout = (s: LedgerStore) => ({ projet: s.load(), instance: s.instanceState(), paquet: exportBundle(s, s.listPeers()[0]!.knowledge), complet: exportBundle(s).rows });

const CONSTAT = 'Date;Libellé;Montant\n05/11/2026;ACHAT UN;-1,00\n31/02/2026;ACHAT DEUX;-2,00\n06/11/2026;ACHAT TROIS;-3,00\n';
const SANS = CONSTAT.replace(/31\/02.*\n/, '');
/** Un relevé de deux comptes, que l'enchaînement apparie, rapproche et classe. */
const ENCHAINE = `Date;Libellé;Montant;Num Compte
05/11/2026;VIR LOYER NOVEMBRE;700,00;0001234567
05/11/2026;ECHEANCE PRET 11;-950,00;0001234567
14/11/2026;VIR VERS LIVRET;-150,00;0001234567
14/11/2026;VIR DEPUIS COMPTE;150,00;0007654321
15/11/2026;CARTE LIBRAIRIE;-24,90;0001234567
`;
const deuxComptes = (p: ImportProfile) => (p.accountMap = { '0001234567': 'acc-principal', '0007654321': 'acc-livret' });

describe('[niveau 1] une date qui n’existe pas est une ligne illisible (#599)', () => {
  it('point 1 : chaque date impossible est illisible, une date qui existe se lit, et un OFX dit de même', () => {
    for (const d of ['31/02/2026', '29/02/2026', '31/04/2026', '2026-13-45', '2026-02-30', '2026-00-10', '2026-02-30 10:00']) expect(parseDateCell(d, 'DMY'), d).toBeUndefined();
    expect(parseDateCell('02/31/2026', 'MDY')).toBeUndefined();
    expect(parseDateCell('29/02/2028', 'DMY')).toBe('2028-02-29');
    expect(parseDateCell('02/29/2028', 'MDY')).toBe('2028-02-29');
    expect(parseDateCell('2026-03-02T10:15:00', 'DMY')).toBe('2026-03-02');
    for (const d of ['20260231', '20260229', '20261345']) expect(dateOfx(d)).toBeUndefined();
    expect(dateOfx('20280229')).toBe('2028-02-29');
  });

  it('point 1 : le message cite le texte du fichier et la ligne ; 02/31 dit toujours que le mois vient d’abord', async () => {
    const releve = await lireReleve(octets('Date;Libellé;Montant\n02/05/2026;A;-1,00\n02/31/2026;B;-2,00\n'), 'r.csv');
    if (releve.format === 'ofx') throw new Error();
    const { profile } = profilDuReleve(exempleSansReleve(), releve.rows, 'r.csv', 'p');
    const { parsed } = relireReleve(exempleSansReleve(), releve.rows, profile);
    expect(parsed.rows.map((r) => r.date)).toEqual(['2026-02-05']);
    expect(parsed.errors).toEqual([{ line: 3, message: 'Date illisible : « 02/31/2026 »' }]);
  });

  it('point 1 : dans un classeur aussi, en texte comme en cellule de date écrite en ISO', async () => {
    const ws = XLSX.utils.aoa_to_sheet([['Date', 'Libellé', 'Montant'], ['31/02/2026', 'A', -1], ['X', 'B', -2], ['05/11/2026', 'C', -3]]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'R');
    const zip = XLSX.CFB.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
    const feuille = XLSX.CFB.find(zip, '/xl/worksheets/sheet1.xml')!;
    const xml = new TextDecoder().decode(Uint8Array.from(feuille.content as unknown as number[])).replace(/<c r="A3"[^>]*>.*?<\/c>/, '<c r="A3" t="d"><v>2026-02-30</v></c>');
    XLSX.CFB.utils.cfb_add(zip, '/xl/worksheets/sheet1.xml', Buffer.from(xml));
    const releve = await lireReleve(new Uint8Array(XLSX.CFB.write(zip, { type: 'buffer', fileType: 'zip' } as never) as unknown as Buffer), 'r.xlsx');
    if (releve.format === 'ofx') throw new Error();
    const { profile } = profilDuReleve(exempleSansReleve(), releve.rows, 'r.xlsx', 'p', releve.valeurs);
    const { parsed } = relireReleve(exempleSansReleve(), releve.rows, profile, {}, releve.valeurs);
    expect(parsed.errors).toEqual([
      { line: 2, message: 'Date illisible : « 31/02/2026 »' },
      { line: 3, message: 'Date illisible : « 2026-02-30 »' },
    ]);
    expect(parsed.rows.map((r) => r.date)).toEqual(['2026-11-05']);
  });

  it('point 2 : les autres lignes s’importent, comme sans la ligne illisible', async () => {
    const a = await magasin();
    const b = await magasin();
    const e = await composer(a, CONSTAT);
    expect(e.illisibles).toEqual([{ line: 3, message: 'Date illisible : « 31/02/2026 »' }]);
    const bilan = ecrireImport(a, e);
    expect(bilan.inserted).toBe(2);
    expect(ecrireImport(b, await composer(b, SANS))).toEqual(bilan);
    expect(tout(a)).toEqual(tout(b));
  });

  it('point 2 : la commande importe les mêmes lignes, et rend la ligne illisible', async () => {
    const lancer = async (texte: string) => {
      const s = await magasin();
      const dossier = mkdtempSync(join(tmpdir(), 'c599-'));
      const chemin = join(dossier, 'budget.sqlite');
      writeFileSync(chemin, s.export());
      writeFileSync(join(dossier, 'releve.csv'), texte);
      const jouer = async (args: string[]) => {
        let sortie = '';
        let erreur = '';
        const code = await executer(args, { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
        expect(code, erreur).toBe(0);
        return JSON.parse(sortie) as Record<string, any>;
      };
      const args = ['importer', chemin, '--releve', 'releve.csv', '--compte-cible', 'acc-principal'];
      const { proposal } = await jouer(args);
      const rendu = await jouer([...args, '--valider', proposal]);
      const ecrit = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) });
      return { rendu, operations: ecrit.load().operations };
    };
    const avec = await lancer(CONSTAT);
    const sans = await lancer(SANS);
    expect(avec.rendu.unreadable).toEqual([{ line: 3, message: 'Date illisible : « 31/02/2026 »' }]);
    expect(avec.rendu.readable).toBe(2);
    expect(avec.rendu.report).toEqual(sans.rendu.report);
    expect(avec.operations).toEqual(sans.operations);
  });

  it('point 3 : une date de valeur impossible laisse sa ligne lisible, sans date de valeur', async () => {
    const releve = await lireReleve(octets('Date;Date de valeur;Libellé;Montant\n05/11/2026;31/02/2026;A;-1,00\n'), 'r.csv');
    if (releve.format === 'ofx') throw new Error();
    const { profile } = profilDuReleve(exempleSansReleve(), releve.rows, 'r.csv', 'p');
    const { parsed } = relireReleve(exempleSansReleve(), releve.rows, profile);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0]).not.toHaveProperty('valueDate');
  });
});

describe('[niveau 0] un import s’écrit en entier ou pas du tout (#599)', () => {
  it('points 4, 6 et 7 : quelle que soit l’écriture ou la relecture qui échoue, rien ne change ; puis le même import réussit', async () => {
    const temoin = await magasin();
    const ecritures = [vi.spyOn(temoin, 'upsert'), vi.spyOn(temoin, 'remove'), vi.spyOn(temoin, 'load')];
    const e = await composer(temoin, ENCHAINE, deuxComptes);
    ecritures.forEach((x) => x.mockClear());
    const bilan = ecrireImport(temoin, e);
    const appels = ecritures.reduce((n, x) => n + x.mock.calls.length, 0);
    ecritures.forEach((x) => x.mockRestore());
    // Le relevé va jusqu'au bout : un profil, deux numéros, cinq opérations, et l'enchaînement qui écrit ensuite.
    expect(e.accounts).toHaveLength(2);
    expect(bilan.transfersPaired + bilan.autoMatched).toBeGreaterThan(0);
    expect(appels).toBeGreaterThan(9);
    const attendu = tout(temoin);

    for (let k = 1; k <= appels; k++) {
      const s = await magasin();
      const avant = tout(s);
      const fichier = s.export();
      const e2 = await composer(s, ENCHAINE, deuxComptes);
      let n = 0;
      let prevenus = 0;
      s.onChange(() => prevenus++);
      const pieges = (['upsert', 'remove', 'load'] as const).map((nom) => {
        const vrai = s[nom].bind(s) as (...a: unknown[]) => unknown;
        return vi.spyOn(s, nom).mockImplementation(((...a: unknown[]) => {
          if (++n === k) throw new Error('la mémoire manque');
          return vrai(...a);
        }) as never);
      });
      expect(() => ecrireImport(s, e2), `appel ${k}`).toThrow('la mémoire manque');
      pieges.forEach((p) => p.mockRestore());
      expect(tout(s), `appel ${k}`).toEqual(avant);
      expect(prevenus).toBe(0);
      const relu = await relie({ sqlJs: SQL, bytes: s.export(), siteId: 'fabrique' });
      const origine = await relie({ sqlJs: SQL, bytes: fichier, siteId: 'fabrique' });
      expect(exportBundle(relu).rows).toEqual(exportBundle(origine).rows);
      expect(ecrireImport(s, await composer(s, ENCHAINE, deuxComptes))).toEqual(bilan);
      expect(tout(s)).toEqual(attendu);
      expect(prevenus).toBe(1);
      s.close();
    }
  }, 30_000);

  it('[niveau 1] points 4 et 5 : une ligne refusée se défait avec les précédentes, et l’échec se dit une seule fois, avec sa raison', async () => {
    const s = await magasin();
    const avant = tout(s);
    const e = await composer(s, SANS);
    e.operations[1] = { ...e.operations[1]!, date: '2026-02-31' };
    let message = '';
    try {
      ecrireImport(s, e);
    } catch (err) {
      message = messageEchecImport(err);
    }
    expect(message).toContain('operations.date vaut « 2026-02-31 »');
    expect(message.match(/Rien n’a été écrit/g)).toHaveLength(1);
    expect(tout(s)).toEqual(avant);
    expect(messageEchecImport(new Error('la mémoire manque.'))).toBe('L’import a échoué : la mémoire manque. Rien n’a été écrit.');
  });

  it('[niveau 1] point 5 : quand SQLite a déjà défait la transaction, la raison dite est celle de l’échec', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL });
    for (const key of LEDGER_KEYS) for (const row of exempleSansReleve()[key] as never[]) s.upsert(key, row);
    const db = (s as unknown as { db: { run(q: string): void; exec(q: string): { values: number[][] }[] } }).db;
    const avant = s.load();
    db.run(`PRAGMA max_page_count = ${db.exec('PRAGMA page_count')[0]!.values[0]![0]! + 1}`);
    let message = '';
    try {
      s.toutOuRien(() => {
        for (let i = 0; i < 500; i++) s.upsert('operations', { ...avant.operations[0]!, id: `x${i}`, label: 'y'.repeat(300) });
      });
    } catch (err) {
      message = messageEchecImport(err);
    }
    expect(message).toBe('L’import a échoué : database or disk is full. Rien n’a été écrit.');
    expect(s.load()).toEqual(avant);
  });
});
