// Harnais d'audit de #1011 : niveau 2, hors registre ; au registre, sous I8 : `banque-1011-harnais.test.ts`, et sous I7 celui de l'application.
// Tests du codeur retenus et complétés par l'auditeur. Les numéros sont ceux du « Fait quand ».
// La banque est simulée, tout y est inventé (D84).
import { describe, expect, it } from 'vitest';
import {
  acceptBank, acceptBankOpening, addDays, bankWarning, dismissBankArrivals, instanceWithoutBanking, linkBankAccount, noteBankReadingStart, openBankSession, readBanking, removeBank, requestBankAccess,
  sameOperationPairs, saveBankApp, stopBankOpening,
} from '../src/index.js';
import { accorder, BANQUE, banqueNeuve, importerCsv, J, MAINTENANT, P, solde } from './banque-1000-essai.js';
import { accepte, aLire, geste, H, jour, lignes, ouverture, vue } from './banque-1011-essai.js';
import { APP, BanqueSimulee, op, RETOUR } from './banque-simulee-1000.js';

const AUTRE_COMPTE = 'acc-livret';

describe('[niveau 2] #1011 · lire la banque à l’ouverture : quand, quoi, et ce qui s’en dit', () => {
  banqueNeuve();

  it('1, 2, 4. coupée tant qu’elle n’est pas acceptée, et aucun compte ne se lit avant sa première lecture sur un geste', async () => {
    const { banque, a } = await accepte([op(J(2), '-41.20', 'CARTE LIBRAIRIE INVENTEE')]);
    expect(vue(a)).toMatchObject({ on: false, offered: true });
    expect(aLire(a)).toEqual([]);
    expect(acceptBankOpening(a, a.load(), jour, MAINTENANT)).toBe(true);
    expect(aLire(a)).toEqual([]);
    expect(vue(a).waiting).toHaveLength(1);
    await geste(a, banque, MAINTENANT);
    expect(vue(a).waiting).toEqual([]);
    expect(aLire(a, MAINTENANT + 8 * H)).toHaveLength(1);
    // Renouveler l'accord ne redemande rien ; changer le lien, même pour y revenir, si.
    const sending = { fetch: banque.fetch, now: () => MAINTENANT };
    await requestBankAccess(a, BANQUE, sending);
    await openBankSession(a, a.load(), banque.retour(), sending);
    expect(aLire(a, MAINTENANT + 8 * H)).toHaveLength(1);
    linkBankAccount(a, a.load(), BANQUE, 'h-courant', '');
    linkBankAccount(a, a.load(), BANQUE, 'h-courant', P);
    expect(aLire(a, MAINTENANT + 8 * H)).toEqual([]);
    stopBankOpening(a);
    expect(vue(a)).toMatchObject({ on: false, offered: true });
    expect(readBanking(a)?.banks[0]!.links).toEqual({ 'h-courant': P });
  });

  it('2, 3. un avertissement à accepter de nouveau la coupe ; tout retirer et « Tout effacer » n’en laissent rien', async () => {
    const { banque, a, b } = await accepte([op(J(2), '-41.20', 'CARTE LIBRAIRIE INVENTEE')]);
    for (const s of [a, b]) {
      acceptBankOpening(s, s.load(), jour, MAINTENANT);
      await geste(s, banque, MAINTENANT);
    }
    expect(bankWarning(readBanking(a)!).at(-1)).toContain('sauf si vous choisissez');
    saveBankApp(a, { appId: APP, key: readBanking(a)!.key, redirectUrl: `${RETOUR}/autre` });
    expect(vue(a).on).toBe(true);
    saveBankApp(a, { appId: APP, key: readBanking(a)!.key, redirectUrl: 'https://ailleurs.invalid/r' });
    acceptBank(a);
    expect(vue(a).on).toBe(false);
    expect(JSON.stringify(instanceWithoutBanking(b.instanceState()))).not.toContain('banque');
    await removeBank(b, 'all', { fetch: banque.fetch });
    expect(b.getLocal('banque-ouverture')).toBeUndefined();
  });

  it('6. huit heures après une réponse, un refus compris ; une heure après une lecture interrompue ou sans réponse ; une horloge reculée ne bloque pas au-delà', async () => {
    const { banque, a } = await accepte([]);
    acceptBankOpening(a, a.load(), jour, MAINTENANT);
    await geste(a, banque, MAINTENANT);
    expect(aLire(a, MAINTENANT + 8 * H - 1)).toEqual([]);
    let t = MAINTENANT + 8 * H;
    banque.interception = () => 'coupe';
    await ouverture(a, banque, t);
    expect(vue(a, t).last.at(-1)).toContain('n’a pas répondu');
    expect(aLire(a, t + H - 1)).toEqual([]);
    t += H;
    banque.interception = () => BanqueSimulee.erreur('ASPSP_RATE_LIMIT_EXCEEDED', 429);
    await ouverture(a, banque, t);
    expect(vue(a, t).last.join()).toContain('limite');
    expect(aLire(a, t + 8 * H - 1)).toEqual([]);
    t += 8 * H;
    noteBankReadingStart(a, t); // interrompue
    expect(aLire(a, t + H - 1)).toEqual([]);
    expect(aLire(a, t + H)).toHaveLength(1);
    // L'horloge recule de trente jours : au pire, le délai repart de là.
    const avant = t - 30 * 24 * H;
    expect(aLire(a, avant)).toEqual([]);
    expect(aLire(a, avant + 8 * H)).toHaveLength(1);
  });

  it('8, 9, 13. un doublon probable s’importe et sa paire reste ouverte ; deux opérations d’une même lecture ne se proposent pas ; relire n’écrit rien', async () => {
    const { banque, a } = await accepte([op(J(12), '-5.00', 'DEPART INVENTE')]);
    acceptBankOpening(a, a.load(), jour, MAINTENANT);
    await geste(a, banque, MAINTENANT);
    await importerCsv(a, [[J(2), 'LIBRAIRIE INVENTEE PARIS', '-41,20']]);
    const compte = solde(a.load());
    banque.comptes[0]!.operations = [op(J(1), '-41.20', 'CARTE LIBRAIRIE INVENTEE'), op(J(1), '-7.00', 'CARTE CAFE INVENTE A'), op(J(0), '-7.00', 'CARTE CAFE INVENTE B'), op(J(0), '-1.00', 'X', { transaction_date: '2026-02-31' })];
    const r = await ouverture(a, banque, MAINTENANT + 8 * H);
    expect(r!.imported).toHaveLength(3);
    expect(solde(a.load())).toBe(compte - 4120 - 1400);
    const paires = sameOperationPairs(a.load());
    expect(paires).toHaveLength(1);
    const dit = vue(a, MAINTENANT + 8 * H).arrived!;
    expect(dit.title).toBe('3 opérations nouvelles de la banque');
    expect(dit.lines.join('\n')).toMatch(/3 opérations nouvelles[\s\S]*Une ressemble à une opération déjà là[\s\S]*Une opération n’a pas pu se lire : Date illisible : « 2026-02-31 »/);
    const fige = lignes(a);
    const encore = await ouverture(a, banque, MAINTENANT + 16 * H);
    expect(encore!.imported).toEqual([]);
    expect(lignes(a)).toBe(fige);
    expect(vue(a).arrived).toEqual(dit);
    banque.comptes[0]!.operations.push(op(J(0), '-2.00', 'NOUVELLE INVENTEE'));
    await ouverture(a, banque, MAINTENANT + 24 * H);
    expect(vue(a).arrived!.title).toBe('4 opérations nouvelles de la banque');
    expect(vue(a).arrived!.lines.join()).toContain('Une opération n’a pas pu se lire');
    dismissBankArrivals(a);
    expect(vue(a).arrived).toBeUndefined();
  });

  it('10, 14. un trou depuis la dernière importée : rien ne s’importe, cela se dit, et s’en va une fois lu sur un geste', async () => {
    const { banque, a } = await accepte([op(J(12), '-5.00', 'DEPART INVENTE')]);
    acceptBankOpening(a, a.load(), jour, MAINTENANT);
    await geste(a, banque, MAINTENANT);
    const derniere = a.load().operations.filter((o) => o.origin === 'imported' && o.accountId === P).map((o) => o.date).sort().at(-1)!;
    banque.plusLoin = addDays(derniere, 1);
    banque.comptes[0]!.operations = [op(addDays(derniere, 3), '-9.00', 'APRES LE TROU')];
    const fige = lignes(a);
    expect((await ouverture(a, banque, MAINTENANT + 8 * H))!.imported).toEqual([]);
    expect(lignes(a)).toBe(fige);
    expect(vue(a).attention.map((x) => x.kind)).toEqual(['gap']);
    expect(vue(a).arrived).toBeUndefined();
    await geste(a, banque, MAINTENANT + 9 * H);
    expect(vue(a).attention).toEqual([]);
  });

  it('14, 15. la clé refusée se dit tout de suite, un autre refus au bout de trois jours, l’accord quatorze jours avant sa fin ; coupée, plus rien', async () => {
    const { banque, a } = await accepte([]);
    acceptBankOpening(a, a.load(), jour, MAINTENANT);
    await geste(a, banque, MAINTENANT);
    let t = MAINTENANT + 8 * H;
    banque.interception = () => BanqueSimulee.erreur('ASPSP_ERROR', 502);
    await ouverture(a, banque, t);
    expect(vue(a, t).attention).toEqual([]);
    await ouverture(a, banque, (t += 72 * H));
    expect(vue(a, t).attention.map((x) => x.kind)).toEqual(['missed']);
    banque.interception = () => BanqueSimulee.erreur('UNAUTHORIZED_ACCESS', 401);
    await ouverture(a, banque, (t += 8 * H));
    expect(vue(a, t).attention.map((x) => x.kind)).toEqual(['key']);
    delete banque.interception;
    await ouverture(a, banque, (t += 8 * H));
    expect(vue(a, t).attention).toEqual([]);
    const fin = Date.parse(readBanking(a)!.banks[0]!.validUntil);
    expect(vue(a, fin - 15 * 24 * H).attention).toEqual([]);
    expect(vue(a, fin - 14 * 24 * H).attention.map((x) => x.kind)).toEqual(['endsSoon']);
    expect(vue(a, fin + 1).attention.map((x) => x.kind)).toEqual(['ended']);
    stopBankOpening(a);
    expect(vue(a, fin + 1).attention).toEqual([]);
  });

  it('8, 10, 13. un compte qui manque n’arrête pas l’autre : l’un s’importe en entier, rien de l’autre, et chacun se dit', async () => {
    const depart = () => [op(J(12), '-5.00', 'DEPART INVENTE')];
    const { banque, a } = await accepte(depart());
    banque.comptes.push({ hash: 'h-livret', operations: depart() });
    await accorder(a, banque);
    expect(linkBankAccount(a, a.load(), BANQUE, 'h-livret', AUTRE_COMPTE)).toBeUndefined();
    acceptBankOpening(a, a.load(), jour, MAINTENANT);
    await geste(a, banque, MAINTENANT);
    banque.taillePage = 1;
    for (const c of banque.comptes) c.operations.push(op(J(2), '-6.00', 'SUITE INVENTEE'), op(J(1), '-7.00', 'FIN INVENTEE'));
    // Le premier compte rend une page, puis plus rien.
    const premier = aLire(a, MAINTENANT + 8 * H).find((p) => p.account.key === 'h-courant')!.account.uid!;
    banque.interception = (x) => (x.chemin.includes(premier) && x.query['continuation_key'] ? BanqueSimulee.erreur('ASPSP_ERROR', 502) : undefined);
    const { imported } = (await ouverture(a, banque, MAINTENANT + 8 * H))!;
    expect(imported.map((o) => [o.accountId, o.label]).sort()).toEqual([[AUTRE_COMPTE, 'FIN INVENTEE'], [AUTRE_COMPTE, 'SUITE INVENTEE']]);
    const dit = vue(a, MAINTENANT + 8 * H);
    expect(dit.last.filter((l) => l.includes('pas lu.'))).toHaveLength(1);
    expect(dit.last.filter((l) => l.includes('2 opérations nouvelles'))).toHaveLength(1);
    expect(dit.arrived!.title).toBe('2 opérations nouvelles de la banque');
  });
});
