/**
 * Harnais d'audit de #898 — « L'exemple a un passé » : ce que le relevé de l'exemple porte (points 1 à 8),
 * ce qu'il ne change pas (9 à 13), et ce que l'assistant et la Saisie y lisent (14 à 16). Les montants
 * attendus sont ceux que l'exemple donnait avant son passé, écrits ici.
 *
 * Chaque test dit, dans son titre, le point du « Fait quand » qu'il tranche. Hors registre : ce sont les
 * décisions sur l'exemple (D43, D51, D53, D60), de niveau 2 ; la lisibilité et les aides, de niveau 3.
 * Les points 17 à 19 se vérifient à la relecture.
 *
 * #899 a changé ce que l'exemple montre, et ces points avec lui : 6 (le loyer du mois est à traiter aussi), 7
 * (au plus 175 opérations), 9 (500 € de l'épargne de précaution dorment sur le compte courant), 12 (la reprise à
 * confirmer, la correction du loyer et la série proposée). Le livret a désormais son relevé.
 */
import { describe, expect, it } from 'vitest';
import {
  accountBalance,
  addDays,
  alive,
  budgetPeriodContaining,
  budgetSuggestions,
  computePlan,
  defaultMainAccount,
  emptyLedger,
  entrySuggestions,
  euros,
  exampleBalancesAtPeriodStart,
  exampleLedger,
  indexLedger,
  JOUR_DE_L_EXEMPLE,
  lastPeriods,
  liveSubOperations,
  MAIN_ACCOUNT_ID,
  occurrencesBetween,
  periodReadingDate,
  periodsAround,
  readAlerts,
  readDetectedSeries,
  readTirelireProposals,
  runPipeline,
  suggestedCategory,
  suggestedFlow,
  suggestedOrder,
  suggestedTirelire,
  tirelireBalance,
  type Ledger,
  type Operation,
  type Plan,
} from '../src/index.js';

const JOUR = JOUR_DE_L_EXEMPLE;
const EN_COURS = budgetPeriodContaining(JOUR, 28);
const VEILLE = addDays(EN_COURS.start, -1);
const DEBUT = '2026-01-28';

const l = exampleLedger();
const ops = alive(l.operations);
const importees = ops.filter((o) => o.origin === 'imported');
const passees = importees.filter((o) => o.date <= VEILLE);
const duMois = importees.filter((o) => o.date >= EN_COURS.start);
const parts = (o: Operation) => liveSubOperations(l.subOperations).filter((s) => s.operationId === o.id);
const categorie = (id?: string) => l.categories.find((c) => c.id === id);
const nomDeTirelire = (id?: string) => l.tirelires.find((t) => t.id === id)?.name;
const compte = (nom: string) => alive(l.accounts).find((a) => a.name === nom)!;
const flux = (nom: string) => alive(l.plannedFlows).filter((f) => f.name === nom);
/** Les opérations d'une catégorie, celles de ses sous-catégories comprises. */
const deCategorie = (liste: Operation[], nom: string) =>
  liste.filter((o) => parts(o).some((s) => [categorie(s.categoryId), categorie(categorie(s.categoryId)?.parentId)].some((c) => c?.name === nom)));
/** Le relevé du compte principal ; celui du livret porte l'autre côté de ses virements (#899). */
const duPrincipal = passees.filter((o) => o.accountId === compte('Compte courant').id);
const retours = duPrincipal.filter((o) => o.transferAccountId === compte('Livret A').id && o.amount > 0);
const plan = (g: Ledger, asOf = JOUR) => computePlan(g, asOf, JOUR);
const vers = (p: Plan, nom: string) => p.transfers.find((t) => t.accountName === nom)!;

