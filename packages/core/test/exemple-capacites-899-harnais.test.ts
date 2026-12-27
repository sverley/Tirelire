/**
 * Harnais d'audit de #899 — « L'exemple montre les capacités courantes » : ce que l'exemple gagne ne le
 * surcharge pas (points 11 à 13), ne change pas ses chiffres (14 à 16), et ce que l'assistant et la ligne de
 * commande en font (17 à 19). Les capacités et les genres d'alerte (points 1 à 10, 20 et 21) se vérifient dans
 * `exemple-complet.test.ts` ; le budget des treize périodes (15) et les soldes du 27 et du 28 août (14), dans
 * `exemple-passe-898-harnais.test.ts` ; ce que le raccourci dit à l'écran (17), dans
 * `apps/web/test/raccourci-sous-categorie-899-ecran-harnais.test.ts`.
 *
 * Tests du codeur, retenus par l'auditeur, qui a ajouté ceux de la ligne de commande. Hors registre : ils gardent
 * des décisions sur l'exemple et l'assistant (D43, D51, D53), de niveau 2 ; le nombre d'opérations et leurs
 * libellés, de niveau 3.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  accountBalance,
  addDays,
  alive,
  automationProposals,
  budgetPeriodContaining,
  budgetSuggestions,
  cibleDuBrouillon,
  computePlan,
  defaultMainAccount,
  emptyLedger,
  euros,
  exampleBalancesAtPeriodStart,
  exampleLedger,
  indexLedger,
  JOUR_DE_L_EXEMPLE,
  LedgerStore,
  montrerLeBrouillon,
  nouveauBrouillon,
  poserRaccourcis,
  readAlerts,
  readTirelireProposals,
  sectionsDuBrouillon,
  tirelirePlaceeSur,
  tirelireRealPosition,
  unallocated,
  type Ledger,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const JOUR = JOUR_DE_L_EXEMPLE;
const EN_COURS = budgetPeriodContaining(JOUR, 28);
const VEILLE = addDays(EN_COURS.start, -1);
const l = exampleLedger();
const compte = (g: Ledger, nom: string) => alive(g.accounts).find((a) => a.name === nom)!;

describe('[niveau 2] #899 · 11 à 13 — lisible, sans surcharge', () => {
  it('[niveau 3] 11. au plus 175 opérations, sans référence ni code dans leurs libellés', () => {
    expect(alive(l.operations).length).toBeLessThanOrEqual(175);
    for (const o of alive(l.operations)) expect(o.label).not.toMatch(/\d/);
  });

  it('12. au plus un automatisme et une tirelire proposés ; trois à cinq opérations à traiter, loyer compris ; aucune paire, aucun doublon, aucune répartition', () => {
    expect(automationProposals(l).length).toBeLessThanOrEqual(1);
    expect(readTirelireProposals(l, JOUR).proposals.length).toBeLessThanOrEqual(1);
    const aTraiter = alive(l.operations).filter((o) => o.state === 'untreated');
    expect(aTraiter.length).toBeGreaterThanOrEqual(3);
    expect(aTraiter.length).toBeLessThanOrEqual(5);
    expect(aTraiter.filter((o) => o.amount > 0).map((o) => o.label)).toEqual(['VIR LOYER DU LOCATAIRE']);
    expect(readAlerts(l, { today: JOUR, count: 4 }, ['transferPairProposal', 'transferAccountProposal', 'samePairProposal', 'transferSplit', 'transferRepartitionDoubt', 'transferToOrder'])).toEqual([]);
  });

  it('13. sur la période en cours et les trois suivantes, les genres d’avant, plus la reprise à confirmer et la correction du flux', () => {
    const lues = readAlerts(l, { today: JOUR, count: 4 });
    expect([...new Set(lues.map((a) => a.code))].sort()).toEqual(['bankOrderDrift', 'bankOrderPartDrift', 'dueDateShortfall', 'flowAdjustment', 'forecastShortfall', 'lifestyle', 'matchProposal', 'untreatedOperations']);
    expect(lues.filter((a) => a.code === 'forecastShortfall')[0]).toMatchObject({ accountName: 'Carte enfants', amount: -euros(36), period: { start: '2026-09-28' } });
  });
});

describe('[niveau 2] #899 · 14 à 16 — les chiffres', () => {
  it('14. au 28 août, le compte courant et le livret gardent le non affecté qu’ils avaient avant la tâche : 3 385 € et 15 €', () => {
    const idx = indexLedger(l);
    expect(unallocated(compte(l, 'Compte courant'), l, idx, EN_COURS.start)).toBe(euros(3385));
    expect(unallocated(compte(l, 'Livret A'), l, idx, EN_COURS.start)).toBe(euros(15));
  });

  it('15. rien n’est à ramener du livret, et 90 € restent à y virer, pour ce que ses tirelires demandent', () => {
    const livret = computePlan(l, JOUR, JOUR).transfers.find((t) => t.accountName === 'Livret A')!;
    // Les 15 € du non affecté du livret (`surplus`) y dormaient avant la tâche : ils se déduisent de ce qui reste à virer.
    expect([livret.net, livret.surplus, livret.exceptional]).toEqual([euros(90), euros(15), 0]);
    expect(livret.orders.every((o) => o.amount > 0)).toBe(true);
  });

  it('16. le compte courant et le livret ne sont négatifs à la fin d’aucun jour, du 28 janvier au 6 septembre', () => {
    for (const nom of ['Compte courant', 'Livret A'])
      for (let jour = '2026-01-28'; jour <= JOUR; jour = addDays(jour, 1)) expect(accountBalance(compte(l, nom), l, jour), `${nom} · ${jour}`).toBeGreaterThanOrEqual(0);
  });
});

describe('[niveau 2] #899 · 17 à 19 — l’assistant', () => {
  /** L'assistant ouvert sur un projet vierge au 6 septembre, ses raccourcis posés ; `demandes` : ceux-là seulement. */
  function assistant(demandes: Parameters<typeof poserRaccourcis>[2] = 'tous') {
    const projet = emptyLedger();
    projet.accounts.push(defaultMainAccount());
    const b = nouveauBrouillon(projet);
    let n = 0;
    const cible = cibleDuBrouillon(projet, b, JOUR, () => `id-${n++}`);
    poserRaccourcis(b, cible, demandes);
    return montrerLeBrouillon(projet, b);
  }
  const parente = (g: Ledger, nom: string) => {
    const c = alive(g.categories).find((x) => x.name === nom)!;
    return c.parentId === undefined ? undefined : alive(g.categories).find((x) => x.id === c.parentId)?.name;
  };

  it('17. une sous-catégorie se propose avec sa parente et la garde ; sans la parente, elle s’ajoute seule', () => {
    const proposees = budgetSuggestions().categories;
    const filles = proposees.filter((c) => c.parentName);
    expect(filles.map((c) => c.parentName)).toEqual(alive(l.categories).filter((c) => c.parentId).map((c) => l.categories.find((x) => x.id === c.parentId)!.name));
    for (const f of filles) expect(proposees.findIndex((c) => c.name === f.parentName)).toBeLessThan(proposees.indexOf(f));
    const [fille] = filles;
    expect(parente(assistant({ categories: [fille!.name, fille!.parentName!] }), fille!.name)).toBe(fille!.parentName);
    const seule = assistant({ categories: [fille!.name] });
    expect(alive(seule.categories).map((c) => [c.name, c.parentId])).toEqual([[fille!.name, undefined]]);
  });

  it('18. « Épargne de précaution » se propose avec 2 700 € sur le livret et 500 € sur le compte courant ; sans le livret, les 3 200 € vont sur le compte principal', () => {
    const p = budgetSuggestions().tirelires.find((t) => t.name === 'Épargne de précaution')!;
    expect(p.openingBalance).toBe(euros(3200));
    expect([...p.openingBalances].sort((a, b) => a.amount - b.amount)).toEqual([{ amount: euros(500) }, { accountName: 'Livret A', amount: euros(2700) }]);
    const deCote = (g: Ledger) => Object.fromEntries(alive(g.tirelires).find((t) => t.name === p.name)!.openingBalances.map((o) => [g.accounts.find((a) => a.id === o.accountId)!.name, o.amount]));
    expect(deCote(assistant({ comptes: ['Livret A'], tirelires: [p.name] }))).toEqual({ 'Compte courant': euros(500), 'Livret A': euros(2700) });
    expect(deCote(assistant({ tirelires: [p.name] }))).toEqual({ 'Compte courant': euros(3200) });
  });

  /** L'assistant, tous les raccourcis de l'exemple acceptés, avant validation. */
  const enCours = () => {
    const projet = emptyLedger();
    projet.accounts.push(defaultMainAccount());
    const b = nouveauBrouillon(projet);
    let n = 0;
    const cible = cibleDuBrouillon(projet, b, JOUR, () => `id-${n++}`);
    poserRaccourcis(b, cible, 'tous');
    const precaution = () => alive(cible.ledger.tirelires).find((x) => x.name === 'Épargne de précaution')!;
    return { cible, precaution, principal: cible.mainAccountId(), ...sectionsDuBrouillon(cible) };
  };

  it('18. retirer le livret dans l’assistant, une fois la tirelire posée, ne perd rien non plus : les 3 200 € vont sur le compte principal', () => {
    const { cible, precaution, principal, comptes } = enCours();
    comptes.retirer(compte(cible.ledger, 'Livret A'));
    expect(precaution().placement.map((p) => p.accountId)).toEqual([principal]);
    expect(precaution().openingBalances).toEqual([{ accountId: principal, amount: euros(3200) }]);
  });

  it.each([
    ['à « Peu importe »', false],
    ['au « Compte courant »', true],
  ])('18. passée %s, puis le livret retiré : elle garde 3 200 €, tous sur le compte principal', (_dit, surLePrincipal) => {
    const { cible, precaution, principal, comptes } = enCours();
    cible.upsert('tirelires', tirelirePlaceeSur(precaution(), surLePrincipal ? principal : '', { principalId: principal }));
    expect(precaution().openingBalances).toHaveLength(2);
    comptes.retirer(compte(cible.ledger, 'Livret A'));
    expect(precaution().placement.map((p) => p.accountId)).toEqual(surLePrincipal ? [principal] : []);
    expect(precaution().openingBalances).toEqual([{ accountId: principal, amount: euros(3200) }]);
  });

  it('18. un montant sur trois comptes : retirer le livret ne déplace que le sien, sur le compte par défaut du placement qui reste', () => {
    const { cible, precaution, principal, comptes } = enCours();
    const livret = compte(cible.ledger, 'Livret A').id;
    const carte = compte(cible.ledger, 'Carte enfants').id;
    const openingBalances = [{ accountId: livret, amount: euros(100) }, { accountId: principal, amount: euros(20) }, { accountId: carte, amount: euros(3) }];
    const placee = (...ids: string[]) => ids.map((accountId, i) => ({ accountId, share: i === 0 ? ({ kind: 'variable' } as const) : ({ kind: 'fixed', amount: euros(10) } as const) }));
    const base = precaution();
    cible.upsert('tirelires', { ...base, placement: placee(livret, principal, carte), openingBalances });
    // Placée sur le livret et la carte : la carte est le seul compte qui reste, donc le compte par défaut.
    cible.upsert('tirelires', { ...base, id: 'autre', name: 'Autre', placement: placee(livret, carte), openingBalances });
    comptes.retirer(compte(cible.ledger, 'Livret A'));
    expect(precaution().openingBalances).toEqual([{ accountId: principal, amount: euros(120) }, { accountId: carte, amount: euros(3) }]);
    expect(cible.ledger.tirelires.find((t) => t.id === 'autre')!.openingBalances).toEqual([{ accountId: principal, amount: euros(20) }, { accountId: carte, amount: euros(103) }]);
  });

  it('18. un montant unique posé sur le compte retiré se déplace, même hors du placement ; posé sur un compte qui reste, il ne bouge pas', () => {
    const { cible, precaution, principal, comptes } = enCours();
    const base = precaution();
    const placement = [{ accountId: principal, share: { kind: 'variable' as const } }];
    const sur = (nom: string) => [{ accountId: compte(cible.ledger, nom).id, amount: euros(100) }];
    const carte = sur('Carte enfants');
    cible.upsert('tirelires', { ...base, placement, openingBalances: sur('Livret A') });
    cible.upsert('tirelires', { ...base, id: 'autre', name: 'Autre', placement, openingBalances: carte });
    comptes.retirer(compte(cible.ledger, 'Livret A'));
    expect(precaution().openingBalances).toEqual([{ accountId: principal, amount: euros(100) }]);
    expect(cible.ledger.tirelires.find((t) => t.id === 'autre')!.openingBalances).toEqual(carte);
  });

  it('18. une tirelire déjà enregistrée garde ses montants où ils sont, même sur le compte retiré', () => {
    const projet = exampleLedger();
    let n = 0;
    const cible = cibleDuBrouillon(projet, nouveauBrouillon(projet), JOUR, () => `id-${n++}`);
    const deCote = () => alive(cible.ledger.tirelires).find((x) => x.name === 'Épargne de précaution')!.openingBalances;
    const avant = structuredClone(deCote());
    sectionsDuBrouillon(cible).comptes.retirer(compte(cible.ledger, 'Livret A'));
    expect(deCote()).toEqual(avant);
  });

  it('19. accepté tel quel, il donne les comptes, les tirelires avec leur placement et leur solde par compte, et les catégories avec leur parente ; aucun automatisme', () => {
    const g = assistant();
    const depart = exampleBalancesAtPeriodStart(l);
    const nom = (x: Ledger, id: string) => x.accounts.find((a) => a.id === id)!.name;
    const comptes = (x: Ledger, solde: (id: string) => number) => Object.fromEntries(alive(x.accounts).map((a) => [a.name, [a.kind, solde(a.id)]]));
    expect(comptes(g, (id) => g.accounts.find((a) => a.id === id)!.openingBalance!)).toEqual(comptes(l, (id) => depart.accounts.get(id)!));
    const tirelires = (x: Ledger, soldes: (id: string) => Array<{ accountId: string; amount: number }>) =>
      Object.fromEntries(alive(x.tirelires).map((t) => [t.name, { placement: t.placement.map((p) => [nom(x, p.accountId), p.share]), soldes: Object.fromEntries(soldes(t.id).filter((s) => s.amount !== 0).map((s) => [nom(x, s.accountId), s.amount])) }]));
    expect(tirelires(g, (id) => g.tirelires.find((t) => t.id === id)!.openingBalances)).toEqual(tirelires(l, (id) => depart.tirelires.get(id)!));
    // Une fois la période ouverte, l'argent de l'épargne de précaution est sur ses deux comptes, comme dans l'exemple.
    const precaution = alive(g.tirelires).find((t) => t.name === 'Épargne de précaution')!;
    expect(tirelireRealPosition(precaution, indexLedger(g), JOUR).map((p) => nom(g, p.accountId)).sort()).toEqual(['Compte courant', 'Livret A']);
    const categories = (x: Ledger) => Object.fromEntries(alive(x.categories).map((c) => [`${c.nature} ${c.name}`, parente(x, c.name) ?? null]));
    expect(categories(g)).toEqual(categories(l));
    expect(alive(g.automations)).toEqual([]);

    const plan = computePlan(g, JOUR, JOUR);
    expect([plan.totals.incomes, plan.totals.fixedCharges, plan.totals.requested, plan.totals.margin, plan.totals.principalUnallocated]).toEqual([euros(4200), euros(1220), euros(2305), euros(675), euros(35)]);
    expect(Object.fromEntries(plan.transfers.map((t) => [t.accountName, t.net]))).toMatchObject({ 'Livret A': euros(640), 'Carte enfants': euros(200) });
    expect([...new Set(readAlerts(g, { today: JOUR, count: 4 }).map((a) => a.code))].sort()).toEqual(['bankOrderDrift', 'bankOrderPartDrift', 'dueDateShortfall', 'forecastShortfall']);
  });
});

