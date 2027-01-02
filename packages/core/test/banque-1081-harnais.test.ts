// Harnais d'audit de #1081 : la fin d'accord demandée, et ce que dit un refus inexpliqué.
// Test du codeur retenu et complété par l'auditeur ; le nom de chaque test commence par les points du « Fait quand »
// qu'il tranche. Banque simulée, données inventées (D84).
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
import { banque, banqueNeuve, pret as terminalPret } from './banque-1000-essai.js';
import { APP, BanqueSimulee, CODE, PEM, RETOUR } from './banque-simulee-1000.js';

const SQL = await initSqlJs();
const NOM = { name: 'Banque inventée', country: 'FR' };
const T = Date.parse('2027-01-02T10:00:00Z');
const JOUR = 86_400;

async function neuf() {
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

describe('[niveau 2] #1081 · la fin demandée', () => {
  it('1 · la fin demandée : un jour avant le maximum ; à deux jours ou moins, sa moitié', async () => {
    for (const [max, demande] of [[180 * JOUR, 179 * JOUR], [3 * JOUR, 2 * JOUR], [2 * JOUR, JOUR], [3600, 1800]] as const) {
      const { store, banque, envoi } = await neuf();
      banque.banques[0]!.maximum_consent_validity = max;
      const r = await requestBankAccess(store, NOM, envoi);
      expect(r.validUntil).toBe(new Date(T + demande * 1000).toISOString());
      expect(banque.appels.at(-1)!.body.access.valid_until).toBe(r.validUntil);
    }
  });

});

describe('[niveau 3] #1081 · le refus inexpliqué', () => {
  it('2, 3 · chaque demande se nomme, avec les seuls noms de la liste', async () => {
    const { store, banque, envoi } = await neuf();
    const dit = 'Enable Banking ou la banque refuse';
    const refuser = (chemin: string, plus: Record<string, unknown> = {}, method?: string) => {
      banque.interception = (a) => (a.chemin.startsWith(chemin) && (!method || a.method === method) ? refus(plus)() : undefined);
    };
    refuser('/aspsps');
    expect(await echec(listBanks(store, 'FR', envoi))).toBe(`${dit} la liste des banques (WRONG_REQUEST_PARAMETERS).`);
    refuser('/auth', { detail: [{ loc: ['body', 'access', 'valid_until'], msg: 'secret', input: 'xyz' }], code: 422 });
    expect(await echec(requestBankAccess(store, NOM, envoi))).toBe(`${dit} la demande d’accord (WRONG_REQUEST_PARAMETERS : valid_until, access).`);
    delete banque.interception;
    await requestBankAccess(store, NOM, envoi);
    const retour = banque.retour();
    refuser('/sessions');
    expect(await echec(openBankSession(store, exampleLedger(), retour, envoi))).toBe(`${dit} la fin de l’accord (WRONG_REQUEST_PARAMETERS).`);
    refuser('/sessions', { detail: 'code: invalide' });
    expect(await echec(openBankSession(store, exampleLedger(), retour, envoi))).toBe(`${dit} la fin de l’accord (WRONG_REQUEST_PARAMETERS : code).`);
    delete banque.interception;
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
    const { store, banque, envoi } = await neuf();
    banque.interception = () => BanqueSimulee.erreur('ASPSP_RATE_LIMIT_EXCEEDED', 429, 'valid_until');
    expect(await echec(listBanks(store, 'FR', envoi))).toBe('La banque limite le nombre de lectures, et cette limite est atteinte. Attendez quelques heures, puis recommencez.');
  });
});

describe('[niveau 0] #1081 · rien de la réponse ne paraît', () => {
  it('4 · ni secret, ni code de retour, ni numéro de compte, ni montant, dans les textes comme dans les clés', async () => {
    const { store, banque, envoi } = await neuf();
    await requestBankAccess(store, NOM, envoi);
    const retour = banque.retour();
    const IBAN = 'FR7630006000011234567890189';
    const interdits = [CODE, IBAN, '1234,56', 'texte du service'];
    const corps = { code: 422, error: 'WRONG_REQUEST_PARAMETERS', message: `texte du service valid_until ${CODE} ${IBAN} 1234,56`, [IBAN]: { [CODE]: '1234,56', code: CODE } };
    banque.interception = () => BanqueSimulee.json(corps, 422);
    const dits = [
      await echec(listBanks(store, 'FR', envoi)),
      await echec(openBankSession(store, exampleLedger(), retour, envoi)),
    ];
    expect(dits).toEqual([
      'Enable Banking ou la banque refuse la liste des banques (WRONG_REQUEST_PARAMETERS : valid_until).',
      'Enable Banking ou la banque refuse la fin de l’accord (WRONG_REQUEST_PARAMETERS : valid_until, code).',
    ]);
    for (const x of interdits) expect(dits.join()).not.toContain(x);
  });
});

describe('[niveau 1] #1081 · I12', () => {
  banqueNeuve();
  it('5 · la ligne de commande dit le même refus que le cœur, que l’écran montre', async () => {
    const t = await terminalPret();
    banque.interception = (a) => (a.chemin === '/auth' ? refus({ detail: [{ loc: ['body', 'access', 'valid_until'] }] })() : undefined);
    const r = await t.valider('demander-accord', '--banque', NOM.name, '--pays', 'FR');
    expect(r.code).not.toBe(0);
    expect(r.dit).toContain('Enable Banking ou la banque refuse la demande d’accord (WRONG_REQUEST_PARAMETERS : valid_until, access).');
  });
});
