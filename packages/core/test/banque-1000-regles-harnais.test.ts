// Harnais d'audit de #1000, hors registre : la règle, l'accord, les liens, la lecture et ses échecs.
// Tests du codeur retenus et complétés par l'auditeur ; au registre, sous I7 et I8 : `banque-1000-harnais.test.ts`.
// Le nom de chaque test commence par les points du « Fait quand » qu'il tranche. Banque simulée, données inventées (D84).
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { cheminInstance } from '../bin/commandes.js';
import { JOUR_DE_L_EXEMPLE, acceptSamePair, addDays, alive, bankReadingPlan, bankRow, bankStatement, linkBankAccount, openBankSession, readBankAccounts, readBanking, readBankKey, removeBank, requestBankAccess, sameOperationPairs, saveBankApp, type BankTransaction, type LedgerStore, writeEcriture } from '../src/index.js';
import { P, NOM, J, banque, terminal, pret, BANQUE, MAINTENANT, synchroniser, accorder, plan, lire, lireEtImporter, importerCsv, solde, decor, banqueNeuve, CORPS_DE_LA_CLE, AUTRE, envoi, LIRE, DEMANDER, FINIR, finie, pendant, deuxBanques } from './banque-1000-essai.js';
import { APP, BanqueSimulee, CODE, lireJeton, op, PEM, PEM_PKCS1, RETOUR } from './banque-simulee-1000.js';

banqueNeuve();

describe('[niveau 2] #1000 · 1, 2. renseigner', () => {
  it('1 · la clé, l’identifiant du nom du fichier et l’adresse se gardent à côté du fichier ; rien ne part, et la commande dit que le .pem peut être supprimé', async () => {
    const t = await terminal();
    const avant = readFileSync(t.fichier);
    const r = await t.renseigner();
    expect(r.json()).toMatchObject({ appId: APP, redirectUrl: RETOUR, text: expect.stringContaining('peut être supprimé') });
    expect([banque.appels.length, readFileSync(t.fichier).equals(avant), statSync(cheminInstance(t.fichier)).mode & 0o777]).toEqual([0, true, 0o600]);
    writeFileSync(join(t.cwd, 'cle.pem'), PEM_PKCS1);
    expect((await t.jouer('renseigner-banque', '--fichier-cle', 'cle.pem')).code).toBe(2);
    expect((await t.jouer('renseigner-banque', '--fichier-cle', 'cle.pem', '--identifiant', APP)).code).toBe(0);
    expect((await t.valider('banques', '--pays', 'FR')).json()['banks'].map((b: any) => [b.name, b.longestAccessDays])).toEqual([[NOM, 180], ['Autre banque', 90]]);
  });

  it('2 · le jeton : signé de la clé, l’identifiant, les valeurs demandées, dix minutes au plus', async () => {
    const t = await pret();
    expect(t).toBeTruthy();
    for (const a of banque.appels) {
      const j = lireJeton(a.jeton) as any;
      expect(j).toMatchObject({ signe: true, tete: { alg: 'RS256', kid: APP }, corps: { iss: 'enablebanking.com', aud: 'api.enablebanking.com' } });
      expect(j.corps.iat).toBe(Math.floor(Date.now() / 1000));
      expect(j.corps.exp - j.corps.iat).toBeLessThanOrEqual(600);
    }
  });
});