describe('[niveau 2] #898 · 1 à 4 — sept périodes closes, importées et tenues', () => {
  const periodes = lastPeriods(l, VEILLE, 7);

  it('1. chaque période, du 28 janvier au 27 août, porte les revenus, les charges fixes, l’ordre vers le livret, les courses, le carburant, les sorties et la santé', () => {
    expect([periodes[0]!.start, periodes.at(-1)!.end]).toEqual([DEBUT, '2026-08-27']);
    expect(passees.every((o) => o.date >= DEBUT && (duPrincipal.includes(o) || (o.accountId === compte('Livret A').id && o.transferAccountId === compte('Compte courant').id)))).toBe(true);
    const attendus = ['Salaire', 'Loyer locatif', 'Allocations', 'Crédit immobilier', 'Assurance habitation', 'Internet et mobiles', 'Électricité', 'Virement Livret A'];
    for (const p of periodes) {
      const dedans = passees.filter((o) => o.date >= p.start && o.date <= p.end);
      for (const nom of attendus) expect(dedans.filter((o) => flux(nom).some((f) => f.id === o.plannedFlowId)), `${p.label} · ${nom}`).toHaveLength(1);
      for (const nom of ['Alimentation', 'Carburant', 'Sorties', 'Santé']) expect(deCategorie(dedans, nom).length, `${p.label} · ${nom}`).toBeGreaterThan(0);
    }
  });

  it('1. l’assurance auto de mars et des vacances d’été sont payées par leur tirelire, et l’argent revient du livret', () => {
    const auto = passees.find((o) => parts(o).some((s) => nomDeTirelire(s.tirelireId) === 'Assurance auto') && categorie(parts(o)[0]!.categoryId)?.name === 'Assurances')!;
    expect([auto.date.slice(0, 7), auto.amount]).toEqual(['2026-03', -euros(600)]);
    const vacances = deCategorie(passees, 'Vacances');
    expect(vacances.length).toBeGreaterThan(0);
    for (const o of vacances) {
      expect(['2026-07', '2026-08']).toContain(o.date.slice(0, 7));
      expect(parts(o).map((s) => nomDeTirelire(s.tirelireId))).toEqual(['Vacances']);
    }
    expect(retours.flatMap((o) => parts(o).map((s) => nomDeTirelire(s.tirelireId))).sort()).toEqual(['Assurance auto', 'Vacances']);
  });

  it('2. chaque occurrence passée d’un flux est rapprochée d’une seule opération ; chaque opération est classée ou verrouillée, chaque dépense a une catégorie', () => {
    for (const f of alive(l.plannedFlows))
      for (const jour of occurrencesBetween(f.periodicity, f.activeFrom && f.activeFrom > DEBUT ? f.activeFrom : DEBUT, f.activeTo && f.activeTo < VEILLE ? f.activeTo : VEILLE))
        expect(ops.filter((o) => o.plannedFlowId === f.id && o.plannedDate === jour), `${f.name} du ${jour}`).toHaveLength(1);
    for (const o of passees) {
      expect(['reconciled', 'locked'], `${o.date} ${o.label}`).toContain(o.state);
      // L'autre côté d'un virement ne porte rien : sa ligne du compte principal a la répartition (D19).
      expect(parts(o).length > 0, `${o.date} ${o.label}`).toBe(duPrincipal.includes(o));
      if (o.amount < 0 && !o.transferAccountId) for (const s of parts(o)) expect(categorie(s.categoryId)?.nature, `${o.date} ${o.label}`).toBe('expense');
    }
    const lues = readAlerts(l, { today: JOUR, count: 4 });
    for (const c of ['missingFlow', 'transferPairProposal', 'transferAccountProposal']) expect(lues.map((a) => a.code)).not.toContain(c);
    expect(lues.filter((a) => a.code === 'matchProposal' && a.expectedDate <= VEILLE)).toEqual([]);
  });

  it('3. « Divers et sorties » est dotée de 300 € dans chacune des sept périodes, puis de 250 €', () => {
    const demande = (jour: string) => computePlan(l, jour, jour).lines.filter((x) => x.tirelireName === 'Divers et sorties').map((x) => x.requested);
    for (const p of periodes) expect(demande(p.end), p.label).toEqual([euros(300)]);
    expect(demande(JOUR)).toEqual([euros(250)]);
  });

  it('4. la carte des enfants et sa tirelire s’ouvrent à la rentrée : le passé ne vire rien vers cette carte', () => {
    expect(compte('Carte enfants').openingDate).toBe('2026-08-27');
    expect(l.tirelires.find((t) => t.name === 'Enfants et loisirs')!.openingDate).toBe('2026-08-28');
    expect(ops.filter((o) => o.date <= VEILLE && (o.accountId === compte('Carte enfants').id || o.transferAccountId === compte('Carte enfants').id))).toEqual([]);
  });
});

