// Tests du codeur de #1000 : ce qui change pendant qu'une requête attend sa réponse reste (point 27), et un refus au nom
// inconnu se dit avec son nom. Banque simulée, données inventées (D84).
import { describe, expect, it } from 'vitest';
import { bankReadingPlan, linkBankAccount, openBankSession, readBankAccounts, readBanking, readBankKey, removeBank, requestBankAccess, saveBankApp, type LedgerStore } from '../src/index.js';
import { APP, BanqueSimulee, op, PEM, RETOUR } from './banque-simulee-1000.js';
import { accorder, BANQUE, decor, J, MAINTENANT, P, plan } from './banque-1000-essai.js';

const AUTRE = { name: 'Autre banque', country: 'FR' };
const OPS = [op(J(1), '-10.00', 'CARTE INVENTEE')];
const sending = (banque: BanqueSimulee) => ({ fetch: banque.fetch, now: () => MAINTENANT });
const nomsDe = (s: LedgerStore) => readBanking(s)?.banks.map((b) => b.name);

/** Pendant la première requête que `quand` désigne, un autre geste ; la requête reçoit ensuite `reponse`, sinon celle du service. */
function pendant(banque: BanqueSimulee, quand: (chemin: string, method: string) => boolean, geste: () => unknown, reponse?: () => Response) {
  const service = banque.fetch;
  let fait = false;
  banque.fetch = (async (entree: string, init: RequestInit) => {
    const vise = !fait && quand(new URL(entree).pathname, init.method!);
    if (vise) fait = true;
    // Le service a répondu ; la réponse n'est pas encore arrivée.
    const r = await service(entree, init);
    if (!vise) return r;
    await geste();
    return reponse?.() ?? r;
  }) as typeof fetch;
}
const lecture = (c: string) => c.endsWith('/transactions');
const finie = () => BanqueSimulee.erreur('EXPIRED_SESSION', 401);

async function deuxBanques() {
  const { banque, a } = await decor(OPS);
  await accorder(a, banque);
  await requestBankAccess(a, AUTRE, sending(banque));
  await openBankSession(a, a.load(), banque.retour(), sending(banque));
  return { banque, a };
}

