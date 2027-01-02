/** Tests du codeur de #1086, au cœur et par la ligne de commande. La banque est simulée, tout y est inventé (D84). Les numéros sont ceux du « Fait quand ». */
import { describe, expect, it } from 'vitest';
import {
  acceptBankOpening, alive, BANK_CARD_WARNING, bankFileAccounts, bankReadingState, createBankAccount, hasKnownBalance, linkBankAccount, noteBankReading, readBankAccounts, readBanking, type LedgerStore,
} from '../src/index.js';
import { accorder, banque as service, banqueNeuve, BANQUE, decor, J, MAINTENANT, NOM, P, plan, pret } from './banque-1000-essai.js';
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

describe('[niveau 4] #1086 · où en est la lecture, et quoi faire', () => {
  banqueNeuve();

  it('1. une phrase par cas, et le geste', async () => {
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

  it('1. lue avant que chaque compte ait son heure : celle de la dernière lecture ; sans banque, rien ; sans euros, rien à lire', async () => {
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
    const neuf = comptes(a).find((c) => c.id === 'neuf-1')!;
    expect(neuf).toMatchObject({ name: 'Livret inventé', accountNumber: 'FR7600000000000000000000099', kind: 'courant' });
    expect(neuf).not.toHaveProperty('openingBalance');
    expect(neuf).not.toHaveProperty('openingDate');
    expect(hasKnownBalance(a.load(), neuf)).toBe(false);
    expect(readBanking(a)!.banks[0]!.links['h-neuf']).toBe('neuf-1');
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

  it('1, 3 à 5. par la ligne de commande : l’état, le compte créé sur validation, un seul compte demandé', async () => {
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
});
