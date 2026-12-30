// @vitest-environment jsdom
/**
 * Harnais d'audit de #495 — un flux prévu enregistré sans reprise se relit aussitôt, sans navigateur.
 * Composé par l'auditeur à partir du test du codeur (`flux-sans-reprise-relu.test.ts`, déplacé ici),
 * complété des deux autres chemins du « Fait quand » 1 : la sélection, et l'opération qui propose un
 * ordre (#435). Chaque test compare, sur la même base, l'application après le geste et l'application
 * relancée : ce que l'écran Opérations offre (geste de reprise, proposition d'ordre), l'écran Flux prévus
 * et l'écran Plan (point 1) ; il lit aussi le message (point 2) et la base (point 4). Niveau 2 (D83) :
 * l'écran montre ce que le projet enregistré porte.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, shortDate, type Ledger, type Operation } from '@tirelire/core';
import { allerA, app, cliquer, ecran, ouvrirLApplication, presser, projet, rendu, rouvrirLApplication, saisir, t, tous, toutesLesOperations, panneauDeSelection } from './ecran';

const CC = 'acc-principal';
const LIVRET = 'livret';
const LOYER = 'PRLV SEPA LOYER IMMO';
const EPARGNE = 'VIR SEPA EPARGNE LIVRET A M DUPONT';

function op(id: string, label: string, date: string, amount: number, o: Partial<Operation> = {}): Operation {
  return { id, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...o };
}

function projetDeDepart(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' },
    { id: LIVRET, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' },
  );
  for (let k = 3; k <= 8; k++) {
    l.operations.push(op(`l${k}`, LOYER, `2026-0${k}-05`, -euros(700)));
    l.operations.push(op(`e${k}`, EPARGNE, `2026-0${k}-10`, -euros(100), { transferAccountId: LIVRET }));
  }
  return l;
}

async function ouvrirSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Opérations');
  await toutesLesOperations();
}

async function ouvrir(label: string, date: string): Promise<void> {
  const b = tous<HTMLButtonElement>('button.label').find((x) => t(x).includes(label) && t(x).includes(shortDate(date)));
  if (!b) throw new Error(`pas de ligne « ${label} » du ${date}`);
  await presser(b);
}

const cases = () => tous<HTMLInputElement>('.panneau-flux .occurrence input[type=checkbox]');
async function toutDecocher(): Promise<void> {
  for (const c of cases()) if (c.checked) await presser(c);
  expect(cases().some((c) => c.checked)).toBe(false);
}

/** Ce que l'application montre du projet : les lignes qui offrent le geste ou la proposition, Flux prévus, Plan. */
async function lecture(): Promise<{ gestes: string[]; propositions: string[]; flux: string; plan: string }> {
  await allerA('Opérations');
  await toutesLesOperations();
  // Le geste est dans le panneau de l'opération sélectionnée (#1024, point 4) : chaque ligne est cochée, lue, puis décochée.
  const gestes: string[] = [];
  for (const id of tous('main [data-operation]').map((r) => r.getAttribute('data-operation'))) {
    const caseDeLaLigne = () => document.querySelector<HTMLElement>(`main [data-operation="${id}"] label.cocher input`)!;
    await presser(caseDeLaLigne());
    const offert = tous('h3', panneauDeSelection()!).some((h) => t(h) === 'Rapprocher d’une opération prévue');
    await presser(caseDeLaLigne());
    if (offert) gestes.push(t(caseDeLaLigne().closest('[data-operation]')));
  }
  const propositions = tous<HTMLElement>('main .card > .row').map(t).filter((x) => x.includes('Proposition : en faire'));
  expect(await ecran('Flux prévus')).toBe(true);
  const flux = t(document.querySelector('main'));
  await allerA('Plan');
  const plan = t(document.querySelector('main'));
  return { gestes, propositions, flux, plan };
}

/** Le geste, puis la lecture de l'application telle quelle, puis celle de l'application relancée sur la même base. */
async function apresEtRedemarre(geste: () => Promise<void>) {
  const avant = JSON.parse(JSON.stringify(projet())) as Ledger;
  await geste();
  await rendu();
  const message = t(document.querySelector('main'));
  const base = projet();
  const aussitot = await lecture();
  await rouvrirLApplication();
  const relance = await lecture();
  return { avant, base, message, aussitot, relance };
}

