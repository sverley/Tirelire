// Harnais d'audit de #899, pour ses points 1 à 10, 20 et 21 : les deux dernières suites, tests du codeur retenus par
// l'auditeur. Hors registre, au niveau 2 comme le reste du fichier, qui garde la même décision (D53).
import { describe, expect, it } from 'vitest';
import {
  ALERT_CODES,
  alive,
  budgetPeriodContaining,
  computePlan,
  countedLines,
  dueDateFlowForNeed,
  euros,
  exampleLedger,
  flowOccurrences,
  indexLedger,
  JOUR_DE_L_EXEMPLE,
  lastPeriods,
  liveSubOperations,
  needForDueDateFlow,
  previewAutomations,
  previousPeriod,
  readAlerts,
  readDetectedSeries,
  runPipeline,
  sourceCategoryProposal,
  tirelireRealPosition,
  tirelireTimeline,
  withPlannedOperations,
  addDays,
  type AlertCode,
  type Category,
  type Id,
  type Ledger,
  type Operation,
} from '../src/index.js';

/**
 * Garde de régression : le jeu d'exemple doit **démontrer** l'application, pas seulement s'installer.
 *
 * Il a déjà été livré sans le moindre besoin : neuf tirelires qui ne demandaient rien, un plan vide,
 * un total réservé à zéro, et un assistant sans propositions (les propositions n'ont pas d'autre
 * source que l'exemple, D43). Rien n'échouait pour autant — les tests d'alors portaient sur le
 * moteur, jamais sur ce que l'exemple en montre. Ce fichier fige donc le contrat de l'exemple :
 * après « Charger l'exemple », le plan de la période en cours se lit tout seul.
 *
 * Depuis #899, il nomme aussi chaque **capacité** que l'exemple montre par ses opérations, et déclare chaque
 * genre d'alerte (`ALERT_CODES`), montré ou absent avec sa raison. Retirer une capacité de l'exemple fait
 * rougir le test dont le titre la nomme ; en ajouter une à l'application, c'est l'ajouter ici.
 *
 * Il ne double pas `plan.test.ts`, qui vérifie les chiffres un par un, ni `exemple-dates.test.ts`,
 * qui suit les changements datés de D51 : il vérifie les propriétés que l'exemple doit garder
 * quelles que soient les valeurs qu'on y retouchera.
 */

const asOf = '2026-09-06';
const l: Ledger = exampleLedger();

describe('[niveau 2] le jeu d’exemple démontre l’application (D53)', () => {
  it('chaque tirelire porte au moins un besoin', () => {
    const porteurs = new Set(alive(l.needs).map((n) => n.tirelireId));
    const muettes = alive(l.tirelires).filter((t) => !porteurs.has(t.id));
    expect(muettes.map((t) => t.name)).toEqual([]);
  });

  it('le plan de la période en cours est rempli : des lignes, un total réservé non nul', () => {
    const plan = computePlan(l, asOf);
    expect(plan.lines.length).toBeGreaterThan(0);
    expect(plan.totals.requested).toBeGreaterThan(0);
    expect(plan.totals.funded).toBeGreaterThan(0);
  });

  it('les trois genres de besoin sont représentés, dont deux échéances', () => {
    const genres = alive(l.needs).map((n) => n.kind);
    expect(genres.filter((k) => k === 'dueDate').length).toBeGreaterThanOrEqual(2);
    expect(genres).toContain('recurring');
    expect(genres).toContain('goal');
  });

  it('les budgets de la vie courante sont dotés', () => {
    const plan = computePlan(l, asOf);
    for (const nom of ['Alimentation', 'Essence', 'Divers et sorties', 'Santé']) {
      const ligne = plan.lines.find((x) => x.tirelireName === nom);
      expect(ligne, `ligne « ${nom} » absente du plan`).toBeDefined();
      expect(ligne!.requested).toBeGreaterThan(0);
    }
  });

  it('la marge est positive mais pas confortable : l’ordre de financement de D06 se voit', () => {
    const { margin, requested } = computePlan(l, asOf).totals;
    expect(margin).toBeGreaterThan(0);
    // Une marge plus grosse que tout ce qui est demandé rendrait la priorité des besoins invisible.
    expect(margin).toBeLessThan(requested);
  });

  it('aucune tirelire en déficit ne le tait : son déficit se lit sur sa ligne (D29, #477)', () => {
    const octobre = computePlan(l, '2026-09-28');
    const enDeficit = [...new Set(octobre.lines.filter((x) => x.balance < 0).map((x) => x.tirelireId))];
    expect(enDeficit.length).toBeGreaterThan(0);
    for (const id of enDeficit) {
      const siennes = octobre.lines.filter((x) => x.tirelireId === id);
      const solde = siennes[0]!.balance;
      // Une ligne de la tirelire retient le déficit, en négatif de son montant.
      expect(siennes.some((x) => x.held < 0), `« ${siennes[0]!.tirelireName} » tait son déficit`).toBe(true);
      expect(siennes.reduce((s, x) => s + Math.min(x.held, 0), 0)).toBe(solde);
    }
    // Enfants et loisirs : 200 dotés, 236 dépensés, report illimité → le trou reste dans le solde, et
    // la tirelire demande sa croisière ; la proposition de rattrapage revient avec #478 (D53).
    const enfants = octobre.lines.find((x) => x.needId === 'need-enfants')!;
    expect(enfants.balance).toBe(euros(-36));
    expect(enfants.held).toBe(euros(-36));
    expect(enfants.requested).toBe(euros(200));
  });
});

