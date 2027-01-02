/** #1081 : la fin d'accord demandée, et ce que dit un refus inexpliqué. Banque simulée, tout inventé (D84). */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  BankFailure,
  LedgerStore,
  acceptBankOpening,
  bankOpeningView,
  exampleLedger,
  linkBankAccount,
  listBanks,
  noteBankReading,
  bankReadingPlan,
  openBankSession,
  readBankAccounts,
  readBankKey,
  removeBank,
  requestBankAccess,
  saveBankApp,
} from '../src/index.js';
import { APP, BanqueSimulee, CODE, PEM, RETOUR } from './banque-simulee-1000.js';

const SQL = await initSqlJs();
const NOM = { name: 'Banque inventée', country: 'FR' };
const T = Date.parse('2027-01-02T10:00:00Z');
const JOUR = 86_400;

async function pret() {
  const store = await LedgerStore.create({ sqlJs: SQL });
  const cle = await readBankKey(PEM);
  if (!cle.ok) throw new Error(cle.message);
  saveBankApp(store, { appId: APP, key: cle.key, redirectUrl: RETOUR });
  const banque = new BanqueSimulee();
  banque.comptes = [{ hash: 'h', operations: [] }];
  return { store, banque, envoi: { fetch: banque.fetch, now: () => T } };
}

/** Un refus dont le corps porte, à côté du paramètre nommé, ce qui ne doit pas paraître. */
const refus = (plus: Record<string, unknown>) => () =>
  BanqueSimulee.json({ code: 422, error: 'WRONG_REQUEST_PARAMETERS', message: `refus de ${CODE} pour FR7630006000011234567890189, 1234,56`, ...plus }, 422);

const echec = (p: Promise<unknown>) => p.then(() => { throw new Error('devait échouer'); }, (e: BankFailure) => e.message);

describe('[niveau 4] #1081', () => {
  it('1 · la fin demandée : un jour avant le maximum ; à deux jours ou moins, sa moitié', async () => {
    for (const [max, demande] of [[180 * JOUR, 179 * JOUR], [3 * JOUR, 2 * JOUR], [2 * JOUR, JOUR], [3600, 1800]] as const) {
      const { store, banque, envoi } = await pret();
      banque.banques[0]!.maximum_consent_validity = max;
      const r = await requestBankAccess(store, NOM, envoi);
      expect(r.validUntil).toBe(new Date(T + demande * 1000).toISOString());
      expect(banque.appels.at(-1)!.body.access.valid_until).toBe(r.validUntil);
    }
  });

  it('2, 3, 4 · chaque demande se nomme, avec les seuls noms de la liste', async () => {
    const { store, banque, envoi } = await pret();
    const dit = 'Enable Banking ou la banque refuse';
    const refuser = (chemin: string, plus: Record<string, unknown> = {}, method?: string) => {
      banque.interception = (a) => (a.chemin.startsWith(chemin) && (!method || a.method === method) ? refus(plus)() : undefined);
    };
    refuser('/aspsps');
    expect(await echec(listBanks(store, 'FR', envoi))).toBe(`${dit} la liste des banques (WRONG_REQUEST_PARAMETERS).`);
    refuser('/auth', { detail: [{ loc: ['body', 'access', 'valid_until'], msg: 'secret', input: 'xyz' }], code: 422 });
    expect(await echec(requestBankAccess(store, NOM, envoi))).toBe(`${dit} la demande d’accord (WRONG_REQUEST_PARAMETERS : valid_until, access).`);
    banque.interception = undefined;
    await requestBankAccess(store, NOM, envoi);
    const retour = banque.retour();
    refuser('/sessions');
    expect(await echec(openBankSession(store, exampleLedger(), retour, envoi))).toBe(`${dit} la fin de l’accord (WRONG_REQUEST_PARAMETERS).`);
    refuser('/sessions', { detail: 'code: invalide' });
    expect(await echec(openBankSession(store, exampleLedger(), retour, envoi))).toBe(`${dit} la fin de l’accord (WRONG_REQUEST_PARAMETERS : code).`);
    banque.interception = undefined;
    const ledger = exampleLedger();
    const { bank } = await openBankSession(store, ledger, retour, envoi);
    linkBankAccount(store, ledger, bank, 'h', 'acc-principal');
    refuser('/accounts', { errors: { date_from: 'x', code: 'y' } });
    const plans = bankReadingPlan(store, ledger, '2027-01-02', T);
    const { outcomes } = await readBankAccounts(store, plans, envoi);
    const lecture = `${dit} la lecture des opérations (WRONG_REQUEST_PARAMETERS : date_from).`;
    expect(outcomes.map((o) => ('failure' in o ? o.failure.message : ''))).toEqual([lecture]);
    // Ce qui se redit plus tard de cette lecture dit la même chose.
    acceptBankOpening(store, ledger, '2027-01-02', T);
    noteBankReading(store, outcomes, T);
    expect(JSON.stringify(bankOpeningView(store, ledger, '2027-01-02', T))).toContain(lecture);
    refuser('/sessions', {}, 'DELETE');
    const { stillOpen } = await removeBank(store, bank, envoi);
    expect(stillOpen[0]!.failure.message).toBe(`${dit} le retrait (WRONG_REQUEST_PARAMETERS).`);
  });

  it('4 · un échec expliqué ne change pas de texte', async () => {
    const { store, banque, envoi } = await pret();
    banque.interception = () => BanqueSimulee.erreur('ASPSP_RATE_LIMIT_EXCEEDED', 429, 'valid_until');
    expect(await echec(listBanks(store, 'FR', envoi))).toBe('La banque limite le nombre de lectures, et cette limite est atteinte. Attendez quelques heures, puis recommencez.');
  });
});