describe('[niveau 2] #898 · 5 à 8 — le mois en cours, et des lignes lisibles', () => {
  it('5. le mois en cours porte le salaire, l’ordre exécuté à 600 €, le virement vers la carte, le loyer, le crédit et des dépenses ; les allocations restent chez Marie', () => {
    const de = (nom: string) => duMois.filter((o) => flux(nom).some((f) => f.id === o.plannedFlowId));
    expect(de('Salaire').map((o) => o.amount)).toEqual([euros(3400)]);
    expect(de('Virement Livret A').map((o) => [o.amount, o.state])).toEqual([[-euros(600), 'reconciled']]);
    expect(duMois.filter((o) => /LOYER/.test(o.label)).map((o) => [o.amount > euros(700), o.state])).toEqual([[true, 'untreated']]);
    expect(de('Crédit immobilier').map((o) => o.amount)).toEqual([-euros(950)]);
    expect(de('Allocations')).toEqual([]);
    expect(duMois.filter((o) => o.transferAccountId === compte('Carte enfants').id).map((o) => o.amount)).toEqual([-euros(200)]);
    expect(deCategorie(duMois, 'Alimentation').length).toBeGreaterThan(0);
    // Les saisies de la carte et du compte de Marie, celles d'avant.
    const saisies = (nom: string) => ops.filter((o) => o.accountId === compte(nom).id).map((o) => [o.origin, o.label, o.amount]).sort();
    expect(saisies('Carte enfants')).toEqual([['manual', 'Fournitures scolaires', -euros(146)], ['manual', 'Inscription judo', -euros(90)]]);
    expect(saisies('Compte de Marie')).toEqual([['manual', 'Allocations reçues sur le compte de Marie', euros(100)], ['manual', 'Dentiste (payé par Marie)', -euros(80)]]);
    expect([accountBalance(compte('Carte enfants'), l, JOUR), accountBalance(compte('Compte de Marie'), l, JOUR)]).toEqual([-euros(36), euros(20)]);
  });

  it('6. de trois à cinq opérations du mois en cours sont à traiter, des dépenses et le loyer, et elles seules', () => {
    const aTraiter = ops.filter((o) => o.state === 'untreated');
    expect(aTraiter.length).toBeGreaterThanOrEqual(3);
    expect(aTraiter.length).toBeLessThanOrEqual(5);
    for (const o of aTraiter) expect([duMois.includes(o), o.amount < 0, parts(o).length], o.label).toEqual([true, !/LOYER/.test(o.label), 0]);
  });

  it('[niveau 3] 7. de 130 à 175 opérations, sans référence ni code dans leurs libellés', () => {
    expect(ops.length).toBeGreaterThanOrEqual(130);
    expect(ops.length).toBeLessThanOrEqual(175);
    for (const o of ops) expect(o.label).not.toMatch(/\d/);
  });

  it('8. le compte principal n’est jamais négatif ; la dépense exceptionnelle est ponctuelle', () => {
    const principal = compte('Compte courant');
    for (let jour = DEBUT; jour <= JOUR; jour = addDays(jour, 1)) expect(accountBalance(principal, l, jour), jour).toBeGreaterThanOrEqual(0);
    const plusGrosse = passees.filter((o) => !o.transferAccountId).reduce((a, b) => (b.amount < a.amount ? b : a));
    expect(plusGrosse.label).toMatch(/CHAUDIERE/);
    expect(plusGrosse.oneOff).toBe(true);
  });
});