describe('[niveau 2] une échéance et sa provision se répondent (D53)', () => {
  it('tout flux d’échéance désigne une tirelire qui porte le besoin correspondant', () => {
    const echeances = alive(l.plannedFlows).filter((f) => f.kind === 'dueDate');
    expect(echeances.length).toBeGreaterThan(0);
    for (const f of echeances) {
      const besoin = needForDueDateFlow(f, l.needs, asOf);
      expect(besoin, `le flux « ${f.name} » n’est provisionné par aucun besoin`).toBeDefined();
      expect(besoin!.amount).toBe(Math.abs(f.amount));
    }
  });

  it('et le besoin retrouve son flux payeur', () => {
    const tf = alive(l.needs).find((n) => n.id === 'need-tf')!;
    expect(dueDateFlowForNeed(tf, l.plannedFlows, asOf)?.name).toBe('Taxe foncière (prélèvement)');
    // Un besoin qu'aucun flux ne paie le dit franchement, au lieu d'emprunter celui du voisin.
    const vacances = alive(l.needs).find((n) => n.id === 'need-vac')!;
    expect(dueDateFlowForNeed(vacances, l.plannedFlows, asOf)).toBeUndefined();
    // Un besoin récurrent n'a pas de flux payeur : la question ne se pose pas.
    const alim = alive(l.needs).find((n) => n.id === 'need-alim')!;
    expect(dueDateFlowForNeed(alim, l.plannedFlows, asOf)).toBeUndefined();
  });

  it('les deux lectures s’ignorent quand la tirelire n’est pas désignée', () => {
    const { action: _sansTirelire, ...orphelin } = alive(l.plannedFlows).find((f) => f.kind === 'dueDate')!;
    expect(needForDueDateFlow(orphelin, l.needs, asOf)).toBeUndefined();
  });
});

describe('[niveau 2] aucune tirelire en déficit n’est laissée sans proposition de rattrapage, au-delà du seuil de D96 (D53, #478)', () => {
  it('sur les lectures de l’exemple, chaque déficit qui gêne ou qui dure a sa proposition', () => {
    for (const today of [asOf, '2026-09-28', '2026-10-20', '2027-01-10']) {
      const idx = indexLedger(withPlannedOperations(l, today, today).ledger);
      const lue = budgetPeriodContaining(today, l.settings.periodStartDay);
      const precedente = previousPeriod(lue, l.settings.periodStartDay);
      const proposees = new Set(readAlerts(l, { today }, ['deficitCatchUp']).map((a) => a.tirelireId));
      for (const t of idx.tireliresById.values()) {
        const tl = tirelireTimeline(t, idx, today);
        const cur = tl.find((s) => s.period.start === lue.start);
        const prev = tl.find((s) => s.period.start === precedente.start);
        if (!cur || cur.balanceBefore >= 0) continue;
        const gene = cur.balanceBefore + cur.needs.reduce((s, x) => s + x.requested, 0) < 0;
        const dure = !!prev && prev.balanceBefore < 0;
        expect(proposees.has(t.id), `${today} · « ${t.name} »`).toBe(gene || dure);
      }
    }
  });
});

// ── Les capacités que l'exemple montre par ses opérations (#899) ─────────────────────────────────

