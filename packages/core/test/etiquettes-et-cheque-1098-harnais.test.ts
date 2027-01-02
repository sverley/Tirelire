// Harnais d'audit de #1098, composé parmi les tests du codeur : les étiquettes et le numéro de chèque d'un relevé, la banque du compte et les comptes ignorés, au
// cœur et par la ligne de commande. Les numéros sont ceux du « Fait quand ». Fichiers inventés (D84) ; l'exemple embarqué (D108).
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  alive, apercuImport, applyAutomations, chooseColumn, countSourceMarks, ecrireImport, ecritureImport, exampleLedger, guessColumns, importHasEffect, LEDGER_KEYS, LedgerStore, lireReleve, liveSubOperations,
  MAIN_ACCOUNT_ID, preparerReleve, profilDuReleve, profilsEnregistres, readTags, recognizedAccount, relireReleve, sourceMarksReader, unreadColumns,
  type ImportProfile, type Ledger, type Operation,
} from '../src/index.js';
import { synchroniser } from './banque-1000-essai.js';
import { relie } from './jeu-d-essai.js';

const sqlJs = await initSqlJs();
const vierge = (siteId = 'a') => LedgerStore.create({ sqlJs, siteId });
const txt = (t: string) => new TextEncoder().encode(t);
const ENTETE = ['Date', 'Libellé', 'Catégorie', 'Montant', 'Notes', 'N° de chèque', 'Labels', 'Nom du compte', 'Nom de la connexion'];
/** Un export de la forme de Linxo (#1094), dont toutes les colonnes sont remplies : [jour, libellé, montant, chèque, étiquettes, compte, banque]. */
const linxo = (lignes: string[][], mois = '09') =>
  new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from([ENTETE, ...lignes.map(([j, l, m, q, e, c, b]) => [`${j}/${mois}/2026`, l, 'Divers', m, `note ${l}`, q, e, c, b])].map((l) => l.join('\t')).join('\r\n') + '\r\n', 'utf16le')]));
const DEUX = [
  ['01', 'CHEQUE INVENTE', '-60,00', '0000012', ' Travaux ; maison|Été, été,, TRAVAUX', 'Compte courant', 'Banque Alpha'],
  ['02', 'ACHAT INVENTE', '-2,00', '', '', 'Livret rose', 'Banque Alpha'],
];

async function lire(s: LedgerStore, octets: Uint8Array, choix: Record<string, string> = {}, changer: (p: ImportProfile) => ImportProfile = (p) => p) {
  const r = await lireReleve(octets, 'x.csv');
  if (!('rows' in r)) throw new Error('un texte délimité est attendu');
  const pris = profilDuReleve(s.load(), r.rows, 'x.csv', `profil-${s.siteId}`, r.valeurs);
  const lu = relireReleve(s.load(), r.rows, changer(pris.profile), {}, r.valeurs, r.lignes);
  return { rows: r.rows, parsed: lu.parsed, isNew: pris.isNew, remember: lu.remember, profile: { ...lu.profile, accountMap: { ...lu.profile.accountMap, ...choix } } };
}
async function importer(s: LedgerStore, octets: Uint8Array, main?: string, choix: Record<string, string> = {}, changer?: (p: ImportProfile) => ImportProfile) {
  const lu = await lire(s, octets, choix, changer);
  const p = preparerReleve(s.load(), { parsed: lu.parsed, profile: lu.profile, main });
  if (!p.ok) throw new Error(p.message);
  const e = ecritureImport(s.load(), { prep: p.prep, decisions: p.decisions, profile: lu.profile, comptes: lu.profile.accountMap, remember: lu.remember });
  return { ...lu, prep: p.prep, apercu: apercuImport(p.prep, p.decisions), bilan: ecrireImport(s, e) };
}
const op = (s: LedgerStore, label: string) => alive(s.load().operations).find((o) => o.label === label)!;
const compte = (s: LedgerStore, name: string) => alive(s.load().accounts).filter((a) => a.name === name);
const CC = 'Compte courant · Banque Alpha';

