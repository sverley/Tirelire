// @vitest-environment jsdom
/**
 * Harnais d'audit de #457 — « En faire un flux prévu » depuis l'écran Opérations, sans navigateur.
 * Composé par l'auditeur à partir des tests du codeur (`flux-depuis-operations-ecran.test.ts` et, pour le
 * cœur, `packages/core/test/flux-ecran-457.test.ts`), complétés : la ventilation montrée (point 7), et
 * « rien ne s'écrit » depuis le panneau des actions (point 10). L'application est montée sous jsdom
 * (`ecran.ts`), sur un projet sans budget ni tirelire (U4), posé comme l'application pose l'exemple
 * (`replaceWith`). Ce qui se lit : le DOM de l'écran Opérations, et le projet que le dépôt relit après
 * chaque geste. Chaque titre dit le point du « Fait quand » qu'il tranche et son niveau (D83). Les
 * mesures à 375 px (ligne « Navigateur ») sont dans `navigateur/flux-depuis-operations-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, flowForTargets, flowFromOperations, historyOccurrences, normalizeLabel, rhythmKnown, shortDate, type Ledger, type Operation } from '@tirelire/core';
import { allerA, cliquer, ouvrirLApplication, presser, projet, rendu, saisir, t, tous, app, toutesLesOperations } from './ecran';

const CC = 'acc-principal';
const LIVRET = 'livret';
const LOYER = 'PRLV SEPA LOYER IMMO';
const EPARGNE = 'VIR EPARGNE LIVRET A';

let n = 0;
function op(date: string, label: string, amount: number, extra: Partial<Operation> = {}): Operation {
  return { id: `op${++n}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...extra };
}

/** Sans budget ni tirelire : un loyer et un virement vers le livret, chaque mois de mars à août 2026 ; `mois` loyers en tout. */
function historique(mois = 6): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' },
    { id: LIVRET, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' },
  );
  for (let k = 0; k < mois; k++) {
    const d = new Date(Date.UTC(2026, 8 - mois + k, 5)).toISOString().slice(0, 10);
    l.operations.push(op(d, LOYER, -euros(700)));
  }
  for (let k = 3; k <= 8; k++) l.operations.push(op(`2026-0${k}-10`, EPARGNE, -euros(100), { transferAccountId: LIVRET }));
  return l;
}

async function ouvrirSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
  await toutesLesOperations();
}

/** Ouvre l'opération de ce libellé et de cette date, par le bouton de sa ligne. */
async function ouvrir(label: string, date: string): Promise<void> {
  const jour = shortDate(date);
  const b = tous<HTMLButtonElement>('button.label').find((x) => t(x).includes(label) && t(x).includes(jour));
  if (!b) throw new Error(`pas de ligne « ${label} » du ${jour}`);
  await presser(b);
}

const panneau = () => document.querySelector<HTMLElement>('.panneau-flux');
const occurrences = () => tous<HTMLElement>('.panneau-flux .occurrence');
const cases = () => occurrences().map((r) => r.querySelector<HTMLInputElement>('input[type=checkbox]')!);
/** Ce que le dépôt garde de ce que le geste peut écrire. */
const ecrit = () => {
  const p = projet();
  return JSON.stringify({ f: p.plannedFlows, o: p.operations, s: p.subOperations, a: p.automations });
};