describe('[niveau 2] #1000 · 3 à 5, 8. l’accord, et les comptes', () => {
  it('3 · le tour complet : particulier, la plus longue durée moins un jour, aucun solde', async () => {
    const t = await pret();
    const auth = banque.appels.find((a) => a.chemin === '/auth')!.body;
    expect(auth).toMatchObject({ psu_type: 'personal', aspsp: { name: NOM, country: 'FR' }, redirect_url: RETOUR, access: { balances: false, transactions: true, valid_until: new Date(Date.now() + 179 * 86_400_000).toISOString() } });
    expect(banque.appels.some((a) => a.chemin.includes('balances'))).toBe(false);
    const n = banque.appels.length;
    expect(await t.etat()).toMatchObject({ configured: true, appId: APP, request: null, banks: [{ name: NOM, ended: false, accounts: [{ key: 'h-courant', accountId: P }] }] });
    vi.setSystemTime(Date.now() + 181 * 86_400_000);
    expect((await t.etat())['banks'][0].ended).toBe(true);
    expect(banque.appels.length).toBe(n);
  });

  it('4, 8 · deux banques, chacune son accord ; un nouvel accord ne remplace que le sien, et le lien se retrouve', async () => {
    const t = await pret();
    await t.accorder('Autre banque');
    const avant = JSON.parse(t.instance().local['banque']!).banks;
    await t.accorder();
    const apres = JSON.parse(t.instance().local['banque']!).banks;
    expect(apres.map((b: any) => b.name)).toEqual([NOM, 'Autre banque']);
    expect(apres[1]).toEqual(avant[1]);
    expect(apres[0].sessionId).not.toBe(avant[0].sessionId);
    expect(apres[0].links).toEqual({ 'h-courant': P });
  });

  it('5 · ce qui empêche l’accord se dit, sans rien changer d’autre', async () => {
    const t = await pret();
    const sansDemande = await t.jouer('terminer-accord', '--adresse', `${RETOUR}?state=x&code=${CODE}`);
    expect([sansDemande.code, sansDemande.erreur]).toEqual([1, expect.stringContaining('Aucune demande')]);
    await t.valider('demander-accord', '--banque', NOM, '--pays', 'fr');
    const garde = t.instance().local['banque'];
    const n = banque.appels.length;
    const dits = [
      await t.jouer('terminer-accord', '--adresse', `${RETOUR}?state=autre&code=${CODE}`),
      await t.jouer('terminer-accord', '--adresse', banque.retour('error=access_denied')),
      await t.jouer('terminer-accord', '--adresse', banque.retour('')),
    ];
    expect(dits.map((d) => d.code)).toEqual([1, 1, 1]);
    expect(banque.appels.length).toBe(n);
    const refuse = await t.valider('terminer-accord', '--adresse', banque.retour('code=perime-invente'));
    banque.comptes = [];
    const vide = await t.valider('terminer-accord', '--adresse', banque.retour());
    expect([refuse.code, vide.code, vide.erreur]).toEqual([3, 3, expect.stringContaining('panneau d’Enable Banking')]);
    expect(refuse.dit).not.toContain('perime-invente');
    expect(new Set([sansDemande, ...dits, refuse, vide].map((d) => d.erreur)).size).toBe(6);
    expect(t.instance().local['banque']).toBe(garde);
  });

  it('8 · deux comptes ne vont pas au même, une autre devise à aucun ; le lien n’écrit rien dans le fichier ; un compte disparu se dit', async () => {
    banque.comptes = [{ hash: 'h-1', operations: [] }, { hash: 'h-2', operations: [] }, { hash: 'h-usd', currency: 'USD', operations: [] }];
    const t = await terminal();
    await t.renseigner();
    await t.accorder();
    const avant = readFileSync(t.fichier);
    const lier = (cle: string, id: string) => t.jouer('rattacher-compte', '--banque', NOM, '--compte-banque', cle, '--compte', id);
    expect((await lier('h-1', P)).code).toBe(0);
    expect((await lier('h-2', P)).code).toBe(1);
    expect((await lier('h-usd', P)).erreur).toContain('USD');
    expect((await lier('h-1', '')).code).toBe(0);
    expect((await t.jouer('lire-banque', '--vers', 'l.json')).code).toBe(1);
    expect((await lier('h-2', P)).code).toBe(0);
    expect(readFileSync(t.fichier).equals(avant)).toBe(true);
    expect((await t.jouer('lire-banque', '--vers', 'l.json')).json()).toMatchObject({ toRead: [{ key: 'h-2' }], notRead: [{ key: 'h-1', reason: 'notLinked' }, { key: 'h-usd', reason: 'currency' }] });
  });
});