describe('[niveau 4] #1000 · 27. ce qui change pendant une requête reste', () => {
  it('27 · lire : tout retirer, retirer une banque, un nouvel accord, un lien', async () => {
    for (const [geste, verifier] of [
      [(s, b) => removeBank(s, 'all', sending(b)), (s) => expect(readBanking(s)).toBeUndefined()],
      [(s, b) => removeBank(s, BANQUE, sending(b)), (s) => expect(nomsDe(s)).toEqual([AUTRE.name])],
      [(s, b) => accorder(s, b), (s) => expect(readBanking(s)!.banks.map((b) => b.ended)).toEqual([undefined, undefined])],
      [(s) => linkBankAccount(s, s.load(), BANQUE, 'h-courant', ''), (s) => expect(readBanking(s)!.banks[0]).toMatchObject({ ended: true, links: { 'h-courant': '' } })],
    ] as Array<[(s: LedgerStore, b: BanqueSimulee) => unknown, (s: LedgerStore) => void]>) {
      const { banque, a } = await deuxBanques();
      const plans = plan(a).filter((p) => p.bank.name === BANQUE.name);
      expect(plans.map((p) => p.skipped)).toEqual([undefined]);
      pendant(banque, lecture, () => geste(a, banque), finie);
      await readBankAccounts(a, plans, sending(banque));
      verifier(a);
    }
  });

  it('27 · demander un accord : rien ne revient d’une application ou d’une banque retirée ; un lien et un autre accord restent', async () => {
    const auth = (c: string) => c === '/auth';
    for (const cible of ['all', BANQUE] as const) {
      const { banque, a } = await deuxBanques();
      pendant(banque, auth, () => removeBank(a, cible, sending(banque)));
      await expect(requestBankAccess(a, BANQUE, sending(banque))).rejects.toThrow('a changé ici pendant l’échange');
      expect(nomsDe(a)).toEqual(cible === 'all' ? undefined : [AUTRE.name]);
      expect(readBanking(a)?.request).toBeUndefined();
    }
    const { banque, a } = await deuxBanques();
    pendant(banque, auth, () => linkBankAccount(a, a.load(), AUTRE, 'h-courant', ''));
    await requestBankAccess(a, BANQUE, sending(banque));
    expect(readBanking(a)).toMatchObject({ request: BANQUE, banks: [BANQUE, { ...AUTRE, links: { 'h-courant': '' } }] });
  });

  it('27 · finir un accord : retiré, il ne revient pas ; un lien changé et une demande faite entre-temps restent', async () => {
    const session = (c: string, m: string) => c === '/sessions' && m === 'POST';
    for (const cible of ['all', BANQUE] as const) {
      const { banque, a } = await deuxBanques();
      await requestBankAccess(a, BANQUE, sending(banque));
      pendant(banque, session, () => removeBank(a, cible, sending(banque)));
      await expect(openBankSession(a, a.load(), banque.retour(), sending(banque))).rejects.toThrow('reste à retirer');
      expect(nomsDe(a)).toEqual(cible === 'all' ? undefined : [AUTRE.name]);
    }
    const { banque, a } = await deuxBanques();
    await requestBankAccess(a, BANQUE, sending(banque));
    pendant(banque, session, async () => {
      linkBankAccount(a, a.load(), BANQUE, 'h-courant', '');
      await requestBankAccess(a, AUTRE, sending(banque));
    });
    const { bank } = await openBankSession(a, a.load(), banque.retour(), sending(banque));
    expect(bank.links).toEqual({ 'h-courant': '' });
    expect(readBanking(a)).toMatchObject({ request: AUTRE, banks: [{ sessionId: bank.sessionId, links: { 'h-courant': '' } }, AUTRE] });
  });

  it('27 · retirer : un lien, un accord et une application renseignés entre-temps restent ; sans eux, tout s’efface', async () => {
    const fin = (_: string, m: string) => m === 'DELETE';
    {
      const { banque, a } = await deuxBanques();
      pendant(banque, fin, () => linkBankAccount(a, a.load(), AUTRE, 'h-courant', P));
      await removeBank(a, BANQUE, sending(banque));
      expect(readBanking(a)!.banks).toMatchObject([{ ...AUTRE, links: { 'h-courant': P } }]);
    }
    for (const cible of ['all', BANQUE] as const) {
      const { banque, a } = await decor(OPS);
      await accorder(a, banque);
      pendant(banque, fin, () => accorder(a, banque));
      await removeBank(a, cible, sending(banque));
      expect(readBanking(a)!.banks.map((b) => banque.sessions.get(b.sessionId)!.vivante)).toEqual([true]);
    }
    const { banque, a } = await decor(OPS);
    await accorder(a, banque);
    const cle = await readBankKey(PEM);
    const appId = APP.replace(/^0/, '1');
    pendant(banque, fin, async () => {
      await removeBank(a, 'all', sending(banque));
      expect(readBanking(a)).toBeUndefined();
      expect(saveBankApp(a, { appId, key: cle.ok ? cle.key : '', redirectUrl: RETOUR }).ok).toBe(true);
    });
    await removeBank(a, 'all', sending(banque));
    expect(readBanking(a)).toMatchObject({ appId, banks: [] });
  });
});

describe('[niveau 4] #1000 · 11. un refus au nom inconnu', () => {
  it('11 · un 403 au nom inconnu se dit avec son nom, et les comptes suivants se lisent ; un 401 arrête la lecture', async () => {
    for (const [status, attendu] of [[403, ['refused', 'lu']], [401, ['key', 'key']]] as const) {
      const { banque, a } = await decor(OPS);
      banque.comptes.push({ hash: 'h-second', operations: OPS });
      await accorder(a, banque);
      const second = a.load().accounts.find((x) => x.id !== P && !x.deletedAt)!.id;
      expect(linkBankAccount(a, a.load(), BANQUE, 'h-second', second)).toBeUndefined();
      pendant(banque, lecture, () => {}, () => BanqueSimulee.erreur('ERREUR_JAMAIS_VUE', status));
      const { outcomes } = await readBankAccounts(a, bankReadingPlan(a, a.load(), J(0), MAINTENANT), sending(banque));
      expect(outcomes.map((o) => ('failure' in o ? o.failure.reason : 'lu'))).toEqual(attendu);
      const premier = outcomes[0]!;
      expect('failure' in premier && premier.failure.message).toContain('ERREUR_JAMAIS_VUE');
      if (status === 403) expect('failure' in premier && premier.failure.message).not.toContain('clé');
    }
  });
});
