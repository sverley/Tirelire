// Harnais d'audit de #1011 : niveau 0, cité en entier par le registre (I8, docs/gardes.md) ; hors registre, au niveau 2 :
// `banque-1011-regles-harnais.test.ts`. Tests du codeur retenus et complétés par l'auditeur. Les numéros sont ceux du « Fait quand ».
// La banque est simulée, tout y est inventé (D84).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  acceptBankOpening, acceptSamePair, accountBalance, alive, bankReadingPlan, computePlan, distinctPair, exportBundleFor, importBankOpening, JOUR_DE_L_EXEMPLE, LedgerStore, readBankAccounts, sameOperationPairs, writeEcriture,
  type BankAccountReading,
} from '../src/index.js';
import { banqueNeuve, importerCsv, J, MAINTENANT, P, plan, pret, solde, SQL, synchroniser } from './banque-1000-essai.js';
import { accepte, geste, H, jour, lignes, ouverture } from './banque-1011-essai.js';
import { op } from './banque-simulee-1000.js';
import { relie } from './jeu-d-essai.js';

const DEPART = op(J(12), '-5.00', 'DEPART INVENTE');
const JOURS = [op(J(3), '-9.90', 'CARTE CAFE INVENTE'), op(J(2), '-41.20', 'CARTE LIBRAIRIE INVENTEE'), op(J(1), '15.00', 'REMBOURSEMENT INVENTE')];
const chiffres = (s: LedgerStore) => {
  const l = s.load();
  return { soldes: l.accounts.map((x) => accountBalance(x, l, jour)), plan: computePlan(l, jour) };
};

/** Un appareil lit seul, un deuxième reçoit, un troisième a importé le fichier des mêmes jours. `repond` : le témoin rouge, une lecture qui dirait d'elle-même « deux opérations ». */
async function parcours(repond = false) {
  const { banque, a, b } = await accepte([DEPART]);
  acceptBankOpening(a, a.load(), jour, MAINTENANT);
  await geste(a, banque, MAINTENANT);
  synchroniser(a, b);
  const c = await relie({ sqlJs: SQL, bytes: b.export(), instance: { siteId: 'cccc' } });
  // Le même jeu, où seule la banque a été lue.
  const seule = await relie({ sqlJs: SQL, bytes: a.export(), instance: { ...a.instanceState(), siteId: 'dddd' } });
  await importerCsv(c, [[J(3), 'CAFE INVENTE PARIS', '-9,90'], [J(2), 'LIBRAIRIE INVENTEE PARIS', '-41,20'], [J(1), 'REMBOURSEMENT INVENTE PARIS', '15,00']]);
  synchroniser(b, c);
  synchroniser(a, b);
  banque.comptes[0]!.operations = [DEPART, ...JOURS];
  for (const s of [a, seule]) expect((await ouverture(s, banque, MAINTENANT + 8 * H))!.imported).toHaveLength(3);
  if (repond) for (const p of sameOperationPairs(a.load())) a.upsert('distinctPairs', distinctPair(p.firstId, p.secondId));
  synchroniser(a, b);
  synchroniser(b, c);
  // Jusqu'à la réponse, tout compte, et chaque doute se propose partout.
  for (const s of [a, b, c]) {
    expect(sameOperationPairs(s.load())).toHaveLength(3);
    expect(solde(s.load())).toBe(solde(seule.load()) - 990 - 4120 + 1500);
  }
  for (let p = sameOperationPairs(b.load())[0]; p; p = sameOperationPairs(b.load())[0]) {
    const r = acceptSamePair(b.load(), p.firstId, p.secondId);
    if (!r.ok) throw new Error(r.message);
    writeEcriture(b, r.patch);
  }
  synchroniser(a, b);
  synchroniser(b, c);
  for (const s of [a, b, c]) {
    expect(sameOperationPairs(s.load())).toEqual([]);
    expect(chiffres(s)).toEqual(chiffres(seule));
  }
  // Relue, la banque ne rouvre ni ne double rien.
  const fige = lignes(a);
  expect((await ouverture(a, banque, MAINTENANT + 16 * H))!.imported).toEqual([]);
  expect(lignes(a)).toBe(fige);
}