describe('[niveau 2] #1000 · 6, 7. la règle : ce qu’une opération devient', () => {
  const T = op('2026-03-05', '-12.30', 'CARTE X1 EPICERIE') as BankTransaction;
  const ligne = (plus: Record<string, unknown>) => bankRow({ ...T, ...plus } as BankTransaction, 7, 'h');

  it('6 · la date, sa comptabilisation, le montant et le sens', () => {
    expect(ligne({})).toEqual({ row: { line: 7, date: '2026-03-05', label: 'CARTE X1 EPICERIE', amount: -1230, accountKey: 'h' } });
    expect(ligne({ transaction_date: '2026-03-02' })).toMatchObject({ row: { date: '2026-03-02', valueDate: '2026-03-05' } });
    expect(ligne({ transaction_date: null })).toMatchObject({ row: { date: '2026-03-05' } });
    expect(ligne({ transaction_date: null, booking_date: '', value_date: '2026-03-06' })).toMatchObject({ row: { date: '2026-03-06' } });
    expect(ligne({ credit_debit_indicator: 'CRDT' })).toMatchObject({ row: { amount: 1230 } });
    for (const [amount, cents] of [['5', 500], ['5.1', 510], ['5.10000', 510], [5.1, 510], ['0.00', 0]] as const) expect(ligne({ transaction_amount: { amount, currency: 'EUR' }, credit_debit_indicator: 'CRDT' })).toMatchObject({ row: { amount: cents } });
  });

  it('6 · le libellé, dans l’ordre des défauts, et le libellé complet', () => {
    const autre = { creditor: { name: 'Épicerie du Coin' }, debtor: { name: 'M. Inventé' } };
    expect(ligne({ ...autre, remittance_information: [' VIR ', '', 'LOYER '] })).toMatchObject({ row: { label: 'VIR LOYER', fullLabel: 'VIR LOYER Épicerie du Coin' } });
    expect(ligne({ ...autre, credit_debit_indicator: 'CRDT' })).toMatchObject({ row: { fullLabel: 'CARTE X1 EPICERIE M. Inventé' } });
    expect(ligne({ ...autre, remittance_information: ['CB EPICERIE DU COIN 12'] })).not.toHaveProperty('row.fullLabel');
    expect(ligne({ ...autre, remittance_information: [] })).toEqual({ row: { line: 7, date: '2026-03-05', label: 'Épicerie du Coin', amount: -1230, accountKey: 'h' } });
    expect(ligne({ remittance_information: null, bank_transaction_code: { description: 'Frais' } })).toMatchObject({ row: { label: 'Frais' } });
    expect(ligne({ remittance_information: [' '] })).toMatchObject({ row: { label: 'Opération sans libellé' } });
  });

  it('7 · ce qui n’est pas comptabilisé s’écarte ; ce qui ne se lit pas se dit, avec sa raison', () => {
    for (const status of ['PDNG', 'HOLD', undefined]) expect(ligne({ status })).not.toHaveProperty('row');
    expect(ligne({ transaction_date: null, booking_date: null })).toEqual({ error: 'Date absente.' });
    expect(ligne({ transaction_date: '2026-02-31' })).toMatchObject({ error: expect.stringContaining('2026-02-31') });
    expect(ligne({ transaction_date: null, booking_date: '2026-02-31', value_date: '2026-03-01' })).toHaveProperty('error');
    expect(ligne({ booking_date: '2026-02-31' })).toEqual({ row: { line: 7, date: '2026-03-05', label: 'CARTE X1 EPICERIE', amount: -1230, accountKey: 'h' } });
    for (const amount of [undefined, '', '12,30', '12.345', 'abc', '1e3']) expect(ligne({ transaction_amount: { amount, currency: 'EUR' } })).toMatchObject({ error: expect.stringContaining('Montant') });
    expect(ligne({ transaction_amount: { amount: '5.00', currency: 'USD' } })).toMatchObject({ error: expect.stringContaining('USD') });
    expect(ligne({ credit_debit_indicator: undefined })).toMatchObject({ error: expect.stringContaining('Sens absent') });
    const { lecture, pending } = bankStatement([{ bank: BANQUE, key: 'h', name: 'C', currency: 'EUR', transactions: [T, { ...T, status: 'PDNG' }, { ...T, transaction_date: 'x' }, T] }]);
    expect([lecture.rows.map((r) => r.line), lecture.errors.map((e) => e.line), pending.length]).toEqual([[1, 4], [3], 1]);
  });
});

