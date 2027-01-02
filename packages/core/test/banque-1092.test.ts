// Tests du codeur de #1092 : le journal des échanges avec Enable Banking. Tout y est inventé (D84). Numéros : ceux du « Fait quand ».
import { describe, expect, it } from 'vitest';
import { bankLogText, clearBankLog, exportBundleFor, instanceWithoutBanking, listBanks, openBankSession, readBanking, removeBank, requestBankAccess } from '../src/index.js';
import { accorder, BANQUE, banque, banqueNeuve, CORPS_DE_LA_CLE, decor, envoi, J, lire, NOM, pendant, LIRE, pret, terminal } from './banque-1000-essai.js';
import { APP, BanqueSimulee, CODE, op, RETOUR } from './banque-simulee-1000.js';

const IBAN = 'FR7600000000000000000000001';
/** Ce que la banque simulée a de privé, ou de secret. */
const prives = (b: BanqueSimulee) => [
  'Inventé', 'Invente', 'Banque', IBAN, IBAN.slice(4), 'h-courant', 'h-autre', CODE, RETOUR, 'retour.invalid', 'banque.invalid', 'uid-', ...CORPS_DE_LA_CLE, ...b.sessions.keys(), ...[...b.sessions.values()].flatMap((s) => [...s.uids.keys()]),
  ...b.appels.flatMap((a) => [a.jeton, a.jeton.split('.')[2]!, a.body?.state, a.query['continuation_key']]).filter((x): x is string => !!x && x.length > 3),
];
const rienDePrive = (texte: string, b: BanqueSimulee) => {
  for (const p of prives(b)) expect(texte).not.toContain(p);
};
const blocs = (texte: string) => texte.split('\n\n');
const session = (plus: unknown[], haut: object = {}) => () => BanqueSimulee.json({ session_id: 'bbbbbbbb-0000-4000-8000-000000000001', accounts: plus, ...haut });

