// @vitest-environment jsdom
/**
 * Harnais d'audit de #460 : « Ce que vos revenus permettent », dans le bloc « Tirelires proposées » du Bilan,
 * l'application montée sous jsdom sur un projet inventé. Chaque titre dit le point du « Fait quand » qu'il tranche.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. De niveau 1 : où la partie se lit et ce
 * qu'elle montre (I5), sans rien écrire (I10). Le calcul et la ligne de commande sont dans
 * `packages/core/test/arbitrage-460-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, readArbitration, readTirelireProposals, type Ledger, type Operation, type PlannedFlow } from '@tirelire/core';
import { money } from '../src/lib/format';
import { allerAuBilan, app, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

const CC = 'acc-principal';
let n = 0;
const op = (date: string, label: string, amount: number): Operation => ({ id: `op${String(++n).padStart(4, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' });
const flux = (id: string, amount: number, extra: Partial<PlannedFlow> = {}): PlannedFlow => ({ id, name: id, kind: amount > 0 ? 'income' : 'fixedCharge', amount: euros(amount), accountId: CC, periodicity: { interval: 1, unit: 'month', anchorDate: '2025-01-05' }, dateWindowDays: 5, ...extra });

/** Deux budgets proposés, Courses (320 €) et Sorties (110 €), et une taxe annuelle à provisionner (100 € par mois) ; `salaire` par mois ; `credits` : une série de crédit. */
function historique(salaire: number, credits = false): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  l.operations.push(op('2025-06-01', 'SOLDE ANCIEN', -euros(1)));
  for (const [c, montant] of [['Courses', 300], ['Sorties', 100]] as const) {
    l.categories.push({ id: c, name: c, nature: 'expense' });
    for (let k = 0; k < 14; k++) {
      const o = op(new Date(Date.UTC(2025, 6 + k, 10)).toISOString().slice(0, 10), `CARTE ${c}-${k}`, -euros(montant));
      l.operations.push(o);
      l.subOperations.push({ id: `${o.id}-s`, operationId: o.id, categoryId: c, share: { kind: 'variable' } });
    }
  }
  l.plannedFlows.push(flux('Taxe', -1200, { periodicity: { interval: 1, unit: 'year', anchorDate: '2025-10-15' } }));
  if (salaire) l.plannedFlows.push(flux('Salaire', salaire));
  if (credits) for (let k = 0; k < 10; k++) l.operations.push(op(new Date(Date.UTC(2025, 11 + k, 2)).toISOString().slice(0, 10), 'VIR EMPLOYEUR SALAIRE', euros(2000)));
  return l;
}
async function bilanSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerAuBilan('À ajuster');
}
const bloc = () => document.querySelector<HTMLElement>('.tirelires-proposees')!;
const partie = () => document.querySelector<HTMLElement>('.arbitrage');
const ligne = (cle: string) => bloc().querySelector<HTMLElement>(`[data-proposition="${cle}"]`)!;
const bouton = (dans: ParentNode, texte: string) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).startsWith(texte))!;
const ouvrir = () => presser(bouton(bloc(), 'Voir les propositions'));
const NE_TIENT_PAS = /ne tiennent pas dans vos revenus déclarés dans (\d) périodes? sur 4 : jusqu’à ([\d,]+)/;
const verdict = () => t(partie()!.querySelector('.verdict'));