describe('[niveau 2] #1000 · 9 à 11. lire un compte en entier, ou pas du tout', () => {
  it('9 · depuis dix jours avant la dernière importée, sinon le solde initial, sinon tout ; une date donnée ne fait que remonter', async () => {
    const { banque, a } = await decor([]);
    await accorder(a, banque);
    const derniere = alive(a.load().operations).filter((o) => o.origin === 'imported' && o.accountId === P).map((o) => o.date).sort().at(-1)!;
    expect(plan(a)[0]).toMatchObject({ accountId: P, lastImported: derniere, from: addDays(derniere, -10) });
    expect(plan(a, '2020-01-01')[0]!.from).toBe('2020-01-01');
    expect(plan(a, derniere)[0]!.from).toBe(addDays(derniere, -10));
    for (const o of alive(a.load().operations)) if (o.origin === 'imported' && o.accountId === P) a.remove('operations', o.id);
    const compte = a.load().accounts.find((x) => x.id === P)!;
    expect(plan(a)[0]!.from).toBe(compte.openingDate);
    const { openingDate: _d, openingBalance: _s, ...sans } = compte;
    a.upsert('accounts', sans);
    expect(plan(a)[0]).not.toHaveProperty('from');
    await lire(a, banque);
    expect(banque.appels.at(-1)!.query).toEqual({ strategy: 'longest' });
  });

  it('9 · la banque refuse de remonter aussi loin : relue au plus loin permis, et dit', async () => {
    const { banque, a } = await decor([op(J(100), '-1.00', 'TROP VIEUX'), op(J(20), '-2.00', 'GARDE')]);
    await accorder(a, banque);
    banque.plusLoin = J(90);
    const { reading } = await lire(a, banque, J(200));
    expect(reading.accounts[0]).toMatchObject({ from: J(200), shortened: true, transactions: [expect.objectContaining({ remittance_information: ['GARDE'] })] });
  });

  it('10 · toutes les pages se lisent, une vide au milieu comprise ; une page manque : rien de ce compte, les autres restent', async () => {
    const { banque, a } = await decor([1, 2, 3, 4, 5].map((n) => op(J(n), `-${n}.00`, `PAIEMENT ${n}`)));
    banque.comptes.push({ hash: 'h-livret', operations: [op(J(1), '3.00', 'INTERETS')] });
    await accorder(a, banque);
    const autre = alive(a.load().accounts).find((x) => x.id !== P)!.id;
    expect(linkBankAccount(a, a.load(), BANQUE, 'h-livret', autre)).toBeUndefined();
    banque.taillePage = 2;
    banque.interception = (x) => (x.query['continuation_key'] === '2' ? BanqueSimulee.json({ transactions: [], continuation_key: '2bis' }) : undefined);
    const repondre = banque.interception;
    banque.interception = (x) => (x.query['continuation_key'] === '2bis' ? BanqueSimulee.json({ transactions: banque.comptes[0]!.operations.slice(2), continuation_key: null }) : repondre(x));
    expect((await lire(a, banque)).reading.accounts.map((c) => c.transactions.length)).toEqual([5, 1]);
    for (const [panne, raison] of [
      ['coupe', 'unreachable'],
      [BanqueSimulee.erreur('ASPSP_RATE_LIMIT_EXCEEDED', 429), 'limit'],
      [BanqueSimulee.erreur('EXPIRED_SESSION', 401), 'ended'],
      [BanqueSimulee.json({ transactions: [], continuation_key: '2' }), 'unreadable'],
      [new Response('<html>'), 'unreadable'],
    ] as const) {
      const [x, y] = [a.getLocal('banque'), plan(a)];
      banque.interception = (q) => (q.query['continuation_key'] ? (typeof panne === 'string' ? panne : panne.clone()) : undefined);
      const { reading, outcomes } = await readBankAccounts(a, y, { fetch: banque.fetch, now: () => MAINTENANT });
      expect(outcomes[0]).toMatchObject({ failure: { reason: raison } });
      expect(reading.accounts.map((c) => c.key)).toEqual(raison === 'limit' || raison === 'unreadable' ? ['h-livret'] : []);
      a.setLocal('banque', x);
    }
  });
});