describe('#1098 · 1, 2, 8. les colonnes, et ce qui s’en lit', () => {
  it('[niveau 2] 1, 2, 6 : les en-têtes se reconnaissent, sans casse ni accents ; « Label » reste le libellé d’un relevé qui n’en a pas d’autre', () => {
    const de = (...h: string[]) => guessColumns(['Date', 'Libellé', 'Montant', 'Compte', ...h]);
    for (const h of ['Labels', 'label', 'ÉTIQUETTES', 'Etiquette', 'Tags', 'tag']) expect(de(h).tags, h).toBe(h);
    for (const h of ['N° de chèque', 'Numéro de chèque', 'NUMERO DE CHEQUE', 'Chèque', 'cheque']) expect(de(h).checkNumber, h).toBe(h);
    expect(de('nom de la CONNEXION').accountBank).toBe('nom de la CONNEXION');
    expect(de('Chèques impayés', 'Tagada')).not.toHaveProperty('tags');
    expect(guessColumns(['Date', 'Label', 'Montant'])).toEqual({ date: 'Date', label: 'Label', amount: 'Montant' });
  });

  it('[niveau 2] 1 : une cellule se sépare, sans vide ni doublon, la première écrite reste', () => {
    expect(readTags(' Travaux ; maison|Été, été,, TRAVAUX')).toEqual(['Travaux', 'maison', 'Été']);
    expect([readTags(''), readTags(' ; ,|')]).toEqual([[], []]);
  });

  it('[niveau 0] 1, 2, 4, 8 : sur une instance vierge, tout se garde, rien ne se nomme « non importée », et rien n’est classé', async () => {
    const s = await vierge();
    const r = await importer(s, linxo(DEUX), CC);
    expect(unreadColumns(r.rows, r.profile)).toEqual([]);
    expect(countSourceMarks(r.parsed.rows)).toEqual({ tags: 1, checkNumbers: 1 });
    expect(op(s, 'CHEQUE INVENTE')).toMatchObject({ suggestedTags: ['Travaux', 'maison', 'Été'], checkNumber: '0000012', state: 'untreated', details: 'note CHEQUE INVENTE' });
    for (const k of ['suggestedTags', 'checkNumber']) expect(op(s, 'ACHAT INVENTE')).not.toHaveProperty(k);
    expect(liveSubOperations(s.load().subOperations)).toEqual([]);
    // L'identité ne les lit pas (D09) : le même relevé, étiqueté autrement, n'apporte rien.
    const autre = await lire(s, linxo([['01', 'CHEQUE INVENTE', '-60,00', '99', 'Autre', 'Compte courant', 'Banque Alpha']]));
    const p = preparerReleve(s.load(), autre);
    expect(p.ok && p.prep.counts).toMatchObject({ exact: 1, new: 0 });
    expect(p.ok && importHasEffect(p.prep, [])).toBe(false);
  });

  it('[niveau 2] 1, 2, 6 : le profil en désigne d’autres, ou aucune ; un profil d’avant les reconnaît', async () => {
    const s = await vierge();
    const octets = txt('Date;Libellé;Montant;Mots;Labels;Chèque;Compte;Établissement;Nom de la connexion\n01/09/2026;A;-1,00;un,deux;L;7;Courant;Banque Gamma;Banque Delta\n');
    const colonnes = (changes: Record<string, string>) => (p: ImportProfile) => ({ ...p, columns: Object.entries(changes).reduce((c, [k, h]) => chooseColumn(c, k as never, h), p.columns) });
    const choisi = await lire(s, octets, {}, colonnes({ tags: 'Mots', checkNumber: '', accountBank: 'Établissement' }));
    expect(choisi.parsed.rows[0]).toMatchObject({ tags: ['un', 'deux'], accountKey: 'Courant · Banque Gamma' });
    expect(choisi.parsed.rows[0]).not.toHaveProperty('checkNumber');
    expect(unreadColumns(choisi.rows, choisi.profile)).toEqual(['Labels', 'Chèque', 'Nom de la connexion']);
    const sansBanque = await lire(s, octets, {}, colonnes({ accountBank: '' }));
    expect(sansBanque.parsed.rows[0]!.accountKey).toBe('Courant');
    // Le choix « aucune » tient au relevé suivant.
    await importer(s, octets, undefined, {}, colonnes({ checkNumber: '' }));
    expect((await lire(s, octets)).parsed.rows[0]).not.toHaveProperty('checkNumber');
    // Un profil enregistré avant : sans ces colonnes.
    const avant = alive(s.load().importProfiles)[0]!;
    s.upsert('importProfiles', { ...avant, columns: { date: 'Date', label: 'Libellé', amount: 'Montant', account: 'Compte' } });
    const relu = await lire(s, octets);
    expect([relu.isNew, relu.parsed.rows[0]]).toEqual([false, expect.objectContaining({ tags: ['L'], checkNumber: '7', accountKey: 'Courant · Banque Delta' })]);
  });
});

