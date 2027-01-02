// Harnais d'audit de #1086 : où en est la lecture de la banque, et les comptes qui se créent, au cœur et par la ligne de commande.
// Tests du codeur retenus et complétés par l'auditeur ; les numéros sont ceux du « Fait quand ».
// La banque est simulée, tout y est inventé (D84).
import { describe, expect, it } from 'vitest';
import {
  acceptBankOpening, alive, BANK_CARD_WARNING, bankAccountId, bankAccountsQuestion, bankFileAccounts, bankReadingPlan, bankReadingState, bankRow, bankSettledText, createBankAccount, hasKnownBalance, linkBankAccount, noteBankReading, readBankAccounts, readBanking, readBankFile, settleBankAccounts, type LedgerStore,
} from '../src/index.js';
import { accorder, banque as service, banqueNeuve, BANQUE, decor, J, MAINTENANT, NOM, P, plan, pret, synchroniser, terminal } from './banque-1000-essai.js';
import { accepte, geste, H, jour, ouverture } from './banque-1011-essai.js';
import { BanqueSimulee, op } from './banque-simulee-1000.js';

const etat = (s: LedgerStore, t = MAINTENANT, reading?: 'gesture' | 'opening') => bankReadingState(s, s.load(), jour, t, reading);
const comptes = (s: LedgerStore) => alive(s.load().accounts);
/** La banque simulée dit le type de ses comptes. */
function typer(banque: BanqueSimulee, types: Record<string, string>): void {
  const servir = banque.fetch;
  banque.fetch = (async (u: string, i: RequestInit) => {
    const r = await servir(u, i);
    if (!u.endsWith('/sessions')) return r;
    const lu = await r.json() as { accounts: Array<Record<string, unknown>> };
    return BanqueSimulee.json({ ...lu, accounts: lu.accounts.map((a) => ({ ...a, cash_account_type: types[a['identification_hash'] as string] })) });
  }) as typeof fetch;
}