describe('[niveau 2] #899 · 17 et 18 — la ligne de commande rend ce que l’assistant et l’écran montrent', () => {
  /** Un projet vierge, `prises` ajoutées comme par l'écran Catégories, puis ce que rend la commande. */
  async function rendu(args: string[], prises: string[] = []) {
    const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'vierge' });
    for (const name of prises) store.upsert('categories', { id: `cat-${name}`, name, nature: 'expense' });
    const cwd = mkdtempSync(join(tmpdir(), 'tirelire-899-'));
    writeFileSync(join(cwd, 'budget.sqlite'), store.export());
    store.close();
    let sortie = '';
    let erreur = '';
    const code = await executer([args[0]!, 'budget.sqlite', '--date', JOUR, ...args.slice(1)], { cwd, sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    expect(code, erreur).toBe(0);
    return JSON.parse(sortie) as Record<string, any>;
  }

  it('17. le raccourci d’une sous-catégorie nomme sa parente, et celle d’ici sous laquelle elle se rangerait, si elle y est', async () => {
    const ici = async (prises: string[]) => {
      const raccourcis = (await rendu(['categories'], prises))['proposals'].shortcuts as any[];
      return raccourcis.filter((r) => r.parentName).map((r) => [r.name, r.parentName, r.parentHere]);
    };
    expect(await ici([])).toEqual([['Courses', 'Alimentation', null], ['Marché', 'Alimentation', null]]);
    expect(await ici(['Alimentation'])).toEqual([['Courses', 'Alimentation', 'cat-Alimentation'], ['Marché', 'Alimentation', 'cat-Alimentation']]);
  }, 60_000);

  it('18. « Épargne de précaution » se propose avec son montant sur chacun de ses deux comptes', async () => {
    const tirelires = (await rendu(['propositions-budget', '--section', 'tirelires']))['shortcuts'].tirelires as any[];
    const p = tirelires.find((x) => x.name === 'Épargne de précaution');
    expect([p.openingBalance, p.openingBalances]).toEqual([euros(3200), [{ accountName: 'Livret A', amount: euros(2700) }, { amount: euros(500) }]]);
  }, 60_000);
});
