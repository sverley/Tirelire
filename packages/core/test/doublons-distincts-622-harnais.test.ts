/**
 * Harnais d'audit de #622 : deux paiements que les relevés distinguent comptent tous les deux, et ce
 * qui était reconnu le reste. Données inventées (D84).
 *
 * Composé par l'auditeur des tests du codeur, déplacés ici et complétés. Tout est de niveau 0 : un
 * paiement qui manque à la base, ou qui y entre deux fois, ne se rétablit pas en corrigeant le code
 * (D83 ; même niveau que le doublon probable au harnais de #443). Les textes de l'écran et de la
 * commande (point 5) et les documents (point 7) se vérifient à la relecture.
 */
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import * as XLSX from '@e965/xlsx';
import { describe, expect, it } from 'vitest';
import {
  countedOperations,
  LedgerStore,
  accountBalance,
  alive,
  comptesOfx,
  ecrireImport,
  ecritureImport,
  emptyLedger,
  exampleLedger,
  lireReleve,
  preparerReleve,
  prepareImport,
  profilDuReleve,
  relireReleve,
  type Ledger,
  type ParsedRow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const profil = { columns: {}, accountMap: {}, accountId: 'acc' };
const vide = () => emptyLedger() as Ledger;
const ligne = (date: string, label: string, plus: Partial<ParsedRow> = {}, line = 1): ParsedRow => ({ line, date, label, amount: -1000, ...plus });
const apres = (...rows: ParsedRow[]): Ledger => {
  const l = vide();
  l.operations = prepareImport(l, rows, profil).candidates.map((c) => c.operation);
  return l;
};
const comptes = (l: Ledger, ...rows: ParsedRow[]) => prepareImport(l, rows, profil).counts;
const fevrier = ligne('2026-02-27', 'CARTE X0000 26/02 CANTINE EXEMPLE');

// Le même relevé en CSV, Excel et OFX : [date ISO, libellé, libellé complet].
type L = [string, string, string?];
const jma = (d: string) => d.split('-').reverse().join('/');
const tableau = (ls: L[]) => [['Date', 'Libellé', 'Libellé complet', 'Montant'], ...ls.map(([d, a, b]) => [jma(d), a, b ?? a, '-10,00'])];
const FORMATS: Record<string, (ls: L[]) => string | Uint8Array> = {
  csv: (ls) => tableau(ls).map((r) => r.join(';')).join('\n') + '\n',
  xlsx: (ls) => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(tableau(ls)), 'R');
    return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
  },
  ofx: (ls) =>
    ['OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102', '', '<OFX>', '<BANKMSGSRSV1>', '<STMTTRNRS>', '<STMTRS>', '<BANKACCTFROM>', '<ACCTID>0001', '</BANKACCTFROM>', '<BANKTRANLIST>',
      ...ls.flatMap(([d, a, b]) => ['<STMTTRN>', '<TRNTYPE>OTHER', `<DTPOSTED>${d.replaceAll('-', '')}`, '<TRNAMT>-10.00', `<NAME>${a}`, ...(b ? [`<MEMO>${b}`] : []), '</STMTTRN>']),
      '</BANKTRANLIST>', '</STMTRS>', '</STMTTRNRS>', '</BANKMSGSRSV1>', '</OFX>'].join('\r\n'),
};

const SQL = await initSqlJs();

async function base(): Promise<Uint8Array> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  const principal = exampleLedger().accounts.find((a) => a.id === 'acc-principal')!;
  store.upsert('accounts', { ...principal, openingBalance: 100000, openingDate: '2026-01-01' });
  const o = store.export();
  store.close();
  return o;
}

const ouvrir = (octets: Uint8Array) => LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true });
const contenu = (l: Ledger) => alive(l.operations).map((o) => [o.id, o.date, o.label, o.amount]).sort();