describe('#457 · 1, 4, 5, 8, 9 — l’opération ouverte offre « En faire un flux prévu », prérempli, et l’enregistre avec les reprises cochées', () => {
  it('[niveau 0] 9 — un bouton, puis le panneau : la série constatée, les occurrences, seule l’opération désignée cochée ; en cocher trois et enregistrer', async () => {
    await ouvrirSur(historique());
    await ouvrir(LOYER, '2026-08-05');
    expect(panneau()).toBeNull();
    expect(await cliquer('En faire un flux prévu')).toBe(true);
    const p = panneau()!;
    expect(t(p.querySelector('.titre-panneau'))).toBe(`En faire un flux prévu — ${LOYER}`);
    expect(t(p)).toContain('constaté sur une série de 6 opérations');
    expect(t(p)).toContain('Charge fixe');
    expect(t(p)).toContain('tous les mois');
    expect(t(p)).toContain('Aucune ventilation : rien n’a été choisi');
    expect(t(p)).not.toMatch(/automatisme/i);
    expect(occurrences()).toHaveLength(6);
    expect(cases().map((c) => c.checked)).toEqual([true, false, false, false, false, false]);
    expect(t(p)).toContain('1 cochée(s) sur 6');
    // La plus récente d'abord : cocher les deux suivantes.
    await presser(cases()[1]!);
    await presser(cases()[2]!);
    expect(t(panneau())).toContain('3 cochée(s) sur 6');
    expect(t(panneau())).toContain(`Le flux commencera le ${shortDate('2026-06-05')} : les 3 occurrences décochées plus anciennes ne seront pas rapprochées`);
    expect(await cliquer('Enregistrer ce flux prévu')).toBe(true);

    const l = projet();
    expect(l.plannedFlows).toHaveLength(1);
    const f = l.plannedFlows[0]!;
    expect(f.kind).toBe('fixedCharge');
    expect(f.periodicity).toMatchObject({ interval: 1, unit: 'month', anchorDate: '2026-06-05' });
    expect(l.operations.filter((o) => o.plannedFlowId === f.id).map((o) => o.date).sort()).toEqual(['2026-06-05', '2026-07-05', '2026-08-05']);
    expect(l.automations).toHaveLength(0);
    expect(panneau()).toBeNull();
    expect(t(document.querySelector('.card.ok'))).toContain('il rapproche 3 opérations');
    // Les reprises restent à l'écran, et leur ligne dit ce qu'elles reprennent.
    expect(tous('button.label').filter((b) => t(b).includes(`rapprochée de « ${f.name} »`))).toHaveLength(3);
  });

  it('[niveau 2] 1 — une saisie n’offre rien et ne dit rien', async () => {
    const l = historique();
    l.operations.push(op('2026-09-01', 'COURSES SAISIES', -euros(30), { origin: 'manual' }));
    await ouvrirSur(l);
    await ouvrir('COURSES SAISIES', '2026-09-01');
    expect(tous('button').some((b) => /flux prévu|ordre permanent/.test(t(b)))).toBe(false);
  });

  it('[niveau 2] 1, 11 — sans budget, un virement vers le livret offre « En faire votre ordre permanent », et l’ordre s’enregistre', async () => {
    await ouvrirSur(historique());
    await ouvrir(EPARGNE, '2026-08-10');
    expect(await cliquer('En faire votre ordre permanent')).toBe(true);
    expect(await cliquer('Enregistrer mon ordre permanent')).toBe(true);
    const f = projet().plannedFlows;
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ kind: 'transfer', accountId: CC, counterpartAccountId: LIVRET });
  });
});

describe('[niveau 2] #457 · 5, 6 — le rythme inconnu se choisit, les corrections refusées le disent', () => {
  it('au rythme inconnu, le bouton est inactif et dit pourquoi ; choisi, il enregistre', async () => {
    const l = historique();
    l.operations.push(op('2026-09-02', 'CARTE GARAGE MECANIQUE', -euros(240)));
    await ouvrirSur(l);
    await ouvrir('CARTE GARAGE MECANIQUE', '2026-09-02');
    await cliquer('En faire un flux prévu');
    const bouton = tous<HTMLButtonElement>('.panneau-flux button.primary')[0]!;
    expect(bouton.disabled).toBe(true);
    expect(t(panneau())).toContain('Choisissez le rythme pour enregistrer');
    const [intervalle] = tous<HTMLInputElement>('.panneau-flux input[type=number]');
    await saisir(intervalle!, '1');
    await saisir(tous<HTMLSelectElement>('.panneau-flux select')[0]!, 'year');
    expect(tous<HTMLButtonElement>('.panneau-flux button.primary')[0]!.disabled).toBe(false);
  });

  it('un motif qui n’est pas une expression régulière est refusé en le disant', async () => {
    await ouvrirSur(historique());
    await ouvrir(LOYER, '2026-08-05');
    await cliquer('En faire un flux prévu');
    await cliquer('Modifier avant d’enregistrer');
    const motif = tous<HTMLLabelElement>('.panneau-flux label.f').find((x) => t(x).startsWith('Motif de libellé'))!.querySelector('input')!;
    await saisir(motif, 'LOYER(');
    expect(t(panneau()!.querySelector('.err'))).toBe('Motif de libellé invalide (expression régulière).');
  });
});