describe('[niveau 2] #1000 · 9 à 12, 16. lire, importer, voir', () => {
  it('12, 13 · la lecture va dans un fichier, que l’import prend sans nouvelle requête ; relue, rien n’est à importer', async () => {
    const t = await pret();
    const l = await t.valider('lire-banque', '--vers', 'lecture.json');
    expect(l.code, l.erreur).toBe(0);
    expect(l.json()).toMatchObject({ read: [{ operations: 2, pending: [{ label: 'A VENIR' }], unreadable: [expect.stringContaining('2026-02-31')] }], failed: [], text: expect.stringMatching(/en clair.*supprimez-le/) });
    const ecrit = readFileSync(join(t.cwd, 'lecture.json'), 'utf8');
    for (const s of [APP, CODE, 'uid-', 'entry_reference', 'ref-', 'Bearer', ...banque.sessions.keys(), ...CORPS_DE_LA_CLE]) expect(ecrit).not.toContain(s);
    expect((await t.jouer('lire-banque', '--vers', 'lecture.json')).code).toBe(2);
    expect(readFileSync(join(t.cwd, 'lecture.json'), 'utf8')).toBe(ecrit);
    const n = banque.appels.length;
    const p = await t.jouer('importer', '--releve', 'lecture.json');
    expect(p.code, p.erreur).toBe(0);
    expect(p.json()).toMatchObject({ releve: { format: 'bank' }, readable: 2, pending: [{ label: 'A VENIR' }], unreadable: [{ line: 4 }], accounts: [{ value: 'h-courant', accountId: P, bankAccount: { currency: 'EUR' } }], toImport: 2 });
    expect(p.json()['changes'].map((c: any) => c.table)).not.toContain('accounts');
    expect(p.json()['changes'].map((c: any) => c.table)).not.toContain('import_profiles');
    expect((await t.jouer('importer', '--releve', 'lecture.json', '--valider', p.json()['proposal'])).code).toBe(0);
    expect(banque.appels.length).toBe(n);
    const apres = readFileSync(t.fichier);
    expect((await t.valider('lire-banque', '--vers', 'encore.json')).code).toBe(0);
    const encore = await t.jouer('importer', '--releve', 'encore.json');
    expect([encore.code, encore.erreur]).toEqual([1, expect.stringContaining('2 déjà connue(s)')]);
    expect(readFileSync(t.fichier).equals(apres)).toBe(true);
  });

  it('9 · la banque refuse de remonter aussi loin : la commande dit depuis quand la lecture porte', async () => {
    const t = await pret();
    banque.plusLoin = J(90);
    const r = await t.valider('lire-banque', '--vers', 'l.json', '--depuis', J(400));
    expect(r.code, r.erreur).toBe(0);
    expect(r.json()['read']).toMatchObject([{ from: J(400), shortened: { firstDay: J(2), text: expect.stringContaining(`la lecture porte depuis le ${J(2)}`) } }]);
  });

  it('9, 10, 11 · ce qui manque se dit, chacun par son message ; rien n’est écrit d’un compte à moitié lu', async () => {
    const t = await pret();
    expect((await t.jouer('lire-banque', '--vers', 'x.json', '--depuis', JOUR_DE_L_EXEMPLE)).code).toBe(1);
    const messages = [];
    for (const panne of [
      BanqueSimulee.erreur('ASPSP_RATE_LIMIT_EXCEEDED', 429), BanqueSimulee.erreur('UNAUTHORIZED_ACCESS', 401), 'coupe' as const, new Response('<html>'),
      BanqueSimulee.erreur('ERREUR_JAMAIS_VUE', 422), new Response(null, { status: 302, headers: { location: 'https://ailleurs.invalid' } }), BanqueSimulee.erreur('EXPIRED_SESSION', 401),
    ]) {
      banque.interception = () => panne;
      const r = await t.valider('lire-banque', '--vers', 'x.json');
      expect([r.code, r.json()['written'], existsSync(join(t.cwd, 'x.json'))]).toEqual([3, null, false]);
      messages.push(r.json()['failed'][0].text);
    }
    expect(new Set(messages).size).toBe(7);
    expect(messages[4]).toContain('ERREUR_JAMAIS_VUE');
    expect(messages[6]).toContain('demander-accord');
    // L'accord que le service a dit fini l'est aussi dans l'état, et ne se relit plus.
    expect((await t.etat())['banks'][0].ended).toBe(true);
    expect((await t.jouer('lire-banque', '--vers', 'x.json')).code).toBe(1);
  });

  it('16 · sans banque renseignée, l’état le dit et réussit', async () => {
    const t = await terminal();
    const r = await t.jouer('banque');
    expect([r.code, r.json()['configured'], banque.appels.length]).toEqual([0, false, 0]);
  });
});

