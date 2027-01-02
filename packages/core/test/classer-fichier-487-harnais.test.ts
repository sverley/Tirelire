/**
 * Harnais d'audit de #487 (avec `apps/web/test/classer-fichier-487-ecran-harnais.test.ts`), composé des
 * tests du codeur et complété : « Classer d'après le fichier », la catégorie de la banque proposée, et la
 * ligne de commande. Données inventées (D84).
 *
 * Niveaux (D83) : 0, un import ne défait pas ce que l'utilisateur a classé ; 1, rien ne se classe sans son
 * geste (principe 4), I2, I8 et I12 ; 2, les règles du classement et de la proposition.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LedgerStore,
  alive,
  accountBalance,
  componentsOnAccount,
  ecrireImport,
  ecritureImport,
  exportBundleFor,
  fichierClasse,
  guessColumns,
  importBundle,
  indexLedger,
  lireReleve,
  liveSubOperations,
  partKey,
  preparerReleve,
  profilDuReleve,
  recognizedCategory,
  relireReleve,
  resetOperation,
  saveDivision,
  sourceCategoryProposal,
  sourceCategoryText,
  transferDoubts,
  unallocated,
  writeEcriture,
  type Automation,
  type BilanImport,
  type Category,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const NUMERO = '0007654321';

async function base(automatismes: Automation[] = [], siteId = 'base'): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId });
  const principal = s.load().accounts.find((a) => a.kind === 'principal')!;
  s.upsert('accounts', { ...principal, name: 'Courant', openingBalance: 100000, openingDate: '2026-01-01' });
  s.upsert('accounts', { ...principal, id: 'livret', name: 'Livret', kind: 'epargne', accountNumber: NUMERO, openingBalance: 0, openingDate: '2026-01-01' });
  for (const id of ['jum1', 'jum2']) s.upsert('accounts', { ...principal, id, name: 'Jumeau', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' });
  for (const [id, name] of [['t-courses', 'Courses'], ['t-vac', 'Vacances'], ['t-d1', 'Double'], ['t-d2', 'double']]) s.upsert('tirelires', { id: id!, name: name!, placement: [{ accountId: principal.id, share: { kind: 'variable' } }] as never, openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'none' }] });
  const cat = (c: Category) => s.upsert('categories', c);
  cat({ id: 'c-alim', name: 'Alimentation', nature: 'expense', tirelireId: 't-courses' });
  cat({ id: 'c-sante', name: 'Santé', nature: 'expense' });
  cat({ id: 'c-div-d', name: 'Divers', nature: 'expense' });
  cat({ id: 'c-div-r', name: 'Divers', nature: 'income' });
  cat({ id: 'c-morte', name: 'Ancienne', nature: 'expense' });
  s.remove('categories', 'c-morte');
  for (const a of automatismes) s.upsert('automations', a);
  return s;
}
const principalDe = (s: LedgerStore) => s.load().accounts.find((a) => a.kind === 'principal')!.id;

/** Importe comme l'écran : la colonne « Compte » dit « courant » ou « livret ». */
async function importer(s: LedgerStore, csv: string, classer: boolean, nom = 'r.csv'): Promise<BilanImport> {
  const releve = await lireReleve(new TextEncoder().encode(csv), nom);
  if (releve.format === 'ofx') throw new Error('csv attendu');
  const l = s.load();
  const pris = profilDuReleve(l, releve.rows, nom, 'profil');
  const r = relireReleve(l, releve.rows, pris.profile);
  const profile = { ...r.profile, accountId: principalDe(s), accountMap: r.profile.columns.account ? { courant: principalDe(s), livret: 'livret' } : {} };
  const p = preparerReleve(l, { parsed: r.parsed, profile });
  if (!p.ok) throw new Error(p.message);
  return ecrireImport(s, ecritureImport(l, { prep: p.prep, decisions: p.decisions, profile, comptes: profile.accountMap, remember: {}, classer }));
}
const op = (s: LedgerStore, label: string) => alive(s.load().operations).find((o) => o.label === label)!;
const parts = (s: LedgerStore, label: string) => liveSubOperations(s.load().subOperations).filter((x) => x.operationId === op(s, label).id);
const regle = (id: string, motif: string, action: Automation['action']): Automation => ({ id, selection: { labelPattern: motif }, action, rank: id });
const csv = (entete: string, ...l: string[]) => [entete, ...l].join('\n') + '\n';