describe('[niveau 3] #457 · 8 — une liste longue s’affiche par tranches de 12, un geste coche tout', () => {
  it('15 loyers : 12 lignes, puis « Afficher 3 de plus » ; « Tout cocher » coche les 15', async () => {
    await ouvrirSur(historique(15));
    await ouvrir(LOYER, '2026-08-05');
    await cliquer('En faire un flux prévu');
    expect(occurrences()).toHaveLength(12);
    expect(await cliquer('Afficher 3 de plus')).toBe(true);
    expect(occurrences()).toHaveLength(15);
    expect(await cliquer('Tout cocher (15)')).toBe(true);
    expect(t(panneau())).toContain('15 cochée(s) sur 15');
  });
});

describe('#457 · 3, 12 — depuis la sélection', () => {
  it('[niveau 2] 3, 12 — par la recherche, « Actions sur N opérations », « En faire un flux prévu » : toutes cochées, enregistrées ensemble', async () => {
    await ouvrirSur(historique());
    await saisir(tous<HTMLLabelElement>('label.f').find((x) => t(x).startsWith('Libellé contient'))!.querySelector('input')!, 'LOYER');
    expect(await cliquer('Actions sur 6 opération(s)')).toBe(true);
    expect(t(document.querySelector('.flux-selection'))).toContain('6 opération(s) concernée(s) sur 6 visée(s)');
    expect(await cliquer('En faire un flux prévu')).toBe(true);
    expect(t(panneau()!.querySelector('.titre-panneau'))).toBe('En faire un flux prévu — 6 opérations');
    expect(cases().every((c) => c.checked)).toBe(true);
    expect(await cliquer('Enregistrer ce flux prévu')).toBe(true);
    const l = projet();
    expect(l.plannedFlows).toHaveLength(1);
    expect(l.operations.filter((o) => o.plannedFlowId).length).toBe(6);
    expect(l.automations).toHaveLength(0);
    expect(document.querySelector('.flux-selection')).toBeNull();
  });

  it('[niveau 2] 3 — sans ligne cochée ni critère, le panneau des actions ne parle pas du flux', async () => {
    await ouvrirSur(historique());
    await cliquer('Actions sur');
    expect(t(document.querySelector('form.edit'))).not.toContain('flux prévu');
  });

  it('[niveau 3] 3 — un virement et un loyer cochés ensemble : une phrase dit pourquoi aucun flux', async () => {
    await ouvrirSur(historique());
    const cocher = async (label: string) => {
      const ligne = tous<HTMLElement>('.card .row').find((r) => t(r.querySelector('button.label')).includes(label))!;
      await presser(ligne.querySelector<HTMLInputElement>('label.cocher input')!);
    };
    await cocher(LOYER);
    await cocher(EPARGNE);
    await cliquer('Actions sur 2 opération(s)');
    expect(t(document.querySelector('.flux-refus'))).toContain('mêlent des virements vers des comptes d’accueil et d’autres opérations');
  });
});