describe('[niveau 2] #898 · 9 à 13 — ce qui ne bouge pas', () => {
  it('9. les soldes des comptes au 27 août', () => {
    expect(Object.fromEntries(alive(l.accounts).map((a) => [a.name, accountBalance(a, l, VEILLE)]))).toEqual({
      'Compte courant': euros(2840), 'Livret A': euros(4315), 'Carte enfants': 0, 'Compte de Marie': 0, 'Livret jeune': 0,
    });
  });

  it('10. les soldes des tirelires au 28 août, dotation comprise', () => {
    const idx = indexLedger(l);
    expect(Object.fromEntries(alive(l.tirelires).map((t) => [t.name, tirelireBalance(t, idx, EN_COURS.start)]))).toEqual({
      'Taxe foncière': euros(1050), 'Assurance auto': euros(355), Vacances: euros(600), 'Épargne de précaution': euros(3500), Alimentation: euros(900),
      Essence: euros(200), 'Divers et sorties': euros(250), 'Enfants et loisirs': euros(200), Santé: euros(100),
    });
  });

  it('11. le budget des treize périodes, de septembre 2026 à septembre 2027, est celui d’avant ; 90 € restent à virer vers le livret', () => {
    const lu = periodsAround(l, JOUR, 0, 12).map((p) => {
      const x = plan(l, periodReadingDate(p, JOUR));
      return {
        debut: p.start,
        totaux: [x.totals.incomes, x.totals.fixedCharges, x.totals.requested, x.totals.margin].map((c) => c / 100),
        lignes: Object.fromEntries(x.lines.map((y) => [y.needId, y.requested / 100])),
        ordres: [vers(x, 'Livret A').permanent / 100, vers(x, 'Carte enfants').permanent / 100],
      };
    });
    const communes = { 'need-auto': 50, 'need-vac': 200, 'need-matelas': 5, 'need-enfants': 200, 'need-essence': 200, 'need-sante': 100, 'need-divers': 250 };
    const automne = { totaux: [4200, 1220, 2355, 625], lignes: { ...communes, 'need-tf': 150, 'need-alim': 900, 'need-precaution': 300 }, ordres: [655, 200] };
    const novembre = { totaux: [4350, 1220, 2400, 730], lignes: { ...communes, 'need-tf': 100, 'need-alim-apres': 950, 'need-piano': 45, 'need-precaution': 300 }, ordres: [655, 245] };
    const { 'need-precaution': _, ...sansPrecaution } = novembre.lignes;
    const janvier = { totaux: [4350, 270, 2900, 1180], lignes: { ...sansPrecaution, 'need-precaution-apres': 800 }, ordres: [1155, 245] };
    const debuts = ['2026-08-28', '2026-09-28', '2026-10-28', '2026-11-28', '2026-12-28', '2027-01-28', '2027-02-28', '2027-03-28', '2027-04-28', '2027-05-28', '2027-06-28', '2027-07-28', '2027-08-28'];
    expect(lu).toEqual(debuts.map((debut, i) => ({ debut, ...(i < 2 ? automne : i < 4 ? novembre : janvier) })));
    expect(vers(plan(l), 'Livret A').net).toBe(euros(90));
  });

  it('12. au 6 septembre, les alertes de la période en cours, le manque de la carte sur les trois suivantes, et rien d’autre — une seule série, une seule tirelire proposée, la sienne', () => {
    const lues = readAlerts(l, { today: JOUR, count: 4 });
    const autresPeriodes = lues.filter((a) => 'period' in a && a.period.start > EN_COURS.start);
    const enCours = lues.filter((a) => !autresPeriodes.includes(a));
    expect(enCours.map((a) => a.code).sort()).toEqual(['bankOrderDrift', 'bankOrderPartDrift', 'dueDateShortfall', 'flowAdjustment', 'lifestyle', 'matchProposal', 'untreatedOperations']);
    expect(enCours.find((a) => a.code === 'lifestyle')).toMatchObject({ tirelireName: 'Divers et sorties' });
    const manques = autresPeriodes.filter((a) => a.code === 'forecastShortfall');
    expect(manques).toHaveLength(3);
    for (const m of manques) expect(m).toMatchObject({ accountName: 'Carte enfants', amount: -euros(36) });
    const [serie, ...autres] = readDetectedSeries(l, JOUR).series;
    expect(autres).toEqual([]);
    const [proposee, ...suivantes] = readTirelireProposals(l, JOUR).proposals;
    expect(suivantes).toEqual([]);
    expect(proposee!.operations.every((o) => serie!.operations.some((x) => x.id === o.operationId))).toBe(true);
  });

  it('13. rejouer les automatismes ne change aucune opération', () => {
    const ecrits: string[] = [];
    runPipeline(l, DEBUT, addDays(JOUR, 1), (patch) => {
      ecrits.push(...patch.operations.map((o) => o.id), ...patch.subOperations.map((s) => s.id), ...(patch.removedSubOperations ?? []));
      return l;
    });
    expect(ecrits).toEqual([]);
    // Le même passage écrit dès qu'une ligne du passé n'est plus rapprochée : le vide ci-dessus n'est pas celui d'un passage sans effet.
    const defait = exampleLedger();
    const credit = defait.operations.find((o) => flux('Crédit immobilier').some((f) => f.id === o.plannedFlowId))!;
    Object.assign(credit, { state: 'untreated', plannedFlowId: undefined, plannedDate: undefined });
    defait.subOperations = defait.subOperations.filter((s) => s.operationId !== credit.id);
    const repris: string[] = [];
    runPipeline(defait, DEBUT, addDays(JOUR, 1), (patch) => {
      repris.push(...patch.operations.map((o) => o.id));
      return defait;
    });
    expect(repris).toContain(credit.id);
  });
});