describe('[niveau 2] #1000 · 15. une lecture et un fichier', () => {
  const JOURS = [op(J(2), '-41.20', 'CARTE LIBRAIRIE INVENTEE'), op(J(1), '15.00', 'REMBOURSEMENT INVENTE')];
  const CSV: Array<[string, string, string]> = [[J(2), 'CB LIBRAIRIE INVENTEE', '-41.20'], [J(1), 'VIR REMBOURSEMENT INVENTE', '15.00']];
  it.each([true, false])('15 · entre une lecture et un fichier, à l’aperçu : proposé une fois, dans un sens comme dans l’autre (banque d’abord : %s)', async (banqueDAbord) => {
    const { banque, a } = await decor(JOURS);
    await accorder(a, banque);
    const avant = solde(a.load());
    const probable = banqueDAbord ? (await lireEtImporter(a, banque), (await importerCsv(a, CSV)).probable) : (await importerCsv(a, CSV), (await lireEtImporter(a, banque)).counts.probable);
    expect(probable).toBe(2);
    expect(solde(a.load())).toBe(avant - 4120 + 1500);
  });

  it('15 · après la synchronisation, chaque mouvement se propose une fois ; acceptées, les soldes d’un seul relevé', async () => {
    const { banque, a, b } = await decor(JOURS);
    await accorder(a, banque);
    const avant = solde(a.load());
    await lireEtImporter(a, banque);
    await importerCsv(b, CSV);
    synchroniser(a, b);
    const paires = () => sameOperationPairs(b.load()).filter((p) => b.load().operations.find((o) => o.id === p.firstId)!.label.includes('INVENTE'));
    expect(paires()).toHaveLength(2);
    for (let p = paires()[0]; p; p = paires()[0]) {
      const r = acceptSamePair(b.load(), p.firstId, p.secondId);
      if (!r.ok) throw new Error(r.message);
      writeEcriture(b, r.patch);
    }
    synchroniser(a, b);
    for (const s of [a, b]) expect(solde(s.load())).toBe(avant - 4120 + 1500);
  });
});

const OPS = [op(J(1), '-10.00', 'CARTE INVENTEE')];