const memeOperations = (a: Ledger, b: Ledger) => {
  expect(b.operations).toEqual(a.operations);
  expect(b.subOperations).toEqual(a.subOperations);
  expect(b.automations).toEqual(a.automations);
};

describe('[niveau 2] #495 · 1, 2, 4 — l’opération ouverte, aucune occurrence cochée', () => {
  it('le geste de reprise est offert aussitôt, comme après un redémarrage ; le flux se lit sur Flux prévus ; rien d’autre ne s’écrit', async () => {
    await ouvrirSur(projetDeDepart());
    const r = await apresEtRedemarre(async () => {
      await ouvrir(LOYER, '2026-08-05');
      expect(await cliquer('En faire un flux prévu')).toBe(true);
      await toutDecocher();
      expect(await cliquer('Enregistrer ce flux prévu')).toBe(true);
      expect(t(document.querySelector('main'))).toContain('il rapproche 0 opération');
      expect(document.querySelector('.panneau-flux')).toBeNull();
    });
    expect(r.base.plannedFlows).toHaveLength(1);
    memeOperations(r.avant, r.base);
    expect(r.aussitot.gestes.length).toBeGreaterThan(0);
    expect(r.aussitot.gestes).toEqual(r.relance.gestes);
    expect(r.aussitot.flux).toContain('Loyer');
    expect(r.aussitot.flux).toBe(r.relance.flux);
    expect(r.aussitot.plan).toBe(r.relance.plan);
    expect(r.aussitot.propositions).toEqual(r.relance.propositions);
  });
});

describe('[niveau 2] #495 · 1, 2, 4 — une sélection, aucune occurrence cochée', () => {
  it('même lecture qu’après un redémarrage ; les cases et le panneau des actions se ferment', async () => {
    await ouvrirSur(projetDeDepart());
    const r = await apresEtRedemarre(async () => {
      await saisir(tous<HTMLLabelElement>('label.f').find((x) => t(x).startsWith('Libellé contient'))!.querySelector('input')!, 'LOYER');
      expect(await cliquer('Actions sur la recherche (6)')).toBe(true);
      expect(await cliquer('En faire un flux prévu')).toBe(true);
      await toutDecocher();
      expect(await cliquer('Enregistrer ce flux prévu')).toBe(true);
      expect(t(document.querySelector('main'))).toContain('il rapproche 0 opération');
      expect(document.querySelector('.panneau-flux')).toBeNull();
      expect(document.querySelector('.flux-selection')).toBeNull();
      // Le filtre de recherche reste posé : on le lève pour lire toutes les lignes, comme l'application relancée.
      await saisir(tous<HTMLLabelElement>('label.f').find((x) => t(x).startsWith('Libellé contient'))!.querySelector('input')!, '');
    });
    expect(r.base.plannedFlows).toHaveLength(1);
    memeOperations(r.avant, r.base);
    expect(r.aussitot.gestes.length).toBeGreaterThan(0);
    expect(r.aussitot.gestes).toEqual(r.relance.gestes);
    expect(r.aussitot.flux).toBe(r.relance.flux);
    expect(r.aussitot.plan).toBe(r.relance.plan);
  });
});

describe('[niveau 2] #495 · 1, 2, 4 — l’ordre permanent proposé par l’opération (#435), aucune occurrence cochée', () => {
  it('l’ordre se lit aussitôt sur Flux prévus, les propositions et gestes sont ceux d’après redémarrage', async () => {
    await ouvrirSur(projetDeDepart());
    const r = await apresEtRedemarre(async () => {
      await ouvrir(EPARGNE, '2026-08-10');
      expect(await cliquer('En faire votre ordre permanent')).toBe(true);
      await toutDecocher();
      expect(await cliquer('Enregistrer mon ordre permanent')).toBe(true);
      expect(t(document.querySelector('main'))).toContain('il rapproche 0 opération');
    });
    expect(r.base.plannedFlows).toHaveLength(1);
    expect(r.base.plannedFlows[0]).toMatchObject({ kind: 'transfer', accountId: CC, counterpartAccountId: LIVRET });
    memeOperations(r.avant, r.base);
    expect(r.aussitot.gestes.length).toBeGreaterThan(0);
    expect(r.aussitot.gestes).toEqual(r.relance.gestes);
    expect(r.aussitot.propositions).toEqual(r.relance.propositions);
    expect(r.aussitot.flux).toBe(r.relance.flux);
    expect(r.aussitot.plan).toBe(r.relance.plan);
  });
});