/** Les relevés importés l'un après l'autre, sans aucun geste, par la commande et comme à l'écran. */
async function importer(format: string, releves: L[][]) {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-622-'));
  const chemin = join(dossier, 'budget.sqlite');
  const depart = await base();
  writeFileSync(chemin, depart);
  const ecran = await ouvrir(depart);
  const vus: Array<{ commande: Record<string, number>; ecran: Record<string, number> }> = [];
  for (const [i, ls] of releves.entries()) {
    const nom = `r${i}.${format}`;
    const octets = FORMATS[format]!(ls);
    writeFileSync(join(dossier, nom), octets);
    const choix = format === 'ofx' ? ['--comptes', '{"0001":"acc-principal"}'] : ['--compte-cible', 'acc-principal'];
    const args = ['importer', 'budget.sqlite', '--releve', nom, ...choix];
    const jouer = async (a: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(a, { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
      return { code, sortie, erreur };
    };
    const p = await jouer(args);
    let commande: Record<string, number> | undefined;
    if (p.code === 0) {
      const d = JSON.parse(p.sortie) as { preview: Record<string, number>; proposal: string };
      commande = d.preview;
      const v = await jouer([...args, '--valider', d.proposal]);
      expect(v.code, v.erreur).toBe(0);
    }

    const releve = await lireReleve(typeof octets === 'string' ? new TextEncoder().encode(octets) : octets, nom);
    const ledger = ecran.load();
    let prepare, ecriture;
    if (releve.format === 'ofx') {
      const c = comptesOfx(ledger, releve.lecture);
      const comptesChoisis = { ...c.comptes, '0001': 'acc-principal' };
      prepare = preparerReleve(ledger, { ofx: releve.lecture, comptes: comptesChoisis });
      if (!prepare.ok) throw new Error(prepare.message);
      ecriture = ecritureImport(ledger, { prep: prepare.prep, decisions: prepare.decisions, comptes: comptesChoisis, remember: c.remember });
    } else {
      const pris = profilDuReleve(ledger, releve.rows, nom, `profil-${i}`);
      const r = relireReleve(ledger, releve.rows, pris.profile);
      const profile = { ...r.profile, accountId: 'acc-principal' };
      prepare = preparerReleve(ledger, { parsed: r.parsed, profile });
      if (!prepare.ok) throw new Error(prepare.message);
      ecriture = ecritureImport(ledger, { prep: prepare.prep, decisions: prepare.decisions, profile, comptes: profile.accountMap, remember: r.remember });
    }
    const { total: _t, ...nombres } = prepare.prep.counts;
    // Quand rien n'est à importer, la commande refuse et l'écran grise son bouton.
    if (commande) {
      expect(commande).toMatchObject(nombres);
      ecrireImport(ecran, ecriture);
    } else expect(p.erreur).toContain('Rien n’est à importer');
    vus.push({ commande: commande ?? {}, ecran: nombres });
  }
  const session = await ouvrir(new Uint8Array(readFileSync(chemin)));
  const l = session.load();
  const rendu = { vus, comptent: countedOperations(alive(l.operations)).length, ops: contenu(l), opsEcran: contenu(ecran.load()), solde: accountBalance(l.accounts[0]!, l, '2026-12-31') };
  session.close();
  ecran.close();
  return rendu;
}

describe.each(Object.keys(FORMATS))('[niveau 0] #622 · %s, par la commande et comme à l’écran', (format) => {
  it('1. l’exemple : la ligne de mars est nouvelle, les deux paiements comptent', async () => {
    const r = await importer(format, [[['2026-02-27', 'CARTE X0000 26/02 CANTINE EXEMPLE']], [['2026-03-02', 'CARTE X0000 27/02 CANTINE EXEMPLE']]]);
    expect(r.vus[1]!.commande).toMatchObject({ new: 1, exact: 0, probable: 0 });
    expect(r.ops).toHaveLength(2);
    expect(r.ops).toEqual(r.opsEcran);
    expect(r.solde).toBe(100000 - 2000);
  });

  it('2. la date lue dans le libellé complet, gardé au fichier, oppose elle aussi', async () => {
    const r = await importer(format, [[['2026-02-27', 'CANTINE EXEMPLE', 'CANTINE EXEMPLE 26/02']], [['2026-03-02', 'CANTINE EXEMPLE', 'CANTINE EXEMPLE 27/02']]]);
    expect(r.vus[1]!.commande).toMatchObject({ new: 1, probable: 0 });
    expect(r.solde).toBe(100000 - 2000);
  });

  it('3. un relevé qui porte deux fois l’achat, ou qui chevauche le précédent : une « Déjà connue », une « Nouvelle »', async () => {
    for (const autre of ['2026-02-27', '2026-03-02']) {
      const r = await importer(format, [[['2026-02-27', 'CANTINE EXEMPLE']], [['2026-02-27', 'CANTINE EXEMPLE'], [autre, 'CANTINE EXEMPLE']]]);
      expect(r.vus[1]!.commande, autre).toMatchObject({ new: 1, exact: 1, probable: 0 });
      expect(r.ops).toEqual(r.opsEcran);
      expect(r.solde).toBe(100000 - 2000);
    }
  });

  it('4a, 4b. le relevé réimporté n’ajoute rien ; l’attente puis comptabilisé compte une fois sans geste', async () => {
    const attente: L[] = [['2026-02-26', 'CARTE X0000 26/02 CANTINE EXEMPLE']];
    const r = await importer(format, [attente, attente, [['2026-02-27', 'CARTE X0000 26/02 CANTINE EXEMPLE']]]);
    expect(r.vus[1]!.ecran).toMatchObject({ exact: 1, new: 0, probable: 0 });
    expect(r.vus[2]!.ecran).toMatchObject({ new: 0, probable: 1 });
    // Depuis #577, la ligne comptabilisée s'importe et prend la place de l'attente : une seule compte.
    expect(r.comptent).toBe(1);
    expect(r.ops).toEqual(r.opsEcran);
    expect(r.solde).toBe(100000 - 1000);
  });
});

describe('[niveau 0] #622 · les règles de la préparation', () => {
  it('2. dates et numéros de carte opposent ou non', () => {
    // [opération déjà là, ligne, doublons probables attendus, libellé complet de la ligne]
    const cas: Array<[string, string, number, string?]> = [
      ['CARTE X0000 26/02 CANTINE EXEMPLE', 'CARTE X1111 26/02 CANTINE EXEMPLE', 0],
      ['CARTE X0000 26/02 CANTINE EXEMPLE', 'Cantine Exemple', 1],
      ['CARTE X0000 26/02 CANTINE EXEMPLE', 'Cantine Exemple', 0, 'CANTINE EXEMPLE 27/02'],
      // Le libellé porte la marque : le libellé complet n'est pas lu.
      ['CARTE X0000 26/02 CANTINE EXEMPLE', 'CANTINE EXEMPLE 26/02', 1, 'CANTINE EXEMPLE 27/02'],
      ['CANTINE 26.02.26 EXEMPLE', 'CANTINE 26-02-2026 EXEMPLE', 1],
      ['CANTINE 26/02/2025 EXEMPLE', 'CANTINE 26/02/26 EXEMPLE', 0],
      ['CANTINE 26/02/25 EXEMPLE', 'CANTINE 26/02 EXEMPLE', 1],
      ['CANTINE 26/02 EXEMPLE', 'CANTINE 26/03 EXEMPLE', 0],
      ['CANTINE 02/26 EXEMPLE', 'CANTINE 27/02 EXEMPLE', 1],
      ['CANTINE 31/02 EXEMPLE', 'CANTINE 27/02 EXEMPLE', 1],
      ['CB ****120000 CANTINE EXEMPLE', 'CARD X0000 CANTINE EXEMPLE', 1],
      ['X0000 CANTINE EXEMPLE', 'CB ****1111 CANTINE EXEMPLE', 0],
      // Un numéro de référence ne distingue pas.
      ['CANTINE EXEMPLE 123456', 'CANTINE EXEMPLE 654321', 1],
    ];
    for (const [a, b, probable, complet] of cas) {
      expect(comptes(apres(ligne('2026-02-27', a)), ligne('2026-02-28', b, complet ? { fullLabel: complet } : {})).probable, `${a} / ${b}`).toBe(probable);
    }
  });

  it('3. une opération qui a sa propre ligne n’est le doublon d’aucune autre, dans les deux ordres, avec ou sans date', () => {
    for (const label of ['CANTINE EXEMPLE', 'CARTE X0000 26/02 CANTINE EXEMPLE']) {
      const paiement = ligne('2026-02-27', label);
      for (const autre of [ligne('2026-02-27', label, {}, 2), ligne('2026-03-02', label, {}, 2)]) {
        for (const rows of [[paiement, autre], [autre, paiement]]) {
          expect(comptes(apres(paiement), ...rows)).toMatchObject({ exact: 1, new: 1, probable: 0 });
        }
      }
    }
  });

  it('4c. sans rien qui distingue : trois jours au plus, et la case cochée d’avance pour le libellé reconnu seulement (#577)', () => {
    const l = apres(ligne('2026-02-27', 'ALPHA BRAVO CHARLIE'));
    const voir = (date: string, label: string) => {
      const r = preparerReleve(l, { parsed: { rows: [ligne(date, label)], errors: [], headers: [] }, profile: profil as never });
      if (!r.ok) throw new Error(r.message);
      return [r.prep.counts.probable, r.decisions[1]];
    };
    expect(voir('2026-03-02', 'ALPHA BRAVO CHARLIE')).toEqual([1, true]);
    expect(voir('2026-03-03', 'ALPHA BRAVO CHARLIE')).toEqual([0, undefined]);
    expect(voir('2026-02-28', 'ALPHA DELTA ECHO')).toEqual([0, undefined]);
    expect(voir('2026-02-27', 'ALPHA DELTA ECHO')).toEqual([1, false]);
  });

  it('4d. l’opération écartée par la date, ou par sa propre ligne, laisse sa place à une autre qui ressemble', () => {
    const parDate = apres(ligne('2026-02-27', 'CARTE X0000 26/02 CANTINE EXEMPLE'), ligne('2026-02-28', 'CANTINE EXEMPLE SARL', {}, 2));
    const [c] = prepareImport(parDate, [ligne('2026-02-28', 'CARTE X0000 27/02 CANTINE EXEMPLE')], profil).candidates;
    expect(c!.probable?.label).toBe('CANTINE EXEMPLE SARL');
    const sienne = ligne('2026-02-28', 'CANTINE EXEMPLE');
    const parLigne = apres(sienne, ligne('2026-02-27', 'CANTINE EXEMPLE SARL', {}, 2));
    const [, d] = prepareImport(parLigne, [sienne, ligne('2026-02-28', 'CANTINE EXEMPLE MIDI', {}, 2)], profil).candidates;
    expect(d!.probable?.label).toBe('CANTINE EXEMPLE SARL');
  });

  it('6. la clé est celle d’avant', () => {
    expect(prepareImport(vide(), [fevrier], profil).candidates[0]!.operation.id).toBe('op_260d778f3c684a90');
  });
});