describe('[niveau 2] #898 · 14 à 16 — l’assistant et la Saisie', () => {
  const s = budgetSuggestions(JOUR);

  /** Le projet que donne l'assistant validé tel quel, au premier jour de la période en cours. */
  function valideTelQuel(): Ledger {
    const g = emptyLedger({ ...l.settings });
    g.accounts.push({ ...defaultMainAccount(), name: s.mainAccount.name, openingBalance: s.mainAccount.balance, openingDate: VEILLE });
    for (const a of s.accounts)
      g.accounts.push({
        id: `acc-${a.name}`, name: a.name, kind: a.kind, openingBalance: a.balance, openingDate: VEILLE,
        ...(a.settlement ? { tracksSettlement: true, settlementThreshold: a.settlement.threshold, settlementDirection: a.settlement.direction } : {}),
        ...(a.closed ? { activeTo: VEILLE } : {}),
      });
    let n = 0;
    const id = () => `id-${n++}`;
    const leCompte = (nom: string) => g.accounts.find((a) => a.name === nom)?.id;
    for (const p of s.tirelires) {
      const t = suggestedTirelire(p, { id: id(), newId: id, openingDate: EN_COURS.start, principalId: MAIN_ACCOUNT_ID, compte: leCompte });
      g.tirelires.push(t.tirelire);
      g.needs.push(...t.needs);
      g.plannedFlows.push(...t.flows);
    }
    const laTirelire = (nom?: string) => g.tirelires.find((t) => t.name === nom)?.id;
    for (const [genre, liste] of [['income', s.incomes], ['fixedCharge', s.charges]] as const)
      for (const p of liste) {
        const matelas = laTirelire(p.bufferTirelireName);
        g.plannedFlows.push(suggestedFlow(p, genre, { id: id(), accountId: MAIN_ACCOUNT_ID, ...(matelas ? { bufferTirelireId: matelas } : {}) }));
      }
    for (const o of s.orders) g.plannedFlows.push(suggestedOrder(o, { id: id(), principalId: MAIN_ACCOUNT_ID, compte: leCompte, tirelire: laTirelire })!);
    for (const c of s.categories) {
      const tirelire = laTirelire(c.tirelireName);
      g.categories.push(suggestedCategory(c, { id: id(), ...(tirelire ? { tirelireId: tirelire } : {}) }));
    }
    return g;
  }

  it('14. les soldes proposés sont ceux du début de la période en cours, avant sa dotation', () => {
    expect(s.mainAccount).toMatchObject({ name: 'Compte courant', balance: euros(2840) });
    expect(Object.fromEntries(s.accounts.map((a) => [a.name, a.balance]))).toEqual({ 'Livret A': euros(4315), 'Carte enfants': 0, 'Compte de Marie': 0, 'Livret jeune': 0 });
    expect(Object.fromEntries(s.tirelires.map((t) => [t.name, t.openingBalance]))).toEqual({
      'Taxe foncière': euros(900), 'Assurance auto': euros(300), Vacances: euros(400), 'Épargne de précaution': euros(3200), Alimentation: 0, Essence: 0, 'Divers et sorties': 0, 'Enfants et loisirs': 0, Santé: 0,
    });
    expect(s.orders.map((o) => [o.name, o.amount, o.toAccountName])).toEqual([['Virement Livret A', euros(600), 'Livret A']]);
  });

  it('14. ils se calculent sur l’exemple : une dépense de plus dans son passé les change d’autant, une dépense du mois en cours n’y change rien', () => {
    const avecUneDepense = (date: string) => {
      const autre = exampleLedger();
      autre.operations.push({ id: 'op-de-plus', accountId: compte('Compte courant').id, origin: 'imported', date, label: 'CARTE LIBRAIRIE', normalizedLabel: 'CARTE LIBRAIRIE', amount: -euros(12), state: 'locked' });
      autre.subOperations.push({ id: 'al-de-plus', operationId: 'op-de-plus', tirelireId: l.tirelires.find((t) => t.name === 'Vacances')!.id, share: { kind: 'fixed', amount: -euros(12) } });
      const depart = exampleBalancesAtPeriodStart(autre);
      return [depart.date, depart.accounts.get(compte('Compte courant').id), depart.tirelires.get(l.tirelires.find((t) => t.name === 'Vacances')!.id)!.reduce((x, c) => x + c.amount, 0)];
    };
    expect(avecUneDepense('2026-08-10')).toEqual([VEILLE, euros(2828), euros(388)]);
    expect(avecUneDepense(EN_COURS.start)).toEqual([VEILLE, euros(2840), euros(400)]);
  });

  it('15. accepté tel quel, il donne les soldes, le Plan et les alertes d’avant ; trois catégories s’ajoutent, liées à leur tirelire', () => {
    const g = valideTelQuel();
    const p = plan(g);
    expect([p.totals.incomes, p.totals.fixedCharges, p.totals.requested, p.totals.margin, p.totals.principalUnallocated]).toEqual([euros(4200), euros(1220), euros(2305), euros(675), euros(35)]);
    expect([vers(p, 'Livret A').net, vers(p, 'Livret A').permanent, vers(p, 'Carte enfants').net]).toEqual([euros(640), euros(655), euros(200)]);
    const lues = readAlerts(g, { today: JOUR, count: 4 });
    const enCours = lues.filter((a) => !('period' in a && a.period.start > EN_COURS.start));
    expect(enCours.map((a) => a.code).sort()).toEqual(['bankOrderDrift', 'bankOrderPartDrift', 'dueDateShortfall']);
    const lien = (nom: string) => g.tirelires.find((t) => t.id === g.categories.find((c) => c.name === nom)?.tirelireId)?.name;
    expect([lien('Carburant'), lien('Sorties'), lien('Vacances')]).toEqual(['Essence', 'Divers et sorties', 'Vacances']);
  });

  it('[niveau 3] 16. la Saisie a une aide complète pour chaque nature, prise d’une même opération saisie', () => {
    for (const nature of ['expense', 'income', 'transfer'] as const) {
      const aide = entrySuggestions().find((x) => x.nature === nature)!;
      const o = ops.find((x) => x.origin === 'manual' && x.label === aide.label)!;
      expect([Math.abs(o.amount), categorie(parts(o)[0]!.categoryId)?.name], nature).toEqual([aide.amount, aide.categoryName]);
      expect(aide.amount).toBeGreaterThan(0);
      expect(aide.categoryName, nature).toBeTruthy();
    }
  });
});