describe('[niveau 2] #1086 · où en est la lecture, et quoi faire', () => {
  banqueNeuve();

  it('[niveau 3] 1. une phrase par cas, et le geste', async () => {
    const { banque, a } = await accepte([op(J(2), '-4.00', 'CAFE INVENTE')]);
    expect(etat(a)).toMatchObject({ state: 'never' });
    linkBankAccount(a, a.load(), BANQUE, 'h-courant', '');
    expect(etat(a)).toMatchObject({ state: 'notLinked', action: { kind: 'link', bank: BANQUE } });
    linkBankAccount(a, a.load(), BANQUE, 'h-courant', P);
    expect(etat(a, MAINTENANT, 'gesture')!.text).toContain('en cours');
    expect(etat(a, MAINTENANT, 'opening')!.state).toBe('reading');
    await geste(a, banque, MAINTENANT);
    expect(etat(a)!.text).toMatch(/lue pour la dernière fois le .* ; la lecture suivante attend un geste/);
    acceptBankOpening(a, a.load(), jour, MAINTENANT);
    expect(etat(a)!.text).toMatch(/d’elle-même si vous ouvrez Tirelire après le/);
    expect(etat(a, MAINTENANT + 8 * H)!.text).toContain('à la prochaine ouverture');
    await ouverture(a, banque, MAINTENANT + 9 * H);
    const lue = etat(a, MAINTENANT + 10 * H)!.text;
    // Une lecture refusée depuis ne change pas l'heure de la dernière qui a abouti.
    banque.interception = () => BanqueSimulee.erreur('ASPSP_RATE_LIMIT_EXCEEDED', 429);
    await ouverture(a, banque, MAINTENANT + 18 * H);
    expect(etat(a, MAINTENANT + 18 * H)!.text.split(' ; ')[0]).toBe(lue.split(' ; ')[0]);
    const fin = Date.parse(readBanking(a)!.banks[0]!.validUntil);
    expect(etat(a, fin + 1)).toMatchObject({ state: 'ended', action: { kind: 'renew', bank: BANQUE } });
    // Changer le lien redemande la première lecture.
    linkBankAccount(a, a.load(), BANQUE, 'h-courant', 'acc-livret');
    expect(etat(a)!.state).toBe('never');
  });

  it('[niveau 3] 1. lue avant que chaque compte ait son heure : celle de la dernière lecture ; sans banque, rien ; sans euros, rien à lire', async () => {
    const { banque, a, b } = await accepte([]);
    await geste(a, banque, MAINTENANT);
    const { seen: _seen, ...avant } = JSON.parse(a.getLocal('banque-ouverture')!) as Record<string, unknown>;
    a.setLocal('banque-ouverture', JSON.stringify(avant));
    expect(etat(a)!.text).toContain('lue pour la dernière fois');
    b.setLocal('banque', undefined);
    expect(etat(b)).toBeUndefined();
    banque.comptes = [{ hash: 'usd', currency: 'USD', operations: [] }];
    await accorder(a, banque);
    expect(etat(a)).toMatchObject({ state: 'unreadable' });
    expect(etat(a)!.action).toBeUndefined();
  });

  it('3. créer le compte : nom et numéro de la banque, solde inconnu, rattaché ; jamais deux, ni un second principal ; un échec n’écrit rien', async () => {
    const { banque, a } = await decor([]);
    banque.comptes.push({ hash: 'h-neuf', iban: 'FR7600000000000000000000099', name: 'Livret inventé', operations: [] }, { hash: 'h-double', iban: 'FR7600000000000000000000099', name: 'Double', operations: [] }, { hash: 'h-usd', currency: 'USD', operations: [] });
    await accorder(a, banque);
    const n = comptes(a).length;
    expect(createBankAccount(a, a.load(), BANQUE, 'h-usd', 'neuf-0')).toMatchObject({ ok: false });
    expect(createBankAccount(a, a.load(), BANQUE, 'inconnu', 'neuf-0')).toMatchObject({ ok: false });
    expect(createBankAccount(a, a.load(), BANQUE, 'h-courant', 'neuf-0')).toMatchObject({ ok: false });
    expect(comptes(a)).toHaveLength(n);
    expect(createBankAccount(a, a.load(), BANQUE, 'h-neuf', 'neuf-1').ok).toBe(true);
    const neuf = comptes(a).find((c) => c.id === bankAccountId('FR7600000000000000000000099'))!;
    expect(neuf).toMatchObject({ name: 'Livret inventé', accountNumber: 'FR7600000000000000000000099', kind: 'courant' });
    expect(neuf).not.toHaveProperty('openingBalance');
    expect(neuf).not.toHaveProperty('openingDate');
    expect(hasKnownBalance(a.load(), neuf)).toBe(false);
    expect(readBanking(a)!.banks[0]!.links['h-neuf']).toBe(neuf.id);
    const double = createBankAccount(a, a.load(), BANQUE, 'h-double', 'neuf-2');
    expect(double.ok ? '' : double.message).toContain('« Livret inventé » porte déjà ce numéro');
    expect(comptes(a)).toHaveLength(n + 1);
    expect(comptes(a).filter((c) => c.kind === 'principal')).toHaveLength(1);
  });

  it('5. une carte se garde comme telle, ne se rattache ni ne se range d’office, même par son numéro ; son lien se garde au renouvellement', async () => {
    const { banque, a, b } = await decor([op(J(1), '-3.00', 'CAFE INVENTE')]);
    typer(banque, { 'h-courant': 'CARD' });
    await accorder(a, banque);
    expect(readBanking(a)!.banks[0]).toMatchObject({ links: {}, accounts: [{ card: true }] });
    expect(etat(a)!.state).toBe('notLinked');
    linkBankAccount(a, a.load(), BANQUE, 'h-courant', P);
    await accorder(a, banque);
    expect(readBanking(a)!.banks[0]!.links).toEqual({ 'h-courant': P });
    const { reading } = await readBankAccounts(a, plan(a), { fetch: banque.fetch });
    expect(reading.accounts[0]!.card).toBe(true);
    expect(bankFileAccounts(a, a.load(), reading.accounts)).toEqual({ 'h-courant': P });
    expect(bankFileAccounts(b, b.load(), reading.accounts)).toEqual({ 'h-courant': '' });
  });

  it('4. un seul compte lu : l’heure de l’autre reste', async () => {
    const { banque, a } = await accepte([]);
    banque.comptes.push({ hash: 'h-livret', operations: [] });
    await accorder(a, banque);
    linkBankAccount(a, a.load(), BANQUE, 'h-livret', 'acc-livret');
    await geste(a, banque, MAINTENANT);
    const seul = plan(a).filter((p) => p.account.key === 'h-livret');
    noteBankReading(a, (await readBankAccounts(a, seul, { fetch: banque.fetch })).outcomes, MAINTENANT + H);
    const { seen } = JSON.parse(a.getLocal('banque-ouverture')!) as { seen: Array<{ key: string; at: number }> };
    expect(Object.fromEntries(seen.map((s) => [s.key, s.at - MAINTENANT]))).toEqual({ 'h-courant': 0, 'h-livret': H });
  });

  it('[niveau 1] I12 · 1, 3 à 5. par la ligne de commande : l’état, le compte créé sur validation, un seul compte demandé', async () => {
    const t = await pret();
    service.comptes.push({ hash: 'h-carte', iban: 'FR7600000000000000000000099', name: 'Carte inventée', operations: [op(J(1), '-2.00', 'PAIN INVENTE')] });
    typer(service, { 'h-carte': 'CARD' });
    (globalThis as { fetch: typeof fetch }).fetch = service.fetch;
    expect((await t.accorder()).code).toBe(0);
    let e = await t.etat();
    expect(e['reading']).toMatchObject({ state: 'never' });
    expect(e['banks'][0].accounts[1]).toMatchObject({ card: true, warning: BANK_CARD_WARNING, accountId: null });
    const creer = ['creer-compte-banque', '--banque', NOM, '--compte-banque', 'h-carte'] as const;
    expect((await t.valider(...creer)).code).toBe(0);
    e = await t.etat();
    expect(e['banks'][0].accounts[1].accountName).toBe('Carte inventée');
    expect((await t.jouer(...creer)).code).toBe(1);
    expect((await t.jouer('lire-banque', '--vers', 'x.json', '--compte-banque', 'h-carte')).code).toBe(2);
    expect((await t.jouer('lire-banque', '--vers', 'x.json', '--banque', NOM, '--compte-banque', 'autre')).code).toBe(1);
    const n = service.appels.length;
    const lu = await t.valider('lire-banque', '--vers', 'x.json', '--banque', NOM, '--compte-banque', 'h-carte');
    expect(lu.code, lu.erreur).toBe(0);
    expect(service.appels).toHaveLength(n + 1);
    expect(lu.json()['read']).toMatchObject([{ key: 'h-carte', operations: 1 }]);
    expect((await t.etat())['reading']).toMatchObject({ state: 'read' });
  });

  // ── Les comptes d'après leur numéro ──

  const N = (n: number) => `FR76000000000000000000000${n}`;
  const neuve = (hash: string, n: number, plus = {}) => ({ hash, iban: N(n), name: `Compte ${hash}`, operations: [], ...plus });
  const liens = (s: LedgerStore) => readBanking(s)!.banks[0]!.links;
  /** Chaque compte de Tirelire porte un numéro, sauf ceux-là. */
  function numeroter(s: LedgerStore, sauf: string[] = []): void {
    comptes(s).forEach((c, i) => s.upsert('accounts', { ...c, accountNumber: sauf.includes(c.id) ? undefined : c.accountNumber ?? `NUM-${100000 + i}` } as never));
  }
  const ranger = (s: LedgerStore, r?: Record<string, string>) => {
    const fait = settleBankAccounts(s, s.load(), r);
    if (!fait.ok) throw new Error(fait.message);
    return fait.settled;
  };

  it('3. tous numérotés : chacun rattaché par son numéro ou créé ; jamais une carte, un compte sans numéro, d’une autre devise, mis sur « ne pas lire » ou supprimé', async () => {
    const { banque, a } = await decor([]);
    numeroter(a);
    banque.comptes.push(neuve('neuf', 21), neuve('carte', 22), neuve('sans', 23, { iban: undefined }), neuve('usd', 24, { currency: 'USD' }), neuve('double', 21));
    typer(banque, { carte: 'CARD' });
    await accorder(a, banque);
    const n = comptes(a).length;
    const appels = banque.appels.length;
    const { created, linked } = ranger(a);
    expect([created.map((c) => c.name), linked]).toEqual([['Compte neuf'], []]);
    expect(liens(a)).toEqual({ 'h-courant': P, neuf: bankAccountId(N(21)) });
    expect(comptes(a)).toHaveLength(n + 1);
    expect(hasKnownBalance(a.load(), created[0]!)).toBe(false);
    expect(bankSettledText({ created, linked })).toMatch(/Créé dans Tirelire et rattaché : « Compte neuf »\. Son solde est inconnu/);
    expect(banque.appels).toHaveLength(appels);
    expect(ranger(a)).toEqual({ created: [], linked: [] });
    linkBankAccount(a, a.load(), BANQUE, 'neuf', '');
    expect(ranger(a).created).toEqual([]);
    a.remove('accounts', bankAccountId(N(21)));
    // Le même accord, le lien perdu : le compte supprimé ne revient pas de lui-même, mais d'un geste.
    const s = readBanking(a)!;
    a.setLocal('banque', JSON.stringify({ ...s, banks: [{ ...s.banks[0], links: {} }] }));
    // Celui dont le numéro est dans Tirelire s'y rattache, sans se créer ; son nom reste.
    expect(ranger(a)).toMatchObject({ created: [], linked: [{ account: { id: P } }] });
    expect(liens(a)).toEqual({ 'h-courant': P });
    expect(createBankAccount(a, a.load(), BANQUE, 'neuf', 'x').ok).toBe(true);
    expect(comptes(a)).toHaveLength(n + 1);
  });

  it('3. le principal sans numéro prend le seul compte à créer, et son numéro ; à plusieurs, une question, et rien ne se crée avant', async () => {
    const { banque, a, b } = await decor([]);
    for (const s of [a, b]) numeroter(s, [P]);
    await accorder(a, banque);
    expect(bankAccountsQuestion(a, a.load())).toBeUndefined();
    const n = comptes(a).length;
    expect(ranger(a).linked).toMatchObject([{ account: { id: P }, numbered: true }]);
    expect(comptes(a).find((c) => c.id === P)!.accountNumber).toBe('FR7600000000000000000000001');
    expect(comptes(a)).toHaveLength(n);

    banque.comptes.push(neuve('neuf', 21));
    await accorder(b, banque);
    expect(bankAccountsQuestion(b, b.load())).toMatchObject({ accounts: [{ accountId: P, main: true }], candidates: [{ key: 'h-courant' }, { key: 'neuf' }] });
    expect(ranger(b)).toEqual({ created: [], linked: [] });
    expect(comptes(b)).toHaveLength(n);
    expect(settleBankAccounts(b, b.load(), {})).toMatchObject({ ok: false });
    expect(settleBankAccounts(b, b.load(), { [P]: 'ailleurs' })).toMatchObject({ ok: false });
    expect(ranger(b, { [P]: 'neuf' }).created.map((c) => c.accountNumber)).toEqual(['FR7600000000000000000000001']);
    expect(liens(b)['neuf']).toBe(P);
  });

  it('3. « aucun » crée tout, et le principal ne se rattache plus d’office ensuite', async () => {
    const { banque, a } = await decor([]);
    numeroter(a, [P]);
    banque.comptes.push(neuve('neuf', 21));
    await accorder(a, banque);
    expect(ranger(a, { [P]: '' }).created).toHaveLength(2);
    expect(comptes(a).find((c) => c.id === P)!.accountNumber).toBeUndefined();
    banque.comptes.push(neuve('autre', 25));
    await accorder(a, banque);
    expect(bankAccountsQuestion(a, a.load())!.candidates.map((c) => c.key)).toEqual(['autre']);
  });

  it('3. un autre compte sans numéro se demande aussi, sauf un compte tiers', async () => {
    const { banque, a } = await decor([]);
    numeroter(a, ['acc-livret']);
    banque.comptes.push(neuve('neuf', 21));
    await accorder(a, banque);
    expect(bankAccountsQuestion(a, a.load())!.accounts.map((c) => c.accountId)).toEqual(['acc-livret']);
    a.upsert('accounts', { ...comptes(a).find((c) => c.id === 'acc-livret')!, tracksSettlement: true });
    expect(bankAccountsQuestion(a, a.load())).toBeUndefined();
    a.upsert('accounts', { ...comptes(a).find((c) => c.id === 'acc-livret')!, tracksSettlement: false });
    const r = ranger(a, { 'acc-livret': 'neuf' });
    expect([r.created, r.linked[0]!.account.accountNumber]).toEqual([[], N(21)]);
  });

  it('[niveau 1] I8 · 3. deux appareils créent le même compte : un seul après synchronisation, sans conflit', async () => {
    const { banque, a, b } = await decor([]);
    numeroter(a);
    synchroniser(a, b);
    banque.comptes.push(neuve('neuf', 21));
    for (const s of [a, b]) {
      await accorder(s, banque);
      expect(ranger(s).created).toHaveLength(1);
    }
    const n = comptes(a).length;
    expect(synchroniser(a, b)).toEqual([]);
    for (const s of [a, b]) expect(comptes(s)).toHaveLength(n);
  });

  it('3, 5. un accord gardé sans le type : un IBAN se crée, un autre numéro attend un geste', async () => {
    const { banque, a } = await decor([]);
    numeroter(a);
    banque.comptes.push(neuve('neuf', 21), neuve('peut-etre', 0, { iban: '4970XXXXXXXX1234' }));
    await accorder(a, banque);
    const s = readBanking(a)!;
    a.setLocal('banque', JSON.stringify({ ...s, banks: s.banks.map((x) => ({ ...x, accounts: x.accounts.map(({ card: _c, ...c }) => c) })) }));
    expect(ranger(a).created.map((c) => c.name)).toEqual(['Compte neuf']);
  });

  it('7. devise absente, vide ou XXX : un compte en euros, accord déjà gardé compris ; chaque opération garde sa vérification', async () => {
    const { banque, a } = await accepte([]);
    for (const devise of ['XXX', 'xxx', '', undefined]) {
      const s = JSON.parse(a.getLocal('banque')!);
      s.banks[0].accounts[0].currency = devise;
      a.setLocal('banque', JSON.stringify(s));
      const [p] = bankReadingPlan(a, a.load(), jour, MAINTENANT);
      expect(p!.skipped, String(devise)).toBeUndefined();
      expect(p!.account.currency).toBe('EUR');
    }
    for (const c of banque.comptes) c.currency = 'XXX';
    await accorder(a, banque);
    expect(readBanking(a)!.banks[0]!.accounts[0]!.currency).toBe('EUR');
    const t = (currency: unknown) => bankRow({ ...op(J(1), '-3.00', 'CAFE'), transaction_amount: { amount: '3.00', currency } }, 1, 'k');
    for (const d of ['XXX', 'xxx', '', null, undefined, 'EUR']) expect(t(d)).toMatchObject({ row: { amount: -300 } });
    expect(t('USD')).toMatchObject({ error: expect.stringContaining('USD') });
    const fichier = { format: 'tirelire-lecture-banque', version: 1, accounts: [{ bank: BANQUE, key: 'h-courant', name: 'X', currency: 'XXX', transactions: [op(J(1), '-3.00', 'CAFE')] }] };
    const lu = readBankFile(new TextEncoder().encode(JSON.stringify(fichier)))!;
    expect(lu.lecture.comptes[0]).toMatchObject({ euro: true, devise: 'EUR' });
    expect(bankFileAccounts(a, a.load(), lu.accounts)).toEqual({ 'h-courant': P });
  });

  it('[niveau 1] I12 · 3, 7. par la ligne de commande : la question se rend, puis la réponse crée, sur validation', async () => {
    service.comptes = [neuve('un', 31, { currency: 'XXX' }), neuve('deux', 32)];
    const t = await terminal();
    await t.renseigner();
    await t.accorder();
    const e = await t.etat();
    expect(JSON.stringify(e)).not.toContain('XXX');
    const question = e['question'] as { accounts: Array<{ accountId: string; main: boolean }> };
    expect(question.accounts[0]).toMatchObject({ accountId: P, main: true });
    const refus = await t.jouer('creer-compte-banque');
    expect([refus.code, refus.erreur.includes('--reponse')]).toEqual([1, true]);
    const reponse = JSON.stringify(question.accounts.map((a) => ({ accountId: a.accountId, key: a.main ? 'un' : '' })));
    const r = await t.valider('creer-compte-banque', '--reponse', reponse);
    expect(r.code, r.erreur).toBe(0);
    expect(r.json()).toMatchObject({ created: [{ name: 'Compte deux' }], linked: [{ accountId: P, numbered: true }] });
    expect((await t.etat())['banks'][0].accounts.map((c: { accountId: string }) => c.accountId)).toEqual([P, bankAccountId(N(32))]);
    expect((await t.jouer('creer-compte-banque')).code).toBe(1);
  });
});