describe('[niveau 2] #487 · les colonnes du profil', () => {
  it('« Tirelire » et « contrepartie » se proposent ; le numéro de la contrepartie ne passe pas pour le compte', () => {
    expect(guessColumns(['Date', 'Libellé', 'Montant', 'TIRELIRE', 'Numéro de compte de contrepartie', 'Compte'])).toMatchObject({ tirelire: 'TIRELIRE', transferAccount: 'Numéro de compte de contrepartie', account: 'Compte' });
    expect(guessColumns(['Date', 'Nom contrepartie', 'Compte contrepartie', 'Libellé'])).toMatchObject({ transferAccount: 'Compte contrepartie', label: 'Libellé' });
    expect(guessColumns(['Date', 'Libellé', 'Tirelires'])).not.toHaveProperty('tirelire');
    expect(fichierClasse({ columns: { date: 'D', label: 'L', subCategory: 'S' } })).toBe(true);
    expect(fichierClasse({ columns: { date: 'D', label: 'L' } })).toBe(false);
    expect(fichierClasse({ columns: { date: 'D', label: 'L', transferAccount: 'C' } })).toBe(true);
    expect(fichierClasse(undefined)).toBe(false);
  });
});

describe('[niveau 2] #487 · la ventilation', () => {
  it('sans colonne tirelire, celle de la catégorie ; les noms sans casse, accents ni blancs ; les inconnus listés ; verrouillées', async () => {
    const s = await base();
    const r = await importer(
      s,
      csv('Date;Libellé;Montant;Catégorie;Sous-Catégorie', '05/03/2026;MARCHE;-10,00;  alimentation ;Bio', '06/03/2026;PHARMA;-20,00;SANTE;', '07/03/2026;VENTE;30,00;Divers;', '08/03/2026;ACHAT;-3,00;Divers;', '09/03/2026;REMBOURSE;5,00;Santé;', '10/03/2026;MIXTE;-9,00;Alimentation=1 + Santé=2;', '11/03/2026;VIEUX;-9,00;Ancienne;', '12/03/2026;VIEUX2;-9,00;ancienne;', '13/03/2026;VIDE;-9,00;;Bio'),
      true,
    );
    expect(parts(s, 'MARCHE')).toEqual([{ id: partKey(op(s, 'MARCHE').id, 0), operationId: op(s, 'MARCHE').id, categoryId: 'c-alim', tirelireId: 't-courses', share: { kind: 'variable' } }]);
    expect(op(s, 'MARCHE')).toMatchObject({ state: 'locked', suggestedCategory: 'alimentation', suggestedSubcategory: 'Bio' });
    expect(['PHARMA', 'VENTE', 'ACHAT', 'REMBOURSE'].map((l) => parts(s, l)[0]!.categoryId)).toEqual(['c-sante', 'c-div-r', 'c-div-d', 'c-sante']);
    for (const l of ['MIXTE', 'VIEUX', 'VIDE']) expect([parts(s, l), op(s, l).state]).toEqual([[], 'untreated']);
    expect(op(s, 'VIDE')).not.toHaveProperty('suggestedCategory');
    expect(r.classement).toEqual({
      classified: 5, alreadyClassified: 0, transfersDesignated: 0, pairsFormed: 0, disagreements: [],
      unknownNames: [{ kind: 'category', name: 'alimentation / Bio', operations: 1 }, { kind: 'category', name: 'Alimentation=1 + Santé=2', operations: 1 }, { kind: 'category', name: 'Ancienne', operations: 2 }, { kind: 'category', name: 'Bio', operations: 1 }],
    });
  });

  it('avec la colonne tirelire : nommée, vide, inconnue, portée par deux', async () => {
    const s = await base();
    const r = await importer(s, csv('Date;Libellé;Montant;Catégorie;Tirelire', '05/03/2026;A;-10,00;Alimentation;vacances', '05/03/2026;B;-10,00;Alimentation;', '05/03/2026;C;-10,00;;Vacances', '05/03/2026;D;-10,00;Alimentation;Rien', '05/03/2026;E;-10,00;Alimentation;Double', '05/03/2026;F;-10,00;;'), true);
    const vu = (l: string) => parts(s, l).map((p) => [p.categoryId, p.tirelireId]);
    expect(['A', 'B', 'C', 'D', 'E', 'F'].map(vu)).toEqual([[['c-alim', 't-vac']], [['c-alim', undefined]], [[undefined, 't-vac']], [], [], []]);
    expect(r.classement).toMatchObject({ classified: 3, unknownNames: [{ kind: 'tirelire', name: 'Rien', operations: 1 }, { kind: 'tirelire', name: 'Double', operations: 1 }], disagreements: [] });
  });

  it('la chaîne l’emporte : le même, un désaccord, plusieurs lignes, une opération verrouillée sans ventilation', async () => {
    const s = await base([
      regle('a', 'PAREIL', { categoryId: 'c-alim' }),
      regle('b', 'AUTRE', { categoryId: 'c-sante' }),
      regle('c', 'PARTS', { allocation: [{ categoryId: 'c-alim', share: { kind: 'fixed', amount: -100 } }, { categoryId: 'c-sante', share: { kind: 'variable' } }] }),
      regle('d', 'VERROU', { state: 'lock', oneOff: true }),
    ]);
    const releve = csv('Date;Libellé;Montant;Catégorie', ...['PAREIL', 'AUTRE', 'PARTS', 'VERROU'].map((l) => `05/03/2026;${l};-10,00;Alimentation`), '05/03/2026;INCONNU AUTRE;-10,00;Zzz');
    const sans = await base([...s.load().automations]);
    await importer(sans, releve, false);
    const r = await importer(s, releve, true);
    expect(s.load().operations).toEqual(sans.load().operations);
    expect(s.load().subOperations).toEqual(sans.load().subOperations);
    expect(r.classement).toMatchObject({ classified: 0, alreadyClassified: 1, unknownNames: [{ name: 'Zzz', operations: 1 }] });
    expect(r.classement!.disagreements.map((d) => [d.label, d.file, d.chain])).toEqual([
      ['AUTRE', { categoryId: 'c-alim', tirelireId: 't-courses' }, { locked: false, parts: [{ categoryId: 'c-sante', amount: -1000 }] }],
      ['PARTS', { categoryId: 'c-alim', tirelireId: 't-courses' }, { locked: false, parts: [{ categoryId: 'c-alim', amount: -100 }, { categoryId: 'c-sante', amount: -900 }] }],
      ['VERROU', { categoryId: 'c-alim', tirelireId: 't-courses' }, { locked: true, parts: [] }],
    ]);
  });
});

