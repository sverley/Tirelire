// Tests du codeur de #1011, au niveau 4 : ce que le cœur décide de la lecture à l'ouverture. La banque est simulée, tout y est inventé (D84).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  acceptBank, acceptBankOpening, addDays, bankAccountRead, bankOpeningPlan, bankOpeningView, bankWarning, computePlan, dismissBankArrivals, importBankOpening, instanceWithoutBanking,
  JOUR_DE_L_EXEMPLE, linkBankAccount, noteBankImported, noteBankReading, noteBankReadingStart, openBankSession, readBankAccounts, readBanking, removeBank, requestBankAccess, sameOperationPairs, saveBankApp, stopBankOpening,
  LedgerStore,
} from '../src/index.js';
import { accorder, BANQUE, banqueNeuve, decor, importerCsv, J, lireEtImporter, MAINTENANT, P, plan, pret, solde, SQL, synchroniser } from './banque-1000-essai.js';
import { APP, BanqueSimulee, op, RETOUR } from './banque-simulee-1000.js';

const H = 3_600_000;
const jour = JOUR_DE_L_EXEMPLE;
const vue = (s: LedgerStore, t = MAINTENANT) => bankOpeningView(s, s.load(), jour, t);
const aLire = (s: LedgerStore, t = MAINTENANT) => bankOpeningPlan(s, s.load(), jour, t);
const lignes = (s: LedgerStore) => JSON.stringify(s.load());

/** Ce que fait l'application sur un geste : lire, importer, retenir. */
async function geste(s: LedgerStore, banque: BanqueSimulee, t: number) {
  noteBankReadingStart(s, t);
  const { outcomes } = await readBankAccounts(s, plan(s), { fetch: banque.fetch, now: () => t });
  noteBankReading(s, outcomes, t);
  const avant = new Set(s.load().operations.map((o) => o.id));
  await lireEtImporter(s, banque);
  noteBankImported(s, outcomes.flatMap((o) => ('reading' in o ? [{ plan: o.plan, ...bankAccountRead(o) }] : [])), s.load().operations.filter((o) => !avant.has(o.id)));
}
/** Ce qu'elle fait à son ouverture. */
async function ouverture(s: LedgerStore, banque: BanqueSimulee, t: number) {
  const plans = aLire(s, t);
  if (!plans.length) return undefined;
  noteBankReadingStart(s, t);
  const { outcomes } = await readBankAccounts(s, plans, { fetch: banque.fetch, now: () => t });
  return importBankOpening(s, outcomes, t);
}
async function accepte(operations: unknown[]) {
  const d = await decor(operations);
  for (const s of [d.a, d.b]) {
    await accorder(s, d.banque);
    acceptBank(s);
  }
  return d;
}

describe('[niveau 4] #1011 · lire la banque à l’ouverture', () => {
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

  it('18. deux appareils qui lisent chacun à son ouverture ont une seule lecture, sans paire ; un doute vu d’un côté se répond de l’autre', async () => {
    const { banque, a, b } = await accepte([op(J(12), '-5.00', 'DEPART INVENTE')]);
    for (const s of [a, b]) {
      acceptBankOpening(s, s.load(), jour, MAINTENANT);
      await geste(s, banque, MAINTENANT);
    }
    synchroniser(a, b);
    banque.comptes[0]!.operations.push(op(J(2), '-30.00', 'CARTE MARCHE INVENTE'), op(J(1), '-30.00', 'CARTE MARCHE INVENTE BIS'));
    await ouverture(a, banque, MAINTENANT + 8 * H);
    const seule = { solde: solde(a.load()), plan: computePlan(a.load(), jour) };
    banque.comptes[0]!.operations.reverse();
    await ouverture(b, banque, MAINTENANT + 9 * H);
    expect(synchroniser(a, b)).toEqual([]);
    for (const s of [a, b]) {
      expect(sameOperationPairs(s.load())).toEqual([]);
      expect(solde(s.load())).toBe(seule.solde);
      expect(computePlan(s.load(), jour)).toEqual(seule.plan);
    }
  });

  it('20. importer --doublons-ouverts : mêmes opérations, même paire ouverte et même solde que l’APK ; sans lui, la case répond', async () => {
    const lecture = async (...plus: string[]) => {
      const t = await pret();
      writeFileSync(join(t.cwd, 'r.csv'), `Date;Libellé;Montant\n${J(2).split('-').reverse().join('/')};LIBRAIRIE INVENTEE;-41,20\n`);
      expect((await t.valider('importer', '--releve', 'r.csv', '--compte-cible', P)).code).toBe(0);
      const l = await t.valider('lire-banque', '--vers', 'lecture.json');
      expect(l.code, l.erreur).toBe(0);
      const r = await t.valider('importer', '--releve', 'lecture.json', ...plus);
      expect(r.code, r.erreur).toBe(0);
      return { t, r: r.json() };
    };
    const ferme = await lecture();
    expect(ferme.r['preview'].same).toBe(1);
    const { t, r } = await lecture('--doublons-ouverts');
    expect(r['preview']).toMatchObject({ probable: 1, same: 0, probables: [{ same: false, open: true }] });
    const refus = await t.jouer('importer', '--releve', 'lecture.json', '--doublons-ouverts', '--doublons', '{}');
    expect(refus.code).toBe(2);
    const ecrit = await LedgerStore.create({ sqlJs: SQL, bytes: readFileSync(t.fichier) });
    expect(sameOperationPairs(ecrit.load())).toHaveLength(1);
  });
});
