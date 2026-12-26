// @vitest-environment jsdom
/**
 * Harnais d'audit de #549 — à l'écran, sans navigateur (points 1 à 9, 12 et 14) : les gestes d'un attendu
 * non reçu au Bilan, leurs panneaux, leurs inverses, et « Supprimer » un virement saisi. Au cœur et par la
 * ligne de commande : `packages/core/test/attendus-gestes-549-harnais.test.ts`. Tests du codeur, retenus et
 * complétés. Point 8 au niveau 0, point 9 au niveau 1 (I10), les autres au niveau 2. Données inventées (D84).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyLedger, euros, exampleLedger, readAlerts, type Ledger, type Operation, type PlannedFlow } from '@tirelire/core';
import { allerA, allerAuBilan, app, cliquerExactement, fixerLeJour, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

const CC = 'acc-principal';
const LIVRET = 'acc-livret';
const NOEL = '2026-12-25';
fixerLeJour('2026-12-28');

const op = (id: string, date: string, amount: number, plus: Partial<Operation> = {}): Operation => ({ id, accountId: CC, origin: 'imported', date, label: id.toUpperCase(), normalizedLabel: id.toUpperCase(), amount, state: 'untreated', ...plus });
const flux = (plus: Partial<PlannedFlow> & Pick<PlannedFlow, 'id' | 'name' | 'amount'>): PlannedFlow => ({ kind: 'income', accountId: CC, periodicity: { interval: 1, unit: 'month', anchorDate: NOEL }, dateWindowDays: 2, ...plus });

function base(flows: PlannedFlow[], operations: Operation[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(1000), openingDate: '2026-10-31' });
  l.accounts.push({ id: LIVRET, name: 'Livret', kind: 'epargne', openingBalance: euros(500), openingDate: '2026-10-31' });
  l.plannedFlows.push(...flows);
  l.operations.push(...operations);
  return l;
}
const salaire = () => flux({ id: 'f-salaire', name: 'Salaire', amount: euros(2500), labelPattern: 'VIR EMPLOYEUR' });
const paie = (plus: Operation[] = []) => base([salaire()], [op('paie', '2026-12-19', euros(2480)), op('courses', '2026-12-28', -euros(30)), ...plus]);
function doute(): Ledger {
  const { action: _action, ...elec } = exampleLedger().plannedFlows.find((f) => f.id === 'flow-electricite')!;
  const second = flux({ id: 'flux-135', name: 'Second', kind: 'fixedCharge', amount: -euros(135), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-12-15' }, dateWindowDays: 4, amountTolerance: { pct: 30 }, variable: true });
  return base([{ ...elec, accountId: CC, activeFrom: '2026-12-01' }, second], [op('o140', '2026-12-15', -euros(140)), op('loin', '2026-12-22', -euros(151)), op('courses', '2026-12-28', -euros(30))]);
}

async function ouvrir(l: Ledger) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerAuBilan('Où j’en suis');
}
const bloc = () => tous('main h2').find((h) => t(h) === 'Attendus, non reçus')?.nextElementSibling as HTMLElement | undefined;
const boutons = (dans: Element | undefined = bloc()) => (dans ? tous<HTMLButtonElement>('button', dans).map(t) : []);
const panneaux = () => tous('form.edit', bloc()!);
const titre = () => t(panneaux()[0]?.querySelector('.titre-panneau'));
const offertes = () => tous('.operation-offerte .label', panneaux()[0]!).map((e) => t(e.firstChild as Element));
const manquants = () => readAlerts(projet(), { today: app.asOf }, ['missingFlow']).map((m) => [m.flowId, m.expectedDate]);
const lignes = () => JSON.stringify({ ...projet(), settings: undefined });
const NON_RECU = [['f-salaire', NOEL]];
const TROIS = ['Rapprocher une opération', 'Saisir l’opération', 'N’aura pas lieu'];

afterEach(() => vi.restoreAllMocks());

describe('[niveau 2] #549 · les gestes d’un attendu non reçu, au Bilan', () => {
  it('[niveau 1] points 1, 3 et 9 : les trois gestes, un panneau à la fois, son titre ; ouvrir et fermer n’écrit rien', async () => {
    await ouvrir(paie());
    const avant = lignes();
    expect(boutons()).toEqual(TROIS);
    await cliquerExactement('Rapprocher une opération');
    expect(titre()).toBe('Rapprocher une opération — Salaire, 25 déc. 2026');
    expect(offertes()).toEqual(['PAIE']);
    expect(t(panneaux()[0])).toContain('19 déc. 2026 · écart −20,00 €');
    await cliquerExactement('Saisir l’opération');
    expect(panneaux()).toHaveLength(1);
    expect(titre()).toBe('Saisir l’opération — Salaire, 25 déc. 2026');
    await cliquerExactement('Annuler');
    expect(panneaux()).toHaveLength(0);
    expect(lignes()).toBe(avant);
  });

  it('point 1 : sans opération offerte, « Rapprocher une opération » est absent', async () => {
    await ouvrir(base([salaire()], [op('courses', '2026-12-28', -euros(30))]));
    expect(boutons()).toEqual(TROIS.slice(1));
  });

  it('points 4, 7 et 8 : reprendre, défaire, reprendre ; l’écran quitté, l’attendu n’est plus dans le bloc, et l’écran Opérations dit la reprise', async () => {
    await ouvrir(paie());
    await cliquerExactement('Rapprocher une opération');
    await cliquerExactement('Rapprocher');
    expect(manquants()).toEqual([]);
    expect(projet().operations.find((o) => o.id === 'paie')).toMatchObject({ state: 'locked', plannedFlowId: 'f-salaire', plannedDate: NOEL });
    expect(t(bloc())).toContain('rapprochée de l’opération du 19 déc. 2026 de 2 480,00 €');
    expect(boutons()).toEqual(['Défaire le rapprochement']);
    await cliquerExactement('Défaire le rapprochement');
    expect(manquants()).toEqual(NON_RECU);
    expect(boutons()).toEqual(TROIS);
    expect(projet().operations.find((o) => o.id === 'paie')!.state).toBe('locked');
    await cliquerExactement('Rapprocher une opération');
    await cliquerExactement('Rapprocher');
    await allerA('Opérations');
    await allerAuBilan('Où j’en suis');
    expect(bloc()).toBeUndefined();
  });

  it('points 2, 3 et 4 : une opération qui se propose se dit sur la ligne, s’offre d’abord, et se confirme', async () => {
    await ouvrir(doute());
    expect(manquants()).toEqual([['flow-electricite', '2026-12-15']]);
    expect(t(bloc())).toContain('1 opération se propose');
    await cliquerExactement('Rapprocher une opération');
    expect(offertes()).toEqual(['O140', 'LOIN', 'COURSES']);
    expect(t(tous('.operation-offerte', panneaux()[0]!)[0])).toMatch(/se propose \(\d+ %, /);
    await cliquerExactement('Rapprocher');
    expect(projet().operations.find((o) => o.id === 'o140')!.plannedFlowId).toBe('flow-electricite');
    // L'autre flux n'a plus de proposition : il devient l'attendu non reçu, et la ligne répondue reste.
    expect(manquants()).toEqual([['flux-135', '2026-12-15']]);
    expect(tous('[data-attendu]').map((e) => e.dataset['attendu'])).toEqual(['flow-electricite|2026-12-15', 'flux-135|2026-12-15']);
    await cliquerExactement('Défaire le rapprochement');
    expect(manquants()).toEqual([['flow-electricite', '2026-12-15']]);
  });

  it('points 5 et 7 : la saisie préremplie, ses refus, son inverse ; zéro vaut « N’aura pas lieu »', async () => {
    await ouvrir(paie());
    await cliquerExactement('Saisir l’opération');
    const champs = () => tous<HTMLInputElement>('input', panneaux()[0]!);
    const enregistrer = () => presser(tous<HTMLButtonElement>('button[type=submit]', panneaux()[0]!)[0]!);
    expect(champs().map((c) => c.value)).toEqual(['2500,00', NOEL]);
    const avant = lignes();
    await saisir(champs()[0]!, 'abc');
    await enregistrer();
    expect(t(panneaux()[0]!.querySelector('.err'))).toContain('Montant invalide');
    await saisir(champs()[0]!, '2400');
    await saisir(champs()[1]!, '');
    await enregistrer();
    expect(t(panneaux()[0]!.querySelector('.err'))).toBe('La date est obligatoire.');
    expect(lignes()).toBe(avant);
    await saisir(champs()[1]!, '2026-12-26');
    await enregistrer();
    expect(manquants()).toEqual([]);
    expect(t(bloc())).toContain('saisie le 26 déc. 2026 pour 2 400,00 €');
    await cliquerExactement('Retirer la saisie');
    expect(manquants()).toEqual(NON_RECU);
    await cliquerExactement('Saisir l’opération');
    await saisir(champs()[0]!, '0');
    await enregistrer();
    expect(boutons()).toEqual(['Rétablir l’opération prévue']);
  });

  it('points 1, 2 et 3 : deux attendus, un seul panneau ouvert pour tout le bloc ; « 2 opérations se proposent », la mieux notée d’abord', async () => {
    const charge = (id: string) => flux({ id, name: id, kind: 'fixedCharge', amount: -euros(135), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-12-15' }, dateWindowDays: 4, amountTolerance: { pct: 30 }, variable: true });
    await ouvrir(base([salaire(), charge('un'), charge('deux'), charge('trois')], [op('o150', '2026-12-15', -euros(150)), op('o136', '2026-12-15', -euros(136)), op('paie', '2026-12-19', euros(2480)), op('courses', '2026-12-28', -euros(30))]));
    const charges = manquants().filter(([f]) => f !== 'f-salaire');
    expect(manquants()).toHaveLength(2);
    expect(t(tous(`[data-attendu="${charges[0]!.join('|')}"]`)[0])).toContain('2 opérations se proposent');
    const gestes = (cle: string[]) => tous<HTMLButtonElement>(`[data-gestes-attendu="${cle.join('|')}"] button`);
    await presser(gestes(charges[0]!)[0]!);
    expect(offertes().slice(0, 2)).toEqual(['O136', 'O150']);
    await presser(gestes(NON_RECU[0]!)[1]!);
    expect(panneaux()).toHaveLength(1);
    expect(titre()).toBe('Saisir l’opération — Salaire, 25 déc. 2026');
  });

  it.each(['Saisir l’opération', 'N’aura pas lieu'])('[niveau 0] points 7 et 8 : « %s » sur un virement, l’inverse rend tout ; refait, l’écran quitté puis rouvert, l’attendu n’est plus dans le bloc', async (geste) => {
    await ouvrir(base([flux({ id: 'f-vir', name: 'Virement Livret', kind: 'transfer', amount: -euros(100), counterpartAccountId: LIVRET })], [op('courses', '2026-12-28', -euros(30))]));
    const vivantes = () => projet().operations.filter((o) => !o.deletedAt).map((o) => o.id);
    const repondre = async () => {
      await cliquerExactement(geste);
      if (geste.startsWith('Saisir')) await presser(tous<HTMLButtonElement>('button[type=submit]', panneaux()[0]!)[0]!);
    };
    await repondre();
    expect(manquants()).toEqual([]);
    await cliquerExactement(geste.startsWith('Saisir') ? 'Retirer la saisie' : 'Rétablir l’opération prévue');
    expect(vivantes()).toEqual(['courses']);
    expect(manquants()).toEqual([['f-vir', NOEL]]);
    await repondre();
    await allerA('Opérations');
    await allerAuBilan('Où j’en suis');
    expect(bloc()).toBeUndefined();
  });

  it('points 6 et 7 : « N’aura pas lieu », puis « Rétablir l’opération prévue »', async () => {
    await ouvrir(paie());
    await cliquerExactement('N’aura pas lieu');
    expect(manquants()).toEqual([]);
    expect(t(bloc())).toContain('n’aura pas lieu');
    await cliquerExactement('Rétablir l’opération prévue');
    expect(manquants()).toEqual(NON_RECU);
    expect(boutons()).toEqual(TROIS);
  });

  it('point 3 : cinq opérations d’abord, puis « Voir les N autres »', async () => {
    await ouvrir(paie(Array.from({ length: 6 }, (_, i) => op(`r-${i}`, '2026-12-20', euros(100 + i)))));
    const avant = lignes();
    await cliquerExactement('Rapprocher une opération');
    expect(offertes()).toHaveLength(5);
    await cliquerExactement('Voir les 2 autres');
    expect(offertes()).toHaveLength(7);
    expect(boutons(panneaux()[0])).not.toContain('Voir les 2 autres');
    expect(lignes()).toBe(avant);
  });

  it.each([0, 1])('[niveau 0] point 8 : un virement saisi se supprime de ses deux côtés depuis Opérations (côté %i), et la question le dit', async (cote) => {
    await ouvrir(base([flux({ id: 'f-vir', name: 'Virement Livret', kind: 'transfer', amount: -euros(100), counterpartAccountId: LIVRET })], [op('courses', '2026-12-28', -euros(30))]));
    await cliquerExactement('Saisir l’opération');
    await presser(tous<HTMLButtonElement>('button[type=submit]', panneaux()[0]!)[0]!);
    expect(projet().operations.filter((o) => !o.deletedAt)).toHaveLength(3);
    await allerA('Opérations');
    await saisir(tous<HTMLSelectElement>('main select').find((s) => [...s.options].some((o) => o.value === 'all'))!, 'all');
    const cotes = tous<HTMLButtonElement>('main .card > .row > button.label').filter((b) => t(b).includes('Virement Livret'));
    expect(cotes).toHaveLength(2);
    for (const c of cotes) expect(t(c)).toMatch(/l’opération prévue « Virement Livret » du 25 déc\. 2026/);
    await presser(cotes[cote]!);
    const question = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await cliquerExactement('Supprimer');
    expect(question.mock.calls[0]![0]).toMatch(/son autre côté, sur « (Livret|Compte principal) », sera supprimé avec elle/);
    expect(projet().operations.filter((o) => !o.deletedAt).map((o) => o.id)).toEqual(['courses']);
    expect(manquants()).toEqual([['f-vir', NOEL]]);
  });
});