describe('[niveau 2] #487 · les virements et les paires', () => {
  const ENTETE = 'Date;Libellé;Montant;Compte;Compte de contrepartie';
  it('par le nom ou le numéro ; soi-même et vide : pas de virement ; inconnu et homonymes listés', async () => {
    const s = await base();
    const r = await importer(s, csv(ENTETE, '05/03/2026;NOM;-10,00;courant; LIVRET ', `05/03/2026;NUMERO;-11,00;courant;${NUMERO}`, '05/03/2026;SOI;-12,00;courant;Courant', '05/03/2026;RIEN;-13,00;courant;', '05/03/2026;QUI;-14,00;courant;Ailleurs', '05/03/2026;DEUX;-15,00;courant;Jumeau'), true);
    expect(['NOM', 'NUMERO', 'SOI', 'RIEN', 'QUI', 'DEUX'].map((l) => [op(s, l).transferAccountId, op(s, l).state])).toEqual([['livret', 'locked'], ['livret', 'locked'], ...Array(4).fill([undefined, 'untreated'])]);
    expect(r.classement).toMatchObject({ classified: 0, transfersDesignated: 2, pairsFormed: 0, disagreements: [], unknownNames: [{ kind: 'account', name: 'Ailleurs', operations: 1 }, { kind: 'account', name: 'Jumeau', operations: 1 }] });
  });

  it('un virement que la chaîne a reconnu : le même, un autre compte, « pas de virement »', async () => {
    const s = await base();
    s.upsert('accounts', { ...s.load().accounts.find((a) => a.id === 'livret')!, id: 'pel', name: 'Pel' });
    const r = await importer(s, csv(ENTETE, '05/03/2026;TIRELIRE LIVRET A;-10,00;courant;Livret', '05/03/2026;TIRELIRE LIVRET B;-11,00;courant;Pel', '05/03/2026;TIRELIRE LIVRET C;-12,00;courant;'), true);
    for (const x of ['A', 'B', 'C']) expect(op(s, `TIRELIRE LIVRET ${x}`)).toMatchObject({ transferAccountId: 'livret', state: 'reconciled' });
    expect(r.classement!.transfersDesignated).toBe(1);
    expect(r.classement!.disagreements.map((d) => [d.subject, d.label, d.file, d.chain])).toEqual([
      ['transfer', 'TIRELIRE LIVRET B', { accountId: 'pel' }, { accountId: 'livret' }],
      ['transfer', 'TIRELIRE LIVRET C', {}, { accountId: 'livret' }],
    ]);
  });

  it('un virement seulement proposé (D11) : la cellule qui désigne un compte lève le doute, vide elle le laisse', async () => {
    const s = await base();
    const r = await importer(s, csv(ENTETE, `05/03/2026;VIR RECU ${NUMERO} A;10,00;courant;Livret`, `15/03/2026;VIR RECU ${NUMERO} B;11,00;courant;`, `25/03/2026;VIR RECU ${NUMERO} C;12,00;courant;Jumeau 3`), true);
    const [a, b, c] = ['A', 'B', 'C'].map((x) => op(s, `VIR RECU ${NUMERO} ${x}`));
    expect(a).toMatchObject({ transferAccountId: 'livret', state: 'locked' });
    for (const o of [b!, c!]) expect([o.transferAccountId, o.state]).toEqual([undefined, 'untreated']);
    expect(transferDoubts(s.load()).map((d) => d.operationId).sort()).toEqual([b!.id, c!.id].sort());
    expect(r).toMatchObject({ transferAccountProposals: 2, classement: { transfersDesignated: 1, disagreements: [] } });
  });

  it('les paires : à deux jours près, la plus proche, jamais à égalité ; un nouvel import n’y change rien', async () => {
    const s = await base();
    const r = await importer(
      s,
      csv(ENTETE, '05/03/2026;D1;-10,00;courant;Livret', '07/03/2026;C1;10,00;livret;Courant', '05/04/2026;D2;-20,00;courant;Livret', '08/04/2026;C2;20,00;livret;Courant', '10/05/2026;D3;-30,00;courant;Livret', '09/05/2026;C3A;30,00;livret;Courant', '11/05/2026;C3B;30,00;livret;Courant', '10/06/2026;D4;-40,00;courant;Livret', '10/06/2026;C4;40,00;livret;'),
      true,
    );
    expect(op(s, 'D1')).toMatchObject({ transferOperationId: op(s, 'C1').id, state: 'locked' });
    expect(op(s, 'C1')).toMatchObject({ transferOperationId: op(s, 'D1').id, transferAccountId: principalDe(s), state: 'locked' });
    for (const l of ['D2', 'C2', 'D3', 'C3A', 'C3B', 'D4', 'C4']) expect(op(s, l).transferOperationId, l).toBeUndefined();
    expect(r.classement).toMatchObject({ transfersDesignated: 8, pairsFormed: 1 });
    const avant = ['D1', 'C1', 'D2', 'C2', 'D3'].map((x) => op(s, x));
    await importer(s, csv(ENTETE, '20/06/2026;NEUVE;-1,00;courant;'), false);
    expect(['D1', 'C1', 'D2', 'C2', 'D3'].map((x) => op(s, x))).toEqual(avant);
  });
});

