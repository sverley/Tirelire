// @vitest-environment jsdom
/**
 * Harnais d'audit de #629 (1/3) — le rapport à l'écran, l'application montée sans navigateur, sur l'exemple et sur des
 * données inventées (D84) : points 1 à 12, et 15 pour l'évolution. Points 13 et 14 : `navigateur/rapport-629-harnais.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REPORT_BLOCKS, REPORT_PATTERNS, SCOPED_REPORT_PATTERNS, exampleLedger, formatCents, readReport, type Ledger, type ReportPattern } from '@tirelire/core';
import { allerA, app, attendre, ouvrirLApplication, presser, rendu, rouvrirLApplication, t, tous } from './ecran';
import { JOUR, enPlace, patron, tousLesBlocs } from './rapport-629-donnees';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const GENERAL = REPORT_PATTERNS[0]!;
const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');
const euros = (c: number) => net(formatCents(c));
const bloc = (id: string) => tous(`main [data-bloc="${id}"]`)[0]!;
const blocs = () => tous('main [data-bloc]').map((x) => x.dataset['bloc']);
const h1 = () => t(document.querySelector('main h1'));
const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b).includes(texte))!;
const retour = async () => presser(tous('.topbar .back')[0]!);
const contenu = () => JSON.stringify(app.store.load());

async function poser(l: Ledger, jour = JOUR) {
  await app.replaceWith(l);
  app.asOf = jour;
  await rendu();
}
async function ouvrir() {
  await allerA('Bilan');
  await presser(tous('main [data-entree-rapport] button')[0]!);
}
async function offrir(miens: ReportPattern[], livres: readonly ReportPattern[] = REPORT_PATTERNS.filter((p) => !SCOPED_REPORT_PATTERNS.has(p.id))) {
  const { patrons } = await import('../src/lib/rapport/patrons.svelte');
  patrons.miens = miens;
  patrons.livres = livres;
  await rendu();
}

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

describe('[niveau 2] #629 · ouvrir (points 1 et 2)', () => {
  it('[niveau 1] I3, I5 · base vide : l’entrée est sous « Construire mon budget », et le rapport dit ce qui le remplira, au même rang', async () => {
    await allerA('Bilan');
    expect(t(document.querySelector('main')).indexOf('Construire mon budget')).toBeLessThan(t(document.querySelector('main')).indexOf('Rapport'));
    await ouvrir();
    expect(h1()).toBe('Ce rapport n’a encore rien à lire');
    expect(tous('main [data-amorce] button.primary').map(t)).toEqual(['Construire mon budget', 'Importer un relevé']);
    expect(blocs()).toEqual([]);
  });
  it('l’entrée est au-dessus des groupes, qui ne changent pas', async () => {
    await poser(tousLesBlocs());
    await allerA('Bilan');
    const [entree, groupes] = [tous('[data-entree-rapport]')[0]!, tous('[data-groupes]')[0]!];
    expect(entree.compareDocumentPosition(groupes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tous('[data-groupes] button').map((b) => t(b).split(' ·')[0])).toEqual(['Où j’en suis', 'À ajuster', 'Ce qui a été dépensé']);
    expect(tous('[data-groupes] [aria-pressed="true"]').map(t)).toEqual(['Où j’en suis']);
  });
  it('le titre donne le total du cœur, et le nombre de chaque bloc, qui y amène', async () => {
    await poser(tousLesBlocs());
    await ouvrir();
    const r = readReport(app.ledger, GENERAL, JOUR);
    expect(h1()).toBe(`${r.actions} points à faire`);
    expect(tous('main .points button').map(t)).toEqual(r.headline.blocks.map((b) => `${b.name} ${b.actions}`));
    await presser(tous('main .points button')[1]!);
    expect((document.activeElement as HTMLElement).dataset['bloc']).toBe(r.headline.blocks[1]!.block);
    expect(t(tous('[data-date-lue]')[0])).toContain('15 mai 2031');
  });
  it('[niveau 1] I3 · sans budget, des opérations seules : jamais « tout est en place »', async () => {
    const l = tousLesBlocs();
    Object.assign(l, { needs: [], plannedFlows: [], tirelires: [], operations: l.operations.filter((o) => o.id.startsWith('magasin')), subOperations: [] });
    await poser(l);
    await ouvrir();
    expect(blocs()[0]).toBe('durationTotals');
    expect(h1()).toContain('Rien à régler d’après ce que l’application connaît');
  });
});

describe('[niveau 2] #629 · le titre sans point à faire (point 2)', () => {
  it('tout est en place, puis plus rien n’est dit en place dès qu’un solde est inconnu, qui se nomme', async () => {
    const l = enPlace() as unknown as Ledger;
    await poser(l);
    await offrir([], [patron('ordres', [{ block: 'standingTransfers' }])]);
    await ouvrir();
    expect(h1()).toBe('Tout est en place');
    const inconnu = structuredClone(l);
    const livret = inconnu.accounts.find((a) => a.id === 'livret')!;
    delete livret.openingBalance;
    delete livret.openingDate;
    await poser(inconnu);
    await ouvrir();
    expect(h1()).toBe('Rien à régler d’après ce que l’application connaît');
    expect(t(tous('[data-manque-titre]')[0])).toContain(livret.name);
  });
});

describe('[niveau 2] #629 · lire (points 3 à 6, 15)', () => {
  it('chaque bloc du catalogue a son affichage', async () => {
    const { AFFICHAGES } = await import('../src/lib/rapport/affichages');
    for (const d of REPORT_BLOCKS) expect(AFFICHAGES[d.id], `${d.id} n’a pas d’affichage`).toBeTypeOf('function');
    expect(Object.keys(AFFICHAGES)).toEqual(REPORT_BLOCKS.map((d) => d.id));
  });
  it('les treize blocs, dans l’ordre reçu, sous le nom du catalogue et le titre de leur partie ; les niveaux de titre se suivent', async () => {
    await poser(tousLesBlocs());
    await ouvrir();
    expect(blocs()).toEqual(REPORT_BLOCKS.map((d) => d.id));
    expect(tous('main [data-bloc]').every((x) => x.dataset['statut'] === 'read')).toBe(true);
    expect(tous('main h1, main h2, main h3').map((x) => `${x.tagName} ${t(x)}`).slice(1)).toEqual(
      REPORT_BLOCKS.flatMap((d, i) => [...(d.part !== REPORT_BLOCKS[i - 1]?.part ? [`H2 ${{ bank: 'À la banque', accounts: 'Ce que disent les comptes', toAdjust: 'À ajuster' }[d.part]}`] : []), `H3 ${d.name}`]),
    );
  });
  it('un autre patron : ordre changé, bloc retiré, bloc répété avec une autre durée, bloc inconnu laissé de côté', async () => {
    await poser(tousLesBlocs());
    await offrir([patron('a', [{ block: 'missingFlows' }, { block: 'durationTotals', options: { periods: 3 } }, { block: 'incomeSplit' }, { block: 'durationTotals', options: { periods: 'all' } }, { block: 'demain' }], { scope: undefined as never })].map(({ scope: _, ...p }) => p));
    await ouvrir();
    await presser(tous('[data-patron-lu]')[0]!);
    await presser(tous('[data-patron="a"]')[0]!);
    expect(blocs()).toEqual(['missingFlows', 'durationTotals', 'incomeSplit', 'durationTotals']);
    expect(tous('main h2').map(t)).toEqual(['Ce que disent les comptes', 'À la banque', 'Ce que disent les comptes', 'Laissé de côté']);
    expect(tous('[data-duree-lue]').map(t).map((x) => x.split(' · ')[1])).toEqual(['3 périodes, celle en cours comprise', 'tout l’historique']);
    expect(t(tous('[data-laisse-de-cote]')[0])).toContain('« demain »');
  });
  it.each([['l’exemple', () => exampleLedger(), '2026-09-06'], ['les données inventées', tousLesBlocs, JOUR]] as const)('%s : chaque montant du cœur se lit dans son bloc', async (_n, faire, jour) => {
    await poser(faire(), jour);
    await ouvrir();
    const r = readReport(app.ledger, GENERAL, jour);
    expect(blocs()).toEqual(r.blocks.map((b) => b.block));
    for (const b of r.blocks) {
      const texte = t(bloc(b.block));
      const lit = (...c: Array<number | null | undefined>) => c.forEach((x) => x != null && expect(texte, `${b.block} : ${euros(x)}`).toContain(euros(x)));
      if (b.status !== 'read') {
        for (const m of b.missing) expect(texte).toContain(net(m.message));
        continue;
      }
      switch (b.block) {
        case 'incomeSplit':
          lit(b.values.incomes, b.values.fixedCharges, b.values.funded, b.values.requested, b.values.margin);
          break;
        case 'standingTransfers':
          expect(texte).toContain(`${b.values.counts.inPlace} en place`);
          for (const a of b.values.accounts) lit(a.order?.proposed?.amount ?? a.order?.recordedAmount, ...a.breakdown.map((x) => x.cruise));
          break;
        case 'oneOffTransfers':
          lit(...b.values.transfers.map((x) => x.amount));
          break;
        case 'goalProgress':
          lit(...b.values.goals.flatMap((x) => [x.target, x.held, x.spent, x.remaining, x.reachedOn ? x.perPeriod : null]));
          break;
        case 'upcomingDueDates':
          lit(...b.values.dueDates.flatMap((x) => [x.amount, x.held]));
          break;
        case 'durationTotals': {
          const v = b.values.total;
          lit(v.income, v.expense, v.balance, v.setAside, v.takenBack, v.unclassifiedExpense.total);
          break;
        }
        case 'tirelireTransfers':
          expect(texte).toContain('pas un compte vide');
          lit(b.values.unattributed.count ? b.values.unattributed.setAside : undefined, ...b.values.tirelires.flatMap((x) => [x.setAside, x.takenBack, Math.abs(x.difference)]));
          break;
        case 'regularTransfers':
          expect(texte).toContain('reprises non déduites');
          lit(...b.values.destinations.flatMap((d) => [d.total, ...d.periods.map((p) => p.amount)]));
          break;
        case 'categorySpending':
          lit(...b.values.categories.flatMap((x) => [x.average, x.total, ...x.periods.map((p) => p.spent)]));
          break;
        case 'budgetComparison':
          for (const x of b.values.tirelires) {
            const ligne = t(tous(`[data-comparaison="${x.tirelireId}"]`)[0]);
            for (const c of [x.average, x.target, x.suggestion]) if (c !== undefined) expect(ligne).toContain(euros(c));
            if (x.verdict === 'over') expect(ligne).toContain(`${euros(x.gap!)} au-dessus du budget`);
            if (x.verdict === 'under') expect(ligne).toContain(`${euros(-x.gap!)} sous le budget`);
            if (x.gap === undefined) expect(ligne).toContain('ne se compare pas');
          }
          for (const m of b.missing) expect(texte).toContain(net(m.message));
          break;
        case 'transfersToConfirm':
          lit(...b.values.pairs.map((x) => Math.abs(x.debit.amount)), ...b.values.accounts.map((x) => Math.abs(x.operation.amount)));
          break;
        case 'missingFlows':
          lit(...b.values.flows.map((x) => x.amount));
          break;
        case 'adjustments':
          expect(tous('[data-ajustement="shortfalls"]')).toHaveLength(b.values.shortfalls.length);
          lit(...b.values.shortfalls.map((x) => x.amount));
          for (const x of [...b.values.dueDates, ...b.values.proposals, ...b.values.warnings, ...b.values.awaitingReserves]) expect(texte).toContain(net(x.message));
      }
    }
    expect(t(document.querySelector('main'))).not.toMatch(/undefined|NaN|\[object/);
  });
  it('les ordres à mettre à jour d’abord ; les catégories par moyenne, huit puis les autres repliées, une moyenne négative sans barre', async () => {
    await poser(tousLesBlocs());
    await ouvrir();
    const etats = tous('[data-etat]').map((x) => ['toCreate', 'toChange', 'notRequested'].includes(x.dataset['etat']!));
    expect(etats).toEqual([...etats].sort((a, b) => Number(b) - Number(a)));
    const lignes = tous('[data-categorie]', bloc('categorySpending'));
    expect(lignes.filter((x) => !x.closest('details'))).toHaveLength(8);
    expect(lignes.length).toBeGreaterThan(8);
    expect(lignes.at(-1)!.dataset['categorie']).toBe('cat-8');
    expect(lignes.at(-1)!.querySelector('.trace')).toBeNull();
    expect(lignes[0]!.querySelector('.trace')).not.toBeNull();
  });
  it('un bloc qui ne conclut pas le dit, avec ses gestes ; un périmètre sans objet se dit en une ligne', async () => {
    const l = tousLesBlocs();
    l.operations = l.operations.filter((o) => o.date >= '2031-05-01');
    l.subOperations = l.subOperations.filter((s) => l.operations.some((o) => o.id === s.operationId));
    await poser(l);
    await offrir([], [{ ...GENERAL, scope: { accounts: ['acc-principal', 'disparu'] } }]);
    await ouvrir();
    expect(bloc('durationTotals').dataset['statut']).toBe('inconclusive');
    expect(tous('button', bloc('durationTotals')).map(t)).toEqual(['Importer un relevé', 'Saisir une opération']);
    expect(bloc('incomeSplit').dataset['statut']).toBe('notApplicable');
    expect(t(bloc('incomeSplit'))).toContain('le périmètre ne s’y applique pas');
    expect(t(tous('[data-laisse-de-cote]')[0])).toContain('« disparu »');
  });
});

describe('[niveau 2] #629 · agir (points 7 à 9)', () => {
  beforeEach(async () => {
    await poser(tousLesBlocs());
    await ouvrir();
  });
  const revenu = async (id: string) => {
    await retour();
    expect(app.view).toBe('report');
    expect((document.activeElement as HTMLElement).dataset['bloc']).toBe(id);
  };
  it('[niveau 1] I10 · chaque geste ouvre l’écran sur ce qu’il nomme, « Retour » ramène au bloc quitté, et rien ne s’écrit', async () => {
    const avant = contenu();
    const cartes = tous('[data-ordre]', bloc('standingTransfers'));
    const compte = cartes.at(-1)!.dataset['ordre'];
    await presser(bouton('Voir au Plan', cartes.at(-1)!));
    expect(app.view).toBe('plan');
    expect((document.activeElement as HTMLElement).dataset['comptePlan']).toBe(compte);
    await revenu('standingTransfers');

    for (const [id, libelle, groupe] of [['oneOffTransfers', 'Ouvrir « À ajuster »', 'À ajuster'], ['adjustments', 'Ouvrir « À ajuster »', 'À ajuster'], ['missingFlows', 'Ouvrir « Où j’en suis »', 'Où j’en suis'], ['categorySpending', 'Ouvrir « Ce qui a été dépensé »', 'Ce qui a été dépensé'], ['budgetComparison', 'Ouvrir « Ce qui a été dépensé »', 'Ce qui a été dépensé']] as const) {
      await presser(bouton(libelle, bloc(id)));
      expect(app.view).toBe('review');
      expect(t(tous('[data-groupes] [aria-pressed="true"]')[0])).toContain(groupe);
      if (groupe === 'Ce qui a été dépensé') expect(t(tous('main [aria-pressed="true"]')[1])).toBe('6 périodes');
      await revenu(id);
    }

    await presser(bouton('Saisir le solde', bloc('oneOffTransfers')));
    expect(app.view).toBe('accounts');
    expect(t(tous('form.edit .titre-panneau')[0])).toContain('Compte sans solde');
    await revenu('oneOffTransfers');

    await presser(bouton('Classer ces opérations', bloc('categorySpending')));
    expect(app.nonClassees).toMatchObject({ sign: -1 });
    expect(app.nonClassees!.periods).toHaveLength(6);
    await revenu('categorySpending');
    expect(app.nonClassees).toBeUndefined();

    await presser(bouton('Répondre dans Opérations', bloc('transfersToConfirm')));
    await attendre(() => (document.activeElement as HTMLElement).dataset['operation'] === 'a-debit', 'l’opération à l’écran');
    expect(t(document.activeElement)).toContain('Virement avec');
    await revenu('transfersToConfirm');
    expect(contenu()).toBe(avant);
  });
  it('un point réglé entre-temps n’y est plus, et le titre a changé', async () => {
    const titre = h1();
    await presser(bouton('Répondre dans Opérations', bloc('transfersToConfirm')));
    await attendre(() => tous('[data-operation="a-debit"] .apparier').length > 0, 'la question');
    await presser(tous('[data-operation="a-debit"] .apparier')[0]!);
    await retour();
    expect(blocs()).not.toContain('transfersToConfirm');
    expect(h1()).not.toBe(titre);
    expect((document.activeElement as HTMLElement).tagName).toBe('H1');
  });
  it('[niveau 1] C2 · le montant et le libellé d’un ordre se copient, exactement ; sans presse-papiers, l’écran le dit', async () => {
    const carte = tous('[data-ordre="livret"]')[0]!;
    const ecrits: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x: string) => void ecrits.push(x) } });
    const copies = tous<HTMLButtonElement>('button[aria-label^="Copier"]', carte);
    const montant = copies.find((b) => b.ariaLabel?.includes('montant') || b.getAttribute('aria-label')!.includes('montant'))!;
    const lu = readReport(app.ledger, GENERAL, JOUR).blocks.find((b) => b.block === 'standingTransfers');
    const attendu = lu?.status === 'read' && lu.block === 'standingTransfers' ? lu.values.accounts.find((a) => a.accountId === 'livret')!.order!.proposed!.amount : 0;
    await presser(montant);
    await attendre(() => ecrits.length === 1);
    expect(ecrits[0]).toBe((attendu / 100).toFixed(2).replace('.', ','));
    expect(ecrits[0]).toMatch(/^\d+,\d\d$/);
    expect(t(carte)).toContain(`Montant copié : ${ecrits[0]}`);
    // Le libellé se copie tel qu'il se lit, là où le Plan l'offre : un ordre sans libellé enregistré n'en offre pas la copie.
    for (const a of lu?.status === 'read' && lu.block === 'standingTransfers' ? lu.values.accounts : []) {
      const o = a.order!;
      const libelles = tous<HTMLButtonElement>('button[aria-label^="Copier le libellé"]', tous(`[data-ordre="${a.accountId}"]`)[0]!);
      const attendus = (o.recorded.length ? o.recorded.map((r) => r.instruction) : [o.proposed!.instruction!]).flatMap((i) => (i.label === undefined ? [] : [i.label]));
      expect(libelles.map((b) => b.getAttribute('aria-label'))).toEqual(attendus.map((x) => `Copier le libellé ${x}`));
      if (!attendus.length) continue;
      const avant = ecrits.length;
      await presser(libelles[0]!);
      await attendre(() => ecrits.length > avant);
      expect(ecrits.at(-1)).toBe(attendus[0]);
    }
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    await presser(montant);
    await attendre(() => t(carte).includes('Rien n’a été copié'));
    expect(String(window.getSelection())).toBe(ecrits[0]);
  });
});

describe('[niveau 2] #629 · choisir le patron (points 10 à 12)', () => {
  const nom = () => tous('[data-patron-lu]')[0]!;
  const touche = async (key: string) => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await rendu();
  };
  it('un seul patron : son nom, sans rien à ouvrir', async () => {
    await poser(tousLesBlocs());
    await offrir([]);
    await ouvrir();
    expect(nom().tagName).toBe('P');
    expect(t(nom())).toBe(GENERAL.name);
  });
  it('plusieurs : les siens d’abord, puis ceux de l’application ; en toucher un l’affiche, l’annonce, et n’écrit rien', async () => {
    await poser(tousLesBlocs());
    await offrir([patron('b', [{ block: 'missingFlows' }]), patron('c', [{ block: 'upcomingDueDates' }], { description: ' ' })]);
    await ouvrir();
    const avant = contenu();
    expect(nom().getAttribute('aria-expanded')).toBe('false');
    await presser(nom());
    expect(nom().getAttribute('aria-expanded')).toBe('true');
    expect(tous('#liste-des-patrons .eyebrow').map(t)).toEqual(['Vos patrons', 'Patrons de l’application']);
    expect(tous('[data-patron]').map((x) => x.dataset['patron'])).toEqual(['b', 'c', 'general']);
    expect(tous('[data-patron="c"] .phrase')).toHaveLength(0);
    expect(tous('[data-patron][aria-current="true"]').map(t)[0]).toContain('✓ affiché');
    expect((document.activeElement as HTMLElement).dataset['patron']).toBe('general');
    await touche('Home');
    expect((document.activeElement as HTMLElement).dataset['patron']).toBe('b');
    await touche('ArrowDown');
    expect((document.activeElement as HTMLElement).dataset['patron']).toBe('c');
    await touche('Escape');
    expect(tous('#liste-des-patrons')).toHaveLength(0);
    expect(document.activeElement).toBe(nom());
    await presser(nom());
    await presser(tous('[data-patron="b"]')[0]!);
    expect(document.activeElement).toBe(nom());
    expect(blocs()).toEqual(['missingFlows']);
    expect(app.asOf).toBe(JOUR);
    await attendre(() => t(tous('[role="status"].annonce')[0]).includes('Patron b'), 'l’annonce');
    expect(contenu()).toBe(avant);
    // Un geste, puis « Retour » : le même patron.
    await presser(bouton('Ouvrir « Où j’en suis »'));
    await retour();
    expect(blocs()).toEqual(['missingFlows']);
  });
  it('à la réouverture, le dernier affiché ; disparu, ou sans rien de gardé, le patron général', async () => {
    await poser(tousLesBlocs());
    await offrir([patron('b', [{ block: 'missingFlows' }])]);
    await ouvrir();
    await presser(nom());
    await presser(tous('[data-patron="b"]')[0]!);
    expect(new TextDecoder('latin1').decode(app.store.export())).not.toContain('dernierPatron');
    await rouvrirLApplication();
    app.asOf = JOUR;
    await offrir([patron('b', [{ block: 'missingFlows' }])]);
    await ouvrir();
    expect(blocs()).toEqual(['missingFlows']);

    await rouvrirLApplication();
    app.asOf = JOUR;
    await offrir([]);
    await ouvrir();
    expect(t(nom())).toBe(GENERAL.name);

    const lire = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('refusé'); });
    const ecrire = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('refusé'); });
    await allerA('Plan');
    await ouvrir();
    expect(t(nom())).toBe(GENERAL.name);
    lire.mockRestore();
    ecrire.mockRestore();
  });
  it('un patron qui ne se lit pas le dit, et laisse en choisir un autre', async () => {
    await poser(tousLesBlocs());
    await offrir([patron('faux', [{ block: 'durationTotals', options: { periods: 0 } }])]);
    await ouvrir();
    await presser(nom());
    await presser(tous('[data-patron="faux"]')[0]!);
    expect(h1()).toBe('Ce patron ne se lit pas');
    expect(t(document.querySelector('main'))).toContain('nombre entier de périodes');
  });
});