describe('[niveau 0] #1011 · I8 · lue à l’ouverture, la banque ne double rien, et chaque doute reste à l’utilisateur', () => {
  banqueNeuve();

  it('9, 18, 19. un appareil lit seul, un deuxième reçoit, un troisième a importé le fichier : chaque doute se propose, et accepté rend les chiffres d’un seul relevé', () => parcours());
  it.fails('témoin rouge · une lecture à l’ouverture qui répond « deux opérations » au doute', () => parcours(true));

  it('18, 21. deux appareils qui lisent chacun à son ouverture ont une seule lecture, sans paire', async () => {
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

  it('12. l’écriture qui échoue en chemin se défait en entier : ni une opération, ni un message', async () => {
    const { banque, a } = await accepte([DEPART]);
    acceptBankOpening(a, a.load(), jour, MAINTENANT);
    await geste(a, banque, MAINTENANT);
    banque.comptes[0]!.operations = [DEPART, ...JOURS];
    const avant = [lignes(a), a.getLocal('banque-ouverture')];
    const { outcomes } = await readBankAccounts(a, plan(a), { fetch: banque.fetch, now: () => MAINTENANT });
    const ecrire = a.upsert.bind(a);
    let n = 0;
    const espion = vi.spyOn(a, 'upsert').mockImplementation(((...x: Parameters<typeof ecrire>) => {
      if (x[0] === 'operations' && ++n === 2) throw new Error('refus inventé');
      return ecrire(...x);
    }) as typeof a.upsert);
    expect(() => importBankOpening(a, outcomes, MAINTENANT + 8 * H)).toThrow('refus inventé');
    espion.mockRestore();
    expect(n).toBe(2);
    expect([lignes(a), a.getLocal('banque-ouverture')]).toEqual(avant);
    expect(importBankOpening(a, outcomes, MAINTENANT + 8 * H).imported).toHaveLength(3);
    // Rien de ce réglage n'est dans le fichier ni dans un paquet (21).
    expect(Buffer.from(a.export()).includes('banque-ouverture')).toBe(false);
    expect(JSON.stringify(exportBundleFor(a, undefined, 'X'))).not.toContain('banque-ouverture');
  });

  it('20. de la même lecture, importer --doublons-ouverts et l’ouverture rendent les mêmes opérations, les mêmes paires et les mêmes soldes ; sans lui, la case répond', async () => {
    const lecture = async (...plus: string[]) => {
      const t = await pret();
      writeFileSync(join(t.cwd, 'r.csv'), `Date;Libellé;Montant\n${J(2).split('-').reverse().join('/')};LIBRAIRIE INVENTEE;-41,20\n`);
      expect((await t.valider('importer', '--releve', 'r.csv', '--compte-cible', P)).code).toBe(0);
      const l = await t.valider('lire-banque', '--vers', 'lecture.json');
      expect(l.code, l.erreur).toBe(0);
      const parLApk = await LedgerStore.create({ sqlJs: SQL, bytes: readFileSync(t.fichier), instance: t.instance() as never });
      const r = await t.valider('importer', '--releve', 'lecture.json', ...plus);
      expect(r.code, r.erreur).toBe(0);
      const parLaCommande = await LedgerStore.create({ sqlJs: SQL, bytes: readFileSync(t.fichier) });
      return { t, r: r.json(), parLApk, parLaCommande };
    };
    const ferme = await lecture();
    expect(ferme.r['preview'].same).toBe(1);
    expect(sameOperationPairs(ferme.parLaCommande.load())).toEqual([]);
    const { t, r, parLApk, parLaCommande } = await lecture('--doublons-ouverts');
    expect(r['preview']).toMatchObject({ probable: 1, same: 0, probables: [{ same: false, open: true }] });
    const readings = (JSON.parse(readFileSync(join(t.cwd, 'lecture.json'), 'utf8')) as { accounts: BankAccountReading[] }).accounts;
    const plans = bankReadingPlan(parLApk, parLApk.load(), JOUR_DE_L_EXEMPLE, MAINTENANT);
    importBankOpening(parLApk, readings.map((reading) => ({ plan: plans.find((p) => p.account.key === reading.key)!, reading })), MAINTENANT);
    const lu = (s: LedgerStore) => {
      const l = s.load();
      return {
        ops: alive(l.operations).map((o) => JSON.stringify([o.id, o.accountId, o.date, o.label, o.amount, o.state, o.plannedFlowId, o.transferOperationId])).sort(),
        paires: sameOperationPairs(l).map((p) => [p.firstId, p.secondId].sort()).sort(),
        ...chiffres(s),
      };
    };
    expect(lu(parLApk)).toEqual(lu(parLaCommande));
    expect(lu(parLApk).paires).toHaveLength(1);
    const refus = await t.jouer('importer', '--releve', 'lecture.json', '--doublons-ouverts', '--doublons', '{}');
    expect(refus.code).toBe(2);
  });
});