describe('[niveau 1] #487 · I2 sur une paire', () => {
  it('les deux côtés nomment la tirelire : chaque compte compte le virement une fois, et son non affecté ne bouge pas', async () => {
    const s = await base();
    const r = await importer(s, csv('Date;Libellé;Montant;Compte;Tirelire;Contrepartie', '05/03/2026;D;-10,00;courant;Vacances;Livret', '06/03/2026;C;10,00;livret;Vacances;Courant'), true);
    expect(r.classement).toMatchObject({ classified: 2, transfersDesignated: 2, pairsFormed: 1 });
    const l = s.load();
    const idx = indexLedger(l);
    const lu = (id: string) => {
      const a = l.accounts.find((x) => x.id === id)!;
      return [accountBalance(a, l, '2026-03-31'), componentsOnAccount(a, idx, '2026-03-31'), unallocated(a, l, idx, '2026-03-31')];
    };
    expect([lu(principalDe(s)), lu('livret')]).toEqual([[99000, -1000, 100000], [1000, 1000, 0]]);
  });
});

describe('[niveau 1] #487 · décochée, et ce qui dure', () => {
  const releve = csv('Date;Libellé;Montant;Catégorie;Tirelire;Contrepartie', '05/03/2026;A;-10,00;Alimentation;Vacances;', '06/03/2026;B;-10,00;Santé;;Livret');
  it('décochée : non traitées, sans ventilation ni virement, aucun bilan de classement ; le profil garde ses colonnes', async () => {
    const s = await base();
    const r = await importer(s, releve, false);
    expect(r).not.toHaveProperty('classement');
    expect(s.load().subOperations).toEqual([]);
    for (const l of ['A', 'B']) expect(op(s, l)).toMatchObject({ state: 'untreated' });
    expect(op(s, 'B').transferAccountId).toBeUndefined();
    expect(s.load().importProfiles[0]!.columns).toMatchObject({ tirelire: 'Tirelire', transferAccount: 'Contrepartie' });
    await expect(LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true })).resolves.toBeTruthy();
  });

  it('[niveau 0] un nouvel import, décochée, garde ce que le fichier a classé, même contre un automatisme ; ce qui était en base ne bouge pas', async () => {
    const s = await base();
    await importer(s, csv('Date;Libellé;Montant;Catégorie', '01/02/2026;DEJA;-1,00;Santé'), false);
    await importer(s, releve, true);
    expect([parts(s, 'DEJA'), op(s, 'DEJA').state]).toEqual([[], 'untreated']);
    const avant = [op(s, 'A'), parts(s, 'A'), op(s, 'B'), parts(s, 'B')];
    s.upsert('automations', regle('z', '^A$', { categoryId: 'c-sante' }));
    await importer(s, csv('Date;Libellé;Montant;Catégorie;Tirelire;Contrepartie', '05/03/2026;A;-10,00;Santé;;', '09/03/2026;NEUVE;-1,00;;;'), false);
    expect([op(s, 'A'), parts(s, 'A'), op(s, 'B'), parts(s, 'B')]).toEqual(avant);
  });

  it('deux instances, le même relevé, la case cochée : les mêmes parts, et aucun conflit sur elles', async () => {
    const depart = (await base()).export();
    const [a, b] = await Promise.all(['ia', 'ib'].map((siteId) => relie({ sqlJs: SQL, bytes: depart, instance: { siteId } as never })));
    await importer(a!, releve, true);
    await importer(b!, releve, true);
    expect(b!.load().subOperations).toEqual(a!.load().subOperations);
    const recu = importBundle(b!, exportBundleFor(a!, undefined));
    expect(recu.conflicts).toEqual([]);
    expect(b!.load().subOperations).toEqual(a!.load().subOperations);
    expect(b!.load().operations).toEqual(a!.load().operations);
  });
});

