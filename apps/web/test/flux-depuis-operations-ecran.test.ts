// @vitest-environment jsdom
/**
 * Tests du codeur de #457 (« En faire un flux prévu » depuis l'écran Opérations), sans navigateur :
 * l'application montée sous jsdom (`ecran.ts`), sur un projet sans budget ni tirelire (U4), posé comme
 * l'application pose l'exemple (`replaceWith`). Ce qui se lit : le DOM de l'écran Opérations, et le
 * projet que le dépôt relit après chaque geste. Chaque titre dit le point du « Fait quand » qu'il
 * vérifie. Tous de niveau 4 (D83).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, shortDate, type Ledger, type Operation } from '@tirelire/core';
import { allerA, cliquer, ouvrirLApplication, presser, projet, rendu, saisir, t, tous, app } from './ecran';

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

describe('[niveau 4] #457 · 1, 4, 5, 8, 9 — l’opération ouverte offre « En faire un flux prévu », prérempli, et l’enregistre avec les reprises cochées', () => {
  it('un bouton, puis le panneau : la série constatée, les occurrences, seule l’opération désignée cochée ; en cocher trois et enregistrer', async () => {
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
    expect(t(panneau())).toContain(`Le flux commencera le ${shortDate('2026-06-05')} : les 3 occurrences décochées plus anciennes ne seront pas reprises`);
    expect(await cliquer('Enregistrer ce flux prévu')).toBe(true);

    const l = projet();
    expect(l.plannedFlows).toHaveLength(1);
    const f = l.plannedFlows[0]!;
    expect(f.kind).toBe('fixedCharge');
    expect(f.periodicity).toMatchObject({ interval: 1, unit: 'month', anchorDate: '2026-06-05' });
    expect(l.operations.filter((o) => o.plannedFlowId === f.id).map((o) => o.date).sort()).toEqual(['2026-06-05', '2026-07-05', '2026-08-05']);
    expect(l.automations).toHaveLength(0);
    expect(panneau()).toBeNull();
    expect(t(document.querySelector('.card.ok'))).toContain('il reprend 3 opération(s)');
    // Les reprises restent à l'écran, et leur ligne dit ce qu'elles reprennent.
    expect(tous('button.label').filter((b) => t(b).includes(`reprend l’opération prévue « ${f.name} »`))).toHaveLength(3);
  });

  it('une saisie n’offre rien et ne dit rien', async () => {
    const l = historique();
    l.operations.push(op('2026-09-01', 'COURSES SAISIES', -euros(30), { origin: 'manual' }));
    await ouvrirSur(l);
    await ouvrir('COURSES SAISIES', '2026-09-01');
    expect(tous('button').some((b) => /flux prévu|ordre permanent/.test(t(b)))).toBe(false);
  });

  it('sans budget, un virement vers le livret offre « En faire votre ordre permanent », et l’ordre s’enregistre', async () => {
    await ouvrirSur(historique());
    await ouvrir(EPARGNE, '2026-08-10');
    expect(await cliquer('En faire votre ordre permanent')).toBe(true);
    expect(await cliquer('Enregistrer mon ordre permanent')).toBe(true);
    const f = projet().plannedFlows;
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ kind: 'transfer', accountId: CC, counterpartAccountId: LIVRET });
  });
});

describe('[niveau 4] #457 · 5, 6 — le rythme inconnu se choisit, les corrections refusées le disent', () => {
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

describe('[niveau 4] #457 · 8 — une liste longue s’affiche par tranches de 12, un geste coche tout', () => {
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

describe('[niveau 4] #457 · 3, 9 — depuis la sélection', () => {
  it('par la recherche, « Actions sur N opérations », « En faire un flux prévu » : toutes cochées, enregistrées ensemble', async () => {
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

  it('sans ligne cochée ni critère, le panneau des actions ne parle pas du flux', async () => {
    await ouvrirSur(historique());
    await cliquer('Actions sur');
    expect(t(document.querySelector('form.edit'))).not.toContain('flux prévu');
  });

  it('un virement et un loyer cochés ensemble : une phrase dit pourquoi aucun flux', async () => {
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

describe('[niveau 4] #457 · 10 — rien ne s’écrit avant le geste', () => {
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
  });
});