describe('#1098 · 3, 4, 5. ce qui se voit, et qui ne décide de rien', () => {
  const importee = (id: string, x: Partial<Operation>): Operation => ({ id, accountId: MAIN_ACCOUNT_ID, origin: 'imported', date: '2026-09-01', label: id, normalizedLabel: id.toUpperCase(), amount: -100, state: 'untreated', ...x });

  it('[niveau 2] 3, 5 : non validées tant que l’opération est non traitée ; celle qui compte montre aussi celles de sa copie, sans rien réécrire', () => {
    const l = exampleLedger();
    const copie = importee('copie', { suggestedTags: ['Été', 'Maison'], checkNumber: '0012', state: 'locked' });
    const tete = importee('tete', { suggestedTags: ['maison', 'Travaux'], checkNumber: '12', resumedOperationId: 'copie' });
    const g: Ledger = { ...l, operations: [...l.operations, copie, tete, importee('nue', {})] };
    const avant = JSON.stringify(g.operations);
    const lit = sourceMarksReader(g);
    expect(lit(tete)).toEqual({ tags: ['maison', 'Travaux', 'Été'], unvalidated: true, checkNumbers: ['12', '0012'], tagsText: 'étiquettes : maison, Travaux, Été, non validées', checkNumberText: 'chèque n° 12 et n° 0012' });
    expect(lit(copie)).toMatchObject({ tagsText: 'étiquettes : Été, Maison', unvalidated: false, checkNumberText: 'chèque n° 0012' });
    expect(lit(g.operations.find((o) => o.id === 'nue')!)).toEqual({ tags: [], unvalidated: false, checkNumbers: [], tagsText: '', checkNumberText: '' });
    expect(JSON.stringify(g.operations)).toBe(avant);
  });

  it('[niveau 2] 4 : les automatismes de l’exemple classent pareil, que les opérations en portent ou non', () => {
    const l = exampleLedger();
    const marquees = { ...l, operations: l.operations.map((o) => (o.origin === 'imported' ? { ...o, suggestedTags: [o.label], checkNumber: '1' } : o)) };
    const nu = (p: ReturnType<typeof applyAutomations>) => ({ ...p, operations: p.operations.map(({ suggestedTags: _t, checkNumber: _c, ...o }) => o) });
    expect(nu(applyAutomations(marquees))).toEqual(nu(applyAutomations(l)));
  });
});