describe('[niveau 0] #457 · 10 · I10 — rien ne s’écrit avant le geste', () => {
  it('ouvrir, corriger, cocher, puis fermer : le dépôt est identique', async () => {
    await ouvrirSur(historique());
    const avant = ecrit();
    await ouvrir(LOYER, '2026-08-05');
    await cliquer('En faire un flux prévu');
    await presser(cases()[3]!);
    await cliquer('Modifier avant d’enregistrer');
    await saisir(tous<HTMLLabelElement>('.panneau-flux label.f').find((x) => t(x).startsWith('Nom'))!.querySelector('input')!, 'Mon loyer');
    expect(await cliquer('Fermer')).toBe(true);
    expect(panneau()).toBeNull();
    expect(ecrit()).toBe(avant);
    // Refuser ne bloque rien : le geste reste offert.
    expect(tous('button').some((b) => t(b) === 'En faire un flux prévu')).toBe(true);
  });

  it('de même depuis le panneau des actions : ouvrir, décocher, corriger, puis fermer', async () => {
    await ouvrirSur(historique());
    const avant = ecrit();
    await saisir(tous<HTMLLabelElement>('label.f').find((x) => t(x).startsWith('Libellé contient'))!.querySelector('input')!, 'LOYER');
    expect(await cliquer('Actions sur 6 opération(s)')).toBe(true);
    expect(await cliquer('En faire un flux prévu')).toBe(true);
    await presser(cases()[0]!);
    await cliquer('Modifier avant d’enregistrer');
    await saisir(tous<HTMLLabelElement>('.panneau-flux label.f').find((x) => t(x).startsWith('Fenêtre'))!.querySelector('input')!, '9');
    expect(await cliquer('Fermer')).toBe(true);
    expect(panneau()).toBeNull();
    expect(ecrit()).toBe(avant);
  });
});

describe('[niveau 2] #457 · 7 — la ventilation, montrée et demandée, jamais supposée', () => {
  it('celle que l’opération porte est montrée, et le panneau dit ce que l’enregistrement fait de chaque opération cochée', async () => {
    const l = historique();
    l.categories.push({ id: 'cat-logement', name: 'Logement', nature: 'expense' });
    const derniere = l.operations.find((o) => o.label === LOYER && o.date === '2026-08-05')!;
    l.subOperations.push({ id: 'sous-1', operationId: derniere.id, categoryId: 'cat-logement', share: { kind: 'variable' } });
    await ouvrirSur(l);
    await ouvrir(LOYER, '2026-08-05');
    await cliquer('En faire un flux prévu');
    expect(t(panneau())).toContain('Logement');
    expect(t(panneau())).not.toContain('Aucune ventilation');
    await presser(cases()[1]!);
    expect(t(panneau()!.querySelector('.effet-ventilation'))).toBe('À l’enregistrement, 1 opération cochée sans ventilation prend celle du flux ; 1 garde la sienne.');
  });
});

// Le cœur que l'écran lit (codeur, `packages/core/test/flux-ecran-457.test.ts`) : la sélection (point 3)
// et le temps des calculs (point 14).
const COEUR_CC = 'cc';
const JOINT = 'joint';
const LECTURE = '2026-09-20';

function comptes(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: COEUR_CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' },
    { id: LIVRET, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' },
    { id: JOINT, name: 'Compte joint', kind: 'courant', openingBalance: 0, openingDate: '2020-01-01' },
  );
  return l;
}
const opc = (date: string, label: string, amount: number, extra: Partial<Operation> = {}) => op(date, label, amount, { accountId: COEUR_CC, ...extra });
const mois = (k: number) => `2026-0${k}-05`;