const ops = alive(l.operations);
const parts = (o: Operation) => liveSubOperations(l.subOperations).filter((s) => s.operationId === o.id);
const categorie = (id?: Id): Category | undefined => l.categories.find((c) => c.id === id);
const compte = (nom: string) => alive(l.accounts).find((a) => a.name === nom)!;
const tirelire = (nom: string) => alive(l.tirelires).find((t) => t.name === nom)!;
const EN_COURS = budgetPeriodContaining(JOUR_DE_L_EXEMPLE, l.settings.periodStartDay);
/** Le passé de l'exemple : ses sept périodes closes. */
const PASSE = lastPeriods(l, addDays(EN_COURS.start, -1), 7);
const duPasse = ops.filter((o) => o.date >= PASSE[0]!.start && o.date < EN_COURS.start);
const dans = (liste: Operation[], p: { start: string; end: string }) => liste.filter((o) => o.date >= p.start && o.date <= p.end);

describe('[niveau 2] chaque capacité que l’exemple montre par ses opérations (D53, #899)', () => {
  it('des automatismes, d’au moins trois catégories différentes : rejoués, ils ne changent rien ; retirés, chacun laisse des opérations non traitées', () => {
    const automatismes = alive(l.automations);
    expect(new Set(automatismes.map((a) => a.action.categoryId)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(automatismes.map((a) => a.action.categoryId)).size).toBe(automatismes.length);
    for (const a of automatismes) expect(categorie(a.action.categoryId), a.name).toBeDefined();
    const ecrits: Id[] = [];
    runPipeline(l, PASSE[0]!.start, addDays(JOUR_DE_L_EXEMPLE, 1), (patch) => {
      ecrits.push(...patch.operations.map((o) => o.id), ...patch.subOperations.map((s) => s.id), ...(patch.removedSubOperations ?? []));
      return l;
    });
    expect(ecrits).toEqual([]);
    // Retirés tous, comme « × » les retire : les opérations qui ne tenaient qu'à eux reviennent « non traitée ».
    const rendues = previewAutomations({ ...l, automations: [] }, undefined, l.automations).filter((d) => d.changed && d.after.state === 'untreated');
    for (const a of automatismes) expect(rendues.filter((d) => parts(d.operation).some((s) => s.categoryId === a.action.categoryId)).length, a.name).toBeGreaterThan(0);
  });

  it('des sous-catégories, deux au moins sous une même catégorie de dépense, dépensées dans au moins trois périodes, dans la tirelire de leur parente', () => {
    const filles = alive(l.categories).filter((c) => c.parentId);
    const parentes = [...new Set(filles.map((c) => c.parentId))].filter((id) => filles.filter((c) => c.parentId === id).length >= 2);
    expect(parentes.length).toBeGreaterThan(0);
    for (const c of filles) {
      const parente = categorie(c.parentId)!;
      expect([parente.nature, c.nature, c.tirelireId], c.name).toEqual(['expense', 'expense', parente.tirelireId]);
      const depenses = duPasse.filter((o) => o.amount < 0 && parts(o).some((s) => s.categoryId === c.id));
      expect(PASSE.filter((p) => dans(depenses, p).length).length, c.name).toBeGreaterThanOrEqual(3);
    }
  });

  it('une dépense ventilée : une opération importée du passé, entre deux catégories et deux tirelires au moins', () => {
    const ventilees = duPasse.filter((o) => {
      const siennes = parts(o);
      return o.origin === 'imported' && !o.transferAccountId && o.amount < 0 && new Set(siennes.flatMap((s) => s.categoryId ?? [])).size >= 2 && new Set(siennes.flatMap((s) => s.tirelireId ?? [])).size >= 2;
    });
    expect(ventilees.length).toBeGreaterThan(0);
    for (const o of ventilees) expect(countedLines(o, parts(o)).filter((x) => x.categoryId && x.tirelireId).reduce((s, x) => s + x.amount, 0)).toBe(o.amount);
  });

  it('la catégorie donnée par la banque : une dépense à traiter la porte, et l’application en propose une catégorie de l’exemple, pour l’une une sous-catégorie', () => {
    const proposees = dans(ops, EN_COURS)
      .filter((o) => o.state === 'untreated' && o.amount < 0)
      .flatMap((o) => sourceCategoryProposal(l, o) ?? [])
      .map((p) => categorie(p.categoryId)!);
    expect(proposees.length).toBeGreaterThan(0);
    expect(proposees.some((c) => c.parentId)).toBe(true);
  });

  it('une tirelire placée sur deux comptes : 500 € d’« Épargne de précaution » restent sur le compte courant, le reste au livret, et l’argent y est', () => {
    const t = tirelire('Épargne de précaution');
    expect(t.placement).toEqual([
      { accountId: compte('Livret A').id, share: { kind: 'variable' } },
      { accountId: compte('Compte courant').id, share: { kind: 'fixed', amount: euros(500) } },
    ]);
    expect(tirelireRealPosition(t, indexLedger(l), addDays(EN_COURS.start, -1))).toContainEqual({ accountId: compte('Compte courant').id, amount: euros(500) });
    // Aucun virement ne se propose pour elle, ni pour l'y mettre, ni pour l'en ramener.
    expect(computePlan(l, asOf).transfers.flatMap((x) => x.orders).filter((o) => o.tirelireId === t.id)).toEqual([]);
  });

  it('des virements dont les deux côtés sont enregistrés : chaque ligne du livret en a une au compte courant, et une seule des deux porte la répartition', () => {
    const [courant, livret] = [compte('Compte courant'), compte('Livret A')];
    const virements = ops.filter((o) => (o.accountId === courant.id && o.transferAccountId === livret.id) || (o.accountId === livret.id && o.transferAccountId === courant.id));
    expect(virements.length).toBeGreaterThan(0);
    expect(ops.filter((o) => o.accountId === livret.id).every((o) => o.origin === 'imported' && virements.includes(o))).toBe(true);
    for (const o of virements) {
      const autre = ops.find((x) => x.id === o.transferOperationId)!;
      expect([autre.transferOperationId, autre.accountId, autre.amount], o.label).toEqual([o.id, o.transferAccountId, -o.amount]);
      expect([o, autre].filter((x) => parts(x).some((s) => s.tirelireId)), o.label).toHaveLength(1);
    }
    for (const p of [...PASSE, EN_COURS]) expect(dans(virements, p).filter((o) => o.accountId === livret.id).length, p.label).toBeGreaterThan(0);
  });

  it('une opération prévue à confirmer, et la correction de flux qui en naît : le loyer du 5 septembre, plus haut que les 700 € déclarés', () => {
    const loyer = alive(l.plannedFlows).find((f) => f.name === 'Loyer locatif')!;
    expect(loyer.amount).toBe(euros(700));
    const occurrence = flowOccurrences(l, loyer, EN_COURS.start, EN_COURS.end, asOf).find((o) => o.date === '2026-09-05')!;
    expect(occurrence.status).toBe('aConfirmer');
    const recu = ops.find((o) => o.id === occurrence.proposals![0]!.operationId)!;
    expect(recu.state).toBe('untreated');
    expect(recu.amount).toBeGreaterThan(euros(700));
    expect(readAlerts(l, { today: asOf }, ['flowAdjustment'])).toMatchObject([{ flowId: loyer.id, proposedAmount: recu.amount }]);
  });

  it('des opérations prévues en attente : dans la période en cours, après le 6 septembre', () => {
    const attendues = alive(l.plannedFlows).flatMap((f) => flowOccurrences(l, f, EN_COURS.start, EN_COURS.end, asOf).filter((o) => o.status === 'attendue' && o.date > asOf));
    expect(attendues.length).toBeGreaterThan(0);
  });

  it('une série que le budget ne connaît pas : un prélèvement mensuel classé, au même montant, dans au moins quatre périodes ; elle seule se propose', () => {
    const { series, stopped } = readDetectedSeries(l, asOf);
    expect([series.length, stopped.length]).toEqual([1, 0]);
    const { operations, flow } = series[0]!;
    expect(flow.periodicity).toMatchObject({ interval: 1, unit: 'month' });
    expect(PASSE.filter((p) => dans(operations, p).length === 1).length).toBeGreaterThanOrEqual(4);
    expect(new Set(operations.map((o) => o.amount)).size).toBe(1);
    for (const o of operations) expect([o.amount < 0, o.state !== 'untreated', parts(o).every((s) => categorie(s.categoryId))], o.date).toEqual([true, true, true]);
  });

  it('de quoi lire un Bilan : quatre tirelires dépensées dans chacune des six dernières périodes closes, pas toujours du même montant', () => {
    const lus = ['Alimentation', 'Essence', 'Divers et sorties', 'Santé'].map((nom) => {
      const id = tirelire(nom).id;
      return PASSE.slice(1).map((p) => {
        const depense = dans(duPasse, p).flatMap((o) => countedLines(o, parts(o))).filter((x) => x.tirelireId === id && x.amount < 0).reduce((s, x) => s - x.amount, 0);
        expect(depense, `${nom} · ${p.label}`).toBeGreaterThan(0);
        return depense;
      });
    });
    expect(lus.some((montants) => new Set(montants).size > 1)).toBe(true);
  });
});

/** Chaque genre d'alerte : l'exemple le montre, sur la période en cours et les trois suivantes, ou la raison pour laquelle il ne le porte pas. */
const GENRES: Record<AlertCode, 'montré' | { absent: string }> = {
  staleHistory: { absent: 'le relevé va jusqu’à la veille de la lecture' },
  orphanTirelire: { absent: 'état fautif : une tirelire dont le compte a disparu' },
  untreatedOperations: 'montré',
  matchProposal: 'montré',
  transferPairProposal: { absent: 'tous les virements entre deux relevés sont déjà appariés' },
  samePairProposal: { absent: 'un seul relevé par compte : aucune opération n’est importée deux fois' },
  transferAccountProposal: { absent: 'chaque virement nomme déjà son compte' },
  transferToOrder: { absent: 'le virement vers la carte est rapproché de sa saisie, celui du livret de son ordre' },
  transferSplit: { absent: 'chaque virement a sa répartition' },
  transferRepartitionDoubt: { absent: 'cas limite : deux répartitions contraires du même virement' },
  dueDateShortfall: 'montré',
  awaitingReserve: { absent: 'aucune réserve ne verse au budget (D48)' },
  lifestyle: 'montré',
  provisionAtTarget: { absent: 'aucune provision n’a encore sa cible' },
  goalReached: { absent: 'l’épargne de précaution est loin de sa cible' },
  payoutAdjustment: { absent: 'aucune réserve ne verse au budget (D48)' },
  deficitCatchUp: { absent: 'le seul déficit, celui des enfants, est trop récent' },
  bufferFull: { absent: 'le matelas commence à se remplir' },
  bufferSpent: { absent: 'aucun aléa n’a entamé le matelas' },
  recurringAdjustment: { absent: 'les dépenses tiennent dans les budgets, hors le train de vie signalé' },
  dueDateAdjustment: { absent: 'l’assurance auto a été payée au montant prévu' },
  placementAdjustment: { absent: 'l’argent dort où le placement le veut' },
  flowAdjustment: 'montré',
  negativeMargin: { absent: 'le budget tient dans les revenus' },
  belowCushion: { absent: 'le compte principal garde son coussin' },
  unfunded: { absent: 'le budget tient dans les revenus' },
  reduced: { absent: 'le budget tient dans les revenus' },
  settlementBlocked: { absent: 'le solde à régler avec Marie peut se régler' },
  noIncome: { absent: 'l’exemple a des revenus' },
  principalOverdrawn: { absent: 'le compte principal n’est jamais négatif' },
  payoutShort: { absent: 'aucune réserve ne verse au budget (D48)' },
  bankOrderDrift: 'montré',
  bankOrderPartDrift: 'montré',
  tirelireInNoOrder: { absent: 'l’ordre du livret nomme toutes ses tirelires' },
  closedAccountPlacement: { absent: 'état fautif : aucune tirelire ne vise le compte clos' },
  closedAccountFlow: { absent: 'état fautif : aucun flux ne vise le compte clos' },
  closedAccountBalance: { absent: 'le livret jeune a été vidé avant d’être clos' },
  forecastShortfall: 'montré',
  cushionCut: { absent: 'la marge reste au-dessus du coussin' },
  missingFlow: { absent: 'aucune occurrence attendue n’a manqué' },
  outsideWindow: { absent: 'aucune occurrence attendue n’a manqué' },
};

describe('[niveau 2] chaque genre d’alerte est montré par l’exemple, ou absent avec sa raison (D53, #899)', () => {
  const parus = new Set<AlertCode>(readAlerts(l, { today: asOf, count: 4 }).map((a) => a.code));

  it('chaque genre est déclaré, et une seule fois', () => {
    expect(Object.keys(GENRES).sort()).toEqual([...ALERT_CODES].sort());
  });

  for (const code of ALERT_CODES) {
    const dit = GENRES[code];
    if (dit === 'montré') it(`« ${code} » : l’exemple le montre`, () => expect(parus.has(code)).toBe(true));
    else
      it(`« ${code} » : absent${dit ? ` — ${dit.absent}` : ', sans déclaration'}`, () => {
        expect(dit?.absent).toBeTruthy();
        expect(parus.has(code)).toBe(false);
      });
  }
});
