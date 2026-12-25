/**
 * Harnais d'audit de #819 : le parcours de bout en bout de la v0.5, au registre (I3, U3), avec son
 * témoin rouge. D'une base vide, un utilisateur seul tient ses comptes toute une année.
 *
 * Le plan se déclare le 1er janvier 2026, l'ordre permanent qu'il propose s'enregistre, puis douze relevés
 * s'importent, un par mois, chacun lu le dernier jour de son mois. Entre les relevés, les gestes de
 * l'utilisateur : classer, garder un automatisme, répartir un virement cumulé, accepter une proposition,
 * en refuser une. L'année finie : ses tirelires, son bilan, son rapport, sa sauvegarde.
 *
 * L'exemple, les gestes et ce qui se vérifie chaque mois sont dans `parcours-annee.ts`, que partage le parcours
 * de la v0.6 (#820). Tout s'écrit par les fonctions du cœur que les écrans appellent (D89). La base se ferme et se rouvre
 * après chaque relevé : ce qui se vérifie se lit sur la base rouverte. L'exemple est inventé (D84) ; chaque
 * montant attendu vient de l'issue, calculé à la main, jamais du calcul de l'application.
 *
 * Ce qu'il ne garde pas : ce que montrent les écrans (vérifications manuelles d'I3) ; les dépenses et les
 * revenus irréguliers, que garde `parcours-v04.test.ts` ; les attendus « non reçus » : en janvier et en
 * février, l'application dit à tort non reçus ceux de décembre 2025, d'avant l'ouverture du compte (#830).
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LedgerStore, alive, readAlerts, readReport, verifierFichier, type Ledger } from '../src/index.js';
import { FIN, finDuMois, MOIS, relevé, Base, nommé, lePlan, plan, lesParts, type LireLAnnée, lireLAnnée, leBilan, PATRON, lesTotauxDuRapport, lesSoldes, commencerLAnnée, tenirLeMois } from './parcours-annee.js';

const SQL = await initSqlJs();

// ─── Le parcours ───────────────────────────────────────────────────────────────────────────────

async function parcoursV05(site: string, lireLesTirelires: LireLAnnée): Promise<void> {
  const base = await Base.vide(site);

  // ─── 1 à 7. Le plan, l'ordre, puis chaque mois : ce qui s'y vérifie est dans `parcours-annee.ts` ──
  const label = await commencerLAnnée(base);
  for (const m of MOIS) await tenirLeMois(base, m, label, lireLesTirelires);

  // ─── 3, 8 et 9. L'année finie ────────────────────────────────────────────────────────────────
  const l = base.lire();
  // La 85e ligne n'est pas d'un relevé : elle dit que le virement de septembre n'aura pas lieu (#817, D88).
  expect(alive(l.operations).map((o) => o.origin === 'imported').sort()).toEqual([false, ...Array(84).fill(true)]);
  const année = { entrés: 30000, sortis: 17485, deCôté: 3000, repris: 0, àClasser: 0 };
  expect(leBilan(l, FIN)).toEqual({ ...année, dépenses: { Logement: 10800, Énergie: 1235, Abonnements: 410, Assurances: 240, Alimentation: 4800 } });
  expect(readAlerts(l, { today: FIN }, ['untreatedOperations', 'matchProposal'])).toEqual([]);
  expect(lesTotauxDuRapport(l, FIN)).toEqual(année);
  expect(lesSoldes(l, FIN)).toEqual({ comptes: { 'Compte courant': 12515, Livret: 3000 }, tirelires: { Charges: 85, Courses: 0, Épargne: 2400, Vacances: 600 } });
  expect(lePlan(l, FIN)).toEqual(plan(4));

  // ─── 10. La sauvegarde, ouverte dans une instance vierge ─────────────────────────────────────
  const octets = base.store.export();
  base.store.close();
  expect(await verifierFichier(octets, { sqlJs: SQL })).toMatchObject({ ouvre: true });
  const vierge = await LedgerStore.create({ sqlJs: SQL, siteId: `${site}-vierge`, bytes: octets });
  const repris = vierge.load();
  const toutLire = (x: Ledger) => ({ soldes: lesSoldes(x, FIN), tirelires: lireLAnnée(x, FIN), plan: lePlan(x, FIN), bilan: leBilan(x, FIN), rapport: readReport(x, PATRON, FIN) });
  expect(toutLire(repris)).toEqual(toutLire(l));
  expect(alive(repris.operations)).toHaveLength(85);
  vierge.close();
}

describe('[niveau 1] harnais du registre · I3 (U3), la v0.5', () => {
  it('parcours v0.5 · d’une base vide à une année de comptes tenue seul : quoi virer, douze relevés, ses tirelires, son bilan, sa sauvegarde', async () => {
    await parcoursV05('parcours-v05', lireLAnnée);
  }, 60_000);

  it.fails('témoin rouge · une tirelire lue par les virements qu’elle a reçus perd la dotation de septembre, où le virement manque', async () => {
    // Version volontairement cassée : le solde d'une tirelire placée sur « Livret » suit l'argent qui y
    // arrive, et non sa dotation (D29).
    const parLesVirements: LireLAnnée = (l, today) => {
      const livret = nommé(l.accounts, 'Livret').id;
      const reçu = (nom: string, m: number) => alive(l.operations).filter((o) => o.transferAccountId === livret && o.date <= finDuMois(m)).reduce((s, o) => s + (lesParts(l, o)[nom] ?? 0), 0);
      return Object.fromEntries(Object.entries(lireLAnnée(l, today)).map(([nom, soldes]) => [nom, nom === 'Épargne' || nom === 'Vacances' ? soldes.map((_, i) => reçu(nom, i + 1)) : soldes]));
    };
    try {
      await parcoursV05('parcours-v05-témoin', parLesVirements);
    } catch (e) {
      // Un échec pour une autre raison ne prouverait rien : le témoin n'échoue alors pas, et rougit.
      if (e instanceof Error && e.message.includes('« Épargne » à la fin du mois 9 : 1600')) throw e;
    }
  }, 60_000);
});
