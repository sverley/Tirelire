// @vitest-environment jsdom
/**
 * Harnais d'audit de #570 — « Propositions sur le budget » au Bilan : les gestes sur place, la simulation (#632), « Adopter ».
 *
 * Les cas du codeur, dont le titre porte le numéro de la phrase du « Fait quand », complétés par l'auditeur. Niveaux (D83) : 1 pour
 * I10 (cocher n'écrit rien) et I3 (rien de neuf sans proposition), 2 pour les règles de l'écran. Foyer inventé (D84).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, formatCents, readRealProposals, readToAdjust, simulateAdjustments, type Ledger, type Need } from '@tirelire/core';
import { JOUR, allerAuBilan, app, cliquer, ouvrirLApplication, presser, projet, rendu, saisir, t, tous, lecturesDuBilan } from './ecran';

const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
const fmt = (c: number) => formatCents(c).replace(/\s+/g, ' ');

/** Une provision à sa cible, un objectif atteint, une réserve qui ne tient pas, un déficit, un coussin trop haut. */
function foyer(coussin = 3000): Ledger {
  const l = emptyLedger({ principalCushion: euros(coussin), periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' });
  l.accounts.push({ id: 'acc-livret', name: 'Livret', kind: 'epargne', openingBalance: euros(10000), openingDate: '2025-12-31' });
  l.plannedFlows.push({ id: 'flow-salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: 'acc-principal', periodicity: mensuel('2026-01-02'), dateWindowDays: 3 });
  const tirelire = (id: string, solde: number, need: Partial<Need> & { kind: Need['kind'] }) => {
    l.tirelires.push({ id, name: id, placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'acc-livret', amount: euros(solde) }], openingDate: '2026-01-01' });
    l.needs.push({ id: `n-${id}`, tirelireId: id, priority: 20, ...need } as Need);
  };
  tirelire('tf', 1200, { kind: 'dueDate', amount: euros(1200), periodicity: { interval: 12, unit: 'month', anchorDate: '2026-10-15' }, priority: 10 });
  tirelire('prec', 600, { kind: 'goal', amount: euros(500), monthlyAmount: euros(50), priority: 30 });
  tirelire('saison', 900, { kind: 'payout', amount: euros(1200), priority: 5 });
  tirelire('enf', -2400, { kind: 'recurring', amount: euros(200), periodicity: mensuel('2026-01-01') });
  return l;
}
async function ouvrirSur(l: Ledger): Promise<void> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  app.asOf = JOUR;
  await rendu();
}
const gestes = (key: string) => document.querySelector<HTMLElement>(`[data-gestes="${key}"]`);
const boutons = (key: string) => tous<HTMLButtonElement>('button', gestes(key)!);
const geste = (key: string, nom: string) => presser(boutons(key).find((b) => t(b) === nom)!);
const caseDe = (key: string) => gestes(key)?.querySelector<HTMLInputElement>('input[type=checkbox]') ?? null;
const cocher = (key: string) => presser(caseDe(key)!);
const carte = () => document.querySelector('[data-simulation]');
const nombre = async () => (await lecturesDuBilan())[1];

describe('[niveau 2] #570 · les gestes, à l’écran', () => {
  it('1. chaque proposition offre les gestes que le cœur lui donne, dans leur ordre, et aucun autre', async () => {
    await ouvrirSur(foyer());
    await allerAuBilan('À ajuster');
    const attendues = readRealProposals(projet(), JOUR);
    expect(attendues.length).toBeGreaterThan(4);
    expect(tous('[data-gestes]').map((g) => tous('button', g).map(t))).toEqual(attendues.map((p) => p.options.map((o) => o.label)));
  });

  it('2 et 4. un clic écrit et se relit : la réponse, le geste qui la retire, le nombre ; la phrase s’annonce', async () => {
    await ouvrirSur(foyer());
    await allerAuBilan('À ajuster');
    const avant = (await nombre());
    await geste('provisionAtTarget:n-tf', 'Suspendre la mise de côté');
    expect(projet().adjustmentAnswers).toHaveLength(1);
    expect(boutons('provisionAtTarget:n-tf').map(t)).toEqual(['Retirer le lissage']);
    expect(caseDe('provisionAtTarget:n-tf')).toBeNull();
    expect((await nombre())).toBe(`À ajuster · ${readToAdjust(app.ledger, JOUR).count}`);
    expect((await nombre())).not.toBe(avant);
    expect(t(document.querySelector('main [data-fait][role=status]'))).toMatch(/^La mise de côté pour « tf » est suspendue .* « Retirer le lissage »\.$/);
    await geste('provisionAtTarget:n-tf', 'Retirer le lissage');
    expect((await nombre())).toBe(avant);
    await geste('goalReached:n-prec', 'Refuser');
    expect(boutons('goalReached:n-prec').map(t)).toEqual(['Revenir sur le refus']);
  });

  it('3 et 5. « Relever la cible » : le panneau nomme l’objectif ; une cible trop basse est refusée, la saisie reste ; plus haute, elle s’écrit', async () => {
    await ouvrirSur(foyer());
    await allerAuBilan('À ajuster');
    await geste('goalReached:n-prec', 'Relever la cible');
    const panneau = () => document.querySelector<HTMLFormElement>('main form.edit')!;
    expect(t(panneau().querySelector('.titre-panneau'))).toBe('Relever la cible — prec');
    expect(tous('button', panneau()).map(t)).toEqual(['Enregistrer', 'Annuler']);
    await saisir(panneau().querySelector('input')!, '400');
    await cliquer('Enregistrer');
    expect(t(panneau().querySelector('.err'))).toContain('doit dépasser la cible en vigueur, 500,00 €');
    expect(panneau().querySelector('input')!.value).toBe('400');
    expect(projet().adjustmentAnswers).toEqual([]);
    await saisir(panneau().querySelector('input')!, '900');
    await cliquer('Enregistrer');
    expect(panneau()).toBeNull();
    expect(projet().needs.filter((n) => n.tirelireId === 'prec').map((n) => n.amount)).toEqual([euros(500), euros(900)]);
    expect(boutons('goalReached:n-prec')).toEqual([]);
  });
});

describe('[niveau 2] #632 · la simulation, à l’écran', () => {
  it('[niveau 1] 6, 7, 10 et 11. cocher n’écrit rien (I10) et montre avant et après ; tout décocher l’efface ; accepter écrit l’ensemble', async () => {
    await ouvrirSur(foyer());
    await allerAuBilan('À ajuster');
    const avant = JSON.stringify(projet());
    expect(carte()).toBeNull();
    expect(tous<HTMLInputElement>('[data-gestes] input').every((c) => !c.checked)).toBe(true);
    const keys = ['goalReached:n-prec', 'cushionCut:' + readRealProposals(projet(), JOUR, ['cushionCut'])[1]!.period.start];
    await cocher(keys[0]!);
    expect(t(gestes(keys[0]!)?.querySelector('label'))).toBe('Envisager « Arrêter la mise de côté »');
    await cocher(keys[1]!);
    const s = simulateAdjustments(projet(), JOUR, keys);
    expect(tous('[data-marges] .row', carte()!).map((r) => t(r.querySelector('.num')))).toEqual(s.margins.map((m) => `${fmt(m.before)} → ${fmt(m.after)}`));
    expect(t(carte()!.querySelector('[data-ordres]'))).toContain('Livret');
    expect(tous('[data-gene] div', carte()!).map(t)).toEqual(s.obstacles.map((o) => o.message.replace(/\s+/g, ' ')));
    expect(t(document.querySelector(`[data-devenir="${keys[1]}"]`))).toContain('Avec vos choix, elle baisserait');
    expect(JSON.stringify(projet())).toBe(avant);
    for (const k of keys) await cocher(k);
    expect(carte()).toBeNull();
    for (const k of keys) await cocher(k);
    expect(await cliquer('Accepter les 2 choix cochés')).toBe(true);
    expect(projet().adjustmentAnswers.map((a) => a.kind).sort()).toEqual(['cushionCut', 'goalReached']);
    expect(carte()).toBeNull();
    expect(t(document.querySelector('[data-fait]'))).toContain('Des mises de côté baissent');
  });

  it('6. une proposition cochée puis répondue sort des choix', async () => {
    await ouvrirSur(foyer());
    await allerAuBilan('À ajuster');
    await cocher('goalReached:n-prec');
    await cocher('deficitCatchUp:enf');
    await geste('goalReached:n-prec', 'Refuser');
    expect(t(carte()!.querySelector('button'))).toBe('Accepter le choix coché');
    expect(t(carte()!.querySelector('[data-marges]'))).toBeTruthy();
  });

  it('7. une marge qui ne change pas, un ordre qui ne change pas : c’est dit ; l’ordre enregistré, avant et après', async () => {
    const l = foyer(0);
    l.tirelires = l.tirelires.filter((x) => x.id === 'prec');
    l.needs = l.needs.filter((x) => x.tirelireId === 'prec');
    l.plannedFlows[0]!.accountId = 'acc-livret';
    const le = `${JOUR.slice(0, 7)}-01`;
    l.plannedFlows.push({ id: 'flow-loyer', name: 'Loyer', kind: 'fixedCharge', amount: euros(-800), accountId: 'acc-principal', periodicity: mensuel(le), dateWindowDays: 3, amountTolerance: { pct: 0 } } as never);
    l.plannedFlows.push({ id: 'flow-ordre', name: 'Virement livret', kind: 'transfer', amount: euros(-100), accountId: 'acc-principal', counterpartAccountId: 'acc-livret', periodicity: mensuel(le), dateWindowDays: 3, amountTolerance: { pct: 0 } } as never);
    for (const [id, montant, plus] of [['flow-loyer', -830, {}], ['flow-ordre', -150, { transferAccountId: 'acc-livret' }]] as const)
      l.operations.push({ id: `op-${id}`, accountId: 'acc-principal', date: le, label: id, normalizedLabel: id, amount: euros(montant), state: 'locked', origin: 'imported', plannedFlowId: id, plannedDate: le, ...plus } as never);
    await ouvrirSur(l);
    await allerAuBilan('À ajuster');
    await cocher('flowAdjustment:flow-loyer');
    expect(tous('[data-marges] .row', carte()!)).toHaveLength(3);
    expect(t(carte()!.querySelector('[data-ordres]'))).toBe('Aucun ordre permanent ne change.');
    await cocher('flowAdjustment:flow-loyer');
    await cocher('flowAdjustment:flow-ordre');
    expect(t(carte()!.querySelector('[data-marges]'))).toBe('Le reste disponible ne change dans aucune de ces périodes.');
    expect(t(carte()!.querySelector('[data-ordres]'))).toContain('ordre enregistré : 100,00 € → 150,00 €');
  });

  it('[niveau 1] 15. sans proposition, rien de neuf ne paraît', async () => {
    const l = foyer(0);
    l.tirelires = [];
    l.needs = [];
    await ouvrirSur(l);
    await allerAuBilan('À ajuster');
    expect(tous('main h2').map(t)).not.toContain('Propositions sur le budget');
    expect(document.querySelector('[data-fait]')).toBeNull();
  });
});

describe('[niveau 2] #570 · 9 et 12. deux propositions sur le même besoin ; « Adopter »', () => {
  /** Une échéance payée 700 € au lieu de 600, déjà à sa cible ; des dépenses au double de leur dotation. */
  function contredit(): Ledger {
    const l = foyer(0);
    l.tirelires = [];
    l.needs = [];
    l.plannedFlows[0]!.accountId = 'acc-livret';
    const mois = (n: number) => { const d = new Date(`${JOUR.slice(0, 7)}-05T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - n); return d.toISOString().slice(0, 10); };
    const op = (id: string, date: string, montant: number, tirelireId: string, plus = {}) => {
      l.operations.push({ id, accountId: 'acc-principal', date, label: id, normalizedLabel: id, amount: euros(montant), state: 'locked', origin: 'imported', ...plus } as never);
      l.subOperations.push({ id: `s-${id}`, operationId: id, amount: euros(montant), share: { kind: 'variable' }, tirelireId, categoryId: `cat-${tirelireId}` } as never);
    };
    const annuel = { interval: 12, unit: 'month', anchorDate: mois(1) };
    for (const [id, solde, need] of [['assurance', 3000, { kind: 'dueDate', amount: euros(600), periodicity: annuel }], ['courses', 5000, { kind: 'recurring', amount: euros(100), periodicity: mensuel('2025-01-01') }]] as const) {
      l.categories.push({ id: `cat-${id}`, name: `Cat ${id}`, nature: 'expense', tirelireId: id } as never);
      l.tirelires.push({ id, name: id, placement: [], openingBalances: [{ accountId: 'acc-principal', amount: euros(solde) }], openingDate: '2025-12-31' });
      l.needs.push({ id: `n-${id}`, tirelireId: id, priority: 10, ...need } as never);
    }
    l.plannedFlows.push({ id: 'flow-a', name: 'Prélèvement', kind: 'dueDate', amount: euros(-600), accountId: 'acc-principal', periodicity: annuel, dateWindowDays: 3, amountTolerance: { pct: 0 }, action: { allocation: [{ tirelireId: 'assurance', share: { kind: 'variable' } }] } } as never);
    op('assurance', mois(1), -700, 'assurance', { plannedFlowId: 'flow-a', plannedDate: mois(1) });
    for (let n = 0; n < 9; n++) op(`courses-${n}`, mois(n), -200, 'courses');
    return l;
  }

  it('cocher l’une rend l’autre impossible à cocher, avec la raison ; la décocher la rend', async () => {
    await ouvrirSur(contredit());
    await allerAuBilan('À ajuster');
    const [a, b] = ['provisionAtTarget:n-assurance', 'dueDateAdjustment:n-assurance'];
    await cocher(a!);
    expect(caseDe(b!)!.disabled).toBe(true);
    expect(t(document.getElementById(`contredite-${b}`))).toContain('même objectif, « assurance »');
    await cocher(a!);
    expect(caseDe(b!)!.disabled).toBe(false);
    expect(document.getElementById(`contredite-${b}`)).toBeNull();
  });

  it('la ligne mène à la proposition ; acceptée, « Adopter » ne s’offre pas, et la ligne dit pourquoi', async () => {
    await ouvrirSur(contredit());
    const ligne = async () => {
      await allerAuBilan('Ce qui a été dépensé');
      await presser(tous<HTMLButtonElement>('main .card button.row').find((x) => t(x).startsWith('Cat courses') || t(x).startsWith('courses'))!);
    };
    await ligne();
    const noms = () => tous('main button').map(t);
    expect(noms()).toContain('Voir la proposition');
    expect(noms()).not.toContain('Adopter');
    await cliquer('Voir la proposition');
    expect(document.activeElement!.id).toBe('proposition-recurringAdjustment:courses');
    await geste('recurringAdjustment:courses', 'Adopter ce montant');
    expect(gestes('recurringAdjustment:courses')).toBeNull();
    expect(t(document.querySelector('[data-fait]'))).toContain('La mise de côté pour « courses » passe de 100,00 €');
    // La ligne est restée dépliée.
    await allerAuBilan('Ce qui a été dépensé');
    expect(noms()).not.toContain('Adopter');
    expect(noms()).not.toContain('Voir la proposition');
    expect(t(document.querySelector('main'))).toContain('avant la période suivante');
  });
});
