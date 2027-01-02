// @vitest-environment jsdom
/**
 * Harnais d'audit de #475 (2/3) — l'application montée sans navigateur : les graphiques du Plan et du Bilan montrent les valeurs du cœur
 * (points 1 à 9), dans les cas limites (point 14), sans budget (point 15), sans rien écrire (point 16). Données inventées (D84).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { computePlan, exampleLedger, formatCents, readBudgetAhead, readBudgetComparison, durationPeriods, readDurationTotals, readGoalProgress, readSituation, reviewSeasons, readBuffers, bilanPeriods, shortDate, type Ledger } from '@tirelire/core';
import { JOUR, complet, completEtLong } from './graphiques-475-donnees';
import { allerA, allerAuBilan, app, cliquerExactement, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const euros = (c: number) => net(formatCents(c));
const graphiques = (dans: ParentNode = document.querySelector('main')!) => tous('[data-graphique]', dans);
const nom = (e: Element) => net(e.getAttribute('aria-label') ?? '');
const parNom = (debut: string) => graphiques().filter((g) => nom(g).startsWith(debut));
const LECTURE = '2026-09-06';

async function poser(l: Ledger, jour: string) {
  await app.replaceWith(l);
  app.asOf = jour as never;
  await rendu();
}
beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

describe('[niveau 2] #475 · le Plan', () => {
  it('point 1 : les parts sont les montants affichés, avec leur légende, et suivent la période', async () => {
    await poser(exampleLedger(), LECTURE);
    const voir = (jour: string) => {
      const { totals } = computePlan(app.ledger, jour as never, LECTURE as never);
      expect(parNom('Partage').map(nom)).toEqual([`Partage des revenus prévus : charges fixes ${euros(totals.fixedCharges)}, mises de côté couvertes ${euros(totals.funded)}, reste disponible ${euros(totals.margin)}`]);
      const chiffres = t(document.querySelector('main .stats'));
      for (const m of [totals.fixedCharges, totals.funded, totals.margin]) expect(chiffres).toContain(euros(m));
      expect(tous('.partage .trace').map((e) => Number(e.style.flexGrow))).toEqual([totals.fixedCharges, totals.funded, totals.margin].filter((m) => m > 0));
    };
    voir(LECTURE);
    expect(t(document.querySelector('main .partage + .legende'))).toBe('Charges fixes Mises de côté couvertes Reste disponible'.replace(/ (?=[MR])/g, ''));
    const suivante = readBudgetAhead(app.ledger, LECTURE as never, 2)!.periods[1]!.period;
    await presser(tous<HTMLButtonElement>('main .actions button').find((b) => t(b) === suivante.label)!);
    voir(suivante.start);
  });
  it('point 1 : sans revenu, ou avec une marge négative, pas de barre ; les montants restent', async () => {
    for (const change of [(l: Ledger) => (l.plannedFlows = l.plannedFlows.filter((f) => f.kind !== 'income')), (l: Ledger) => l.plannedFlows.filter((f) => f.kind === 'fixedCharge').forEach((f) => (f.amount *= 50))]) {
      const l = exampleLedger();
      change(l);
      await poser(l, LECTURE);
      expect(parNom('Partage')).toEqual([]);
      expect(tous('.partage, .partage + .legende')).toEqual([]);
      expect(tous('main .stat')).toHaveLength(5);
    }
  });
  it('point 2 : une barre par période, sa marge, nommée ; elle suit le choix du nombre, et descend sous zéro', async () => {
    const l = exampleLedger();
    l.plannedFlows.filter((f) => f.kind === 'fixedCharge')[0]!.amount = -900000;
    await poser(l, LECTURE);
    for (const n of [3, 6, 12]) {
      await cliquerExactement(`${n} périodes`);
      const lues = readBudgetAhead(app.ledger, LECTURE as never, n)!.periods;
      const [g] = parNom('Reste disponible du budget');
      expect(tous('.barre', g).map((b) => net(b.title))).toEqual(lues.filter((p) => p.totals.margin !== 0).map((p) => `${p.period.label} · Reste disponible : ${euros(p.totals.margin)}`));
      expect(tous('.axe span', g)).toHaveLength(n);
      expect(tous('.axe span', g).every((s) => t(s).length > 2)).toBe(true);
      expect(lues.some((p) => p.totals.margin < 0)).toBe(true);
      const zero = parseFloat(g!.querySelector<HTMLElement>('.zero')!.style.bottom);
      tous('.barre', g).forEach((b, i) => (lues[i]!.totals.margin < 0 ? expect(parseFloat(b.style.bottom)).toBeLessThan(zero) : expect(parseFloat(b.style.bottom)).toBe(zero)));
      expect(tous('main [data-periode]')).toHaveLength(n);
    }
  });
});

describe('[niveau 2] #475 · le Bilan, « Où j’en suis »', () => {
  const deplier = async () => {
    for (const b of tous<HTMLButtonElement>('main button[aria-expanded="false"]').filter((x) => t(x).startsWith('Détail'))) await presser(b);
  };
  it('point 3 : le détail d’un compte s’ouvre sur sa courbe et la phrase de son point le plus bas, à chaque période', async () => {
    const l = exampleLedger();
    l.plannedFlows.filter((f) => f.kind === 'fixedCharge')[0]!.amount = -900000;
    await poser(l, LECTURE);
    await allerAuBilan('Où j’en suis');
    expect(parNom('Solde')).toEqual([]);
    let manques = 0;
    for (const p of bilanPeriods(app.ledger, LECTURE as never)) {
      await presser(tous<HTMLButtonElement>('main .actions button').find((b) => t(b).startsWith(p.label))!);
      await deplier();
      const s = readSituation(app.ledger, p, LECTURE as never);
      expect(tous('[data-solde-prevu]').map((e) => e.dataset['soldePrevu'])).toEqual(s.curves.map((c) => c.id));
      for (const c of s.paths) {
        const courbe = s.curves.find((x) => x.kind === 'account' && x.id === c.accountId)!;
        const e = document.querySelector(`[data-solde-prevu="${c.accountId}"]`)!;
        expect(t(e.querySelector('p'))).toBe(`Au plus bas du ${net(shortDate(c.from))} au ${net(shortDate(c.to))} : ${euros(c.lowest.amount)} le ${net(shortDate(c.lowest.date))}`);
        expect(tous('path', e).map((x) => x.getAttribute('d')).join()).not.toMatch(/NaN|Infinity/);
        const montants = [...courbe.real, ...courbe.planned].map((x) => x.amount);
        expect(!!e.querySelector('.ligne-zero')).toBe(Math.min(...montants) <= 0 && Math.max(...montants) >= 0);
        const manque = s.forecast.accounts.find((a) => a.id === c.accountId)!.shortfall;
        if (manque) manques++;
        if (manque) expect(t(document.querySelector('main'))).toContain(`Manque : ${euros(manque.amount)} le ${net(shortDate(manque.date))}`);
      }
    }
    expect(manques).toBeGreaterThan(0);
  });
  it('points 4 et 5 : les objectifs à la date de lecture, les mêmes à toute période ; le détail dit « retenu » au début de la période', async () => {
    await poser(exampleLedger(), LECTURE);
    await allerAuBilan('Où j’en suis');
    const section = () => t(document.querySelector('[data-objectifs]'));
    const lu = readGoalProgress(app.ledger, LECTURE as never)!;
    if (lu.status !== 'read') throw new Error(lu.status);
    for (const g of lu.values.goals) for (const x of [g.name, `retenu : ${euros(g.held)}`, `déjà dépensé : ${euros(g.spent)}`]) expect(section()).toContain(x);
    for (const g of lu.values.goals) {
      const e = t(document.querySelector(`[data-objectif="${g.needId}"]`));
      expect(e).toContain(`reste à réunir : ${euros(g.remaining!)}`);
      const pourquoi = lu.missing.filter((m) => m.needId === g.needId).map((m) => net(m.message));
      expect(g.reached || !!g.reachedOn || pourquoi.length > 0, g.name).toBe(true);
      for (const x of g.reached ? ['atteint'] : g.reachedOn ? [`réuni au début de ${g.reachedOn.label}`] : pourquoi) expect(e).toContain(x);
    }
    expect(t(document.querySelector('main'))).toContain(`Au ${net(shortDate(LECTURE as never))}, quelle que soit la période choisie.`);
    expect(section()).toContain(`retenu : ${euros(350000)}`);
    expect(tous('[data-objectifs] [data-graphique]')).toHaveLength(lu.values.goals.filter((g) => g.target).length);
    await deplier();
    expect(t(document.querySelector('main'))).toContain(`au début de la périoderetenu ${euros(320000)}`);
    const avant = section();
    await presser(tous<HTMLButtonElement>('main .actions button').find((b) => t(b).startsWith(bilanPeriods(app.ledger, LECTURE as never)[2]!.label))!);
    expect(section()).toBe(avant);
  });
  it('point 4 : un objectif sans montant y est, sans barre ; si aucun n’en a, la section dit ce qui manque', async () => {
    const l = exampleLedger();
    const objectifs = l.needs.filter((n) => n.kind === 'goal');
    delete objectifs[0]!.amount;
    l.needs.push({ id: 'autre', tirelireId: l.tirelires.find((x) => x.name === 'Vacances')!.id, kind: 'goal', name: 'Vélo', amount: 50000, priority: 40 });
    await poser(l, LECTURE);
    await allerAuBilan('Où j’en suis');
    const e = document.querySelector(`[data-objectif="${objectifs[0]!.id}"]`)!;
    expect(graphiques(e)).toEqual([]);
    expect(t(e)).toContain('n’a pas de montant');
    expect(graphiques(document.querySelector('[data-objectif="autre"]')!)).toHaveLength(1);
    const sans = exampleLedger();
    sans.needs = sans.needs.filter((n) => n.kind === 'goal');
    sans.needs.forEach((n) => delete n.amount);
    await poser(sans, LECTURE);
    expect(t(document.querySelector('[data-objectifs]'))).toContain('n’a pas de montant');
    expect(graphiques(document.querySelector('[data-objectifs]')!)).toEqual([]);
  });
  it('point 6 : un matelas sur son plafond, une saison sur ce qui est déclaré ; vide sans rien, pleine au-delà', async () => {
    await poser(complet(), JOUR);
    await allerAuBilan('Où j’en suis');
    const matelas = readBuffers(app.ledger, JOUR as never).buffers[0]!;
    const saison = reviewSeasons(app.ledger, JOUR as never)[0]!;
    expect(saison.received).toBe(0);
    const [m] = parNom('Matelas');
    expect(nom(m!)).toBe(`Matelas, dans Voiture : ${euros(matelas.held)} retenus sur ${euros(matelas.cap)}`);
    const [s] = parNom('Location');
    expect(nom(s!)).toContain(`${euros(0)} reçus sur ${euros(saison.declared)}`);
    expect(tous('.trace', s)).toEqual([]);
    app.upsert('needs', { ...app.ledger.needs.find((n) => n.id === 'b-matelas')!, amount: 1 });
    await rendu();
    const plein = parNom('Matelas')[0]!;
    expect(readBuffers(app.ledger, JOUR as never).buffers[0]!.held).toBeGreaterThanOrEqual(1);
    expect(tous('.trace', plein)[0]!.style.width).toBe('100%');
    expect(t(document.querySelector('[data-matelas-de="voiture"]'))).toContain(`${euros(readBuffers(app.ledger, JOUR as never).buffers[0]!.held)}sur ${euros(1)}`);
  });
  it('point 6 : une saison en partie reçue remplit sa part de la barre', async () => {
    const l = complet();
    const flux = reviewSeasons(l, JOUR as never)[0]!.flowId;
    l.operations.push({ ...l.operations.find((o) => o.id === 'divers-1')!, id: 'saison', date: '2031-05-05', amount: 150000, plannedFlowId: flux, plannedDate: '2031-05-01' } as never);
    await poser(l, JOUR);
    await allerAuBilan('Où j’en suis');
    const s = reviewSeasons(app.ledger, JOUR as never)[0]!;
    expect([s.received, s.declared]).toEqual([150000, 600000]);
    expect(tous('.trace', parNom('Location')[0]!).map((e) => e.style.width)).toEqual(['25%']);
  });
});

describe('[niveau 2] #475 · le Bilan, « Ce qui a été dépensé »', () => {
  const lignes = () => tous('main .ligne-bilan');
  it('point 7 : entrées, sorties et mis de côté par période ; la durée choisie ; une fois au rapport', async () => {
    await poser(complet(), JOUR);
    await allerAuBilan('Ce qui a été dépensé');
    await cliquerExactement('3 périodes');
    const lus = readDurationTotals(app.ledger, durationPeriods(app.ledger, JOUR as never, { periods: 3 }), JOUR as never).periods;
    const [g] = parNom('Entrées, sorties');
    expect(tous('.barre', g).map((b) => net(b.title))).toEqual(lus.flatMap((p) => ([['Entrées', p.income], ['Sorties', p.expense], ['Mis de côté', p.setAside]] as const).filter(([, m]) => m !== 0).map(([n, m]) => `${p.label} · ${n} : ${euros(m)}`)));
    await presser(tous('main [data-bilan-affiche]')[0]!);
    await presser(tous('main [data-patron="general"]')[0]!);
    expect(parNom('Entrées, sorties')).toHaveLength(1);
  });
  it('point 8 : une barre par dépense à moyenne positive, à une seule échelle ; le repère pour les seules lignes comparées', async () => {
    await poser(complet(), JOUR);
    await allerAuBilan('Ce qui a été dépensé');
    await presser(tous<HTMLInputElement>('main input[type=checkbox]')[0]!);
    const lues = readBudgetComparison(app.ledger, durationPeriods(app.ledger, JOUR as never, { periods: 6 }), 6, JOUR as never).lines;
    expect(lignes()).toHaveLength(lues.length);
    const enBarre = lues.filter((l) => l.review.nature === 'expense' && l.average > 0 && l.verdict !== 'none-classified');
    const haut = Math.max(...enBarre.flatMap((l) => [l.average, l.gap === undefined ? 0 : l.review.target!]));
    lues.forEach((l, i) => {
      const [g, ...autres] = graphiques(lignes()[i]!);
      expect(!!g, l.review.name).toBe(enBarre.includes(l));
      expect(autres).toEqual([]);
      if (!g) return;
      expect(g.closest('button')).toBeNull();
      expect(parseFloat(tous('.trace', g)[0]!.style.width)).toBeCloseTo((l.average / haut) * 100, 3);
      expect(tous('.repere', g)).toHaveLength(l.gap === undefined ? 0 : 1);
    });
    expect(enBarre.some((l) => l.gap !== undefined)).toBe(true);
    expect(Math.max(...enBarre.map((l) => l.review.level))).toBeGreaterThan(3);
    expect(tous('[data-legende-barres]').map(t)).toEqual(['La barre est la moyenne dépensée par période ; le trait vertical, le montant par période. Toutes les lignes ont la même échelle.']);
  });
  it('point 9 : la ligne ouverte, une barre par période au-dessus du tableau ; un remboursement net sous zéro', async () => {
    const l = complet();
    l.operations.push({ ...l.operations.find((o) => o.id === 'divers-1')!, id: 'rendu', date: '2031-04-14', amount: 7700 });
    l.subOperations.push({ id: 'rendu/0', operationId: 'rendu', categoryId: 'cat-1', share: { kind: 'variable' } });
    await poser(l, JOUR);
    await allerAuBilan('Ce qui a été dépensé');
    const ligne = () => lignes().find((x) => t(x.querySelector('strong')) === 'Dépense 1')!;
    await presser(ligne().querySelector<HTMLButtonElement>('button.row')!);
    const g = graphiques(ligne()).find((x) => nom(x).startsWith('Dépensé, « Dépense 1 »'))!;
    expect(g.compareDocumentPosition(ligne().querySelector('table')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tous('.barre', g).map((b) => net(b.title))).toEqual([`mars 2031 · Dépensé : ${euros(1000)}`, `avril 2031 · Dépensé : ${euros(-7700)}`]);
    const zero = parseFloat(g.querySelector<HTMLElement>('.zero')!.style.bottom);
    expect(parseFloat(tous('.barre', g)[1]!.style.bottom)).toBeLessThan(zero);
  });
});

describe('[niveau 2] #475 · partout', () => {
  it('point 14 : une seule période, des zéros partout, un seul mouvement, une seule catégorie', async () => {
    const l = complet();
    l.operations = l.operations.filter((o) => o.id === 'divers-1').map((o) => ({ ...o, date: '2031-05-03' }));
    l.subOperations = l.subOperations.filter((s) => s.operationId === 'divers-1');
    for (const montant of [-1000, 0]) {
      l.operations[0]!.amount = montant;
      await poser(structuredClone(l), JOUR);
      await allerAuBilan('Ce qui a été dépensé');
      await cliquerExactement('Tout l’historique');
      expect(parNom('Entrées')).toEqual([]);
      await cliquerExactement('6 périodes');
      expect(parNom('Entrées')).toHaveLength(1);
      expect(document.querySelector('main')!.innerHTML).not.toMatch(/NaN|Infinity/);
    }
  });
  it('[niveau 1] U5 · point 15 : sans budget, ni graphique ni phrase qui parle de budget, de cible ou de tirelire', async () => {
    const l = complet();
    for (const k of ['tirelires', 'needs', 'plannedFlows'] as const) l[k] = [];
    l.subOperations.forEach((s) => delete s.tirelireId);
    l.categories.forEach((c) => delete c.tirelireId);
    l.operations.forEach((o) => { delete o.plannedFlowId; delete o.plannedDate; });
    await poser(l, JOUR);
    expect(graphiques()).toEqual([]);
    await allerAuBilan('Où j’en suis');
    expect(tous('[data-objectifs], [data-matelas], [data-saison]')).toEqual([]);
    await allerAuBilan('Ce qui a été dépensé');
    expect(graphiques().length).toBeGreaterThan(2);
    expect(graphiques().map(nom).join()).not.toMatch(/budget|cible|tirelire/i);
    expect(t(document.querySelector('[data-legende-barres]'))).toBe('La barre est la moyenne dépensée par période. Toutes les lignes ont la même échelle.');
    expect(tous('.repere')).toEqual([]);
  });
  it('[niveau 1] U1 · point 15 : sans opération, le partage, la marge, le solde prévu, les objectifs et le matelas se lisent', async () => {
    const l = complet();
    l.operations = [];
    l.subOperations = [];
    await poser(l, JOUR);
    expect(parNom('Partage')).toHaveLength(1);
    expect(parNom('Reste disponible du budget')).toHaveLength(1);
    await allerAuBilan('Où j’en suis');
    await presser(tous<HTMLButtonElement>('main button[aria-expanded="false"]').find((b) => t(b).startsWith('Détail'))!);
    for (const debut of ['Solde', 'Voyage', 'Matelas']) expect(parNom(debut).length, debut).toBeGreaterThan(0);
  });
  it('[niveau 1] I10 · point 16 : tout ouvrir n’écrit rien ; et le pire cas se rend', async () => {
    await poser(completEtLong(), JOUR);
    const avant = JSON.stringify(projet());
    await allerAuBilan('Où j’en suis');
    await allerAuBilan('Ce qui a été dépensé');
    await cliquerExactement('Tout l’historique');
    expect(tous('.axe span', parNom('Entrées')[0]!)).toHaveLength(84);
    await allerA('Plan');
    expect(document.querySelector('main')!.innerHTML).not.toMatch(/NaN|Infinity/);
    expect(JSON.stringify(projet())).toBe(avant);
  });
});