describe('[niveau 2] #1000 · 27. ce qui change pendant une requête reste', () => {
  it('27 · lire : un nouvel accord n’est pas dit fini ; un lien ôté le reste', async () => {
    for (const [geste, verifier] of [
      [(s, b) => accorder(s, b), (s) => expect(readBanking(s)!.banks.map((b) => b.ended)).toEqual([undefined, undefined])],
      [(s) => linkBankAccount(s, s.load(), BANQUE, 'h-courant', ''), (s) => expect(readBanking(s)!.banks[0]).toMatchObject({ ended: true, links: { 'h-courant': '' } })],
    ] as Array<[(s: LedgerStore, b: BanqueSimulee) => unknown, (s: LedgerStore) => void]>) {
      const { banque, a } = await deuxBanques();
      const plans = plan(a).filter((p) => p.bank.name === BANQUE.name);
      expect(plans.map((p) => p.skipped)).toEqual([undefined]);
      pendant(banque, LIRE, () => geste(a, banque), finie);
      await readBankAccounts(a, plans, envoi(banque));
      verifier(a);
    }
  });

  it('27 · demander un accord : un lien et un autre accord restent', async () => {
    const { banque, a } = await deuxBanques();
    pendant(banque, DEMANDER, () => linkBankAccount(a, a.load(), AUTRE, 'h-courant', ''));
    await requestBankAccess(a, BANQUE, envoi(banque));
    expect(readBanking(a)).toMatchObject({ request: BANQUE, banks: [BANQUE, { ...AUTRE, links: { 'h-courant': '' } }] });
  });

  it('27 · finir un accord : un lien changé et une demande faite entre-temps restent', async () => {
    const { banque, a } = await deuxBanques();
    await requestBankAccess(a, BANQUE, envoi(banque));
    pendant(banque, FINIR, async () => {
      linkBankAccount(a, a.load(), BANQUE, 'h-courant', '');
      await requestBankAccess(a, AUTRE, envoi(banque));
    });
    const { bank } = await openBankSession(a, a.load(), banque.retour(), envoi(banque));
    expect(bank.links).toEqual({ 'h-courant': '' });
    expect(readBanking(a)).toMatchObject({ request: AUTRE, banks: [{ sessionId: bank.sessionId, links: { 'h-courant': '' } }, AUTRE] });
  });

  it('27 · retirer : un lien, un accord et une application renseignés entre-temps restent ; sans eux, tout s’efface', async () => {
    const fin = (_: string, m: string) => m === 'DELETE';
    {
      const { banque, a } = await deuxBanques();
      pendant(banque, fin, () => linkBankAccount(a, a.load(), AUTRE, 'h-courant', P));
      await removeBank(a, BANQUE, envoi(banque));
      expect(readBanking(a)!.banks).toMatchObject([{ ...AUTRE, links: { 'h-courant': P } }]);
    }
    for (const cible of ['all', BANQUE] as const) {
      const { banque, a } = await decor(OPS);
      await accorder(a, banque);
      pendant(banque, fin, () => accorder(a, banque));
      await removeBank(a, cible, envoi(banque));
      expect(readBanking(a)!.banks.map((b) => banque.sessions.get(b.sessionId)!.vivante)).toEqual([true]);
    }
    const { banque, a } = await decor(OPS);
    await accorder(a, banque);
    const cle = await readBankKey(PEM);
    const appId = APP.replace(/^0/, '1');
    pendant(banque, fin, async () => {
      await removeBank(a, 'all', envoi(banque));
      expect(readBanking(a)).toBeUndefined();
      expect(saveBankApp(a, { appId, key: cle.ok ? cle.key : '', redirectUrl: RETOUR }).ok).toBe(true);
    });
    await removeBank(a, 'all', envoi(banque));
    expect(readBanking(a)).toMatchObject({ appId, banks: [] });
  });
});

describe('[niveau 2] #1000 · 11. un refus au nom inconnu', () => {
  it('11 · un 403 au nom inconnu se dit avec son nom, et les comptes suivants se lisent ; un 401 arrête la lecture', async () => {
    for (const [status, attendu] of [[403, ['refused', 'lu']], [401, ['key', 'key']]] as const) {
      const { banque, a } = await decor(OPS);
      banque.comptes.push({ hash: 'h-second', operations: OPS });
      await accorder(a, banque);
      const second = a.load().accounts.find((x) => x.id !== P && !x.deletedAt)!.id;
      expect(linkBankAccount(a, a.load(), BANQUE, 'h-second', second)).toBeUndefined();
      pendant(banque, LIRE, () => {}, () => BanqueSimulee.erreur('ERREUR_JAMAIS_VUE', status));
      const { outcomes } = await readBankAccounts(a, bankReadingPlan(a, a.load(), J(0), MAINTENANT), envoi(banque));
      expect(outcomes.map((o) => ('failure' in o ? o.failure.reason : 'lu'))).toEqual(attendu);
      const premier = outcomes[0]!;
      expect('failure' in premier && premier.failure.message).toContain('ERREUR_JAMAIS_VUE');
      if (status === 403) expect('failure' in premier && premier.failure.message).not.toContain('clé');
    }
  });
});