describe('[niveau 2] #487 · la catégorie de la banque se propose', () => {
  it('la sous-catégorie d’abord, sinon la catégorie ; la même reconnaissance que la case ; accepter puis remettre à zéro', async () => {
    const s = await base();
    await importer(s, csv('Date;Libellé;Montant;Catégorie;Sous-Catégorie', '05/03/2026;SOUS;-10,00;Santé;ALIMENTATION', '05/03/2026;CAT;-10,00;Santé;Zzz', '05/03/2026;NUL;-10,00;Ancienne;Zzz', '05/03/2026;HOMO;10,00; divers;', '05/03/2026;SANS;-10,00;;'), false);
    const p = (l: string) => sourceCategoryProposal(s.load(), op(s, l));
    expect(p('SOUS')).toEqual({ categoryId: 'c-alim', name: 'Alimentation', tirelireId: 't-courses' });
    expect([p('CAT')?.categoryId, p('NUL'), p('HOMO')?.categoryId, p('SANS')]).toEqual(['c-sante', undefined, 'c-div-r', undefined]);
    expect(['SOUS', 'CAT', 'HOMO', 'SANS'].map((l) => sourceCategoryText(op(s, l)))).toEqual(['Santé / ALIMENTATION', 'Santé / Zzz', 'divers', '']);
    const { categoryId, tirelireId } = p('SOUS')!;
    const e = saveDivision(s.load(), op(s, 'SOUS').id, [{ categoryId, tirelireId: tirelireId!, share: { kind: 'variable' } }], { oneOff: false });
    if (!e.ok) throw new Error(e.message);
    writeEcriture(s, e.ecriture);
    expect(p('SOUS')).toBeUndefined();
    writeEcriture(s, resetOperation(s.load(), op(s, 'SOUS').id));
    expect(p('SOUS')).toBeDefined();
    expect(op(s, 'SOUS').state).toBe('untreated');
  });

  it('deux homonymes que la nature ne départage pas ne se reconnaissent pas', () => {
    const c = (id: string, nature: Category['nature']): Category => ({ id, name: 'Même', nature });
    expect(recognizedCategory([c('1', 'expense'), c('2', 'expense')], 'même', -1)).toBeUndefined();
    expect(recognizedCategory([c('1', 'income'), c('2', 'income')], 'même', -1)).toBeUndefined();
    expect(recognizedCategory([c('1', 'income')], ' MEME ', -1)?.id).toBe('1');
    expect(recognizedCategory([c('1', 'income')], '  ', -1)).toBeUndefined();
  });
});