describe('#460 · « Ce que vos revenus permettent »', () => {
  it('[niveau 1] 1, 2, 4, 5 · en tête de la liste ouverte ; les quatre périodes et leurs rubriques, comme le cœur les lit ; le verdict, seul dit quand le bloc est fermé ; lire n’écrit rien', async () => {
    await bilanSur(historique(450));
    const avant = JSON.stringify(projet());
    expect(partie()).toBeNull();
    expect(t(bloc().querySelector('.ne-tient-pas'))).toMatch(NE_TIENT_PAS);
    await ouvrir();
    expect(bloc().querySelector('.ne-tient-pas')).toBeNull();
    expect(partie()!.nextElementSibling).toBe(bloc().querySelector('.proposition'));
    expect(t(partie()!.querySelector('h3'))).toBe('Ce que vos revenus permettent');
    expect(verdict()).toMatch(NE_TIENT_PAS);
    const a = readArbitration(app.ledger, app.asOf, readTirelireProposals(app.ledger, app.asOf).proposals)!;
    const periodes = tous<HTMLElement>('[data-periode-arbitrage]', partie()!);
    expect(periodes.map((p) => p.dataset.periodeArbitrage)).toEqual(a.periods.map((p) => p.period.key));
    expect(periodes).toHaveLength(4);
    // « Demandé » jusqu'au tour 2 : la partie doit prendre les mots de « Le budget, période par période » (#474), « Dotations ».
    const [p, b] = [t(periodes[0]!).replace(/\s/g, '').replace('Demandé', 'Dotations'), a.periods[0]!.totals];
    expect(p).toMatch(/marge/i);
    for (const [libelle, montant] of [['Revenus prévus', b.incomes], ['Charges fixes', b.fixedCharges], ['Dotations', b.requested], ['Couvert par les revenus', b.funded]] as const) expect(p).toContain(`${libelle}${money(montant)}`.replace(/\s/g, ''));
    // 450 € : la taxe (100) puis Courses (320), et 30 € des 110 € de Sorties.
    expect(tous('.non-couvert', periodes[0]!).map((x) => t(x))).toEqual([expect.stringMatching(/Sorties.*proposé.*(?:demandé|dotation) 110,00.*couvert 30,00.*80,00.*non couverts/)]);
    expect(t(ligne('budget:categorie:Sorties'))).toMatch(/Non couverte par vos revenus dans 4 périodes sur 4 : jusqu’à 80,00/);
    expect(ligne('budget:categorie:Courses').querySelector('[data-non-couverte]')).toBeNull();
    expect(t(bloc())).not.toMatch(/enveloppe/i);
    expect(JSON.stringify(projet())).toBe(avant);
  });

  it('[niveau 2] 6 · écarter, remettre, modifier puis enregistrer, garder : la partie se recalcule aussitôt ; un bouton ouvre l’écran Tirelires', async () => {
    await bilanSur(historique(450));
    await ouvrir();
    const gestes = t(partie()!.querySelector('.trancher'));
    for (const g of ['« Modifier »', 'écartez-la', 'gardez-la quand même', 'sa priorité sur l’écran Tirelires', 'déclarez un revenu']) expect(gestes).toContain(g);
    await presser(bouton(ligne('budget:categorie:Sorties'), 'Écarter'));
    expect(verdict()).toMatch(/ces propositions, gardées telles quelles, tiennent dans vos revenus déclarés sur les 4 périodes lues/);
    expect(partie()!.querySelector('.trancher')).toBeNull();
    await presser(bouton(bloc(), 'Remettre'));
    expect(verdict()).toMatch(NE_TIENT_PAS);
    // Un montant changé ne compte qu'une fois enregistré.
    await presser(bouton(ligne('budget:categorie:Sorties'), 'Modifier'));
    await saisir(document.querySelector<HTMLInputElement>('.panneau-proposition .montant')!, '30');
    expect(verdict()).toMatch(NE_TIENT_PAS);
    await presser(bouton(document.querySelector('.panneau-proposition')!, 'Enregistrer'));
    expect(verdict()).toMatch(/tiennent dans vos revenus/);
    await presser(bouton(ligne('budget:categorie:Courses'), 'Garder'));
    expect(verdict()).toMatch(/cette proposition, gardée telle quelle, tiennent dans vos revenus/);
    await presser(bouton(ligne('echeance:Taxe'), 'Garder'));
    expect(partie()).toBeNull();
  });

  it('[niveau 2] 6, 7 · la priorité d’un besoin enregistré, changée sur l’écran Tirelires, se relit au retour', async () => {
    const l = historique(450);
    l.tirelires.push({ id: 'Loisirs', name: 'Loisirs', placement: [], openingBalances: [], openingDate: '2025-01-01', rollover: { mode: 'unlimited' } });
    l.needs.push({ id: 'b', tirelireId: 'Loisirs', kind: 'recurring', amount: euros(50), periodicity: { interval: 1, unit: 'month', anchorDate: '2025-01-01' }, priority: 25 });
    await bilanSur(l);
    await ouvrir();
    const nonCouverts = () => tous('.non-couvert', partie()!.querySelector('[data-periode-arbitrage]')!).map((x) => t(x)).join(' ');
    expect(nonCouverts()).toMatch(/Loisirs.*(?:demandé|dotation) 50,00.*couvert 0,00/);
    expect(nonCouverts()).not.toMatch(/proposé · (?:demandé|dotation) 50,00/);
    await presser(bouton(partie()!, 'Ouvrir l’écran Tirelires'));
    expect(app.view).toBe('tirelires');
    app.upsert('needs', { ...projet().needs[0]!, priority: 5 });
    await rendu();
    await allerAuBilan('À ajuster');
    await ouvrir();
    expect(nonCouverts()).not.toContain('Loisirs');
  });

  it('[niveau 2] 3, 4 · sans revenu : fermé, rien de plus ; ouvert, elle le dit, et les séries de crédit à garder, sans celles qu’on écarte', async () => {
    await bilanSur(historique(0, true));
    expect(bloc().querySelector('.ne-tient-pas')).toBeNull();
    await ouvrir();
    expect(verdict()).toContain('Aucun revenu n’est prévu sur les 4 périodes lues');
    expect(verdict()).toContain('l’écran Flux prévus');
    expect(t(partie()!.querySelector('.series-de-credit'))).toContain('1 série de crédit attend dans « Séries repérées »');
    expect(tous('[data-periode-arbitrage]', partie()!)).toHaveLength(4);
    await presser(document.querySelector<HTMLButtonElement>('.series-reperees .ouvrir-series')!);
    await presser(bouton(document.querySelector('.series-reperees .serie')!, 'Écarter'));
    expect(partie()!.querySelector('.series-de-credit')).toBeNull();
  });

  it('[niveau 2] 1, 4 · au-delà des 12 affichées, toutes les propositions comptent ; toutes écartées, la partie n’existe pas', async () => {
    const l = historique(1450);
    for (let c = 0; c < 12; c++) {
      l.categories.push({ id: `P${c}`, name: `Petite ${c}`, nature: 'expense' });
      for (let k = 0; k < 14; k++) {
        const o = op(new Date(Date.UTC(2025, 6 + k, 12)).toISOString().slice(0, 10), `CARTE P${c}-${k}`, -euros(80));
        l.operations.push(o);
        l.subOperations.push({ id: `${o.id}-s`, operationId: o.id, categoryId: `P${c}`, share: { kind: 'variable' } });
      }
    }
    // 530 € pour les trois premières, 80 € pour chacune des douze autres : 1 490 € demandés, dont 1 250 € seulement par les 12 affichées.
    await bilanSur(l);
    await ouvrir();
    expect(tous('.proposition', bloc())).toHaveLength(12);
    expect(verdict()).toMatch(/dans 4 périodes sur 4 : jusqu’à 40,00/);
    await presser(bloc().querySelector<HTMLButtonElement>('.plus-de-propositions')!);
    expect(tous('.proposition', bloc())).toHaveLength(15);
    expect(verdict()).toMatch(/dans 4 périodes sur 4 : jusqu’à 40,00/);
    while (bloc().querySelector('.proposition')) await presser(bouton(bloc().querySelector('.proposition')!, 'Écarter'));
    expect(partie()).toBeNull();
    expect(t(bloc())).not.toMatch(/revenus/);
  });

  it('[niveau 2] 4 · quand tout tient, le bloc fermé n’en dit rien de plus', async () => {
    await bilanSur(historique(4000));
    expect(t(bloc())).not.toMatch(/revenus/);
    await ouvrir();
    expect(verdict()).toMatch(/tiennent dans vos revenus déclarés/);
  });
});