describe('[niveau 4] #1092 · le journal, au cœur', () => {
  it('1, 2, 4, 6. un accord : chaque demande, ses paramètres, sa réponse, du plus récent au plus ancien, sans rien de privé', async () => {
    const { banque: b, a } = await decor([]);
    b.comptes.push({ hash: 'h-autre', iban: 'FR7600000000000000000000002', currency: 'XXX', operations: [] });
    await accorder(a, b);
    const texte = bankLogText(a);
    const [fin, demande, liste] = blocs(texte);
    expect(blocs(texte)).toHaveLength(3);
    expect(liste).toMatch(/^\d+ \S+ \d{4} à \d\d:\d\d:\d\d · la liste des banques\nEnvoyé : country, psu_type = personal\nRéponse : code 200, en \d+ ms\n {2}aspsps : 3 banques$/);
    expect(demande).toMatch(/· la demande d’accord\nEnvoyé : access \(valid_until = \d{4}-\d\d-\d\dT[\d:.]+Z, balances, transactions\), aspsp \(name, country\), state, redirect_url, psu_type = personal\n/);
    expect(demande).toContain('\n  url : texte, ');
    expect(fin).toContain('· la fin de l’accord\nEnvoyé : code\n');
    expect(fin).toContain('accounts : 2 comptes\n    compte 1 :\n');
    expect(fin).toMatch(/compte 1 :[^]*name : texte, 10 caractères\n {6}currency : EUR\n[^]*iban : IBAN, 27 caractères\n {6}absents : details, product, usage, cash_account_type\n {4}compte 2 :[^]*currency : XXX\n/);
    rienDePrive(texte, b);
  });

  it('3. absent, nul, vide, blanc ; une valeur ne se montre que sous un champ de la liste, et dans sa forme', async () => {
    const { banque: b, a } = await decor([]);
    b.interception = (x) =>
      x.chemin === '/sessions'
        ? session([
            { uid: 'u1', currency: null, name: '', details: '  ', usage: 'PRIV', cash_account_type: 'Jean Dupont', status: 'Jean Dupont', country: 'FRANCE', product: 'EUR', age: 42, ouvert: true, all_account_ids: [{ identification: '4970100000000000', issuer: null }], [IBAN]: 1, 'Jean Dupont': { currency: IBAN }, jusque: '2026-01-02' },
            'uid-nu',
          ], { access: { valid_until: '2027-01-02T03:04:05.678+00:00', accounts: null }, status: 'AUTHORIZED' })()
        : undefined;
    await accorder(a, b).catch(() => undefined);
    const fin = blocs(bankLogText(a))[0]!;
    for (const l of ['currency : nul', 'name : vide\n', 'details : vide, 2 blancs', 'usage : PRIV', 'cash_account_type : texte, 11 caractères', 'status : texte, 11', 'country : texte, 6', 'product : texte, 3', 'age : nombre', 'ouvert : booléen', 'identification : nombre en texte, 16 caractères', 'issuer : nul', '(nom inattendu, 27 caractères) : nombre', '(nom inattendu, 11 caractères) : objet', 'currency : IBAN, 27 caractères', 'jusque : date, 10 caractères', 'absents : identification_hash, account_id\n', 'compte 2 : texte, 6 caractères', 'valid_until : 2027-01-02T03:04:05.678+00:00', 'status : AUTHORIZED'])
      expect(fin).toContain(l);
    for (const p of ['Dupont', 'FRANCE', '42', '4970', '2026-01-02', 'uid-nu', IBAN]) expect(fin).not.toContain(p);
  });

  it('5. une lecture : par page, le nombre, les champs présents et le décompte des codes ; jamais une opération', async () => {
    const { banque: b, a } = await decor([
      op(J(3), '-41.27', 'CARTE LIBRAIRIE'), op(J(2), '15.38', 'REMBOURSEMENT', { debtor: { name: 'Mme Tiers' }, value_date: null }),
      op(J(1), '-3.94', '', { status: 'PDNG', transaction_amount: { currency: 'XXX', amount: '3.94' }, creditor: {} }), op(J(1), '-5.55', 'SUITE', { credit_debit_indicator: undefined }),
    ]);
    b.taillePage = 3;
    await accorder(a, b);
    clearBankLog(a);
    await lire(a, b);
    const texte = bankLogText(a);
    const [suite, page] = blocs(texte);
    expect(blocs(texte)).toHaveLength(2);
    expect(page).toContain('transactions : 3 opérations\n');
    for (const l of ['status : présent sur 3', 'transaction_amount.amount : présent sur 3', 'debtor.name : présent sur 1', 'value_date : présent sur 0 ; nul sur 1', 'creditor : présent sur 1 (vide sur 1)', 'valeurs de status : BOOK × 2 ; PDNG × 1', 'valeurs de credit_debit_indicator : DBIT × 2 ; CRDT × 1', 'valeurs de transaction_amount.currency : EUR × 2 ; XXX × 1', 'continuation_key : nombre en texte, 1 caractère']) expect(page).toContain(l);
    expect(suite).toMatch(/Envoyé : .*continuation_key\n/);
    expect(suite).toContain('transactions : 1 opération\n');
    expect(suite).toContain('valeurs de credit_debit_indicator : absent × 1');
    const reponses = texte.split('\n').filter((l) => !l.startsWith('Envoyé')).join('\n');
    for (const p of ['41', '15.38', '3.94', '5.55', 'CARTE', 'LIBRAIRIE', 'REMBOURSEMENT', 'SUITE', 'Tiers', 'ref-', J(1), J(2), J(3)]) expect(reponses).not.toContain(p);
    rienDePrive(texte, b);
  });

  it('5. des opérations sous une autre forme que la liste attendue ne se détaillent pas davantage', async () => {
    const { banque: b, a } = await decor([]);
    await accorder(a, b);
    for (const corps of [{ transactions: { booked: [op(J(1), '-41.27', 'CARTE')], pending: [], currency: 'EUR' } }, [op(J(1), '-41.27', 'CARTE')], { autres: [op(J(1), '-41.27', 'CARTE')] }]) {
      b.interception = () => BanqueSimulee.json(corps);
      await lire(a, b);
      const texte = blocs(bankLogText(a))[0]!.split('\n').slice(2).join('\n');
      expect(texte).toContain(' : 1 opération\n');
      for (const p of ['n° 1', 'CARTE', '41', J(1)]) expect(texte).not.toContain(p);
    }
  });

  it('2, 6. un refus : son nom, et les seuls paramètres que son texte nomme ; une réponse illisible, coupée, redirigée', async () => {
    const { banque: b, a } = await decor([]);
    await accorder(a, b);
    const etat = (b.appels.find((x) => x.chemin === '/auth')!.body as { state: string }).state;
    b.interception = (x) => (x.chemin === '/auth' ? BanqueSimulee.json({ code: 422, error: 'WRONG_REQUEST_PARAMETERS', message: `valid_until refusé pour Jean Dupont ${IBAN} ${etat}`, detail: [{ loc: ['body', 'access'], msg: 'Jean Dupont' }] }, 422) : undefined);
    await requestBankAccess(a, BANQUE, envoi(b)).catch(() => undefined);
    const refus = blocs(bankLogText(a))[0]!;
    expect(refus).toContain('Réponse : code 422, en ');
    for (const l of ['error : WRONG_REQUEST_PARAMETERS', 'code : nombre', 'message : texte, ', 'detail : liste de 1', 'paramètres que le refus nomme : valid_until, access']) expect(refus).toContain(l);
    expect(refus).not.toMatch(/Dupont|body|refusé/);
    const dire = async (r: Response | 'coupe') => {
      b.interception = () => r;
      await listBanks(a, 'FR', envoi(b)).catch(() => undefined);
      return blocs(bankLogText(a))[0]!;
    };
    expect(await dire(new Response('<html>Jean Dupont</html>', { status: 502 }))).toMatch(/code 502[^]*réponse qui n’est pas du JSON : texte, 24 caractères/);
    expect(await dire('coupe')).toMatch(/Réponse : pas de réponse, en \d+ ms$/);
    expect(await dire(new Response(null, { status: 302, headers: { location: 'https://ailleurs.invalid/' } }))).toMatch(/Réponse : code 302, redirection non suivie, en \d+ ms$/);
    // Un secret redit sous un champ qui se montre reste caché.
    b.interception = (x) => (x.chemin === '/sessions' ? BanqueSimulee.json({ error: 'CODE_TOUT_EN_LETTRES' }, 422) : undefined);
    await requestBankAccess(a, BANQUE, envoi(b));
    await openBankSession(a, a.load(), b.retour('code=CODE_TOUT_EN_LETTRES'), envoi(b)).catch(() => undefined);
    expect(blocs(bankLogText(a))[0]).toContain('error : texte, 20 caractères');
    rienDePrive(bankLogText(a), b);
  });

  it('1. vingt au plus ; un échange interrompu n’y entre pas', async () => {
    const { banque: b, a } = await decor([]);
    await accorder(a, b);
    for (let i = 0; i < 22; i++) await listBanks(a, 'FR', envoi(b));
    expect(blocs(bankLogText(a))).toHaveLength(20);
    const avant = bankLogText(a);
    const arret = new AbortController();
    const coupe = (async () => {
      arret.abort();
      throw arret.signal.reason;
    }) as typeof fetch;
    await expect(listBanks(a, 'FR', { ...envoi(b), fetch: coupe, signal: arret.signal })).rejects.toThrow();
    expect(bankLogText(a)).toBe(avant);
  });

  it('7. hors du fichier, d’un paquet et des données dont tout export se fait ; retirer tout, ou « Tout effacer », l’emporte, même si une réponse arrive après', async () => {
    const { banque: b, a } = await decor([op(J(1), '-1.00', 'PAIN')]);
    await accorder(a, b);
    const la = ['banque-journal', 'la liste des banques', 'aspsps'];
    for (const sortie of [Buffer.from(a.export()).toString('latin1'), JSON.stringify(exportBundleFor(a, undefined, 'X')), JSON.stringify(a.load())]) for (const x of la) expect(sortie).not.toContain(x);
    expect(JSON.stringify(instanceWithoutBanking(a.instanceState()))).not.toContain('banque-journal');
    pendant(b, LIRE, () => removeBank(a, 'all', envoi(b)));
    await lire(a, b).catch(() => undefined);
    expect(readBanking(a)).toBeUndefined();
    expect([bankLogText(a), a.getLocal('banque-journal')]).toEqual(['', undefined]);
  });
});

describe('[niveau 4] #1092 · le journal, par la ligne de commande', () => {
  banqueNeuve();

  it('8. journal-banque le rend, un refus compris, et le vide', async () => {
    const t = await pret();
    banque.interception = () => BanqueSimulee.erreur('ASPSP_ERROR', 400);
    expect((await t.valider('banques', '--pays', 'FR')).code).toBe(3);
    const n = banque.appels.length;
    const lu = (await t.jouer('journal-banque')).json()['text'] as string;
    expect(lu).toMatch(/^[^\n]*· la liste des banques\n[^]*code 400[^]*error : ASPSP_ERROR/);
    expect(blocs(lu)).toHaveLength(4);
    expect(lu).not.toContain(NOM);
    expect(lu).not.toContain(APP);
    const vide = await t.jouer('journal-banque', '--effacer');
    expect(vide.json()['text']).toContain('Aucun échange');
    expect(t.instance().local['banque-journal']).toBeUndefined();
    expect(banque.appels.length).toBe(n);
  });

  it('8. sans banque, il le dit', async () => {
    const t = await terminal();
    expect((await t.jouer('journal-banque')).json()['text']).toContain('Aucun échange');
  });
});