describe('[niveau 1] #487 · par la ligne de commande', () => {
  async function jouer(args: string[], cwd: string) {
    let sortie = '';
    let erreur = '';
    const code = await executer(args, { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
  }
  it('le choix de la demande : la proposition et l’écriture rendent le bilan de l’écran ; refusé sans colonne ou pour un OFX ; la proposition de la banque se lit et s’accepte', async () => {
    const s = await base();
    const releve = csv('Date;Libellé;Montant;Catégorie;Contrepartie', '05/03/2026;A;-10,00;Alimentation;', '06/03/2026;B;-10,00;Zzz;Livret', '07/03/2026;TIRELIRE LIVRET;-5,00;;');
    const cwd = mkdtempSync(join(tmpdir(), 'tirelire-487-'));
    writeFileSync(join(cwd, 'b.sqlite'), s.export());
    writeFileSync(join(cwd, 'r.csv'), releve);
    writeFileSync(join(cwd, 'nu.csv'), 'Date;Libellé;Montant\n05/03/2026;A;-1,00\n');
    writeFileSync(join(cwd, 'r.ofx'), `OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>${NUMERO}</BANKACCTFROM><BANKTRANLIST><STMTTRN><DTPOSTED>20260305<TRNAMT>-1.00<NAME>A</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`);
    const cible = ['--compte-cible', principalDe(s)];
    const args = ['importer', 'b.sqlite', '--releve', 'r.csv', ...cible, '--classer-d-apres-le-fichier'];
    expect((await jouer(args.slice(0, -1), cwd)).json()['report']).not.toHaveProperty('classement');
    const p = await jouer(args, cwd);
    expect(p.code, p.erreur).toBe(0);
    const c = p.json()['report']['classement'];
    const ecran = await importer(s, releve, true);
    expect(c).toMatchObject(JSON.parse(JSON.stringify(ecran.classement)));
    expect(c).toMatchObject({ classified: 1, transfersDesignated: 1, unknownNames: [{ kind: 'category', name: 'Zzz', operations: 1 }] });
    expect(c['disagreements'][0]).toMatchObject({ subject: 'transfer', chain: { accountName: 'Livret' }, file: {} });
    for (const nom of ['nu.csv', 'r.ofx']) {
      const x = await jouer(['importer', 'b.sqlite', '--releve', nom, ...(nom === 'nu.csv' ? cible : []), '--classer-d-apres-le-fichier'], cwd);
      expect([x.code, x.erreur]).toEqual([2, expect.stringMatching(/rien ne se classe/)]);
    }
    writeFileSync(join(cwd, 'classe.sqlite'), readFileSync(join(cwd, 'b.sqlite')));
    const memes = ['importer', 'classe.sqlite', ...args.slice(2)];
    const ecrit = await jouer([...memes, '--valider', (await jouer(memes, cwd)).json()['proposal']], cwd);
    expect(ecrit.code, ecrit.erreur).toBe(0);
    expect(ecrit.json()['report']['classement']).toEqual(c);
    const lignes = (l: ReturnType<LedgerStore['load']>) => [l.operations, l.subOperations];
    expect(lignes((await LedgerStore.create({ sqlJs: SQL, bytes: readFileSync(join(cwd, 'classe.sqlite')) })).load())).toEqual(lignes(s.load()));
    const sans = args.slice(0, -1);
    const q = (await jouer(sans, cwd)).json();
    expect((await jouer([...sans, '--valider', q['proposal']], cwd)).code).toBe(0);
    const id = op(s, 'A').id;
    const lu = (await jouer(['operation', 'b.sqlite', '--operation', id], cwd)).json();
    expect(lu['sourceCategory']).toMatchObject({ text: 'Alimentation', proposal: { categoryId: 'c-alim', tirelireId: 't-courses' } });
    const v = ['ventiler', 'b.sqlite', '--operation', id, '--parts', JSON.stringify([{ kind: 'variable', categoryId: 'c-alim', tirelireId: 't-courses' }])];
    expect((await jouer([...v, '--valider', (await jouer(v, cwd)).json()['proposal']], cwd)).code).toBe(0);
    expect((await jouer(['operation', 'b.sqlite', '--operation', id], cwd)).json()).toMatchObject({ operation: { state: 'locked' }, sourceCategory: { proposal: null } });
  });
});