describe('#1098 · 6. la banque d’un compte qui n’en a pas', () => {
  const de = (banque: string, mois = '09', nom = 'Livret rose') => linxo([['02', `ACHAT ${banque} ${mois}`, '-2,00', '', '', nom, banque]], mois);
  const avecLivret = async (bank?: string) => {
    const s = await vierge();
    s.upsert('accounts', { id: 'livret', name: 'Livret rose', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01', ...(bank ? { bank } : {}) });
    return s;
  };

  it('[niveau 0] elle se renseigne avec l’import, l’aperçu le dit, et le compte du même nom d’une autre banque ne s’y mêle plus', async () => {
    const s = await avecLivret();
    const lu = await lire(s, de('Banque Alpha'));
    expect(lu.profile.accountMap).toEqual({ 'Livret rose · Banque Alpha': 'livret' });
    const r = await importer(s, de('Banque Alpha'));
    expect(r.prep.accounts?.banked?.map((a) => [a.id, a.bank])).toEqual([['livret', 'Banque Alpha']]);
    expect(compte(s, 'Livret rose')).toMatchObject([{ id: 'livret', bank: 'Banque Alpha' }]);
    const suivant = await lire(s, de('Banque Bêta', '10'));
    expect(suivant.profile.accountMap['Livret rose · Banque Bêta']).toBe('create');
    expect(recognizedAccount(s.load(), suivant.parsed.accounts!, suivant.parsed.accounts![0]!)).toBeUndefined();
  });

  it('[niveau 0] une banque déjà renseignée ne change pas ; deux banques sur un même compte n’en renseignent aucune ; seule, elle s’écrit encore', async () => {
    const s = await avecLivret('Banque Gamma');
    expect((await importer(s, de('Banque Alpha'), undefined, { 'Livret rose · Banque Alpha': 'livret' })).prep.accounts?.banked).toBeUndefined();
    expect(compte(s, 'Livret rose')[0]!.bank).toBe('Banque Gamma');
    const deux = await avecLivret();
    const r = await importer(deux, linxo([['01', 'A', '-1,00', '', '', 'X', 'Banque Alpha'], ['02', 'B', '-1,00', '', '', 'Y', 'Banque Bêta']]), undefined, { 'X · Banque Alpha': 'livret', 'Y · Banque Bêta': 'livret' });
    expect(r.prep.accounts?.banked).toBeUndefined();
    expect(compte(deux, 'Livret rose')[0]!.bank).toBeUndefined();
    // Un import d'avant, sans la banque : relu, il ne reste qu'elle à écrire.
    const relu = await avecLivret();
    await importer(relu, de('Banque Alpha'));
    const { bank: _b, ...sans } = compte(relu, 'Livret rose')[0]!;
    relu.upsert('accounts', sans);
    const encore = await importer(relu, de('Banque Alpha'));
    expect([encore.apercu.operations.length, importHasEffect(encore.prep, [])]).toEqual([0, true]);
    expect(compte(relu, 'Livret rose')[0]!.bank).toBe('Banque Alpha');
  });
});

describe('#1098 · 7. un compte ignoré le reste', () => {
  const ROSE = 'Livret rose · Banque Alpha';
  it('[niveau 2] au fichier suivant, jusqu’à ce qu’on le reprenne ; il ne compte pas parmi les comptes rattachés ; ce que l’application ignore d’elle-même ne se garde pas', async () => {
    const s = await vierge();
    const r = await importer(s, linxo([...DEUX, ['03', 'SANS COMPTE', '-1,00', '', '', '', '']]), CC, { [ROSE]: '' });
    expect(r.prep.unmappedAccounts).toEqual([ROSE, '(sans compte)']);
    expect(profilsEnregistres(s.load())).toMatchObject([{ mappedAccounts: 1, profile: { accountMap: { [CC]: MAIN_ACCOUNT_ID, [ROSE]: '' } } }]);
    expect(Object.keys(alive(s.load().importProfiles)[0]!.accountMap)).not.toContain('');
    const suite = await importer(s, linxo(DEUX, '10'));
    expect([suite.prep.unmappedAccounts, suite.apercu.operations.length]).toEqual([[ROSE], 1]);
    expect(alive(s.load().importProfiles)[0]!.accountMap[ROSE]).toBe('');
    await importer(s, linxo(DEUX, '11'), undefined, { [ROSE]: 'create' });
    expect((await lire(s, linxo(DEUX, '12'))).profile.accountMap[ROSE]).toBe(compte(s, 'Livret rose')[0]!.id);
    // Une valeur absente du fichier du mois garde sa réponse.
    await importer(s, linxo(DEUX, '12'), undefined, { [ROSE]: '' });
    await importer(s, linxo(DEUX.slice(0, 1), '08'));
    expect(alive(s.load().importProfiles)[0]!.accountMap[ROSE]).toBe('');
  });
});

describe('#1098 · 9. le fichier et les paquets', () => {
  it('[niveau 0] deux appareils montrent les mêmes étiquettes, le même numéro et les mêmes comptes ignorés', async () => {
    const [a, b] = [await relie({ sqlJs }), await relie({ sqlJs })];
    await importer(a, linxo(DEUX), CC, { 'Livret rose · Banque Alpha': '' });
    await synchroniser(a, b);
    expect(op(b, 'CHEQUE INVENTE')).toEqual(op(a, 'CHEQUE INVENTE'));
    expect(op(b, 'CHEQUE INVENTE')).toMatchObject({ suggestedTags: ['Travaux', 'maison', 'Été'], checkNumber: '0000012' });
    expect(b.load().importProfiles).toEqual(a.load().importProfiles);
    const rouvert = await LedgerStore.create({ sqlJs, bytes: b.export(), verifier: true });
    expect(rouvert.load().operations).toEqual(b.load().operations);
  });

  it('[niveau 2] ce que le format refuse : une saisie qui en porte, une liste vide, une étiquette vide ou écrite deux fois, un numéro vide ; à l’écriture comme à l’ouverture', async () => {
    const s = await vierge();
    const l = exampleLedger();
    for (const key of LEDGER_KEYS) for (const row of l[key]) s.upsert(key, row as never);
    const [importee, saisie] = (['imported', 'manual'] as const).map((origin) => alive(l.operations).find((o) => o.origin === origin)!);
    const faux: Array<[Operation, string, unknown]> = [
      [importee!, 'suggestedTags', []], [importee!, 'suggestedTags', ['']], [importee!, 'suggestedTags', ['A', 'A']], [importee!, 'suggestedTags', 'A'], [importee!, 'checkNumber', ''],
      [saisie!, 'suggestedTags', ['A']], [saisie!, 'checkNumber', '12'],
    ];
    for (const [o, champ, v] of faux) {
      const col = champ === 'checkNumber' ? 'check_number' : 'suggested_tags';
      expect(() => s.upsert('operations', { ...o, [champ]: v } as Operation), `${o.origin} ${JSON.stringify(v)}`).toThrow(new RegExp(col));
      const db = new sqlJs.Database(s.export());
      db.run('PRAGMA ignore_check_constraints = 1');
      db.run(`UPDATE operations SET ${col} = ? WHERE id = ?`, [col === 'check_number' ? (v as string) : JSON.stringify(v), o.id]);
      const octets = db.export();
      db.close();
      await expect(LedgerStore.create({ sqlJs, bytes: octets, verifier: true })).rejects.toThrow(new RegExp(col));
    }
  });
});

describe('#1098 · 10. la ligne de commande', () => {
  it('[niveau 1] 3, 6, 7, 10 : elle nomme les colonnes, compte les lignes, dit la banque à renseigner, garde l’ignoré, et lit une opération', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'etiquettes-1098-'));
    const s = await vierge();
    s.upsert('accounts', { id: 'courant', name: 'Compte courant', kind: 'courant', openingBalance: 0, openingDate: '2026-01-01' });
    writeFileSync(join(cwd, 'b.sqlite'), s.export());
    writeFileSync(join(cwd, 'x.csv'), linxo(DEUX));
    const jouer = async (...args: string[]) => {
      let texte = '';
      const code = await executer(args, { cwd, sortie: (t) => (texte += t), erreur: (t) => (texte += t) });
      expect(code, texte).toBe(0);
      return JSON.parse(texte) as Record<string, any>;
    };
    const args = ['importer', 'b.sqlite', '--releve', 'x.csv', '--comptes', JSON.stringify({ 'Livret rose': '' })];
    const p = await jouer(...args);
    expect(p).toMatchObject({
      unreadColumns: [], withTags: 1, withCheckNumber: 1,
      profile: { columns: { tags: 'Labels', checkNumber: 'N° de chèque', accountBank: 'Nom de la connexion' } },
      accounts: [{ value: CC, accountId: 'courant', fillsBank: 'Banque Alpha' }, { ignored: true }],
    });
    await jouer(...args, '--valider', p['proposal']);
    const lu = await LedgerStore.create({ sqlJs, bytes: new Uint8Array(readFileSync(join(cwd, 'b.sqlite'))), verifier: true });
    expect((await jouer('operation', 'b.sqlite', '--operation', op(lu, 'CHEQUE INVENTE').id))['sourceMarks']).toEqual(sourceMarksReader(lu.load())(op(lu, 'CHEQUE INVENTE')));
    writeFileSync(join(cwd, 'x.csv'), linxo(DEUX, '10'));
    const sans = await jouer('importer', 'b.sqlite', '--releve', 'x.csv', '--profil', JSON.stringify({ columns: { tags: '', checkNumber: '' } }));
    expect(sans).toMatchObject({ unreadColumns: ['N° de chèque', 'Labels'], withTags: 0, withCheckNumber: 0, accounts: [{}, { ignored: true }], toImport: 1 });
    expect(await jouer('profils-import', 'b.sqlite')).toMatchObject({ profiles: [{ mappedAccounts: 1 }] });
  });
});