describe('[niveau 2] #457 · 3 (cœur) — les cibles concernées d’une sélection, et le flux qu’elles donnent ensemble', () => {
  it('une saisie et une opération déjà reprise ne sont pas concernées, et ne font pas refuser la sélection', () => {
    const l = comptes();
    const loyers = [1, 2, 3, 4].map((k) => opc(mois(k), 'PRLV SEPA LOYER IMMO', -euros(700)));
    const saisie = opc('2026-05-05', 'PRLV SEPA LOYER IMMO', -euros(700), { origin: 'manual' });
    l.operations.push(...loyers, saisie);
    const r = flowForTargets(l, [...loyers.map((o) => o.id), saisie.id], LECTURE, 'x');
    expect(r.concerned).toEqual(loyers.map((o) => o.id));
    expect(r.refusal).toBeUndefined();
    expect(r.proposal?.flow.kind).toBe('fixedCharge');
    expect(r.proposal && rhythmKnown(r.proposal.flow)).toBe(true);
  });

  it('sans cible concernée, ni flux ni refus', () => {
    const l = comptes();
    const saisie = opc('2026-05-05', 'COURSES', -euros(10), { origin: 'manual' });
    l.operations.push(saisie);
    expect(flowForTargets(l, [saisie.id], LECTURE, 'x')).toEqual({ concerned: [] });
    expect(flowForTargets(l, [], LECTURE, 'x')).toEqual({ concerned: [] });
  });

  it('pas du même compte et du même sens : refus « accountOrSign »', () => {
    const l = comptes();
    const a = opc(mois(1), 'PRLV SEPA LOYER IMMO', -euros(700));
    const b = opc(mois(2), 'PRLV SEPA LOYER IMMO', euros(700));
    l.operations.push(a, b);
    expect(flowForTargets(l, [a.id, b.id], LECTURE, 'x')).toEqual({ concerned: [a.id, b.id], refusal: 'accountOrSign' });
  });

  it('des virements vers un compte d’accueil mêlés à d’autres opérations, ou vers plusieurs comptes : refus « transfers »', () => {
    const l = comptes();
    const v1 = opc(mois(1), 'VIR EPARGNE LIVRET', -euros(100), { transferAccountId: LIVRET });
    const v2 = opc(mois(2), 'VIR EPARGNE JOINT', -euros(100), { transferAccountId: JOINT });
    const c = opc(mois(3), 'PRLV SEPA LOYER IMMO', -euros(700));
    l.operations.push(v1, v2, c);
    expect(flowForTargets(l, [v1.id, c.id], LECTURE, 'x').refusal).toBe('transfers');
    expect(flowForTargets(l, [v1.id, v2.id], LECTURE, 'x').refusal).toBe('transfers');
  });

  it('aucun motif ne les reconnaît toutes : refus « pattern »', () => {
    const l = comptes();
    const a = opc(mois(1), 'PRLV SEPA LOYER IMMO', -euros(700));
    const b = opc(mois(2), 'CARTE BOULANGERIE', -euros(5));
    l.operations.push(a, b);
    const r = flowForTargets(l, [a.id, b.id], LECTURE, 'x');
    expect(r.refusal).toBe('pattern');
    expect(r.proposal).toBeUndefined();
  });

  it('le flux d’une sélection est celui que propose `flowFromOperations` pour les cibles concernées', () => {
    const l = comptes();
    const loyers = [1, 2, 3].map((k) => opc(mois(k), 'PRLV SEPA LOYER IMMO', -euros(700)));
    l.operations.push(...loyers);
    const r = flowForTargets(l, loyers.map((o) => o.id), LECTURE, 'x');
    expect(r.proposal).toEqual(flowFromOperations(l, loyers.map((o) => o.id), LECTURE, 'x'));
  });
});

describe('[niveau 3] #457 · 14 (cœur) — sans attente, avec 5 000 opérations importées', () => {
  function historique(): Ledger {
    const l = comptes();
    const debut = Date.UTC(2014, 0, 1);
    for (let i = 0; i < 5000; i++) {
      const d = new Date(debut + i * 86_400_000).toISOString().slice(0, 10);
      // Un loyer par mois, et des achats variés autour.
      if (d.endsWith('-05')) l.operations.push(opc(d, 'PRLV SEPA LOYER IMMO', -euros(700)));
      else l.operations.push(opc(d, `CARTE ACHAT MAGASIN ${i % 97}`, -(100 + (i % 50) * 37)));
    }
    return l;
  }

  it('la proposition pour une opération, le choix parmi 2 000 cibles et leur flux, les occurrences d’un flux corrigé : chacun en moins d’une seconde', () => {
    const l = historique();
    const loyer = l.operations.filter((o) => o.label.startsWith('PRLV')).at(-1)!;
    let t = performance.now();
    const p = flowFromOperations(l, [loyer.id], LECTURE, 'x');
    expect(performance.now() - t).toBeLessThan(1000);
    expect(p).toBeDefined();

    const cibles = l.operations.slice(-2000).map((o) => o.id);
    t = performance.now();
    const r = flowForTargets(l, cibles, LECTURE, 'x');
    expect(performance.now() - t).toBeLessThan(1000);
    expect(r.concerned.length).toBe(2000);

    const corrige = { ...p!.flow, amountTolerance: { pct: 10 }, dateWindowDays: 7 };
    t = performance.now();
    const occ = historyOccurrences(l, corrige, [loyer.id]);
    expect(performance.now() - t).toBeLessThan(1000);
    expect(occ.length).toBeGreaterThan(100);
  });
});
